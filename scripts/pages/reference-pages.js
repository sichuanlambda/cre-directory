/**
 * Reference pages built from the directory's own data:
 *   /prices/  /free-software/  /api-directory/  /whats-new/ (+ feed.xml)  /guides/  /workspace/
 *   /who-owns-cre-software/ (data/ownership.json)  /cre-deadlines/ (data/deadlines.json)
 * and data/tool-index.json, the small file the finder, stack checker and workspace load.
 */
const fs = require('fs');
const path = require('path');

module.exports = function referencePages(ctx) {
  const { ROOT, BASE, YEAR, PRODUCTS, CATEGORIES, LASTMOD, STACKS, esc, headHTML, navHTML, footerHTML, faqHTMLBlock, faqLd, productPath, categoryPath, primaryCatOf, badSlug, fmtDate, guideFiles, guideName, guideH1, TOPIC_GUIDES, guideJson, stackPath, inline } = ctx;
  const readJson = f => { const p = path.join(ROOT, f); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };
  const OWN = readJson('data/ownership.json'), DUE = readJson('data/deadlines.json');
  const bySlug = new Map(PRODUCTS.map(p => [p.slug, p]));
  const live = PRODUCTS.filter(p => !badSlug(p.slug) && !['unverifiable', 'defunct'].includes(p.status) && !p.not_software);
  const pr = p => p.pricing && typeof p.pricing === 'object' ? p.pricing : {};
  const ta = p => p.target_audience && typeof p.target_audience === 'object' && !Array.isArray(p.target_audience) ? p.target_audience : {};
  const arr = v => Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
  const integ = p => (p.integrations || []).map(i => typeof i === 'string' ? i : i && i.name).filter(Boolean);
  const priced = p => /[$€£]\s?\d/.test(pr(p).starting_price || '') && !/not sold/i.test(pr(p).starting_price);
  const isFree = p => !!pr(p).free_tier || /^free\b/i.test(pr(p).starting_price || '') || pr(p).model === 'Free';
  const shortDesc = p => { const s = String(p.short_description || p.headline || '').trim(); return s.length > 170 ? s.slice(0, 167).replace(/\s+\S*$/, '') + '...' : s; };
  const link = p => `<a href="${productPath(p.slug)}">${esc(p.title)}</a>`;
  const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
  const median = a => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
  const usd = n => '$' + (n % 1 ? n.toFixed(2) : n.toLocaleString('en-US'));

  // ---------- compact index ----------
  const index = () => ({
    categories: Object.values(CATEGORIES).map(c => ({ slug: c.slug, name: c.name })).sort((a, b) => a.name.localeCompare(b.name)),
    tools: live.map(p => { const c = primaryCatOf(p), cats = Object.values(CATEGORIES).filter(k => (k.products || []).includes(p.slug)).map(k => k.slug);
      const feats = (p.feature_groups || []).flatMap(g => (g.features || []).map(f => f.name)).join(' ');
      return { slug: p.slug, title: p.title, desc: shortDesc(p), cat: c ? c.slug : '', catName: c ? c.name : '', cats, price: priced(p) ? pr(p).starting_price : '', free: isFree(p), trial: !!pr(p).free_trial, roles: arr(ta(p).roles).slice(0, 8), sizes: arr(ta(p).company_sizes), props: arr(ta(p).property_types || p.property_types), ints: integ(p), aka: arr(p.aliases), api: !!p.api, feats: feats.slice(0, 900), depth: Math.min(6, Math.round(feats.length / 150)) }; }),
  });

  // ---------- shell ----------
  const PAGES = [
    { path: '/prices/', name: 'CRE software price index', text: 'Every published price in the directory, and how many vendors publish one.' },
    { path: '/free-software/', name: 'Free CRE software', text: 'Tools with a free plan or a free trial, by category.' },
    OWN && { path: '/who-owns-cre-software/', name: 'Who owns your CRE software', text: 'Parent companies, acquisitions and renames, with sources.' },
    { path: '/api-directory/', name: 'CRE software APIs and MCP servers', text: 'Which products document an API, a data feed or an MCP server.' },
    DUE && { path: '/cre-deadlines/', name: 'CRE deadline calendar', text: 'Tax, energy, safety and filing dates through 2027, with a calendar file.' },
    { path: '/whats-new/', name: 'What is new', text: 'New listings, ownership changes and guides.' },
    { path: '/guides/', name: 'All guides', text: "Buyer's guides and explainers on one page." },
  ].filter(Boolean);
  const crumb = (name, p) => ({ "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": BASE + '/' }, { "@type": "ListItem", "position": 2, "name": name, "item": BASE + p }] });
  function shell({ p, name, h1, title, description, lead, body, faq, ld = [], scripts = '', robots }) {
    const f = (faq || []).map(x => ({ question: x.q, answer: x.a }));
    let head = headHTML({ title, description, canonical: BASE + p, jsonLd: [crumb(name, p), ...ld, ...(f.length ? [faqLd(f)] : [])] });
    if (robots) head = head.replace(/<meta name="robots"[^>]*>/, `<meta name="robots" content="${robots}">`);
    return `<!DOCTYPE html>
<html lang="en">
<head>
  ${head}
  <link rel="stylesheet" href="/css/tools.css?v=${ctx.assetVersion}">
</head>
<body class="tool-page">
  ${navHTML(p === '/workspace/' ? '' : 'tools')}
  <section class="category-header"><div class="container"><div class="breadcrumbs"><a href="/">Home</a> / ${esc(name)}</div><h1>${esc(h1)}</h1><p>${inline(lead)}</p></div></section>
  <div class="container ref-page">
${body}
    ${faqHTMLBlock(f)}
  </div>
  ${footerHTML()}
  <script src="/js/app.js"></script>
  <script>initNav();initBackToTop();initNavSearch();</script>
${scripts}</body>
</html>`;
  }
  const dataset = (name, description, p, n) => ({ "@context": "https://schema.org", "@type": "Dataset", "name": name, "description": description, "url": BASE + p, "isAccessibleForFree": true, "creator": { "@type": "Organization", "name": "CRE Software Directory", "url": BASE }, "size": `${n} records` });
  const facts = a => `<div class="ref-facts">${a.map(([l, v, s]) => `<div class="tool-stat"><span class="label">${esc(l)}</span><span class="amount">${esc(v)}</span>${s ? `<span class="sub">${esc(s)}</span>` : ''}</div>`).join('')}</div>`;
  const bars = rows => `<div class="ref-bars">${rows.map(r => `<div class="ref-bar"><span class="name">${r.label}</span><span class="track"><span class="fill" style="width:${r.pct}%"></span></span><span class="val">${esc(r.val)}</span></div>`).join('')}</div>`;
  const byCat = list => { const m = new Map(); for (const p of list) { const c = primaryCatOf(p); if (!c) continue; if (!m.has(c.slug)) m.set(c.slug, { c, items: [] }); m.get(c.slug).items.push(p); } return [...m.values()].sort((a, b) => b.items.length - a.items.length || a.c.name.localeCompare(b.c.name)); };
  const alpha = (a, b) => a.title.localeCompare(b.title);
  const jump = groups => `<p class="tool-note">Jump to: ${groups.map(g => `<a href="#${g.c.slug}">${esc(g.c.name)}</a> (${g.items.length})`).join(' · ')}</p>`;

  // ---------- /prices/ ----------
  function prices() {
    const list = live.filter(priced), quote = live.filter(p => !priced(p) && !isFree(p));
    const kind = s => /\/\s*(user|seat|agent|broker|licen)/i.test(s) ? 'Per user' : /\/\s*(unit|door|property|lot|site|location)/i.test(s) ? 'Per unit or property' : /\/\s*(mo|month)/i.test(s) ? 'Flat monthly' : /\/\s*(yr|year)/i.test(s) ? 'Yearly' : 'Other';
    const amount = s => { const m = /\$\s?([\d,]+(?:\.\d+)?)/.exec(s); return m ? parseFloat(m[1].replace(/,/g, '')) : null; };
    const flat = list.filter(p => kind(pr(p).starting_price) === 'Flat monthly' && /\$/.test(pr(p).starting_price) && !/CAD|AUD/.test(pr(p).starting_price)).map(p => amount(pr(p).starting_price)).filter(n => n > 0);
    const user = list.filter(p => kind(pr(p).starting_price) === 'Per user' && /\/\s*(mo|month)/i.test(pr(p).starting_price) && /\$/.test(pr(p).starting_price)).map(p => amount(pr(p).starting_price)).filter(n => n > 0);
    const cats = Object.values(CATEGORIES).map(c => { const all = live.filter(p => { const k = primaryCatOf(p); return k && k.slug === c.slug; }); return { c, all: all.length, pub: all.filter(p => priced(p) || isFree(p)).length }; }).filter(x => x.all >= 8).sort((a, b) => pct(b.pub, b.all) - pct(a.pub, a.all));
    const groups = byCat(list);
    const total = list.length + live.filter(p => !priced(p) && isFree(p)).length;
    const body = `    <section>${facts([['Tools in this index', String(live.length)], ['Publish a price or free plan', `${pct(total, live.length)}%`, `${total} tools`], ['Quote only', `${pct(quote.length, live.length)}%`, `${quote.length} tools`], ['Middle flat monthly price', usd(median(flat)), `starting price, ${flat.length} tools`], ['Middle price per user', usd(median(user)), `per month, ${user.length} tools`]])}
      <p>These are starting prices from listings in the directory. A starting price is the floor: minimums, modules and fees come on top. For prices vendors do not publish, see <a href="/guides/cre-software-public-contract-prices.html">what public agencies pay</a>.</p></section>
    <section><h2>Which categories publish prices</h2><p>Share of tools in each main category with a published price or free plan.</p>${bars(cats.map(x => ({ label: `<a href="${categoryPath(x.c.slug)}">${esc(x.c.name)}</a>`, pct: pct(x.pub, x.all), val: `${pct(x.pub, x.all)}% of ${x.all}` })))}</section>
    <section><h2>Every published starting price</h2>${jump(groups)}
${groups.map(g => `      <h3 id="${g.c.slug}">${esc(g.c.name)}</h3><div class="spec-table-wrap"><table class="spec-table"><thead><tr><th scope="col">Tool</th><th scope="col">Starting price</th><th scope="col">Charged</th><th scope="col">Free plan</th><th scope="col">Free trial</th></tr></thead><tbody>${g.items.sort(alpha).map(p => `<tr><th scope="row">${link(p)}</th><td>${esc(pr(p).starting_price)}</td><td>${kind(pr(p).starting_price)}</td><td>${isFree(p) ? 'Yes' : ''}</td><td>${pr(p).free_trial ? 'Yes' : ''}</td></tr>`).join('')}</tbody></table></div>`).join('\n')}
    </section>
    <section><h2>How this index is made</h2><p>Prices are copied from vendors' own pages when a listing is researched or rechecked, between February and December 2026. Vendors change prices without notice, so confirm on the vendor's site. Tools marked quote only either publish nothing or publish a price we have not recorded. The medians use US dollar starting prices only and mix tools of very different size, so use them as a rough guide.</p></section>`;
    return shell({ p: '/prices/', name: 'Price index', h1: 'CRE Software Price Index', title: `CRE Software Price Index: Published Prices (${YEAR}) | CRE Software`, description: `Published starting prices for ${list.length} commercial real estate software tools, by category, and the share of vendors that publish a price.`, lead: `${list.length} published starting prices across commercial real estate software, and how many vendors still make you ask.`, body, ld: [dataset('CRE software price index', 'Published starting prices for commercial real estate software', '/prices/', list.length)],
      faq: [{ q: 'How much does commercial real estate software cost?', a: `Among ${flat.length} tools in this index with a flat monthly starting price in US dollars, the middle one starts at ${usd(median(flat))} a month. Among ${user.length} priced per user, the middle one is ${usd(median(user))} per user per month. Enterprise platforms such as Yardi Voyager, MRI and RealPage quote on request.` }, { q: 'How many CRE software vendors publish prices?', a: `${pct(total, live.length)} percent of the ${live.length} tools in this index have a published price or a free plan on their listing.` }, { q: 'Why do vendors hide prices?', a: 'Quotes let a vendor price by portfolio size, modules and what you pay today. Ask for a three year price with every fee on its own line, and compare it with public contract records where they exist.' }] });
  }

  // ---------- /free-software/ ----------
  function free() {
    const f = live.filter(isFree), t = live.filter(p => !isFree(p) && pr(p).free_trial), groups = byCat(f), tg = byCat(t);
    const body = `    <section>${facts([['Free plan or free to use', String(f.length)], ['Free trial, no free plan', String(t.length)]])}<p>A free plan is not always free to run. Many earn from payments, screening, data credits or upgrades. Each listing says what is included.</p>${jump(groups)}</section>
    <section><h2>Tools with a free plan</h2>
${groups.map(g => `      <h3 id="${g.c.slug}">${esc(g.c.name)}</h3><div class="spec-table-wrap"><table class="spec-table"><thead><tr><th scope="col">Tool</th><th scope="col">What it does</th><th scope="col">Price on the listing</th></tr></thead><tbody>${g.items.sort(alpha).map(p => `<tr><th scope="row">${link(p)}</th><td>${esc(shortDesc(p))}</td><td>${esc(pr(p).starting_price || 'Free plan')}</td></tr>`).join('')}</tbody></table></div>`).join('\n')}
    </section>
    <section><h2>Free trials</h2><p>No free plan, but you can try before paying. Prices are what follows the trial.</p>${tg.map(g => `<h3>${esc(g.c.name)}</h3><ul class="link-list">${g.items.sort(alpha).map(p => `<li>${link(p)}${pr(p).trial_note ? ` (${esc(pr(p).trial_note)})` : ''}${priced(p) ? `, then ${esc(pr(p).starting_price.replace(/^From /, 'from '))}` : ''}</li>`).join('')}</ul>`).join('')}</section>
    <section><h2>Free calculators</h2><p>For one-off math you may not need software at all. See the <a href="/free-tools/">free CRE tools and calculators</a>, including loan sizing, CAM, rent roll analysis and net effective rent.</p></section>`;
    return shell({ p: '/free-software/', name: 'Free software', h1: 'Free Commercial Real Estate Software', title: `Free Commercial Real Estate Software (${YEAR}) | CRE Software`, description: `${f.length} commercial real estate software tools with a free plan and ${t.length} with a free trial, grouped by category, with what each one does.`, lead: `${f.length} tools with a free plan and ${t.length} more with a free trial, grouped by the job they do.`, body, ld: [{ "@context": "https://schema.org", "@type": "ItemList", "name": "Free commercial real estate software", "numberOfItems": f.length, "itemListElement": f.slice().sort(alpha).map((p, i) => ({ "@type": "ListItem", "position": i + 1, "url": BASE + productPath(p.slug), "name": p.title })) }],
      faq: [{ q: 'Is there free commercial real estate software?', a: `Yes. ${f.length} tools in this directory list a free plan or are free to use. Most are for small landlords, listing sites, data lookups and entry tiers of paid tools.` }, { q: 'What is the catch with free property management software?', a: 'The vendor usually earns from payment processing, tenant screening, insurance or upgrades. Check who pays each fee and whether you can export your ledger before you move in.' }] });
  }

  // ---------- /api-directory/ ----------
  function apis() {
    const a = live.filter(p => p.api).sort(alpha), list = v => Array.isArray(v) ? v : v ? [v] : [];
    const mcp = a.filter(p => p.api.mcp_docs_url);
    const row = p => `<tr><th scope="row">${link(p)}</th><td>${esc(list(p.api.access).join(', '))}</td><td>${esc(p.api.how || '')}</td><td>${p.api.docs_url ? `<a href="${esc(p.api.docs_url)}" rel="noopener nofollow" target="_blank">Docs</a>` : ''}${p.api.mcp_docs_url ? ` · <a href="${esc(p.api.mcp_docs_url)}" rel="noopener nofollow" target="_blank">MCP</a>` : ''}</td></tr>`;
    const head = '<thead><tr><th scope="col">Product</th><th scope="col">Access</th><th scope="col">How to get it</th><th scope="col">Documentation</th></tr></thead>';
    const named = (p, g) => list(p.api.access).some(x => g.test(x));
    const body = `    <section>${facts([['Products with documented access', String(a.length)], ['With an MCP server', String(mcp.length)], ['With an API', String(a.filter(p => named(p, /api/i)).length)], ['With warehouse or bulk delivery', String(a.filter(p => named(p, /snowflake|databricks|bulk|warehouse|feed|s3|bigquery/i)).length)]])}<p>This lists products whose developer access we confirmed in their own documentation. Others may have an API that is not documented in public. For how to choose, see the <a href="/guides/agent-ready-cre-data.html">agent-ready CRE data guide</a>.</p></section>
    <section><h2>MCP servers</h2><p>MCP (Model Context Protocol) lets an AI assistant query a product directly.</p><div class="spec-table-wrap"><table class="spec-table">${head}<tbody>${mcp.map(row).join('')}</tbody></table></div></section>
    <section><h2>All documented APIs and data feeds</h2><div class="spec-table-wrap"><table class="spec-table">${head}<tbody>${a.map(row).join('')}</tbody></table></div></section>
    <section><h2>Before you build on one</h2><ul class="link-list"><li>Is API access included in your plan, and what are the rate limits?</li><li>May you store the data, and may you pass it to an AI model? Read <a href="/guides/cre-software-contract-terms.html">how contract terms compare</a>.</li><li>Can it write back, or only read?</li><li>What happens to your stored data when the contract ends?</li></ul></section>`;
    return shell({ p: '/api-directory/', name: 'API directory', h1: 'CRE Software APIs and MCP Servers', title: 'CRE Software APIs and MCP Servers | CRE Software', description: `${a.length} commercial real estate products with documented APIs, data feeds or MCP servers, with how to get access and links to the docs.`, lead: `${a.length} commercial real estate products with documented developer access, including ${mcp.length} with an MCP server for AI assistants.`, body, ld: [dataset('CRE software API directory', 'Commercial real estate products with documented APIs, data feeds and MCP servers', '/api-directory/', a.length)],
      faq: [{ q: 'Which CRE platforms have an MCP server?', a: `${mcp.length} products in this directory document one: ${mcp.map(p => p.title).join(', ')}.` }, { q: 'Does CoStar have a public API?', a: 'We have not found public developer documentation for a CoStar API. Check your contract and ask your account manager.' }] });
  }

  // ---------- /who-owns-cre-software/ ----------
  const dealDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d) ? fmtDate(d) : /^\d{4}-\d{2}$/.test(d) ? new Date(d + '-01T00:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : String(d);
  function owners() {
    if (!OWN) return null;
    const deals = OWN.deals.slice().sort((a, b) => b.date.localeCompare(a.date)), ok = s => bySlug.has(s) && !badSlug(s);
    const own = OWN.owners.map(o => ({ ...o, products: o.products.filter(ok) })).filter(o => o.products.length).sort((a, b) => b.products.length - a.products.length || a.owner.localeCompare(b.owner));
    const nProd = new Set(own.flatMap(o => o.products)).size, recent = deals.filter(d => d.date >= '2025-01');
    const name = (s, t) => ok(s) ? `<a href="${productPath(s)}">${esc(t || bySlug.get(s).title)}</a>` : esc(t || s);
    const years = [...new Set(deals.map(d => d.date.slice(0, 4)))];
    const body = `    <section>${facts([['Products with a confirmed owner', String(nProd)], ['Owners', String(own.length)], ['Deals with a source', String(deals.length)], ['Since January 2025', String(recent.length)]])}<p>Ownership decides roadmaps, prices and support. Two products with the same parent are often merged, or sold together. To check your own tools, use the <a href="/free-tools/software-stack-checker/">stack checker</a>. For rebrands, shutdowns, funding and launches too, read the <a href="/guides/cre-software-2026-year-in-review.html">2026 year in review</a>.</p></section>
    <section><h2>Owners and their products</h2><div class="spec-table-wrap"><table class="spec-table"><thead><tr><th scope="col">Owner</th><th scope="col">Products in this directory</th><th scope="col">About the owner</th></tr></thead><tbody>${own.map(o => `<tr><th scope="row">${esc(o.owner)}</th><td>${o.products.map(s => name(s)).join(', ')}</td><td>${esc(o.owner_note || '')}${o.owner_source ? ` <a href="${esc(o.owner_source)}" rel="noopener nofollow" target="_blank">Source</a>` : ''}</td></tr>`).join('')}</tbody></table></div></section>
    <section><h2>Acquisitions by year</h2><p class="tool-note">Jump to: ${years.map(y => `<a href="#y${y}">${y}</a>`).join(' · ')}</p>
${years.map(y => `      <h3 id="y${y}">${y}</h3><div class="spec-table-wrap"><table class="spec-table"><thead><tr><th scope="col">Date</th><th scope="col">Product</th><th scope="col">Bought by</th><th scope="col">What changed for customers</th><th scope="col">Source</th></tr></thead><tbody>${deals.filter(d => d.date.startsWith(y)).map(d => `<tr><td>${esc(dealDate(d.date))}</td><th scope="row">${name(d.slug, d.target)}</th><td>${esc(d.acquirer)}${d.status && d.status !== 'completed' ? ` (${esc(d.status)})` : ''}${d.price ? `, ${esc(d.price)}` : ''}</td><td>${esc(d.what_changed || '')}</td><td><a href="${esc(d.source)}" rel="noopener nofollow" target="_blank">${esc(d.source_title || 'Source')}</a></td></tr>`).join('')}</tbody></table></div>`).join('\n')}
    </section>
    ${(OWN.renames || []).length ? `<section><h2>Renamed products</h2><div class="spec-table-wrap"><table class="spec-table"><thead><tr><th scope="col">Was</th><th scope="col">Now</th><th scope="col">When</th><th scope="col">Source</th></tr></thead><tbody>${OWN.renames.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).map(r => `<tr><td>${esc(r.from)}</td><th scope="row">${name(r.slug, r.to)}</th><td>${esc(r.date ? dealDate(r.date) : '')}</td><td><a href="${esc(r.source)}" rel="noopener nofollow" target="_blank">Source</a></td></tr>`).join('')}</tbody></table></div></section>` : ''}
    <section><h2>If your vendor is acquired</h2><ul class="link-list"><li>Read your assignment and termination clauses the same week.</li><li>Ask in writing about the product's end date, price and support for your full term.</li><li>Export your data now, while the old team is still there.</li><li>Put the renewal in the <a href="/free-tools/contract-renewal-calculator/">renewal calculator</a>.</li></ul></section>
    <section><h2>How this is researched</h2><p>Each deal comes from a press release, securities filing or the company's own page, checked by ${fmtDate(OWN.checked)}. Deals we could not confirm are left out. Some products have changed hands since a source was written. Not listed means not confirmed, not independent.</p></section>`;
    return shell({ p: '/who-owns-cre-software/', name: 'Who owns CRE software', h1: 'Who Owns Your CRE Software', title: 'Who Owns Your CRE Software: Parents and Acquisitions | CRE Software', description: `Parent companies for ${nProd} commercial real estate software products, ${deals.length} acquisitions with sources, and what changed for customers.`, lead: `The companies behind ${nProd} commercial real estate products, ${deals.length} acquisitions with sources, and what each one changed for customers.`, body, ld: [dataset('CRE software ownership and acquisitions', 'Owners and acquisition history of commercial real estate software products', '/who-owns-cre-software/', deals.length + nProd)],
      faq: [{ q: 'Which companies own the most CRE software?', a: `Among products in this directory: ${own.slice(0, 5).map(o => `${o.owner} (${o.products.length})`).join(', ')}.` }, { q: 'What happens to my contract if my software vendor is acquired?', a: 'It usually moves to the new owner under its assignment clause. Price, term and support promises in the signed order form still apply until renewal. Read the clause and ask the new owner to confirm the product plan in writing.' }, { q: 'What were the most recent CRE software acquisitions?', a: `The latest confirmed here: ${deals.slice(0, 4).map(d => `${d.target}, bought by ${d.acquirer} (${dealDate(d.date)})`).join('; ')}.` }] });
  }

  // ---------- /cre-deadlines/ ----------
  const GROUPS = { tax: 'Federal tax and reporting', energy: 'Energy and emissions', 'property-tax': 'Property tax', reporting: 'Climate and other reporting', 'opportunity-zones': 'Opportunity Zones', lending: 'Lending', safety: 'Building safety', insurance: 'Insurance', leasing: 'Leasing and screening' };
  function deadlines() {
    if (!DUE) return null;
    const list = DUE.deadlines.slice().sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
    const places = [...new Set(list.map(d => d.place))].sort((a, b) => (a === 'US' ? -1 : b === 'US' ? 1 : a.localeCompare(b))), groups = [...new Set(list.map(d => d.group))];
    const months = [...new Set(list.map(d => d.date.slice(0, 7)))], mName = m => new Date(m + '-01T00:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const item = d => `<article class="deadline" id="${esc(d.id)}" data-date="${d.date}" data-place="${esc(d.place)}" data-group="${esc(d.group)}"><time datetime="${d.date}">${new Date(d.date + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })}</time><div><h3>${esc(d.title)}</h3><p>${esc(d.what)}</p><p class="meta">${esc(d.place)} · ${esc(GROUPS[d.group] || d.group)} · ${esc(d.who)}${d.penalty ? ` · Penalty: ${esc(d.penalty)}` : ''}${d.weekend_rule ? ` · ${esc(d.weekend_rule)}` : ''}</p></div><p class="meta"><a href="${esc(d.source)}" rel="noopener nofollow" target="_blank">Official source</a></p></article>`;
    const opt = (v, l) => `<option value="${esc(v)}">${esc(l)}</option>`;
    const body = `    <section><div class="ref-filter"><div class="tool-field"><label for="d-place">Place</label><select id="d-place">${opt('', 'Everywhere')}${places.map(p => opt(p, p === 'US' ? 'Federal (US)' : p)).join('')}</select></div><div class="tool-field"><label for="d-group">Kind</label><select id="d-group">${opt('', 'All kinds')}${groups.map(g => opt(g, GROUPS[g] || g)).join('')}</select></div><div class="tool-field check"><label for="d-fed">Keep federal dates</label><input type="checkbox" id="d-fed" checked></div><button type="button" class="cta-btn cta-btn-sm" id="d-ics">Add these to my calendar (.ics)</button><span class="tool-msg" id="d-msg" role="status"></span></div>
      <p class="tool-note" id="d-count">${list.length} dates from ${esc(fmtDate(list[0].date))} to ${esc(fmtDate(list[list.length - 1].date))}. Each links to the official page.</p></section>
${months.map(m => `    <section class="month"><h2 id="m${m}">${mName(m)}</h2>${list.filter(d => d.date.startsWith(m)).map(item).join('\n      ')}</section>`).join('\n')}
    ${(DUE.rules || []).length ? `<section><h2>Deadlines without a fixed date</h2><p>These depend on when a notice arrives or on the county.</p><div class="spec-table-wrap"><table class="spec-table"><thead><tr><th scope="col">Deadline</th><th scope="col">Place</th><th scope="col">Rule</th><th scope="col">Source</th></tr></thead><tbody>${DUE.rules.map(r => `<tr><th scope="row">${esc(r.title)}</th><td>${esc(r.place)}</td><td>${esc(r.rule)}</td><td><a href="${esc(r.source)}" rel="noopener nofollow" target="_blank">Official source</a></td></tr>`).join('')}</tbody></table></div></section>` : ''}
    <section><h2>Software that tracks these</h2><ul class="link-list"><li><a href="/guides/building-performance-standards-software.html">Building performance and emissions software</a></li><li><a href="/guides/property-tax-appeal-software.html">Property tax appeal software</a></li><li><a href="/guides/year-end-1099-software-property-managers.html">Year-end close and 1099 software</a></li><li><a href="/free-tools/ll97-penalty-calculator/">Local Law 97 penalty calculator</a></li></ul></section>
    <section><h2>How this is researched</h2><p>Every date comes from an official page or rule, checked ${fmtDate(DUE.checked)}. Where an agency has not posted its 2027 date but the rule fixes it, the date is computed from the rule. Agencies postpone and amend deadlines, so confirm before you rely on one. This is not legal or tax advice.</p></section>`;
    return shell({ p: '/cre-deadlines/', name: 'Deadline calendar', h1: 'CRE Deadline Calendar', title: 'CRE Deadline Calendar: Tax, Energy and Safety Dates | CRE Software', description: `${list.length} deadlines for commercial and multifamily owners through 2027: tax forms, building emissions, property tax, safety filings. Filter and add to your calendar.`, lead: `${list.length} deadlines for commercial and multifamily owners and managers through 2027. Filter by place, then add them to your calendar.`, body, ld: [dataset('CRE deadline calendar', 'Tax, energy, property tax and safety deadlines for US commercial real estate', '/cre-deadlines/', list.length)], scripts: `  <script src="/js/tools/format.js?v=${ctx.assetVersion}"></script>\n  <script src="/js/tools/kit.js?v=${ctx.assetVersion}"></script>\n  <script src="/js/tools/deadlines-page.js?v=${ctx.assetVersion}"></script>\n`,
      faq: [{ q: 'When is the Local Law 97 report due?', a: 'May 1 each year, covering the previous calendar year. A report more than 60 days late can be charged $0.50 per square foot for each month.' }, { q: 'When are 1099-NEC forms due for 2026 payments?', a: (() => { const d = list.find(x => /1099-NEC/i.test(x.title)); return d ? `${fmtDate(d.date)}, to the recipient and the IRS. Confirm on irs.gov.` : 'See the calendar above and confirm on irs.gov.'; })() }, { q: 'Can I add these dates to Outlook or Google Calendar?', a: 'Yes. Filter the list, press the calendar button and open the .ics file. It is a one-time copy, so check back for changes.' }] });
  }

  // ---------- /whats-new/ ----------
  const first = p => (LASTMOD[p] || {}).first || '';
  function news() {
    const added = live.filter(p => first(productPath(p.slug)) >= '2026-10-01').sort((a, b) => first(productPath(b.slug)).localeCompare(first(productPath(a.slug))) || alpha(a, b));
    const months = [...new Set(added.map(p => first(productPath(p.slug)).slice(0, 7)))], mName = m => new Date(m + '-01T00:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const deals = OWN ? OWN.deals.filter(d => d.date >= '2026-01').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20) : [];
    const gone = PRODUCTS.filter(p => p.status === 'defunct').sort(alpha);
    const guides = guideJson.slice().sort((a, b) => b.published.localeCompare(a.published) || a.short.localeCompare(b.short));
    const items = added.map(p => ({ title: `New listing: ${p.title}`, path: productPath(p.slug), date: first(productPath(p.slug)), text: shortDesc(p) })).concat(guides.map(g => ({ title: `New guide: ${g.h1}`, path: `/guides/${g.slug}.html`, date: g.published, text: g.seo_description }))).sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
    const rfc = d => new Date(d + 'T09:00:00Z').toUTCString();
    const feed = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>CRE Software Directory: what is new</title><link>${BASE}/whats-new/</link><description>New listings and guides in the CRE Software Directory</description><language>en-us</language><atom:link href="${BASE}/whats-new/feed.xml" rel="self" type="application/rss+xml"/>\n${items.slice(0, 60).map(i => `<item><title>${esc(i.title)}</title><link>${BASE}${i.path}</link><guid isPermaLink="true">${BASE}${i.path}</guid><pubDate>${rfc(i.date)}</pubDate><description>${esc(i.text)}</description></item>`).join('\n')}\n</channel></rss>\n`;
    fs.mkdirSync(path.join(ROOT, 'whats-new'), { recursive: true }); fs.writeFileSync(path.join(ROOT, 'whats-new/feed.xml'), feed);
    const body = `    <section><p>Follow along with the <a href="/whats-new/feed.xml">RSS feed</a>. Vendors can <a href="/submit.html">submit a tool</a>; each one is researched before it is listed.</p></section>
    <section><h2>New guides and explainers</h2><ul class="link-list">${guides.map(g => `<li><a href="/guides/${g.slug}.html">${esc(g.h1)}</a></li>`).join('')}</ul></section>
    <section><h2>New listings</h2>${months.map(m => `<h3>${mName(m)}</h3><div class="spec-table-wrap"><table class="spec-table"><thead><tr><th scope="col">Tool</th><th scope="col">What it does</th><th scope="col">Category</th></tr></thead><tbody>${added.filter(p => first(productPath(p.slug)).startsWith(m)).map(p => { const c = primaryCatOf(p); return `<tr><th scope="row">${link(p)}</th><td>${esc(shortDesc(p))}</td><td>${c ? `<a href="${categoryPath(c.slug)}">${esc(c.name)}</a>` : ''}</td></tr>`; }).join('')}</tbody></table></div>`).join('')}</section>
    ${deals.length ? `<section><h2>Ownership changes in 2026</h2><ul>${deals.map(d => `<li>${esc(dealDate(d.date))}: <a href="${bySlug.has(d.slug) ? productPath(d.slug) : '/who-owns-cre-software/'}">${esc(d.target)}</a>, ${d.status === 'announced' ? 'deal announced with' : 'bought by'} ${esc(d.acquirer)}. <a href="${esc(d.source)}" rel="noopener nofollow" target="_blank">Source</a></li>`).join('')}</ul><p><a href="/who-owns-cre-software/">All ownership changes</a></p></section>` : ''}
    ${gone.length ? `<section><h2>Closed products</h2><ul class="link-list">${gone.map(p => `<li>${link(p)}</li>`).join('')}</ul></section>` : ''}`;
    return shell({ p: '/whats-new/', name: 'What is new', h1: 'What Is New in CRE Software', title: 'New CRE Software: Listings, Deals and Guides | CRE Software', description: 'New commercial real estate software listings, ownership changes, closed products and guides in the CRE Software Directory. Follow by RSS.', lead: 'New listings, ownership changes and guides, newest first.', body });
  }

  // ---------- /guides/ ----------
  function guidesHub() {
    const all = guideFiles().map(f => { const s = f.replace('.html', ''), j = guideJson.find(g => g.slug === s); const cat = CATEGORIES[s] ? s : TOPIC_GUIDES[s] ? TOPIC_GUIDES[s].category : null; return { s, f, name: guideName(f), h1: guideH1(f), kind: j ? j.kind : 'buyers', cat, main: !!CATEGORIES[s], text: j ? j.seo_description : '' }; });
    const item = g => `<li><a href="/guides/${g.f}">${esc(g.h1)}</a></li>`;
    const body = `    <section><h2>Guides by job</h2><p>One task, the tools that do it, and who each one is wrong for.</p><ul class="link-list">${all.filter(g => !g.main && g.kind === 'buyers').sort((a, b) => a.h1.localeCompare(b.h1)).map(item).join('')}</ul></section>
    <section><h2>Explainers</h2><p>Prices, contracts, rules and switching.</p><ul class="link-list">${all.filter(g => g.kind === 'explainer').map(item).join('')}</ul></section>
    <section><h2>Guides by category</h2><ul class="link-list">${all.filter(g => g.main).sort((a, b) => a.h1.localeCompare(b.h1)).map(item).join('')}</ul></section>
    <section><h2>Starter stacks by role</h2><ul class="link-list">${(STACKS.roles || []).map(r => `<li><a href="${stackPath(r.slug)}">${esc(r.headline)}</a></li>`).join('')}</ul></section>
    <section><h2>Comparisons and alternatives</h2><p><a href="/compare.html">All comparisons</a> · <a href="/alternatives/">All alternatives guides</a> · <a href="/free-tools/">Free tools</a></p></section>`;
    return shell({ p: '/guides/', name: 'Guides', h1: 'CRE Software Guides', title: 'CRE Software Guides and Explainers | CRE Software', description: `${all.length} commercial real estate software guides: buyer's guides by job and category, plus explainers on prices, contracts and switching.`, lead: `${all.length} guides to choosing, buying and switching commercial real estate software.`, body, ld: [{ "@context": "https://schema.org", "@type": "ItemList", "name": "CRE software guides", "numberOfItems": all.length, "itemListElement": all.map((g, i) => ({ "@type": "ListItem", "position": i + 1, "url": `${BASE}/guides/${g.f}`, "name": g.h1 })) }] });
  }

  // ---------- /workspace/ ----------
  const workspace = () => shell({ p: '/workspace/', name: 'Workspace', h1: 'Your Workspace', title: 'Your Workspace | CRE Software', description: 'Saved tools, calculator runs, prices and renewal dates, kept in your browser.', lead: 'Your shortlist, what you pay, when it renews and the calculator runs you saved.', robots: 'noindex,follow',
    body: '    <div id="ws-root"><noscript><p class="tool-note">The workspace needs JavaScript.</p></noscript></div>\n',
    scripts: `  <script src="/js/tools/format.js?v=${ctx.assetVersion}"></script>\n  <script src="/js/tools/kit.js?v=${ctx.assetVersion}"></script>\n  <script src="/js/tools/workspace-page.js?v=${ctx.assetVersion}"></script>\n` });

  return {
    list: PAGES,
    pages: () => [['/prices/', prices()], ['/free-software/', free()], ['/api-directory/', apis()], ['/who-owns-cre-software/', owners()], ['/cre-deadlines/', deadlines()], ['/whats-new/', news()], ['/guides/', guidesHub()], ['/workspace/', workspace()]].filter(x => x[1]),
    writeIndex: () => fs.writeFileSync(path.join(ROOT, 'data/tool-index.json'), JSON.stringify(index())),
  };
};
