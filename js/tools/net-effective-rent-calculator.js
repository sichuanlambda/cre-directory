(function (T) { if (typeof module === 'object' && module.exports) module.exports = T; else window.CRETool = T; })((function () {
  const offer = (n, d) => [
    { id: 'rent' + n, label: 'Starting base rent', type: 'money', unit: '$', default: d.rent, group: 'Offer ' + n, help: 'Per square foot, per year.' },
    { id: 'bump' + n, label: 'Annual increase', type: 'percent', default: d.bump, group: 'Offer ' + n },
    { id: 'term' + n, label: 'Lease term', type: 'number', unit: 'months', default: d.term, group: 'Offer ' + n, help: 'Include the free months.' },
    { id: 'free' + n, label: 'Free base rent', type: 'number', unit: 'months', default: d.free, group: 'Offer ' + n, help: 'Taken at the start of the lease.' },
    { id: 'ti' + n, label: 'Tenant improvement allowance', type: 'money', default: d.ti, group: 'Offer ' + n, help: 'Per square foot.' },
    { id: 'opex' + n, label: 'Expenses the landlord pays', type: 'money', default: d.opex, group: 'Offer ' + n, help: 'Per square foot, per year. Use 0 for a triple net lease.' },
    { id: 'comm' + n, label: 'Leasing commissions', type: 'percent', default: d.comm, group: 'Offer ' + n, help: 'Percent of base rent actually paid.' },
  ];
  function run(v, n) {
    const g = k => v[k + n], sf = v.sf, r = v.disc / 1200;
    let gross = 0, paid = 0, opex = 0, pvRent = 0, pvOpex = 0, pvSf = 0;
    for (let m = 0; m < g('term'); m++) {
      const y = Math.floor(m / 12), rent = g('rent') * Math.pow(1 + g('bump') / 100, y) / 12 * sf, p = m < g('free') ? 0 : rent, o = g('opex') / 12 * sf, f = Math.pow(1 + r, -m);
      gross += rent; paid += p; opex += o; pvRent += p * f; pvOpex += o * f; pvSf += sf / 12 * f;
    }
    const years = g('term') / 12, ti = g('ti') * sf, comm = paid * g('comm') / 100;
    const netSum = paid - opex - ti - comm, pvNet = pvRent - pvOpex - ti - comm;
    return { face: gross / sf / years, paid, free: gross - paid, ti, comm, opex, ner: netSum / sf / years, pvNet, nerPv: pvNet / pvSf, tenant: (paid - ti) / sf / years, tenantPv: (pvRent - ti) / pvSf, total: paid };
  }
  return {
    slug: 'net-effective-rent-calculator', title: 'Net effective rent calculator', run,
    fields: [
      { id: 'sf', label: 'Rentable square feet', type: 'number', unit: 'SF', default: 10000, group: 'Space' },
      { id: 'disc', label: 'Discount rate', type: 'percent', default: 8, group: 'Space', help: 'Annual. Used for the present value figures.' },
      ...offer('A', { rent: 32, bump: 3, term: 66, free: 6, ti: 45, opex: 0, comm: 6 }),
      ...offer('B', { rent: 34, bump: 3, term: 90, free: 9, ti: 70, opex: 0, comm: 6 }),
    ],
    calc(v) {
      if (!(v.sf > 0)) return { error: 'Enter the square feet.' };
      if (v.disc == null || v.disc < 0 || v.disc > 40) return { error: 'Enter a discount rate from 0 to 40.' };
      for (const n of ['A', 'B']) {
        if (!(v['rent' + n] >= 0)) return { error: `Enter the rent for offer ${n}.` };
        if (!(v['term' + n] > 0 && v['term' + n] <= 600 && Number.isInteger(v['term' + n]))) return { error: `Offer ${n}: enter a whole number of months from 1 to 600.` };
        if (!(v['free' + n] >= 0 && v['free' + n] <= v['term' + n])) return { error: `Offer ${n}: free months must fit inside the term.` };
        for (const k of ['bump', 'ti', 'opex', 'comm']) if (v[k + n] == null) v = { ...v, [k + n]: 0 };
      }
      const a = run(v, 'A'), b = run(v, 'B'), best = a.nerPv >= b.nerPv ? 'A' : 'B', low = a.tenantPv <= b.tenantPv ? 'A' : 'B';
      const row = (label, k, fmt, strong) => ({ cells: [label, { value: a[k], fmt }, { value: b[k], fmt }], strong });
      return {
        headline: { label: 'Landlord net effective rent, offer A vs offer B (present value)', value: `$${a.nerPv.toFixed(2)} vs $${b.nerPv.toFixed(2)} per SF`, note: `Offer ${best} is worth more to the landlord. Offer ${low} costs the tenant less per square foot per year.` },
        stats: [
          { label: 'Offer A, simple average', value: a.ner, fmt: 'usd2', note: 'per SF per year' }, { label: 'Offer B, simple average', value: b.ner, fmt: 'usd2', note: 'per SF per year' },
          { label: 'Offer A to the tenant', value: a.tenant, fmt: 'usd2', note: 'base rent less allowance' }, { label: 'Offer B to the tenant', value: b.tenant, fmt: 'usd2', note: 'base rent less allowance' },
        ],
        tables: [{ title: 'How the two offers compare', columns: ['', { label: 'Offer A', fmt: 'usd' }, { label: 'Offer B', fmt: 'usd' }], rows: [
          row('Average face rent per SF', 'face', 'usd2'), row('Base rent paid over the term', 'paid', 'usd'), row('Value of free rent', 'free', 'usd'), row('Tenant improvement allowance', 'ti', 'usd'), row('Commissions', 'comm', 'usd'), row('Expenses the landlord pays', 'opex', 'usd'),
          row('Net effective rent per SF (simple average)', 'ner', 'usd2', true), row('Net effective rent per SF (present value)', 'nerPv', 'usd2', true), row('Present value to the landlord', 'pvNet', 'usd'), row('Tenant cost per SF (present value)', 'tenantPv', 'usd2') ] }],
        notes: ['Rent is discounted monthly, paid at the start of each month. The allowance and commissions are treated as paid on day one.', 'The tenant figures leave out operating expenses the tenant pays directly and any build-out cost above the allowance.'],
      };
    },
  };
})());
