(function (T) { if (typeof module === 'object' && module.exports) module.exports = T; else window.CRETool = T; })((function () {
  const constant = (rate, years, io) => { const r = rate / 1200, n = years * 12; return io ? r : r === 0 ? 1 / n : r / (1 - Math.pow(1 + r, -n)); };
  const balance = (loan, rate, years, months, io) => { if (io) return loan; const r = rate / 1200, k = constant(rate, years, false); return r === 0 ? loan * (1 - months / (years * 12)) : loan * Math.pow(1 + r, months) - loan * k * (Math.pow(1 + r, months) - 1) / r; };
  function size(v, rate) {
    const k = constant(rate, v.amort, v.io);
    const tests = [
      { key: 'LTV', label: `Loan to value (${v.maxLtv}%)`, loan: v.value * v.maxLtv / 100 },
      { key: 'DSCR', label: `Debt service coverage (${v.minDscr.toFixed(2)}x)`, loan: k > 0 ? v.noi / v.minDscr / 12 / k : Infinity },
      { key: 'Debt yield', label: `Debt yield (${v.minDy}%)`, loan: v.minDy > 0 ? v.noi / (v.minDy / 100) : Infinity },
    ];
    const bind = tests.reduce((a, b) => b.loan < a.loan ? b : a);
    const loan = Math.max(0, bind.loan), pay = loan * k;
    return { tests, bind, loan, pay, dscr: pay ? v.noi / (pay * 12) : null, ltv: loan / v.value * 100, dy: loan ? v.noi / loan * 100 : null };
  }
  return {
    slug: 'cre-loan-sizing-calculator', title: 'CRE loan sizing calculator', constant, balance, size,
    fields: [
      { id: 'value', label: 'Property value or price', type: 'money', default: 10000000, group: 'Property' },
      { id: 'noi', label: 'Net operating income (annual)', type: 'money', default: 600000, group: 'Property', help: 'Underwritten NOI, after reserves if your lender deducts them.' },
      { id: 'rate', label: 'Interest rate', type: 'percent', default: 6.75, group: 'Loan terms' },
      { id: 'amort', label: 'Amortization', type: 'number', unit: 'years', default: 30, group: 'Loan terms', show: v => !v.io },
      { id: 'io', label: 'Interest only', type: 'checkbox', default: false, group: 'Loan terms' },
      { id: 'term', label: 'Loan term', type: 'number', unit: 'years', default: 10, group: 'Loan terms' },
      { id: 'maxLtv', label: 'Maximum loan to value', type: 'percent', default: 65, group: 'Lender tests' },
      { id: 'minDscr', label: 'Minimum DSCR', type: 'number', unit: 'x', default: 1.25, group: 'Lender tests' },
      { id: 'minDy', label: 'Minimum debt yield', type: 'percent', default: 9, group: 'Lender tests', help: 'Set to 0 to ignore.' },
      { id: 'payoff', label: 'Existing loan to pay off', type: 'money', default: 0, group: 'Optional', help: 'For a refinance: shows proceeds or the gap to fund.' },
      { id: 'costs', label: 'Closing costs', type: 'percent', default: 2, group: 'Optional', help: 'Percent of the new loan.' },
    ],
    calc(v) {
      if (!(v.value > 0)) return { error: 'Enter the property value.' };
      if (!(v.noi > 0)) return { error: 'Enter a net operating income above zero.' };
      if (v.rate == null || v.rate < 0 || v.rate > 30) return { error: 'Enter an interest rate from 0 to 30.' };
      if (!v.io && !(v.amort > 0 && v.amort <= 40)) return { error: 'Enter amortization from 1 to 40 years.' };
      if (v.io && v.rate === 0) return { error: 'An interest-only loan needs a rate above zero.' };
      if (!(v.term > 0 && v.term <= 40)) return { error: 'Enter a loan term from 1 to 40 years.' };
      if (!(v.maxLtv > 0 && v.maxLtv <= 100)) return { error: 'Enter a maximum loan to value from 1 to 100.' };
      if (!(v.minDscr > 0)) return { error: 'Enter a minimum DSCR above zero.' };
      if (v.minDy == null || v.minDy < 0) return { error: 'Enter a debt yield of 0 or more.' };
      const s = size(v, v.rate), costs = s.loan * (v.costs || 0) / 100, months = Math.min(v.term, v.io ? v.term : v.amort) * 12;
      const balloon = Math.max(0, balance(s.loan, v.rate, v.amort, months, v.io));
      const stats = [
        { label: 'Limited by', value: s.bind.key },
        { label: 'Monthly payment', value: s.pay, fmt: 'usd' },
        { label: 'DSCR', value: s.dscr, fmt: 'x' },
        { label: 'Loan to value', value: s.ltv, fmt: 'pct1' },
        { label: 'Debt yield', value: s.dy, fmt: 'pct1' },
        { label: `Balance after ${v.term} years`, value: balloon, fmt: 'usd' },
      ];
      if (v.payoff > 0) { const net = s.loan - costs - v.payoff; stats.push({ label: net >= 0 ? 'Cash out after costs' : 'Gap to fund at closing', value: Math.abs(net), fmt: 'usd' }); }
      else stats.push({ label: 'Equity needed, with costs', value: v.value - s.loan + costs, fmt: 'usd' });
      const rates = [-1, -0.5, 0, 0.5, 1, 1.5].map(d => +(v.rate + d).toFixed(3)).filter(r => r > 0);
      return {
        headline: { label: 'Largest loan that passes all three tests', value: s.loan, fmt: 'usd' }, stats,
        tables: [
          { title: 'What each test allows', columns: ['Test', { label: 'Maximum loan', fmt: 'usd' }], rows: s.tests.map(t => ({ cells: [t.label, isFinite(t.loan) ? t.loan : 'Not applied'], strong: t === s.bind })) },
          { title: 'If the rate changes', columns: [{ label: 'Rate', fmt: 'pct' }, { label: 'Maximum loan', fmt: 'usd' }, { label: 'Limited by' }, { label: 'Monthly payment', fmt: 'usd' }], rows: rates.map(r => { const x = size(v, r); return { cells: [{ value: r, fmt: 'pct' }, x.loan, x.bind.key, x.pay], strong: r === v.rate }; }) },
        ],
        notes: ['Estimate only. Lenders may underwrite a lower NOI, a stressed rate, reserves or a shorter amortization.'],
      };
    },
  };
})());
