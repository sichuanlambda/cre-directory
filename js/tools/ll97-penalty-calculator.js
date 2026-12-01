(function (T) { if (typeof module === 'object' && module.exports) module.exports = T; else window.CRETool = T; })((function () {
  const D = typeof module === 'object' && module.exports ? require('./ll97-data.js') : window.CRELL97;
  const opts = none => (none ? [{ value: '', label: 'None' }] : []).concat(D.rows.map(r => ({ value: r[0], label: r[0] })));
  const col = { '2024': 1, '2030': 2, '2035': 3 };
  const emissions = (v, p) => { const c = D.coef[p], k = D.kbtu, z = x => x || 0; return z(v.kwh) * c.kwh + z(v.therms) * k.therm * c.gas + z(v.oil2) * k.oil2 * c.oil2 + z(v.oil4) * k.oil4 * c.oil4 + z(v.steam) * k.klb * c.steam; };
  const limit = (v, p) => [1, 2, 3].reduce((s, i) => { const row = D.rows.find(r => r[0] === v['t' + i]); return s + (row && v['s' + i] > 0 ? row[col[p]] * v['s' + i] : 0); }, 0);
  return {
    slug: 'll97-penalty-calculator', title: 'NYC Local Law 97 penalty calculator', emissions, limit,
    fields: [
      { id: 't1', label: 'Main use', type: 'select', default: 'Office', options: opts(false), group: 'Building' }, { id: 's1', label: 'Floor area', type: 'number', unit: 'SF', default: 250000, group: 'Building' },
      { id: 't2', label: 'Second use', type: 'select', default: 'Retail Store', options: opts(true), group: 'Building' }, { id: 's2', label: 'Floor area', type: 'number', unit: 'SF', default: 15000, group: 'Building', show: v => !!v.t2 },
      { id: 't3', label: 'Third use', type: 'select', default: '', options: opts(true), group: 'Building' }, { id: 's3', label: 'Floor area', type: 'number', unit: 'SF', default: null, group: 'Building', show: v => !!v.t3 },
      { id: 'kwh', label: 'Grid electricity', type: 'number', unit: 'kWh', default: 3600000, group: 'Energy used in a year' },
      { id: 'therms', label: 'Utility natural gas', type: 'number', unit: 'therms', default: 90000, group: 'Energy used in a year' },
      { id: 'steam', label: 'District steam', type: 'number', unit: 'klb', default: 12000, group: 'Energy used in a year', help: 'Thousand pounds (Con Edison calls this Mlb).' },
      { id: 'oil2', label: 'No. 2 fuel oil', type: 'number', unit: 'gal', default: 0, group: 'Energy used in a year' },
      { id: 'oil4', label: 'No. 4 fuel oil', type: 'number', unit: 'gal', default: 0, group: 'Energy used in a year' },
      { id: 'late', label: 'Months the report is late', type: 'number', unit: 'months', default: 0, group: 'Filing', help: 'For the separate late filing penalty.' },
    ],
    calc(v) {
      const area = [1, 2, 3].reduce((s, i) => s + (v['t' + i] && v['s' + i] > 0 ? v['s' + i] : 0), 0);
      if (!(v.s1 > 0)) return { error: 'Enter the floor area of the main use.' };
      const per = p => { const e = emissions(v, p), l = limit(v, p), over = Math.max(0, e - l); return { e, l, over, pen: over * D.penalty }; };
      const a = per('2024'), b = per('2030');
      const late = Math.min(12, Math.max(0, v.late || 0)) * D.lateFiling * area;
      const pct = x => x.l ? x.e / x.l * 100 : 0;
      return {
        headline: { label: 'Estimated maximum penalty per year, 2024 to 2029', value: a.pen, fmt: 'usd', note: a.pen ? `${a.over.toFixed(1)} tCO2e over the limit at $${D.penalty} per metric ton.` : 'Under the limit at this energy use.' },
        stats: [{ label: 'Per year, 2030 to 2034', value: b.pen, fmt: 'usd', note: b.pen ? `${b.over.toFixed(1)} tCO2e over` : 'under the limit' }, { label: 'Emissions, 2024 to 2029 factors', value: a.e, fmt: 'num1', note: 'tCO2e per year' }, { label: 'Share of 2024 to 2029 limit', value: pct(a), fmt: 'pct1' }, { label: 'Share of 2030 to 2034 limit', value: pct(b), fmt: 'pct1' }].concat(late ? [{ label: 'Late filing penalty', value: late, fmt: 'usd', note: `${Math.min(12, v.late)} months at $0.50 per SF` }] : []),
        flags: [area <= 25000 && { kind: 'warn', text: 'Local Law 97 generally covers buildings over 25,000 square feet, or two or more on one tax lot or condo association over 50,000. Check the city covered buildings list.' }, !a.pen && b.pen && { kind: 'warn', text: 'This building passes today and fails in 2030 at the same energy use.' }].filter(Boolean),
        tables: [
          { title: 'Limit against emissions', columns: ['Period', { label: 'Emissions', fmt: 'num1' }, { label: 'Limit', fmt: 'num1' }, { label: 'Over', fmt: 'num1' }, { label: 'Penalty per year', fmt: 'usd' }, { label: 'Whole period', fmt: 'usd' }], rows: [['2024 to 2029', a.e, a.l, a.over, a.pen, a.pen * 6], ['2030 to 2034', b.e, b.l, b.over, b.pen, b.pen * 5], ['2035 to 2039', 'Factors not set', limit(v, '2035'), '', '', '']], note: 'tCO2e per year. Whole period assumes the same energy use every year.' },
          { title: 'Where the emissions come from, 2024 to 2029 factors', columns: ['Source', { label: 'tCO2e', fmt: 'num1' }, { label: 'Share', fmt: 'pct1' }], rows: [['Electricity', { kwh: v.kwh }], ['Natural gas', { therms: v.therms }], ['District steam', { steam: v.steam }], ['No. 2 fuel oil', { oil2: v.oil2 }], ['No. 4 fuel oil', { oil4: v.oil4 }]].map(([n, only]) => { const e = emissions(only, '2024'); return [n, e, a.e ? e / a.e * 100 : 0]; }).filter(r => r[1] > 0) },
        ],
        notes: ['Estimate only. It leaves out time-of-use electricity, renewable energy credits, offsets, beneficial electrification credits, adjustments, mitigated penalties, Article 321 buildings and the later start dates for some affordable housing and houses of worship. A registered design professional files the actual report.', 'For 2024 and 2025 reports an owner could use the higher occupancy group limits in the law where they exceed the property type limits used here.'],
      };
    },
  };
})());
