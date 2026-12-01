#!/usr/bin/env node
/**
 * Merges approved vendor changes (data/portal/approved/*.json, committed by the portal worker) into
 * data/products.json, then rewrites the small files the portal reads:
 *   data/portal/index.json, data/portal/listings/<slug>.json, data/portal/applied.json (outcome per id)
 * Runs before scripts/build.js in the Build workflow. Every change is checked again here, against the
 * same rules the portal uses. A change that fails is moved to data/portal/failed/ and never blocks a build.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIELD_KEYS, applyChanges, checkListing, hostOf, project, same, sniffImage, validSlug } from '../workers/portal/shared/listing.mjs';

const ROOT = process.env.PORTAL_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (...p) => path.join(ROOT, ...p);
const read = (f, d) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : d);
const writeIfChanged = (f, s) => { if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== s) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const today = new Date().toISOString().slice(0, 10);

const products = read(at('data/products.json'), []);
const applied = read(at('data/portal/applied.json'), {});
const dir = at('data/portal/approved');
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')) : [];
const fail = m => { throw new Error(m); };

function image(src, pattern) {
  if (typeof src !== 'string' || !pattern.test(src)) fail('image path is not allowed');
  const f = at(src.slice(1));
  if (!fs.existsSync(f) || !fs.lstatSync(f).isFile() || fs.lstatSync(f).size > 800 * 1024) fail('image file is missing or too large');
  if (sniffImage(fs.readFileSync(f)) !== src.split('.').pop()) fail('image content does not match its type');
  return src;
}
function lines(v, name) {
  if (!Array.isArray(v) || v.length < 2 || v.length > 6 || v.some(x => typeof x !== 'string' || !x || x.length > 220 || /[<>`]/.test(x))) fail(`${name} are missing or invalid`);
  return v;
}

const jobs = files.map(f => { let c = null, e = null; try { c = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { e = 'not valid JSON'; } return { f, c, e }; })
  .sort((a, b) => String(a.c?.approved_at).localeCompare(String(b.c?.approved_at)));

for (const { f, c, e } of jobs) {
  const id = f.slice(0, -5);
  try {
    if (e) fail(e);
    if (!UUID.test(id) || c.id !== id) fail('id does not match the file name');
    if (!validSlug(c.slug)) fail('bad slug');
    const keys = Object.keys(c.fields || {});
    if (keys.some(k => !FIELD_KEYS.includes(k))) fail('contains a field vendors cannot change');
    const next = Object.fromEntries(keys.map(k => [k, c.fields[k].to]));
    let p = products.find(x => x.slug === c.slug), target;
    if (c.kind === 'edit') {
      if (!p) fail('the listing no longer exists');
      const live = project(p);
      const moved = keys.filter(k => !same(live[k], c.fields[k].from));
      if (moved.length) fail(`the live listing changed first: ${moved.join(', ')}`);
      const r = checkListing({ ...live, ...next }, keys, live);
      if (!r.ok) fail(Object.values(r.errors).flat().join(' '));
      target = applyChanges(structuredClone(p), next, keys);
    } else if (c.kind === 'new') {
      if (p) fail('a listing with this address already exists');
      if (keys.length !== FIELD_KEYS.length) fail('incomplete listing');
      const r = checkListing(next);
      if (!r.ok) fail(Object.values(r.errors).flat().join(' '));
      target = applyChanges({
        screenshots: [], video_url: null, rating: null, review_count: 0, is_verified: false, is_featured: false, status: 'active', enriched: true, integrations: [], seo: {},
        slug: c.slug, logo_url: '', target_audience: {}, pricing: {}, company: {}, pros: lines(c.pros, 'pros'), cons: lines(c.cons, 'cons'),
      }, next, FIELD_KEYS.filter(k => k !== 'api_docs_url' || next.api_docs_url));
    } else fail('unknown kind');
    const s = c.slug;
    if (c.logo) target.logo_url = image(c.logo, new RegExp(`^/img/logos/${s}-[0-9a-f]{8}\\.(png|jpg|webp)$`));
    if (c.screenshots) {
      if (!Array.isArray(c.screenshots) || c.screenshots.length > 3) fail('too many screenshots');
      target.screenshots = c.screenshots.map(x => {
        if (typeof x.caption !== 'string' || x.caption.length > 200 || /[<>`"]/.test(x.caption)) fail('bad caption');
        return { src: image(x.src, new RegExp(`^/img/screenshots/${s}/v-[0-9a-f]{8}-[1-3]\\.(png|jpg|webp)$`)), caption: x.caption, source_url: target.url, captured: today };
      });
    }
    target.last_updated = today;
    if (p) products[products.indexOf(p)] = target; else products.push(target);
    applied[id] = { ok: true, slug: s, at: today };
    fs.unlinkSync(path.join(dir, f));
    console.log(`applied ${c.kind} ${s} (${keys.length} fields)`);
  } catch (err) {
    applied[id] = { ok: false, error: String(err.message).slice(0, 300), at: today };
    fs.mkdirSync(at('data/portal/failed'), { recursive: true });
    fs.renameSync(path.join(dir, f), at('data/portal/failed', f));
    console.log(`FAILED ${f}: ${err.message}`);
  }
}

if (jobs.length) {
  writeIfChanged(at('data/products.json'), JSON.stringify(products, null, 2));
  const cats = read(at('data/categories.json'), {});
  for (const c of Object.values(cats)) { c.products = products.filter(p => (p.categories || []).includes(c.name)).map(p => p.slug); c.product_count = c.products.length; }
  writeIfChanged(at('data/categories.json'), JSON.stringify(cats, null, 2));
  writeIfChanged(at('data/portal/applied.json'), JSON.stringify(applied, null, 1) + '\n');
}

// Portal read model. "open" listings can be claimed and edited.
const open = p => validSlug(p.slug) && !['unverifiable', 'defunct'].includes(p.status) && !p.not_software;
const idx = products.filter(p => validSlug(p.slug)).map(p => ({ slug: p.slug, title: p.title, domain: hostOf(p.url), open: open(p) })).sort((a, b) => a.slug.localeCompare(b.slug));
writeIfChanged(at('data/portal/index.json'), '[\n' + idx.map(x => JSON.stringify(x)).join(',\n') + '\n]\n');
const want = new Set();
for (const p of products.filter(open)) {
  want.add(`${p.slug}.json`);
  writeIfChanged(at('data/portal/listings', `${p.slug}.json`), JSON.stringify({ slug: p.slug, logo: p.logo_url || '', screenshots: (Array.isArray(p.screenshots) ? p.screenshots : []).map(s => (typeof s === 'string' ? { src: s, caption: '' } : { src: s.src || '', caption: s.caption || '' })).filter(s => s.src), updated: p.last_updated || '', pros: p.pros || [], cons: p.cons || [], data: project(p) }) + '\n');
}
for (const f of fs.readdirSync(at('data/portal/listings'))) if (!want.has(f)) fs.unlinkSync(at('data/portal/listings', f));
if (!fs.existsSync(at('data/portal/applied.json'))) writeIfChanged(at('data/portal/applied.json'), '{}\n');
console.log(`portal files: ${idx.length} in index, ${want.size} editable`);
