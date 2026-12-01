(function (T) { if (typeof module === 'object' && module.exports) module.exports = T; else window.CRETool = T; })((function () {
  const F = typeof module === 'object' && module.exports ? require('./format.js') : window.CREFormat;
  const P = typeof module === 'object' && module.exports ? require('./contract-terms-data.js') : window.CRETERMS;
  const iso = d => F.toISO(d), today = () => { const d = new Date(); return iso(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))); };
  // Next renewal date on or after "from", stepping from the end of the first term by the renewal length.
  function nextRenewal(start, term, again, from) { let end = F.addMonths(start, term), i = 0; while (end < from && i++ < 400) end = F.addMonths(start, term + again * i); return end; }
  return {
    slug: 'contract-renewal-calculator', title: 'Contract renewal and notice date calculator', nextRenewal,
    fields: [
      { id: 'preset', label: 'Start from public terms', type: 'select', default: '', group: 'Contract', options: [{ value: '', label: 'My own contract' }].concat(P.map(p => ({ value: p.slug, label: `${p.vendor} (${p.notice} days)` }))), fill: s => { const p = P.find(x => x.slug === s); return p ? { vendor: p.vendor, notice: p.notice } : null; }, help: 'Fills the notice days from the vendor\'s online terms. Your signed order form can differ.' },
      { id: 'vendor', label: 'Vendor or product', type: 'text', default: '', group: 'Contract', help: 'Used for the calendar entry and your saved list.' },
      { id: 'start', label: 'Contract start date', type: 'date', default: '2026-03-15', group: 'Contract' },
      { id: 'term', label: 'First term', type: 'number', unit: 'months', default: 12, group: 'Contract' },
      { id: 'again', label: 'Renews for', type: 'number', unit: 'months', default: 12, group: 'Contract' },
      { id: 'notice', label: 'Notice needed to stop renewal', type: 'number', unit: 'days', default: 60, group: 'Contract' },
      { id: 'cost', label: 'Annual cost', type: 'money', default: 18000, group: 'Cost of missing it' },
      { id: 'inc', label: 'Increase at renewal', type: 'percent', default: 7, group: 'Cost of missing it' },
      { id: 'asof', label: 'Calculate as of', type: 'date', default: '', group: 'Optional', help: 'Blank means today.' },
    ],
    calc(v) {
      if (!F.isoToUTC(v.start)) return { error: 'Enter the contract start date.' };
      if (!(v.term > 0 && Number.isInteger(v.term) && v.term <= 240)) return { error: 'Enter the first term in whole months.' };
      if (!(v.again > 0 && Number.isInteger(v.again) && v.again <= 240)) return { error: 'Enter the renewal length in whole months.' };
      if (!(v.notice >= 0 && v.notice <= 730)) return { error: 'Enter notice from 0 to 730 days.' };
      const now = F.isoToUTC(v.asof) ? v.asof : today(), rows = [];
      let ren = nextRenewal(v.start, v.term, v.again, now), by = F.addDays(ren, -v.notice), missed = null;
      if (by < now) { missed = { ren, by }; ren = nextRenewal(v.start, v.term, v.again, F.addDays(ren, 1)); by = F.addDays(ren, -v.notice); }
      const left = F.daysBetween(now, by), start = F.addDays(by, -90), next = (v.cost || 0) * (1 + (v.inc || 0) / 100) * v.again / 12;
      rows.push(['Start your review', start, 'Usage, price and alternatives'], ['Ask for the renewal quote', F.addDays(by, -60), 'In writing'], ['Decide', F.addDays(by, -14), ''], { cells: ['Last day to give notice', by, `${v.notice} days before renewal`], strong: true }, ['Contract renews', ren, `for ${v.again} months`]);
      return {
        headline: { label: 'Send notice by', value: by, fmt: 'date', note: left >= 0 ? `${left} days from ${v.asof ? 'that date' : 'today'}.` : '' },
        stats: [{ label: 'Next renewal', value: ren, fmt: 'date' }, { label: 'Start your review', value: start, fmt: 'date', note: '90 days before notice is due' }, { label: 'Cost of missing the date', value: next, fmt: 'usd', note: `${v.again} more months` }],
        flags: missed ? [{ kind: 'warn', text: `The notice date for the ${F.fmt(missed.ren, 'date')} renewal was ${F.fmt(missed.by, 'date')}. The dates below are for the renewal after that.` }] : left < 30 ? [{ kind: 'warn', text: 'Less than 30 days to give notice.' }] : [],
        tables: [{ title: 'Dates', columns: ['Step', { label: 'Date', fmt: 'date' }, ''], rows: rows.map(r => ({ cells: (r.cells || r).map((c, i) => i === 1 ? { value: c, fmt: 'date' } : c), strong: r.strong })) }],
        notes: ['Counts calendar days back from the renewal date. Contracts differ: some count business days, some need notice to arrive (not be sent) by the date, and some name the method. Read the notice clause and send early.'],
        dates: { ren, by, start },
      };
    },
    actions: [
      { label: 'Add to calendar (.ics)', run(v, r, kit, say) {
        const n = (v.vendor || 'Software contract').trim();
        kit.download((n.replace(/[^\w]+/g, '-').toLowerCase() || 'contract') + '-renewal.ics', 'text/calendar', kit.ics([
          { id: 'review-' + r.dates.start + '-' + Date.now(), date: r.dates.start, title: `Start renewal review: ${n}`, note: `Notice is due ${r.dates.by}. Renews ${r.dates.ren}.` },
          { id: 'notice-' + r.dates.by + '-' + Date.now(), date: r.dates.by, title: `Last day to give notice: ${n}`, note: `${v.notice} days before renewal on ${r.dates.ren}.`, alarmDays: [30, 14, 3] }]));
        kit.track('Tool export', { tool: 'contract-renewal-calculator' }); say('Calendar file downloaded.');
      } },
    ],
  };
})());
