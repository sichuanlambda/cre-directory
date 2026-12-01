/**
 * Guides written as data: data/guides/<slug>.json -> guides/<slug>.html.
 *
 * The HTML matches the hand-written guides, including the marker comments build.js fills in
 * (photo, related reading, footer), so everything after this step treats both kinds the same.
 * Text fields use a small inline markup, everything else is escaped:
 *   **bold**   [label](url)   [^3] or [^3,4] for a citation of source 3 (and 4)
 */
const fs = require('fs');
const path = require('path');

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const A = 'color:var(--g-accent);text-decoration:none;';
const HR = '<hr style="border:none;border-top:1px solid var(--g-border);margin:40px 0;">';
const H2 = (t, id) => `<h2${id ? ` id="${esc(id)}"` : ''} style="color:var(--g-heading);font-size:24px;">${inline(t)}</h2>`;

function inline(s) {
  return esc(s)
    .replace(/\[\^([\d,\s]+)\]/g, (m, ns) => ns.split(',').map(n => n.trim()).filter(Boolean).map(n => ` <sup><a href="#sources">[${n}]</a></sup>`).join(''))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => /^https?:/.test(url)
      ? `<a href="${url}" rel="noopener" target="_blank" style="${A}">${label}</a>`
      : `<a href="${url}" style="${A}font-weight:600;">${label}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}
const plain = s => String(s == null ? '' : s).replace(/\s*\[\^[\d,\s]+\]/g, '').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1');

function tableHTML(t) {
  // Tables with many columns may run wider than the text column.
  const wide = t.columns.length > 4 ? 'position:relative;left:50%;transform:translateX(-50%);width:min(1120px,calc(100vw - 40px));' : '';
  return `<div style="overflow-x:auto;${wide}margin-bottom:${t.note ? 8 : 32}px;">
      <table style="width:100%;border-collapse:collapse;font-size:14px;${t.columns.length > 4 ? `min-width:${t.columns.length * 150}px;` : ''}">
        <thead><tr style="border-bottom:2px solid var(--g-border);">${t.columns.map(c => `<th style="text-align:left;padding:12px 16px;color:var(--g-muted);">${inline(c)}</th>`).join('')}</tr></thead>
        <tbody>
${t.rows.map(r => `          <tr style="border-bottom:1px solid var(--g-row);">${r.map(c => `<td style="padding:12px 16px;vertical-align:top;">${inline(c)}</td>`).join('')}</tr>`).join('\n')}
        </tbody>
      </table>
    </div>${t.note ? `\n    <p style="font-size:13.5px;color:var(--g-muted);margin-bottom:32px;">${inline(t.note)}</p>` : ''}`;
}
function blockHTML(b) {
  if (b.p) return `<p>${inline(b.p)}</p>`;
  if (b.h3) return `<h3 style="color:var(--g-heading);font-size:18px;margin:28px 0 8px;">${inline(b.h3)}</h3>`;
  if (b.ul) return `<ul style="color:var(--g-soft);">\n${b.ul.map(x => `      <li>${inline(x)}</li>`).join('\n')}\n    </ul>`;
  if (b.ol) return `<ol style="color:var(--g-soft);">\n${b.ol.map(x => `      <li>${inline(x)}</li>`).join('\n')}\n    </ol>`;
  if (b.table) return tableHTML(b.table);
  if (b.note) return `<div style="background:var(--g-card);border-radius:12px;padding:20px 24px;margin:0 0 24px;border-left:3px solid var(--g-accent);"><p style="margin:0;">${inline(b.note)}</p></div>`;
  throw new Error(`unknown block ${JSON.stringify(b).slice(0, 120)}`);
}
const sectionHTML = s => `${H2(s.h2, s.id)}\n    ${s.blocks.map(blockHTML).join('\n    ')}`;

function pickHTML(p, i, title) {
  return `<div style="background:var(--g-card);border-radius:12px;padding:28px;margin-bottom:24px;">
      <div style="display:flex;justify-content:space-between;align-items:start;margin-bottom:16px;flex-wrap:wrap;gap:12px;">
        <div>
          <h3 style="margin:0;color:var(--g-heading);font-size:20px;">${i + 1}. ${esc(p.name || title)}</h3>
          <p style="margin:4px 0 0;color:var(--g-muted);font-size:14px;">Best for: ${inline(p.best_for)}</p>
        </div>
        <a href="/products/${p.slug}/" style="background:var(--g-accent-bg);color:#fff;padding:8px 16px;border-radius:8px;text-decoration:none;font-size:13px;font-weight:600;">Full Profile →</a>
      </div>
      ${p.paras.map(x => `<p>${inline(x)}</p>`).join('\n      ')}
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;margin-top:16px;">
        <div>
          <p style="color:var(--g-good);font-weight:600;font-size:13px;margin:0 0 8px;">What's good</p>
          <ul style="color:var(--g-soft);font-size:14px;margin:0;padding-left:18px;">${p.good.map(x => `<li>${inline(x)}</li>`).join('')}</ul>
        </div>
        <div>
          <p style="color:var(--g-bad);font-weight:600;font-size:13px;margin:0 0 8px;">What's not</p>
          <ul style="color:var(--g-soft);font-size:14px;margin:0;padding-left:18px;">${p.bad.map(x => `<li>${inline(x)}</li>`).join('')}</ul>
        </div>
      </div>
      <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--g-border);">
        <p style="color:var(--g-muted);font-size:13px;margin:0;"><strong>Pricing:</strong> ${inline(p.pricing)}</p>
      </div>
    </div>`;
}

function words(g) {
  const all = [];
  (function walk(v) { if (typeof v === 'string') all.push(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); })(
    [g.tldr, g.intro, g.before, g.table, g.picks, g.after, g.faq, g.method]);
  return all.join(' ').split(/\s+/).length;
}

// The nav of a hand-written guide, so a nav change there reaches these pages on the next build.
function guideNav(ROOT) {
  const html = fs.readFileSync(path.join(ROOT, 'guides', 'site-selection.html'), 'utf8');
  return html.slice(html.indexOf('<nav>'), html.indexOf('</nav>') + 6);
}

function renderGuide(g, ctx) {
  const { BASE, CATEGORIES, productBySlug, ANALYTICS } = ctx;
  const canonical = `${BASE}/guides/${g.slug}.html`;
  const cat = CATEGORIES[g.category];
  const title = `${g.seo_title || g.h1} | CRE Software`;
  const ld = [
    { "@context": "https://schema.org", "@type": "Article", "headline": g.h1, "description": g.seo_description, "author": { "@type": "Organization", "name": "CRE Software" }, "publisher": { "@type": "Organization", "name": "CRE Software" }, "datePublished": g.published, "dateModified": g.published },
    { "@context": "https://schema.org", "@type": "FAQPage", "mainEntity": g.faq.map(f => ({ "@type": "Question", "name": f.q, "acceptedAnswer": { "@type": "Answer", "text": plain(f.a) } })) },
    { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": BASE + '/' }, { "@type": "ListItem", "position": 2, "name": "Guides", "item": BASE + '/guides/' }, { "@type": "ListItem", "position": 3, "name": g.short, "item": canonical }] },
  ];
  if (g.picks && g.picks.length) ld.push({ "@context": "https://schema.org", "@type": "ItemList", "name": plain(g.picks_h2), "numberOfItems": g.picks.length, "itemListElement": g.picks.map((p, i) => ({ "@type": "ListItem", "position": i + 1, "url": `${BASE}/products/${p.slug}/`, "name": p.name || productBySlug[p.slug].title })) });
  const json = o => JSON.stringify(o, null, o['@type'] === 'Article' ? 2 : 0).replace(/</g, '\\u003c');
  const minutes = Math.max(3, Math.round(words(g) / 230));
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(g.seo_description)}">
  <meta name="robots" content="index,follow,max-snippet:-1,max-image-preview:large">
  <link rel="canonical" href="${canonical}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(g.seo_description)}">
  <meta property="og:type" content="article">
  <meta property="og:url" content="${canonical}">
  <meta property="og:site_name" content="CRE Software Directory">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(g.seo_description)}">
  <script>try{if(localStorage.getItem('cre-theme')==='dark')document.documentElement.setAttribute('data-theme','dark')}catch(e){}</script>
  <link rel="stylesheet" href="../css/style.css">
${ld.map(o => `  <script type="application/ld+json">${o['@type'] === 'Article' ? '\n' : ''}${json(o)}${o['@type'] === 'Article' ? '\n  ' : ''}</script>`).join('\n')}
  ${ANALYTICS}
  <link rel="icon" href="/img/favicon.svg?v=2" type="image/svg+xml">
  <link rel="icon" href="/img/favicon-32.png?v=2" type="image/png" sizes="32x32">
  <link rel="apple-touch-icon" href="/img/apple-touch-icon.png?v=2">
  <!-- HEAD-IMAGE:START --><!-- HEAD-IMAGE:END -->
</head>
<body class="guide">
${guideNav(ctx.ROOT)}
<div style="max-width:800px;margin:16px auto 0;padding:0 20px"><a href="/categories/${cat.slug}/" style="${A}font-size:14px">Browse all ${esc(cat.name)} tools in the directory →</a></div>

<div style="max-width:800px;margin:0 auto;padding:40px 20px;">

  <div class="guide-back" style="margin-bottom:32px;">
    <a href="/guides/" style="color:var(--g-faint);text-decoration:none;font-size:14px;">← All guides</a>
  </div>

  <article>
    <header style="margin-bottom:40px;">
      <p style="color:var(--g-accent);font-size:14px;font-weight:600;margin-bottom:8px;">${g.kind === 'explainer' ? 'EXPLAINER' : "BUYER'S GUIDE"}</p>
      <h1 style="font-size:36px;line-height:1.2;margin:0 0 16px;color:var(--g-heading);">${esc(g.h1)}</h1>
      <p style="color:var(--g-muted);font-size:15px;">Updated December 2026 &middot; ${minutes} min read</p>
    </header>
    <!-- GUIDE-PHOTO:START --><!-- GUIDE-PHOTO:END -->

    <div style="background:var(--g-card);border-radius:12px;padding:24px;margin-bottom:40px;border-left:3px solid var(--g-accent);">
      <p style="font-weight:600;color:var(--g-heading);margin:0 0 12px;">TL;DR</p>
      <p style="margin:0;color:var(--g-soft);">${inline(g.tldr)}</p>
    </div>

    ${g.intro.map(p => `<p>${inline(p)}</p>`).join('\n    ')}
    ${HR}
    ${(g.before || []).map(sectionHTML).join('\n    ')}
    ${g.table ? `${HR}\n    ${H2('Quick Comparison')}\n    ${tableHTML(g.table)}` : ''}
    ${(g.picks || []).length ? `${H2(g.picks_h2)}\n    ${g.picks_intro ? `<p>${inline(g.picks_intro)}</p>\n    ` : ''}${g.picks.map((p, i) => pickHTML(p, i, productBySlug[p.slug].title)).join('\n    ')}` : ''}
    ${(g.after || []).map(sectionHTML).join('\n    ')}
    ${(g.tools || []).length ? `${HR}\n    ${H2('Free Tools for This')}\n    <ul style="color:var(--g-soft);">\n${g.tools.map(t => `      <li><a href="${t.href}" style="${A}font-weight:600;">${esc(t.label)}</a>: ${inline(t.text)}</li>`).join('\n')}\n    </ul>` : ''}
    ${HR}
    ${H2('How We Researched This Guide')}
    <p>${inline(g.method)}</p>
    ${HR}
    ${H2('Sources', 'sources')}
    <ol style="color:var(--g-soft);font-size:14px;">
${g.sources.map(s => `      <li><a href="${esc(s.url)}" rel="noopener" target="_blank">${esc(s.title)}</a>${s.detail ? `, ${esc(s.detail)}` : ''}</li>`).join('\n')}
    </ol>
    ${HR}

    ${H2('Frequently Asked Questions')}
${g.faq.map(f => `
    <div style="margin-bottom:20px;">
      <h3 style="color:var(--g-soft);font-size:16px;margin-bottom:8px;">${inline(f.q)}</h3>
      <p style="color:var(--g-muted);">${inline(f.a)}</p>
    </div>`).join('\n')}

    ${HR}

    <div style="background:var(--g-card);border-radius:12px;padding:28px;text-align:center;margin-top:32px;">
      <h2 style="color:var(--g-heading);font-size:22px;margin:0 0 12px;">Browse All ${esc(cat.name)} Software</h2>
      <p style="color:var(--g-muted);margin:0 0 20px;">See every tool in this category, with features, pricing and comparisons.</p>
      <a href="/categories/${cat.slug}/" style="background:var(--g-accent-bg);color:#fff;padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block;">View All ${esc(cat.name)} Tools →</a>
    </div>

  </article>

</div>

<!-- GUIDE-RELATED:START --><!-- GUIDE-RELATED:END -->
<!-- Shared site footer: generated by scripts/build.js between the markers below; do not edit by hand -->
<!-- SITE-FOOTER:START --><!-- SITE-FOOTER:END -->
<script src="/js/app.js"></script>
<script>initNav();initNavSearch();initBackToTop();initThemeToggle();</script>
</body>
</html>
`;
}

function loadGuides(ROOT) {
  const dir = path.join(ROOT, 'data/guides');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => ({ ...JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), slug: f.replace('.json', '') }));
}
module.exports = { loadGuides, renderGuide, inline, plain, words };
