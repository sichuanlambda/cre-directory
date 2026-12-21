#!/usr/bin/env node
/**
 * Checks for guides written as data (data/guides/*.json). Run one: node scripts/check-guides.js <slug>
 * or all of them with no argument. Exits non-zero on any problem.
 */
const fs = require('fs');
const path = require('path');
const { loadGuides, words } = require('./pages/json-guides.js');
const ROOT = path.join(__dirname, '..');
const PRODUCTS = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/products.json'), 'utf8')).map(p => [p.slug, p]));
const CATEGORIES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/categories.json'), 'utf8'));
const PHOTOS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/photos.json'), 'utf8'));
const only = process.argv[2];
let bad = 0;
const guides = loadGuides(ROOT);
const slugs = new Set(guides.map(g => g.slug));
for (const g of guides) {
  if (only && g.slug !== only) continue;
  const p = [];
  const fail = m => p.push(m);
  for (const k of ['kind', 'short', 'category', 'photo', 'seo_title', 'seo_description', 'h1', 'published', 'tldr', 'intro', 'faq', 'method', 'sources']) if (!g[k] || (Array.isArray(g[k]) && !g[k].length)) fail(`missing ${k}`);
  if (!['buyers', 'explainer'].includes(g.kind)) fail(`kind must be buyers or explainer`);
  if (g.short && g.short.length > 34) fail(`short label over 34 chars`);
  if (!CATEGORIES[g.category]) fail(`unknown category ${g.category}`);
  if (!PHOTOS[g.photo]) fail(`unknown photo key ${g.photo}`);
  if ((g.seo_title || '').length > 62) fail(`seo_title is ${g.seo_title.length} chars, keep to 62`);
  if ((g.seo_description || '').length > 160) fail(`seo_description is ${g.seo_description.length} chars, keep to 160`);
  const text = JSON.stringify(g);
  if (/[–—]/.test(text)) fail(`em or en dash found: ${(text.match(/.{0,30}[–—].{0,30}/) || [])[0]}`);
  if (/\b(we|our team) (tested|tried|reviewed hands)/i.test(text)) fail('claims testing');
  if (/\bstars?\b.{0,12}(rating|out of)|\b\d(\.\d)?\/5\b/i.test(text)) fail('looks like a star rating');
  for (const w of ['seamless', 'cutting-edge', 'game-chang', 'robust', 'leverage', 'revolutioniz', 'unlock', 'streamline', 'delve', 'landscape of', 'ever-evolving', "in today's", 'look no further', 'best-in-class', 'world-class', 'holistic', 'empower']) if (new RegExp(w, 'i').test(text)) fail(`filler word: ${w}`);
  const n = words(g);
  if (n < (g.kind === 'buyers' ? 1500 : 1100)) fail(`only ${n} words`);
  if (n > 3800) fail(`${n} words, trim below 3800`);
  for (const k of g.picks || []) {
    const pr = PRODUCTS.get(k.slug);
    if (!pr) { fail(`pick ${k.slug} is not in products.json`); continue; }
    if (['unverifiable', 'defunct'].includes(pr.status)) fail(`pick ${k.slug} has status ${pr.status}`);
    for (const f of ['best_for', 'paras', 'good', 'bad', 'pricing']) if (!k[f] || !k[f].length) fail(`pick ${k.slug} missing ${f}`);
    if ((k.good || []).length < 2 || (k.bad || []).length < 2) fail(`pick ${k.slug} needs 2+ good and 2+ bad`);
  }
  if (g.kind === 'buyers' && ((g.picks || []).length < 4 || (g.picks || []).length > 10)) fail(`${(g.picks || []).length} picks, want 4 to 10`);
  if (g.kind === 'buyers' && !g.table) fail('buyers guide needs the comparison table');
  for (const t of [g.table].concat([...(g.before || []), ...(g.after || [])].flatMap(s => s.blocks.map(b => b.table))).filter(Boolean)) if (t.rows.some(r => r.length !== t.columns.length)) fail('table row length differs from columns');
  for (const s of [...(g.before || []), ...(g.after || [])]) for (const b of s.blocks) if (b.h3 && /^\d+\./.test(b.h3)) fail('h3 must not start with a number and a dot (reserved for ranked picks)');
  if ((g.faq || []).length < 4) fail('want 4+ FAQ entries');
  const cites = [...text.matchAll(/\[\^([\d,\s]+)\]/g)].flatMap(m => m[1].split(',').map(x => +x.trim()));
  for (const c of cites) if (c < 1 || c > g.sources.length) fail(`citation [^${c}] has no source`);
  g.sources.forEach((s, i) => { if (!/^https:\/\//.test(s.url || '') ) fail(`source ${i + 1} needs an https url`); if (!s.title) fail(`source ${i + 1} needs a title`); if (!cites.includes(i + 1)) fail(`source ${i + 1} is never cited`); });
  if (g.sources.length < 6) fail(`only ${g.sources.length} sources`);
  for (const m of text.matchAll(/\]\((\/[^)\s]*)\)/g)) {
    const u = m[1].split('#')[0];
    const pm = /^\/products\/([^/]+)\/$/.exec(u);
    if (pm) { if (!PRODUCTS.has(pm[1]) || PRODUCTS.get(pm[1]).status === 'unverifiable') fail(`link to unlisted product ${u}`); continue; }
    const gm = /^\/guides\/([^/]+)\.html$/.exec(u);
    if (gm && slugs.has(gm[1])) continue;
    if (/^\/(free-tools|prices|free-software|who-owns-cre-software|api-directory|whats-new|cre-deadlines|workspace|guides)\//.test(u)) continue;
    if (!fs.existsSync(path.join(ROOT, u.endsWith('/') ? u + 'index.html' : u))) fail(`broken internal link ${u}`);
  }
  console.log(`${p.length ? 'FAIL' : 'ok  '} ${g.slug} (${n} words, ${(g.picks || []).length} picks, ${(g.sources || []).length} sources)`);
  p.forEach(m => console.log(`     ${m}`));
  bad += p.length;
}
process.exit(bad ? 1 : 0);
