/**
 * Free tools: /free-tools/ hub + one page per tool in data/free-tools.json.
 * The calculator code lives in js/tools/<slug>.js. For declarative tools the build runs the same calc()
 * on the default inputs, so the page has a worked example without JavaScript.
 */
const fs = require('fs');
const path = require('path');
const { inline } = require('./json-guides.js');

module.exports = function freeTools(ctx) {
  const { ROOT, BASE, YEAR, esc, headHTML, navHTML, footerHTML, faqHTMLBlock, faqLd, updatedLine, guideH1, PHOTOS } = ctx;
  const F = require(path.join(ROOT, 'js/tools/format.js'));
  const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/free-tools.json'), 'utf8'));
  const bySlug = Object.fromEntries(DATA.tools.map(t => [t.slug, t]));
  const toolPath = s => `/free-tools/${s ? s + '/' : ''}`;
  const guideExists = g => fs.existsSync(path.join(ROOT, 'guides', `${g}.html`));
  // Cite links use [^n]; the shared inline() points them at #sources, which these pages also have.
  const block = b => b.p ? `<p>${inline(b.p)}</p>` : b.note ? `<div class="buyer-tip">${inline(b.note)}</div>` : b.ul ? `<ul>${b.ul.map(x => `<li>${inline(x)}</li>`).join('')}</ul>` : b.ol ? `<ol>${b.ol.map(x => `<li>${inline(x)}</li>`).join('')}</ol>` : '';
  const cell = (v, c) => { const o = v && typeof v === 'object' ? v : null; const t = esc(o ? F.fmt(o.value, o.fmt || c.fmt) : F.fmt(v, typeof v === 'string' ? 'text' : c.fmt)); return o && o.href ? `<a href="${o.href}">${t}</a>` : t; };
  function tableHTML(t) {
    const cols = t.columns.map(c => typeof c === 'string' ? { label: c } : c);
    return `<h3>${esc(t.title || '')}</h3><div class="spec-table-wrap"><table class="spec-table tool-table"><thead><tr>${cols.map(c => `<th scope="col"${c.fmt && c.fmt !== 'text' ? ' class="num"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${t.rows.map(r => { const cs = r.cells || r; return `<tr${r.strong ? ' class="strong"' : ''}>${cs.map((v, i) => { const c = cols[i] || {}; const tag = i ? 'td' : 'th'; return `<${tag}${i ? '' : ' scope="row"'}${c.fmt && c.fmt !== 'text' ? ' class="num"' : ''}>${cell(v, c)}</${tag}>`; }).join('')}</tr>`; }).join('')}</tbody></table></div>${t.note ? `<p class="tool-note">${esc(t.note)}</p>` : ''}`;
  }
  function example(t) {
    const T = require(path.join(ROOT, 'js/tools', `${t.slug}.js`));
    if (!T.calc) return '';
    const v = {}; T.fields.forEach(f => { v[f.id] = f.default; }); Object.assign(v, t.example || {});
    const r = T.calc(v);
    if (r.error) throw new Error(`${t.slug}: the default inputs give an error: ${r.error}`);
    const shown = T.fields.filter(f => (!f.show || f.show(v)) && v[f.id] != null && v[f.id] !== '' && f.id !== 'asof');
    const val = f => f.type === 'select' ? (f.options.find(o => o.value === v[f.id]) || {}).label : f.type === 'checkbox' ? (v[f.id] ? 'Yes' : 'No') : f.type === 'date' ? F.fmt(v[f.id], 'date') : f.type === 'money' ? F.fmt(v[f.id], v[f.id] % 1 || v[f.id] < 100 ? 'usd2' : 'usd') : f.type === 'percent' ? `${v[f.id]}%` : `${F.fmt(v[f.id], 'num')}${f.unit ? ' ' + f.unit : ''}`;
    return `<section class="tool-example"><h2>Worked example</h2>
        <p>With the inputs the page opens with: ${shown.map(f => `${esc((f.group && /^Offer/.test(f.group) ? f.group + ' ' : '') + f.label.charAt(0).toLowerCase() + f.label.slice(1))} ${esc(val(f))}`).join('; ')}.</p>
        <p><strong>${esc(r.headline.label)}:</strong> ${esc(F.fmt(r.headline.value, r.headline.fmt))}. ${esc(/today/.test(r.headline.note || '') ? '' : r.headline.note || '')}</p>
        ${(r.tables || []).slice(0, 2).map(tableHTML).join('\n        ')}</section>`;
  }
  function ll97Table() {
    const D = require(path.join(ROOT, 'js/tools/ll97-data.js'));
    return `<div class="spec-table-wrap"><table class="spec-table tool-table"><thead><tr><th scope="col">Property type</th><th scope="col" class="num">2024 to 2029</th><th scope="col" class="num">2030 to 2034</th><th scope="col" class="num">2035 to 2039</th></tr></thead><tbody>${D.rows.map(r => `<tr><th scope="row">${esc(r[0])}</th><td class="num">${r[1].toFixed(5)}</td><td class="num">${r[2].toFixed(9)}</td><td class="num">${r[3].toFixed(9)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function planSources() {
    const D = require(path.join(ROOT, 'js/tools/pm-pricing-data.js'));
    const u = [...new Map(D.plans.map(p => [p.url, p.name])).entries()];
    return `<p>Prices come from the vendors' own pages, all read on December 1, 2026: ${u.map(([url, n]) => `<a href="${esc(url)}" rel="noopener nofollow" target="_blank">${esc(n)}</a>`).join(', ')}.</p>`;
  }
  const card = t => `<a class="product-card product-card-link tool-card" href="${toolPath(t.slug)}"><h3>${esc(t.name)}</h3><div class="tagline">${esc(t.card)}</div></a>`;
  const crumbs = t => ({ "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": BASE + '/' }, { "@type": "ListItem", "position": 2, "name": "Free tools", "item": BASE + toolPath() }].concat(t ? [{ "@type": "ListItem", "position": 3, "name": t.name, "item": BASE + toolPath(t.slug) }] : []) });

  function renderTool(t) {
    const canonical = BASE + toolPath(t.slug);
    const faq = t.faq.map(f => ({ question: f.q, answer: f.a }));
    const app = { "@context": "https://schema.org", "@type": "WebApplication", "name": t.h1, "url": canonical, "description": t.seo_description, "applicationCategory": "BusinessApplication", "operatingSystem": "Any", "browserRequirements": "Requires JavaScript", "isAccessibleForFree": true, "offers": { "@type": "Offer", "price": "0", "priceCurrency": "USD" }, "publisher": { "@type": "Organization", "name": "CRE Software Directory", "url": BASE } };
    const v = ctx.assetVersion;
    return `<!DOCTYPE html>
<html lang="en">
<head>
  ${headHTML({ title: `${t.seo_title} | CRE Software`, description: t.seo_description, canonical, jsonLd: [app, crumbs(t), faqLd(faq)] })}
  <link rel="stylesheet" href="/css/tools.css?v=${v}">
</head>
<body class="tool-page">
  ${navHTML('tools')}
  <section class="category-header">
    <div class="container">
      <div class="breadcrumbs"><a href="/">Home</a> / <a href="${toolPath()}">Free tools</a> / ${esc(t.name)}</div>
      <h1>${esc(t.h1)}</h1>
      <p>${inline(t.lead)}</p>
    </div>
  </section>
  <div class="container">
    <div id="tool-root" class="tool-root" data-tool="${t.slug}"><noscript><p class="tool-note">This tool needs JavaScript. The method and a worked example are below.</p></noscript></div>
    <div class="tool-prose">
      ${t.sections.map(s => `<section><h2>${esc(s.h2)}</h2>${s.blocks.map(block).join('')}${s.ll97_table ? ll97Table() : ''}</section>`).join('\n      ')}
      ${example(t)}
      ${faqHTMLBlock(faq)}
      ${t.sources || t.plan_sources ? `<section id="sources"><h2>Sources</h2>${t.sources ? `<ol>${t.sources.map(s => `<li><a href="${esc(s.url)}" rel="noopener" target="_blank">${esc(s.title)}</a>${s.detail ? `, ${esc(s.detail)}` : ''}</li>`).join('')}</ol>` : ''}${t.plan_sources ? planSources() : ''}</section>` : ''}
      <section><h2>Use it with</h2><div class="tool-cards">${t.related.map(s => card(bySlug[s])).join('')}</div></section>
      ${t.guides.filter(guideExists).length ? `<section><h2>Related guides</h2><ul class="link-list">${t.guides.filter(guideExists).map(g => `<li><a href="/guides/${g}.html">${esc(guideH1(`${g}.html`))}</a></li>`).join('')}</ul></section>` : ''}
      <p class="tool-note">Runs in your browser. Saved runs stay on this device, in <a href="/workspace/">your workspace</a>. Estimates only: not legal, tax, accounting or lending advice.</p>
    </div>
  </div>
  ${footerHTML()}
  <script src="/js/app.js"></script>
  <script>initNav();initBackToTop();initNavSearch();</script>
  <script src="/js/tools/format.js?v=${v}"></script>
${t.scripts.map(s => `  <script src="/js/tools/${s}.js?v=${v}"></script>`).join('\n')}${t.scripts.length ? '\n' : ''}  <script src="/js/tools/${t.slug}.js?v=${v}"></script>
  <script src="/js/tools/kit.js?v=${v}"></script>
</body>
</html>`;
  }
  function renderHub() {
    const h = DATA.hub, canonical = BASE + toolPath();
    const list = { "@context": "https://schema.org", "@type": "ItemList", "name": h.h1, "numberOfItems": DATA.tools.length, "itemListElement": DATA.tools.map((t, i) => ({ "@type": "ListItem", "position": i + 1, "url": BASE + toolPath(t.slug), "name": t.name })) };
    return `<!DOCTYPE html>
<html lang="en">
<head>
  ${headHTML({ title: `${h.seo_title} | CRE Software`, description: h.seo_description, canonical, jsonLd: [list, crumbs(null)] })}
  <link rel="stylesheet" href="/css/tools.css?v=${ctx.assetVersion}">
</head>
<body class="tool-page">
  ${navHTML('tools')}
  <section class="category-header"><div class="container"><div class="breadcrumbs"><a href="/">Home</a> / Free tools</div><h1>${esc(h.h1)}</h1><p>${esc(h.intro)}</p></div></section>
  <div class="container tool-hub">
    ${DATA.groups.map(g => `<section><h2>${esc(g.name)}</h2><p class="tool-note">${esc(g.text)}</p><div class="tool-cards">${DATA.tools.filter(t => t.group === g.id).map(card).join('')}</div></section>`).join('\n    ')}
    <section><h2>Reference pages</h2><div class="tool-cards">${ctx.referencePages().map(p => `<a class="product-card product-card-link tool-card" href="${p.path}"><h3>${esc(p.name)}</h3><div class="tagline">${esc(p.text)}</div></a>`).join('')}</div></section>
    <section><h2>Your workspace</h2><p>Save tools and runs as you go. <a href="/workspace/">Your workspace</a> keeps your shortlist, notes, prices and renewal dates in one place, on this device.</p></section>
  </div>
  ${footerHTML()}
  <script src="/js/app.js"></script>
  <script>initNav();initBackToTop();initNavSearch();</script>
</body>
</html>`;
  }
  return { DATA, toolPath, card, pages: () => [[toolPath(), renderHub()]].concat(DATA.tools.map(t => [toolPath(t.slug), renderTool(t)])) };
};
