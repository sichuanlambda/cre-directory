(function (T) { if (typeof module === 'object' && module.exports) module.exports = T; else window.CRETool = T; })({
  slug: 'cam-reconciliation-calculator', title: 'CAM reconciliation calculator',
  fields: [
    { id: 'tsf', label: 'Tenant square feet', type: 'number', unit: 'SF', default: 4000, group: 'Space' },
    { id: 'gla', label: 'Building or center square feet', type: 'number', unit: 'SF', default: 80000, group: 'Space' },
    { id: 'occ', label: 'Average occupancy for the year', type: 'percent', default: 85, group: 'Space' },
    { id: 'denom', label: 'Tenant share is based on', type: 'select', default: 'gla', group: 'Space', options: [{ value: 'gla', label: 'Total area' }, { value: 'leased', label: 'Occupied area' }] },
    { id: 'months', label: 'Months in occupancy', type: 'number', unit: 'of 12', default: 12, group: 'Space' },
    { id: 'fixed', label: 'Controllable, does not vary with occupancy', type: 'money', default: 180000, group: 'Expenses for the year', help: 'Landscaping, security, management office.' },
    { id: 'variable', label: 'Controllable, varies with occupancy', type: 'money', default: 120000, group: 'Expenses for the year', help: 'Janitorial, trash, metered utilities. This part is grossed up.' },
    { id: 'uncon', label: 'Not controllable', type: 'money', default: 260000, group: 'Expenses for the year', help: 'Property tax, insurance, snow removal if your lease says so.' },
    { id: 'gross', label: 'Gross up to', type: 'percent', default: 95, group: 'Lease terms', help: 'Use 0 if the lease has no gross-up.' },
    { id: 'cap', label: 'Cap on controllable growth', type: 'percent', default: null, group: 'Lease terms', help: 'Leave blank if there is no cap.' },
    { id: 'prior', label: 'Controllable expenses last year', type: 'money', default: null, group: 'Lease terms', show: v => v.cap != null, help: 'The base the cap is measured from.' },
    { id: 'admin', label: 'Administrative fee', type: 'percent', default: 5, group: 'Lease terms' },
    { id: 'adminAll', label: 'Fee also applies to tax and insurance', type: 'checkbox', default: false, group: 'Lease terms' },
    { id: 'mode', label: 'Recovery type', type: 'select', default: 'nnn', group: 'Lease terms', options: [{ value: 'nnn', label: 'Full pro rata share (net lease)' }, { value: 'base', label: 'Increase over a base year' }, { value: 'stop', label: 'Increase over an expense stop' }] },
    { id: 'base', label: 'Base year expenses, whole building', type: 'money', default: 500000, group: 'Lease terms', show: v => v.mode === 'base' },
    { id: 'stop', label: 'Expense stop per SF', type: 'money', default: 6.5, group: 'Lease terms', show: v => v.mode === 'stop' },
    { id: 'paid', label: 'Estimates the tenant paid', type: 'money', default: 26000, group: 'Already paid' },
  ],
  calc(v) {
    const z = x => x == null ? 0 : x;
    if (!(v.tsf > 0) || !(v.gla > 0)) return { error: 'Enter the tenant and building square feet.' };
    if (v.tsf > v.gla) return { error: 'The tenant space is larger than the building.' };
    if (!(v.occ > 0 && v.occ <= 100)) return { error: 'Enter occupancy from 1 to 100 percent.' };
    if (!(v.months >= 0 && v.months <= 12)) return { error: 'Enter months from 0 to 12.' };
    if (v.cap != null && !(v.prior > 0)) return { error: 'Enter last year\'s controllable expenses for the cap.' };
    const occSf = v.gla * v.occ / 100;
    if (v.denom === 'leased' && v.tsf > occSf + 0.5) return { error: 'The tenant space is larger than the occupied area.' };
    const factor = z(v.gross) > v.occ ? v.gross / v.occ : 1;
    const varUp = z(v.variable) * factor, controllable = z(v.fixed) + varUp;
    const limit = v.cap == null ? Infinity : v.prior * (1 + v.cap / 100), allowed = Math.min(controllable, limit);
    const fee = (allowed + (v.adminAll ? z(v.uncon) : 0)) * z(v.admin) / 100;
    const pool = allowed + z(v.uncon) + fee, denom = v.denom === 'leased' ? occSf : v.gla, share = v.tsf / denom, part = v.months / 12;
    const over = v.mode === 'base' ? Math.max(0, pool - z(v.base)) : v.mode === 'stop' ? Math.max(0, pool - z(v.stop) * denom) : pool;
    const owed = over * share * part, diff = owed - z(v.paid);
    const actual = z(v.fixed) + z(v.variable) + z(v.uncon);
    return {
      headline: { label: diff >= 0 ? 'Tenant owes' : 'Credit to the tenant', value: Math.abs(diff), fmt: 'usd2' },
      stats: [{ label: 'Tenant share for the year', value: owed, fmt: 'usd2' }, { label: 'Pro rata share', value: share * 100, fmt: 'pct' }, { label: 'Share per square foot', value: part ? owed / v.tsf / part : 0, fmt: 'usd2', note: 'per year' }, { label: 'Recoverable pool', value: pool, fmt: 'usd' }],
      flags: [factor > 1 && { kind: 'info', text: `Gross-up adds $${Math.round(varUp - z(v.variable)).toLocaleString('en-US')} to the variable expenses (${v.occ}% occupied, grossed up to ${v.gross}%).` },
        controllable > limit && { kind: 'info', text: `The cap removes $${Math.round(controllable - limit).toLocaleString('en-US')} from controllable expenses.` },
        v.denom === 'leased' && factor > 1 && { kind: 'warn', text: 'A share based on occupied area combined with a gross-up can charge tenants twice for the same vacancy. Check the lease.' }].filter(Boolean),
      tables: [{ title: 'Working', columns: ['Step', { label: 'Amount', fmt: 'usd' }], rows: [
        ['Controllable, fixed', z(v.fixed)], ['Controllable, variable (actual)', z(v.variable)], ['Gross-up added', varUp - z(v.variable)], ['Controllable after gross-up', controllable],
        ['Removed by the cap', -(controllable - allowed)], ['Not controllable', z(v.uncon)], ['Administrative fee', fee], { cells: ['Recoverable pool', pool], strong: true },
        ...(v.mode === 'nnn' ? [] : [[v.mode === 'base' ? 'Less base year' : 'Less expense stop', -(pool - over)], ['Amount shared by tenants', over]]),
        [`Tenant share (${(share * 100).toFixed(3)}%, ${v.months} months)`, owed], ['Estimates paid', -z(v.paid)], { cells: [diff >= 0 ? 'Balance due' : 'Credit', diff], strong: true }],
        note: `Actual expenses before lease adjustments: $${Math.round(actual).toLocaleString('en-US')}.` }],
      notes: ['The lease controls. Definitions of controllable expenses, gross-up, caps (cumulative or not) and the share denominator differ from lease to lease. This models a non-cumulative cap.'],
    };
  },
});
