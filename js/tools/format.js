/* Number and date formatting shared by the free tools. Runs in the browser and in Node (build and tests). */
(function (root, make) { const x = make(); if (typeof module === 'object' && module.exports) module.exports = x; else root.CREFormat = x; })(this, function () {
  const n = v => (typeof v === 'number' && isFinite(v)) ? v : null;
  const fix = (v, d) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const neg = (v, s) => v < 0 ? '-' + s : s;
  const day = 86400000;
  const isoToUTC = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); if (!m) return null; const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.getUTCMonth() === +m[2] - 1 ? d : null; };
  const toISO = d => d.toISOString().slice(0, 10);
  const F = {
    usd: v => n(v) === null ? '' : neg(Math.round(v), '$' + fix(Math.abs(Math.round(v)), 0)),
    usd2: v => n(v) === null ? '' : neg(v, '$' + fix(Math.abs(v), 2)),
    pct: v => n(v) === null ? '' : fix(v, 2) + '%',
    pct1: v => n(v) === null ? '' : fix(v, 1) + '%',
    x: v => n(v) === null ? '' : fix(v, 2) + 'x',
    num: v => n(v) === null ? '' : fix(v, Number.isInteger(v) ? 0 : 2),
    num1: v => n(v) === null ? '' : fix(v, 1),
    text: v => v == null ? '' : String(v),
    date: v => { const d = isoToUTC(v); return d ? d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : ''; },
  };
  const fmt = (v, kind) => (F[kind || 'text'] || F.text)(v);
  const addDays = (iso, k) => toISO(new Date(isoToUTC(iso).getTime() + k * day));
  // Adds calendar months, holding to the last day of a shorter month.
  const addMonths = (iso, k) => { const d = isoToUTC(iso), y = d.getUTCFullYear(), m = d.getUTCMonth() + k, last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return toISO(new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last)))); };
  const daysBetween = (a, b) => Math.round((isoToUTC(b) - isoToUTC(a)) / day);
  return { fmt, F, isoToUTC, toISO, addDays, addMonths, daysBetween };
});
