(function (T) { if (typeof module === 'object' && module.exports) module.exports = T; else window.CRETool = T; })((function () {
  function schedule(v) {
    const r = v.rate / 1200, n = v.term, pays = [];
    for (let m = 0; m < n; m++) pays.push(m < v.free ? 0 : v.rent * Math.pow(1 + v.bump / 100, Math.floor(m / 12)));
    const shift = v.timing === 'advance' ? 0 : 1;
    const pv = pays.reduce((s, p, m) => s + p * Math.pow(1 + r, -(m + shift)), 0);
    const total = pays.reduce((s, p) => s + p, 0);
    const rou0 = pv + v.idc - v.inc, sl = (total + v.idc - v.inc) / n;
    const rows = []; let liab = pv, rou = rou0;
    for (let m = 0; m < n; m++) {
      const open = liab, base = v.timing === 'advance' ? open - pays[m] : open, interest = base * r, close = v.timing === 'advance' ? base + interest : open + interest - pays[m];
      const rouOpen = rou; rou = rouOpen - (sl - interest);
      rows.push({ m: m + 1, open, pay: pays[m], interest, close, rou, finAmort: rou0 / n }); liab = close;
    }
    return { pv, total, rou0, sl, rows, first: v.timing === 'advance' ? pays[0] : 0 };
  }
  return {
    slug: 'lease-liability-calculator', title: 'ASC 842 lease liability calculator', schedule,
    fields: [
      { id: 'rent', label: 'Monthly base rent', type: 'money', default: 12000, group: 'Payments' },
      { id: 'bump', label: 'Annual increase', type: 'percent', default: 3, group: 'Payments' },
      { id: 'term', label: 'Lease term', type: 'number', unit: 'months', default: 60, group: 'Payments', help: 'Include renewals you are reasonably certain to exercise.' },
      { id: 'free', label: 'Free months at the start', type: 'number', unit: 'months', default: 0, group: 'Payments' },
      { id: 'timing', label: 'Rent is paid', type: 'select', default: 'advance', group: 'Payments', options: [{ value: 'advance', label: 'At the start of each month' }, { value: 'arrears', label: 'At the end of each month' }] },
      { id: 'rate', label: 'Discount rate', type: 'percent', default: 7, group: 'Measurement', help: 'Rate implicit in the lease, or your incremental borrowing rate.' },
      { id: 'idc', label: 'Initial direct costs', type: 'money', default: 0, group: 'Measurement' },
      { id: 'inc', label: 'Lease incentives received at the start', type: 'money', default: 0, group: 'Measurement' },
    ],
    calc(v0) {
      const v = { ...v0 }; for (const k of ['bump', 'free', 'idc', 'inc']) if (v[k] == null) v[k] = 0;
      if (!(v.rent > 0)) return { error: 'Enter the monthly rent.' };
      if (!(v.term > 0 && v.term <= 600 && Number.isInteger(v.term))) return { error: 'Enter a whole number of months from 1 to 600.' };
      if (!(v.free >= 0 && v.free < v.term && Number.isInteger(v.free))) return { error: 'Free months must be a whole number below the term.' };
      if (!(v.rate >= 0 && v.rate <= 40)) return { error: 'Enter a discount rate from 0 to 40.' };
      const s = schedule(v), years = [];
      for (let y = 0; y < Math.ceil(v.term / 12); y++) { const part = s.rows.slice(y * 12, y * 12 + 12), sum = k => part.reduce((a, b) => a + b[k], 0);
        years.push([`Year ${y + 1}`, part[0].open, sum('pay'), sum('interest'), part[part.length - 1].close, part[part.length - 1].rou, s.sl * part.length, sum('interest') + sum('finAmort')]); }
      return {
        headline: { label: 'Lease liability at commencement', value: s.pv, fmt: 'usd', note: s.first ? `Present value of all payments. $${Math.round(s.pv - s.first).toLocaleString('en-US')} once the first month is paid.` : 'Present value of all payments.' },
        stats: [{ label: 'Right-of-use asset', value: s.rou0, fmt: 'usd' }, { label: 'Straight-line cost per month', value: s.sl, fmt: 'usd2', note: 'operating lease' }, { label: 'Total payments', value: s.total, fmt: 'usd' }, { label: 'Total interest', value: s.total - s.pv, fmt: 'usd' }],
        flags: v.term <= 12 ? [{ kind: 'info', text: 'A lease of 12 months or less with no purchase option you expect to use can qualify for the short-term lease election.' }] : [],
        tables: [{ title: 'By year', columns: ['', { label: 'Opening liability', fmt: 'usd' }, { label: 'Payments', fmt: 'usd' }, { label: 'Interest', fmt: 'usd' }, { label: 'Closing liability', fmt: 'usd' }, { label: 'ROU asset, operating', fmt: 'usd' }, { label: 'Cost, operating', fmt: 'usd' }, { label: 'Cost, finance', fmt: 'usd' }], rows: years, note: 'Operating cost is straight-line. Finance cost is interest plus straight-line amortization of the right-of-use asset.' }],
        notes: ['Fixed base rent only. Variable payments, purchase options, residual guarantees, remeasurement and impairment are not modeled. Have your accountant confirm classification and the discount rate.'],
      };
    },
  };
})());
