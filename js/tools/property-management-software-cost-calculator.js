(function (T) { if (typeof module === 'object' && module.exports) module.exports = T; else window.CRETool = T; })((function () {
  const D = typeof module === 'object' && module.exports ? require('./pm-pricing-data.js') : window.CREPM;
  function price(v) {
    return D.plans.filter(p => p.types.includes(v.type) && !(p.max && v.units > p.max) && !(p.min && v.units < p.min) && !(v.who === 'manager' && !p.manager))
      .map(p => ({ ...p, month: p.cost(v.units, v.bill === 'year'), setupFee: p.setup ? p.setup(v.units) : 0 })).sort((a, b) => a.month - b.month || a.name.localeCompare(b.name));
  }
  return {
    slug: 'property-management-software-cost-calculator', title: 'Property management software cost calculator', price,
    fields: [
      { id: 'units', label: 'Units', type: 'number', default: 150, group: 'Portfolio', help: 'Doors, suites or homes you manage.' },
      { id: 'type', label: 'Mostly', type: 'select', default: 'residential', group: 'Portfolio', options: [{ value: 'residential', label: 'Residential rentals' }, { value: 'commercial', label: 'Commercial' }, { value: 'association', label: 'Associations (HOA or condo)' }] },
      { id: 'who', label: 'You are', type: 'select', default: 'manager', group: 'Portfolio', options: [{ value: 'manager', label: 'A manager, with owner accounting' }, { value: 'owner', label: 'An owner running your own units' }] },
      { id: 'bill', label: 'Billing', type: 'select', default: 'year', group: 'Plan', options: [{ value: 'year', label: 'Yearly' }, { value: 'month', label: 'Monthly' }] },
      { id: 'current', label: 'What you pay now, per month', type: 'money', default: null, group: 'Plan', help: 'Optional.' },
    ],
    calc(v) {
      if (!(v.units >= 1 && v.units <= 100000)) return { error: 'Enter units from 1 to 100,000.' };
      const u = Math.round(v.units), rows = price({ ...v, units: u });
      if (!rows.length) return { error: 'No published price fits these inputs. Vendors in this group quote on request.' };
      const exact = rows.filter(r => !r.floor), low = exact[0] || rows[0];
      return {
        headline: { label: exact.length ? 'Lowest full published price' : 'Lowest starting price', value: low.month, fmt: 'usd2', note: `${low.name} ${low.plan}, per month for ${u.toLocaleString('en-US')} units.` },
        stats: [{ label: 'Plans with a price that fits', value: rows.length, fmt: 'num' }, { label: 'Highest listed price', value: rows[rows.length - 1].month, fmt: 'usd', note: rows[rows.length - 1].name + ' ' + rows[rows.length - 1].plan }].concat(v.current > 0 ? [{ label: 'You pay per unit', value: v.current / u, fmt: 'usd2', note: 'per month' }, { label: 'Against the lowest, per year', value: (v.current - low.month) * 12, fmt: 'usd' }] : []),
        flags: v.who === 'manager' ? [{ kind: 'info', text: 'Showing plans sold to property managers. Cheap landlord plans without owner statements are left out.' }] : [],
        tables: [{ title: 'Published prices for your portfolio', columns: ['Product', 'Plan', { label: 'Per month', fmt: 'usd2' }, { label: 'Per unit', fmt: 'usd2' }, { label: 'First year', fmt: 'usd' }, 'What the vendor says'], rows: rows.map(r => ({ cells: [{ value: r.name, href: `/products/${r.slug}/` }, r.plan, { value: (r.floor ? 'From ' : '') + '$' + r.month.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), fmt: 'text' }, r.month / u, r.month * 12 + r.setupFee, r.note + (v.bill === 'month' && r.yearlyOnly ? ' Yearly price shown; no monthly price published.' : '')], strong: r === low })),
          note: `Prices read from vendor pricing pages on December 1, 2026. "From" marks a starting price, so your quote can be higher. Not published, so not shown: ${D.quoteOnly.join(', ')}.` }],
        notes: ['Payment processing, screening, e-signature, bank account and onboarding fees are extra and can exceed the subscription. Ask each vendor for a quote at your unit count.'],
      };
    },
  };
})());
