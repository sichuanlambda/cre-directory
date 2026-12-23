#!/usr/bin/env node
/**
 * Static site generator for cresoftware.tech.
 *
 * Reads data/products.json + data/categories.json and renders:
 *   products/<slug>/index.html    — one indexable page per product
 *   categories/<slug>/index.html  — one indexable page per category
 *   alternatives/<slug>/ + /alternatives/, compare/<a>-vs-<b>/, integrations/<hub>/
 *   sitemap.xml (lastmod from data/lastmod.json content hashes), llms.txt, llms-full.txt and api/tools.json (the whole directory for AI assistants)
 *   Shared footer / editorial blocks injected into hand pages between marker comments.
 *
 * Zero dependencies. Run from the repo root:  node scripts/build.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BASE = 'https://cresoftware.tech';
// The edition year shown in titles and headings ("Best X Alternatives (2027)"). Set by hand so the
// bump ships together with a real refresh; also update the hand-written guides and seo_titles.
const YEAR = 2027;
const COPYRIGHT_YEAR = new Date().getFullYear();
// Badges carry the calendar year they are handed out in, never the edition year ahead of it. The images
// are rebuilt with every build, so a vendor's badge moves to the new year on its own in January.
const BADGE_YEAR = new Date().getUTCFullYear();
const TODAY = new Date().toISOString().slice(0, 10);

// Listings marked unverifiable (dead/parked domains, unconfirmable products)
// stay in the data for later review but are never published.
const ALL_PRODUCTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/products.json'), 'utf8'));
const PRODUCTS = ALL_PRODUCTS.filter(p => p.status !== 'unverifiable');
const CATEGORIES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/categories.json'), 'utf8'));
// Vendor portal address. While it is empty no page links to the portal and the output is unchanged.
const PORTAL = (fs.existsSync(path.join(ROOT, 'data/site.json')) ? JSON.parse(fs.readFileSync(path.join(ROOT, 'data/site.json'), 'utf8')).portal_url || '' : '').replace(/\/$/, '');
// Editorial photography (data/photos.json): free-license images, self-hosted under img/photos/, credited on the page.
const PHOTOS = fs.existsSync(path.join(ROOT, 'data/photos.json')) ? JSON.parse(fs.readFileSync(path.join(ROOT, 'data/photos.json'), 'utf8')) : {};
const UTM = 'utm_source=cresoftware&utm_medium=referral';
const photoCredit = ph => `Photo: <a href="${ph.photo_url}?${UTM}" rel="noopener" target="_blank">${ph.photographer.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</a> on <a href="https://unsplash.com/?${UTM}" rel="noopener" target="_blank">Unsplash</a>`;
const photoVars = ph => ` style="--photo:url('${ph.src}');--photo-sm:url('${ph.src_small}')"`;
// Social cards (img/og/, made by scripts/og-images.sh) and image metadata for photos.
const DEFAULT_OG = { url: `${BASE}/css/og-image.png`, alt: 'CRE Software Directory: find and compare commercial real estate software', width: 1200, height: 630 };
const ogCard = (file, alt) => fs.existsSync(path.join(ROOT, file)) ? { url: `${BASE}/${file}`, alt, width: 1200, height: 630 } : null;
// Guides written as data (data/guides/*.json) reuse an editorial photo named in the file.
const { loadGuides, renderGuide, inline } = require('./pages/json-guides.js');
const GUIDE_JSON = loadGuides(ROOT);
const PHOTO_KEY = {};
for (const g of GUIDE_JSON) if (!PHOTOS[g.slug] && PHOTOS[g.photo]) { PHOTOS[g.slug] = PHOTOS[g.photo]; PHOTO_KEY[g.slug] = g.photo; }
const photoOg = key => PHOTOS[key] ? ogCard(`img/og/${PHOTO_KEY[key] || key}.jpg`, PHOTOS[key].alt) : null;
const photoLd = ph => ({ "@context": "https://schema.org", "@type": "ImageObject", "contentUrl": BASE + ph.src, "url": BASE + ph.src, "width": 1600, "height": 900,
  "caption": ph.alt, "description": ph.alt, "creditText": `${ph.photographer} / Unsplash`, "creator": { "@type": "Person", "name": ph.photographer, "url": ph.photographer_url },
  "copyrightNotice": ph.photographer, "license": "https://unsplash.com/license", "acquireLicensePage": ph.photo_url });
const photoPreload = ph => `<link rel="preload" as="image" href="${ph.src_small}" media="(max-width: 800px)" fetchpriority="high">
  <link rel="preload" as="image" href="${ph.src}" media="(min-width: 801px)" fetchpriority="high">`;
// Pixel size of a local WebP or PNG, or null.
function imageSize(src) {
  const f = path.join(ROOT, String(src));
  if (!String(src).startsWith('/img/') || !fs.existsSync(f)) return null;
  const b = fs.readFileSync(f);
  if (b.length < 30) return null;
  if (b.toString('latin1', 1, 4) === 'PNG') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.toString('latin1', 8, 12) !== 'WEBP') return null;
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8X') return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
  if (kind === 'VP8L') { const n = b.readUInt32LE(21); return { w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1 }; }
  return kind === 'VP8 ' ? { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff } : null;
}

function socialMeta({ title, description, canonical, ogType = 'website', og }) {
  const o = og || DEFAULT_OG;
  return `<meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:type" content="${ogType}">
  <meta property="og:url" content="${canonical}">
  <meta property="og:image" content="${esc(o.url)}">
  <meta property="og:image:width" content="${o.width}">
  <meta property="og:image:height" content="${o.height}">
  <meta property="og:image:alt" content="${esc(o.alt)}">
  <meta property="og:site_name" content="CRE Software Directory">
  <meta property="og:locale" content="en_US">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <meta name="twitter:image" content="${esc(o.url)}">
  <meta name="twitter:image:alt" content="${esc(o.alt)}">`;
}
const EDITORIAL = fs.existsSync(path.join(ROOT, 'data/editorial.json'))
  ? JSON.parse(fs.readFileSync(path.join(ROOT, 'data/editorial.json'), 'utf8'))
  : { alternatives: {}, comparisons: [] };
const productBySlug = {};
// Starter software stacks by role (data/stacks.json): hub at /starter-stacks/, one page per role.
const STACKS = fs.existsSync(path.join(ROOT, 'data/stacks.json'))
  ? JSON.parse(fs.readFileSync(path.join(ROOT, 'data/stacks.json'), 'utf8'))
  : { hub: {}, roles: [] };

// ---------- helpers ----------
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const stripTags = s => String(s == null ? '' : s).replace(/<[^>]*>/g, '');

const externalUrl = u => {
  if (!u) return '';
  return /^https?:\/\//i.test(u) ? u : 'https://' + u;
};

function slugify(str) {
  return String(str).toLowerCase().replace(/[^\w\s-]/g, '').replace(/[\s_]+/g, '-').replace(/-+/g, '-').trim();
}

const COLORS = ['#4361ee','#e74c3c','#2ecc71','#f39c12','#9b59b6','#1abc9c','#e67e22','#3498db','#e91e63','#00bcd4'];
function getColor(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = str.charCodeAt(i) + ((h << 5) - h);
  return COLORS[Math.abs(h) % COLORS.length];
}

function logoHTML(product, size = 48, lazy = true) {
  const letter = esc((product.title || '?')[0].toUpperCase());
  const color = getColor(product.title || '?');
  if (!product.logo_url) {
    return `<div class="fallback" style="display:flex;background:${color};width:${size}px;height:${size}px;font-size:${size * 0.45}px">${letter}</div>`;
  }
  return `<img src="${esc(product.logo_url)}" alt="${esc(product.title)} logo"${lazy ? ' loading="lazy"' : ''}
    onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"
    style="width:${size}px;height:${size}px;object-fit:contain">
    <div class="fallback" style="display:none;background:${color};width:${size}px;height:${size}px;font-size:${size * 0.45}px">${letter}</div>`;
}

function starsHTML(rating, size = 16) {
  if (!rating) return '';
  const full = Math.floor(rating);
  const half = rating - full >= 0.5 ? 1 : 0;
  const empty = 5 - full - half;
  return `<span class="stars" style="font-size:${size}px">${'★'.repeat(full)}${half ? '⯨' : ''}${'☆'.repeat(empty)}</span>`;
}

function pricingLabel(product) {
  const p = product.pricing || {};
  if (p.starting_price) return p.starting_price;
  if (p.free_tier) return 'Free';
  if (p.model === 'Free') return 'Free';
  if (p.model === 'Subscription') return 'Subscription';
  return 'Contact for pricing';
}

const productPath = slug => `/products/${slug}/`;
// Pricing and vendor links for pages that recommend a tool (guides, comparisons, alternatives). The same
// two links for every tool, so placement never says anything about a pick. js/listing-stats.js counts the
// click through data-vendor.
function vendorLinks(p) {
  if (!p || p.status === 'defunct' || !p.url) return '';
  const T = esc(p.title);
  return `<span class="vlinks"><a href="${productPath(p.slug)}#sec-pricing" aria-label="${T} pricing">Pricing</a><a href="${esc(externalUrl(p.affiliate_url || p.url))}" target="_blank" rel="${p.affiliate_url ? 'sponsored noopener' : 'noopener'}" data-vendor="${p.slug}" aria-label="Visit the ${T} site">Visit site ↗</a></span>`;
}
// Not content: adding or restyling these links never makes a page look freshly updated.
const stripVendorLinks = s => s.replace(/<div class="pick-actions">(<a [^>]*>Full Profile →<\/a>)<span class="vlinks">[\s\S]*?<\/span><\/div>/g, '$1').replace(/<span class="vlinks">[\s\S]*?<\/span>/g, '');
const badSlug = s => !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(s);
const alternativesPath = slug => `/alternatives/${slug}/`;
const comparePath = (a, b) => `/compare/${a}-vs-${b}/`;
const comparisonsFor = slug => (EDITORIAL.comparisons || []).filter(c => c.a === slug || c.b === slug);
const categoryPath = slug => `/categories/${slug}/`;
const categoryBySlug = slug => CATEGORIES[slug];
const categoryByName = name => Object.values(CATEGORIES).find(c => c.name === name);

// ---------- lastmod store ----------
// data/lastmod.json remembers a content hash per URL. A page's lastmod only moves when the
// content between the nav and the footer actually changes, so the sitemap stays truthful
// instead of stamping today's date on every URL at every build.
const crypto = require('crypto');
const LASTMOD_FILE = path.join(ROOT, 'data/lastmod.json');
const LASTMOD = fs.existsSync(LASTMOD_FILE) ? JSON.parse(fs.readFileSync(LASTMOD_FILE, 'utf8')) : {};
const LASTMOD_TOKEN = '{{LASTMOD}}', FIRSTMOD_TOKEN = '{{FIRSTMOD}}', LASTMOD_FMT_TOKEN = '{{LASTMOD_FMT}}';
const fmtDate = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
// Inline styles and <style> blocks are presentation, not content, so a restyle never moves a date.
const stripPresentation = s => s.replace(/<style[\s\S]*?<\/style>/g, '').replace(/\sstyle="[^"]*"/g, '');
function contentHash(html) {
  const s = html.indexOf('</nav>'), e = html.lastIndexOf('<footer');
  const body = s !== -1 && e !== -1 && e > s ? html.slice(s, e) : html;
  return crypto.createHash('sha1').update(maskEdition(stripPresentation(stripVendorLinks(body)))).digest('hex').slice(0, 16);
}
// Relabeling the edition year is not a content change, so it is hashed as the year the stored hashes
// were first computed with. Only the label forms "(2027)", "in 2027?" and "in 2027:" count.
const HASH_YEAR = 2026;
function maskEdition(s) {
  return YEAR === HASH_YEAR ? s : s
    .split(`(${YEAR})`).join(`(${HASH_YEAR})`)
    .replace(new RegExp(` in ${YEAR}(?=[?:])`, 'g'), ` in ${HASH_YEAR}`);
}
function trackLastmod(urlPath, html, seedDate) {
  const hash = contentHash(html);
  const prev = LASTMOD[urlPath];
  const seed = (seedDate || TODAY).slice(0, 10);
  if (!prev) LASTMOD[urlPath] = { hash, date: seed, first: seed };
  else if (!prev.hash) LASTMOD[urlPath] = { hash, date: prev.date || seed, first: prev.first || prev.date || seed };
  else if (prev.hash !== hash) LASTMOD[urlPath] = { hash, date: TODAY, first: prev.first || prev.date };
  return LASTMOD[urlPath];
}
function stampDates(html, entry) {
  return html.split(LASTMOD_TOKEN).join(entry.date).split(FIRSTMOD_TOKEN).join(entry.first).split(LASTMOD_FMT_TOKEN).join(fmtDate(entry.date));
}
// Writes <ROOT><urlPath>index.html, tracking lastmod and stamping date tokens.
function writePage(urlPath, html, seedDate) {
  const entry = trackLastmod(urlPath, html, seedDate);
  const dir = path.join(ROOT, urlPath);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), stampDates(html, entry));
  return entry;
}
function saveLastmod() {
  const keys = Object.keys(LASTMOD).sort();
  fs.writeFileSync(LASTMOD_FILE, '{\n' + keys.map(k => `  ${JSON.stringify(k)}: ${JSON.stringify(LASTMOD[k])}`).join(',\n') + '\n}\n');
}

// ---------- analytics tags (generated pages and guides written as data) ----------
const ANALYTICS_HTML = `<!-- Google tag (gtag.js) -->
  <script async src="https://www.googletagmanager.com/gtag/js?id=G-ZX9EKESMLP"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
    gtag('config', 'G-ZX9EKESMLP');
  </script>
  <!-- Privacy-friendly analytics by Plausible -->
  <script async src="https://plausible.io/js/pa-u69uN_qYKpZ5mUTg4gO0Z.js"></script>
  <script>
    window.plausible=window.plausible||function(){(plausible.q=plausible.q||[]).push(arguments)},plausible.init=plausible.init||function(i){plausible.o=i||{}};
    plausible.init()
  </script>`;

// ---------- editorial helpers ----------
// guides/index.html is the hub, not a guide.
const guideFiles = () => fs.existsSync(path.join(ROOT, 'guides')) ? fs.readdirSync(path.join(ROOT, 'guides')).filter(f => f.endsWith('.html') && f !== 'index.html').sort() : [];
const guideFor = catSlug => fs.existsSync(path.join(ROOT, 'guides', `${catSlug}.html`)) ? `/guides/${catSlug}.html` : null;
// Topic guides cover one job across categories (e.g. AI underwriting). Each names a short label for
// the footer and the category whose editorial feeds its related-reading block.
const TOPIC_GUIDES = {
  'ai-underwriting-software': { name: 'AI Underwriting', category: 'investment-valuation' },
  'ai-lease-abstraction-software': { name: 'AI Lease Abstraction', category: 'legal-compliance' },
  'cre-debt-management-software': { name: 'CRE Debt Management', category: 'lending-debt' },
  'cre-loan-servicing-software': { name: 'CRE Loan Servicing & Monitoring', category: 'lending-debt' },
  'agent-ready-cre-data': { name: 'Agent-Ready CRE Data', category: 'data-analytics' },
  'cam-reconciliation-software': { name: 'CAM Reconciliation', category: 'property-management' },
  'year-end-1099-software-property-managers': { name: 'Year-End Close & 1099', category: 'accounting-finance' },
  'property-tax-appeal-software': { name: 'Property Tax Appeals', category: 'accounting-finance' },
  'building-performance-standards-software': { name: 'BPS & Emissions Compliance', category: 'energy-sustainability' },
  ...Object.fromEntries(GUIDE_JSON.map(g => [g.slug, { name: g.short, category: g.category }])),
};
for (const g of GUIDE_JSON) fs.writeFileSync(path.join(ROOT, 'guides', `${g.slug}.html`), renderGuide(g, { ROOT, BASE, CATEGORIES, productBySlug: Object.fromEntries(PRODUCTS.map(p => [p.slug, p])), ANALYTICS: ANALYTICS_HTML }));
const guideHTML = f => fs.readFileSync(path.join(ROOT, 'guides', f), 'utf8');
const guideH1 = f => { const m = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(guideHTML(f)); return m ? stripTags(m[1]).replace(/&amp;/g, '&').trim() : f.replace('.html', ''); };
const guideName = f => { const s = f.replace('.html', ''); const c = categoryBySlug(s); return c ? c.name : TOPIC_GUIDES[s] ? TOPIC_GUIDES[s].name : s; };
// Product slugs a topic guide links to, in page order.
const guideProducts = f => [...new Set([...guideHTML(f).matchAll(/href="\/products\/([^/"]+)\/"/g)].map(m => m[1]))];
const topicGuidesFor = slugs => Object.keys(TOPIC_GUIDES).filter(g => fs.existsSync(path.join(ROOT, 'guides', `${g}.html`)) && guideProducts(`${g}.html`).some(s => slugs.includes(s)));
function primaryCatOf(product) {
  if (product.primary_category && categoryBySlug(product.primary_category)) return categoryBySlug(product.primary_category);
  return categoryByName((product.categories || [])[0]) || null;
}
const altEntries = () => Object.entries(EDITORIAL.alternatives || {}).map(([slug, alt]) => ({ slug, alt, product: PRODUCTS.find(p => p.slug === slug) })).filter(x => x.product);
const altsSorted = () => altEntries().sort((a, b) => ((b.product.is_featured ? 1 : 0) - (a.product.is_featured ? 1 : 0)) || a.product.title.localeCompare(b.product.title));
const cmpEntries = () => (EDITORIAL.comparisons || []).map(c => ({ cmp: c, A: PRODUCTS.find(p => p.slug === c.a), B: PRODUCTS.find(p => p.slug === c.b) })).filter(x => x.A && x.B);
const altLink = x => `<a href="${alternativesPath(x.slug)}">Best ${esc(x.product.title)} alternatives</a>`;
const cmpLink = x => `<a href="${comparePath(x.cmp.a, x.cmp.b)}">${esc(x.A.title)} vs ${esc(x.B.title)}</a>`;
const linkList = items => items.length ? `<ul class="link-list">${items.map(i => `<li>${i}</li>`).join('')}</ul>` : '';
function editorialForCategory(cat) {
  const members = new Set(cat.products || []);
  return { alts: altsSorted().filter(x => members.has(x.slug)), cmps: cmpEntries().filter(x => members.has(x.cmp.a) || members.has(x.cmp.b)) };
}
const altMentions = slug => altsSorted().filter(x => x.slug !== slug && (x.alt.picks || []).some(p => p.slug === slug));
const firstSentence = (s, max = 170) => { const t = String(s || '').split(/(?<=\.)\s/)[0] || ''; return t.length > max ? t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : t; };
function articleLd(headline, canonical, description) {
  return { "@context": "https://schema.org", "@type": "Article", "headline": headline, "description": description, "mainEntityOfPage": canonical,
    "datePublished": FIRSTMOD_TOKEN, "dateModified": LASTMOD_TOKEN,
    "author": { "@type": "Organization", "name": "CRE Software Directory", "url": BASE },
    "publisher": { "@type": "Organization", "name": "CRE Software Directory", "url": BASE, "logo": { "@type": "ImageObject", "url": `${BASE}/img/icon-512.png` } } };
}
// Disclosure line for products with an ownership relationship to the directory (product.disclosure).
const disclosureHTML = products => {
  const notes = [...new Set(products.filter(p => p && p.disclosure).map(p => p.disclosure))];
  return notes.length ? `<p class="disclosure-line">Disclosure: ${notes.map(esc).join(' ')}</p>` : '';
};
const updatedLine = () => `<p class="updated-line">Updated ${LASTMOD_FMT_TOKEN}. Independent editorial; <a href="/about.html">how we research</a>.</p>`;
// Chips linking every alternatives guide (homepage + compare hub).
const altChipsHTML = () => `<div style="display:flex;flex-wrap:wrap;gap:10px">${altsSorted().map(x => `<a href="${alternativesPath(x.slug)}" class="badge badge-accent" style="font-size:13px;padding:6px 12px">${esc(x.product.title)} alternatives</a>`).join('')}</div>`;

function compactProductCard(p) {
  return `<a class="product-card product-card-compact product-card-link" href="${productPath(p.slug)}">
    <div class="card-top">
      <div class="product-logo" style="width:40px;height:40px">${logoHTML(p, 40)}</div>
      <div class="product-info">
        <h3>${esc(p.title)}</h3>
        <div class="tagline">${esc(p.short_description || p.tagline || p.headline || '')}</div>
      </div>
    </div>
  </a>`;
}

function productCard(p) {
  const cats = (p.categories || []).slice(0, 2).map(c => `<span class="badge badge-accent">${esc(c)}</span>`).join('');
  const rating = '';
  const priceText = (p.pricing || {}).starting_price || ((p.pricing || {}).free_tier ? 'Free' : '');
  const price = priceText ? `<span class="card-price">${esc(priceText)}</span>` : '';
  const badges = [];
  if (p.pricing && p.pricing.free_trial) badges.push('<span class="badge badge-green">Free Trial</span>');
  if (p.pricing && p.pricing.free_tier) badges.push('<span class="badge badge-green">Free</span>');
  if (p.is_featured) badges.push('<span class="badge badge-gold">Featured</span>');
  const features = (p.feature_groups || []).flatMap(g => g.features || []).slice(0, 3);
  const featHTML = features.length ? `<div class="card-features">${features.map(f => `<span class="card-feature">✦ ${esc(f.name)}</span>`).join('')}</div>` : '';
  const pr = p.pricing || {};
  return `<a class="product-card product-card-link" href="${productPath(p.slug)}" data-title="${esc((p.title || '').toLowerCase())}" data-trial="${pr.free_trial ? 1 : 0}" data-free="${pr.free_tier ? 1 : 0}" data-price="${pr.starting_price ? 1 : 0}" data-featured="${p.is_featured || p.featured_partner ? 1 : 0}">
    <div class="card-top">
      <div class="product-logo">${logoHTML(p)}</div>
      <div class="product-info">
        <h3>${esc(p.title)}</h3>
        <div class="tagline">${esc(p.short_description || p.tagline || p.headline || '')}</div>
        ${rating}
      </div>
    </div>
    ${featHTML}
    <div class="card-bottom">
      <div class="card-meta">${price} ${badges.join('')}</div>
      <div class="cats">${cats}</div>
    </div>
  </a>`;
}

function navHTML(active) {
  const link = (href, label, key) => `<a href="${href}"${active === key ? ' class="active"' : ''}>${label}</a>`;
  return `<nav>
    <div class="container nav-inner">
      <a href="/" class="logo"><img src="/img/logo-on-dark.svg" alt="CRE Software" width="134" height="24"></a>
      <button class="mobile-toggle" aria-label="Toggle menu">☰</button>
      <div class="nav-links">
        ${link('/', 'Directory', 'directory')}
        ${link('/market-map.html', 'Market Map', 'map')}
        ${link('/compare.html', 'Compare', 'compare')}
        ${link('/free-tools/', 'Free Tools', 'tools')}
        ${link('/submit.html', 'Submit a Tool', 'submit')}
        ${link('/advertise.html', 'Advertise', 'advertise')}
      </div>
      <div class="nav-search"><input type="search" id="nav-search" placeholder="Search tools…" aria-label="Search software tools" autocomplete="off"><div id="nav-search-results"></div></div>
    </div>
  </nav>`;
}

// Buyer's guides in the footer, by theme. A guide not named here joins the group of its category.
const FOOTER_GUIDE_GROUPS = [
  { name: 'Start here', cats: [], slugs: ['best-cre-software-2027', 'cre-software-2026-year-in-review', 'cre-technology-trends-2027', 'what-changes-for-cre-in-2027', 'cre-software-contract-terms', 'cre-software-public-contract-prices', 'switch-property-management-software'] },
  { name: 'AI and assistants', cats: ['ai-automation'], slugs: ['ai-automation', 'best-ai-tools-cre-brokers', 'best-ai-tools-cre-investors', 'best-ai-tools-property-managers', 'ai-underwriting-software', 'ai-lease-abstraction-software', 'ai-leasing-assistants', 'ai-offering-memorandum-software', 'cre-software-that-works-with-claude', 'cre-software-that-works-with-chatgpt', 'cre-software-that-works-with-microsoft-copilot', 'agent-ready-cre-data'] },
  { name: 'Property operations', cats: ['property-management', 'tenant-experience', 'workplace-space-management', 'energy-sustainability', 'accounting-finance', 'legal-compliance'], slugs: ['property-management', 'building-operations-cmms-software', 'cam-reconciliation-software', 'lease-accounting-software', 'accounting-finance', 'year-end-1099-software-property-managers', 'property-tax-appeal-software', 'tenant-experience', 'workplace-space-management', 'building-performance-standards-software', 'legal-compliance'] },
  { name: 'Deals, data and capital', cats: ['broker-tools', 'crm-marketing', 'listing-services', 'data-analytics', 'investment-valuation', 'lending-debt', 'crowdfunding-investing'], slugs: ['broker-tools', 'cre-brokerage-back-office-software', 'crm-marketing', 'listing-services', 'data-analytics', 'investment-valuation', 'commercial-appraisal-software', 'cre-debt-management-software', 'cre-loan-servicing-software', 'investor-portal-software', 'crowdfunding-investing'] },
  { name: 'Land and development', cats: ['site-selection', 'construction-development'], slugs: ['site-selection', 'zoning-feasibility-software', 'property-owner-lookup-software', 'construction-development', 'construction-draw-management-software', 'construction-permit-software', 'opportunity-zones-2027-software-and-data'] },
];
function footerGuideGroups() {
  const files = guideFiles(), groups = FOOTER_GUIDE_GROUPS.map(g => ({ ...g, files: g.slugs.filter(s => files.includes(`${s}.html`)).map(s => `${s}.html`) }));
  const placed = new Set(groups.flatMap(g => g.files));
  for (const f of files.filter(f => !placed.has(f)).sort((a, b) => guideName(a).localeCompare(guideName(b)))) {
    const s = f.replace('.html', ''), cat = categoryBySlug(s) ? s : (TOPIC_GUIDES[s] || {}).category;
    (groups.find(g => g.cats.includes(cat)) || groups[0]).files.push(f);
  }
  return groups.filter(g => g.files.length);
}

function footerHTML() {
  const a = (href, label) => `<a href="${href}">${esc(label)}</a>`;
  const more = (href, label) => `<a href="${href}" class="footer-more">${esc(label)} →</a>`;
  // Each column is a <details> so phones can fold it; the script after the footer closes them on narrow screens.
  const col = (title, body) => `<details class="footer-col" open><summary>${esc(title)}</summary><div class="footer-links">${body}</div></details>`;
  const cats = Object.values(CATEGORIES).sort((x, y) => y.product_count - x.product_count);
  const nGuides = guideFiles().length, nTools = FREE_TOOLS.DATA.tools.length;
  const catLinks = cats.map(c => a(categoryPath(c.slug), c.name)).join('');
  const cmpLinks = `<span class="footer-sub">Head to head</span>` + cmpEntries().slice(0, 6).map(x => a(comparePath(x.cmp.a, x.cmp.b), `${x.A.title} vs ${x.B.title}`)).join('') + more('/compare.html', 'All comparisons')
    + `<span class="footer-sub">Alternatives</span>` + altsSorted().slice(0, 6).map(x => a(alternativesPath(x.slug), `${x.product.title} alternatives`)).join('') + more('/alternatives/', 'All alternatives guides');
  const toolLinks = FREE_TOOLS.DATA.tools.slice(0, 8).map(t => a(FREE_TOOLS.toolPath(t.slug), t.name)).join('') + more('/free-tools/', `All ${nTools} free tools`);
  const refLinks = REF_PAGES.list.filter(p => p.path !== '/guides/').map(p => a(p.path, p.name)).join('')
    + ((STACKS.roles || []).length ? a('/starter-stacks/', 'Starter stacks by role') : '') + a('/integrations/', 'Browse by integration') + a('/market-map.html', 'Market map');
  const dirLinks = a('/about.html', 'About and methodology') + a('/submit.html', 'Submit a tool') + (PORTAL ? a(`${PORTAL}/`, 'Vendor sign-in') : '')
    + a('/advertise.html', 'Advertise') + a('/workspace/', 'Your workspace') + a('mailto:hello@cresoftware.tech', 'Contact');
  const guideCols = footerGuideGroups().map(g => col(g.name, g.files.map(f => a(`/guides/${f}`, guideName(f))).join(''))).join('');
  return `<footer class="site-footer">
    <div class="container">
      <div class="footer-top">
        <div class="footer-brand">
          <a href="/" class="footer-logo"><img src="/img/logo-on-dark.svg" alt="CRE Software" width="134" height="24" loading="lazy"></a>
          <p>The independent directory of commercial real estate software: ${PRODUCTS.length} tools in ${cats.length} categories, ${nGuides} buyer's guides and ${nTools} free tools. Listings come from vendor documentation and public sources, and paid placements are labeled.</p>
        </div>
        <div class="footer-cta">
          <a href="/submit.html" class="footer-btn">Submit a tool</a>
          <a href="/advertise.html" class="footer-btn footer-btn-ghost">Advertise</a>
        </div>
      </div>
      <nav class="footer-grid" aria-label="Site directory">
        ${col('Categories', catLinks)}
        ${col('Compare', cmpLinks)}
        ${col('Free tools', toolLinks)}
        ${col('Reference', refLinks)}
        ${col('Directory', dirLinks)}
      </nav>
      <div class="footer-guides">
        <div class="footer-guides-head"><span>Buyer's guides</span>${more('/guides/', `All ${nGuides} guides`)}</div>
        <nav class="footer-grid" aria-label="Buyer's guides">${guideCols}</nav>
      </div>
      <div class="footer-bottom">
        <span>© ${COPYRIGHT_YEAR} CRE Software Directory</span>
        <span class="footer-ai">For AI assistants and agents: <a href="/llms.txt">llms.txt</a> · <a href="/llms-full.txt">llms-full.txt</a> · <a href="/api/tools.json">tools.json</a> · <a href="/sitemap.xml">sitemap</a></span>
      </div>
    </div>
  </footer>
  <script>if (matchMedia('(max-width: 720px)').matches) document.querySelectorAll('footer.site-footer details[open]').forEach(d => d.removeAttribute('open'));</script>
  <button id="back-to-top" class="back-to-top" aria-label="Back to top">↑</button>
  <script defer src="/js/workspace.js?v=${ASSET_VERSION}"></script>${ACCOUNTS_URL ? `
  <script defer src="/js/accounts.js?v=${ASSET_VERSION}" data-accounts="${esc(ACCOUNTS_URL)}"></script>` : ''}${PORTAL ? `
  <script defer src="/js/listing-stats.js?v=${ASSET_VERSION}" data-to="${PORTAL}/t"></script>` : ''}`;
}

const ORG_LD = { "@context": "https://schema.org", "@type": "Organization", "name": "CRE Software Directory", "url": BASE, "logo": `${BASE}/img/icon-512.png`, "email": "hello@cresoftware.tech" };

function headHTML({ title, description, canonical, ogType = 'website', og = null, preload = '', jsonLd = [] }) {
  const ld = jsonLd.concat([ORG_LD]).map(o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n  ');
  return `<meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="robots" content="index,follow,max-snippet:-1,max-image-preview:large">
  ${socialMeta({ title, description, canonical, ogType, og })}
  <link rel="canonical" href="${canonical}">${preload ? '\n  ' + preload : ''}
  <link rel="icon" href="/img/favicon.svg?v=2" type="image/svg+xml">
  <link rel="icon" href="/img/favicon-32.png?v=2" type="image/png" sizes="32x32">
  <link rel="apple-touch-icon" href="/img/apple-touch-icon.png?v=2">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/css/style.css">
  ${ANALYTICS_HTML}
  ${ld}`;
}

function comparisonCard(cmp) {
  const A = PRODUCTS.find(p => p.slug === cmp.a);
  const B = PRODUCTS.find(p => p.slug === cmp.b);
  if (!A || !B) return '';
  return `<a class="product-card product-card-link" href="${comparePath(cmp.a, cmp.b)}" style="display:block">
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
      <div class="product-logo" style="width:36px;height:36px">${logoHTML(A, 36)}</div>
      <span style="font-weight:700;opacity:.45;font-size:12px">VS</span>
      <div class="product-logo" style="width:36px;height:36px">${logoHTML(B, 36)}</div>
    </div>
    <h3 style="margin:0 0 6px;font-size:16px">${esc(A.title)} vs ${esc(B.title)}</h3>
    <div class="tagline">${esc(cmp.one_liner || '')}</div>
  </a>`;
}

function faqHTMLBlock(faq, heading = 'Frequently Asked Questions') {
  if (!faq || !faq.length) return '';
  return `<div class="faq-section"><h2>${esc(heading)}</h2><div class="faq-list">${faq.map(f => `<details class="faq-item"><summary>${esc(f.question)}</summary><p>${esc(f.answer)}</p></details>`).join('')}</div></div>`;
}
function faqLd(faq) {
  return { "@context": "https://schema.org", "@type": "FAQPage", "mainEntity": faq.map(f => ({ "@type": "Question", "name": f.question, "acceptedAnswer": { "@type": "Answer", "text": f.answer } })) };
}

// ---------- free tools and reference pages ----------
// Reader accounts are off until accounts_url is set in data/site.json. While it is empty no page loads the
// sign-in code, and the workspace stays on the visitor's device.
const ACCOUNTS_URL = (fs.existsSync(path.join(ROOT, 'data/site.json')) ? JSON.parse(fs.readFileSync(path.join(ROOT, 'data/site.json'), 'utf8')).accounts_url || '' : '').replace(/\/$/, '');
// A short hash of the new script and style files, so a deploy never mixes old and new copies.
const ASSET_VERSION = crypto.createHash('sha1').update(['css/tools.css', 'js/workspace.js', 'js/accounts.js'].concat(fs.readdirSync(path.join(ROOT, 'js/tools')).sort().map(f => `js/tools/${f}`)).map(f => fs.readFileSync(path.join(ROOT, f))).join('\n')).digest('hex').slice(0, 8);
const PAGE_CTX = { ROOT, BASE, YEAR, PRODUCTS, CATEGORIES, LASTMOD, STACKS, PHOTOS, TOPIC_GUIDES, guideJson: GUIDE_JSON, assetVersion: ASSET_VERSION, esc, inline, headHTML, navHTML, footerHTML, faqHTMLBlock, faqLd, updatedLine, guideH1, guideName, guideFiles, productPath, categoryPath, primaryCatOf, badSlug, fmtDate, stackPath: s => stackPath(s), referencePages: () => REF_PAGES.list };
const REF_PAGES = require('./pages/reference-pages.js')(PAGE_CTX);
const FREE_TOOLS = require('./pages/free-tools.js')(PAGE_CTX);

// ---------- product pages ----------
// "Deciding on X?" box: the product's own alternatives guide, its head-to-head pages, and
// every alternatives guide that ranks it as a pick (inbound links for those guides).
function editorialBoxHTML(product) {
  const slug = product.slug;
  const own = EDITORIAL.alternatives && EDITORIAL.alternatives[slug];
  const cmps = comparisonsFor(slug);
  const mentions = altMentions(slug);
  const topics = topicGuidesFor([slug]);
  const stacks = stacksFeaturing(slug);
  if (!own && !cmps.length && !mentions.length && !topics.length && !stacks.length) return '';
  const items = [];
  if (own) items.push(`<li><a href="${alternativesPath(slug)}">Best ${esc(product.title)} alternatives (${YEAR})</a></li>`);
  cmps.forEach(c => {
    const other = c.a === slug ? c.b : c.a;
    const op = PRODUCTS.find(p => p.slug === other);
    if (op) items.push(`<li><a href="${comparePath(c.a, c.b)}">${esc(product.title)} vs ${esc(op.title)}: which is better?</a></li>`);
  });
  mentions.forEach(x => {
    const pos = (x.alt.picks || []).findIndex(p => p.slug === slug) + 1;
    items.push(`<li>Ranked #${pos} in <a href="${alternativesPath(x.slug)}">best ${esc(x.product.title)} alternatives</a></li>`);
  });
  topics.forEach(g => items.push((GUIDE_JSON.find(x => x.slug === g) || {}).kind === 'explainer' ? `<li>Covered in <a href="/guides/${g}.html">${esc(guideH1(`${g}.html`))}</a></li>` : `<li>Featured in the <a href="/guides/${g}.html">${esc(TOPIC_GUIDES[g].name)} buyer's guide</a></li>`));
  stacks.forEach(r => items.push(`<li>Part of the <a href="${stackPath(r.slug)}">starter software stack for ${esc(r.noun)}</a></li>`));
  return `<div class="editorial-links" style="margin:24px 0;padding:16px 20px;border-radius:8px;background:rgba(59,130,246,.08);border:1px solid rgba(59,130,246,.25);">
        <strong>Deciding on ${esc(product.title)}?</strong>
        <ul style="margin:8px 0 0;padding-left:20px;">
          ${items.join('\n          ')}
        </ul>
      </div>`;
}

// ---------- product titles and meta descriptions ----------
// Built from each product's own facts (category, price, audience) so 500+ pages do not share one
// template. A stored seo.title / seo.description is only used when the record sets seo.custom.
const cleanPrice = s => { const m = /^\$[\d,.]+(?:\s*\/\s*[a-z]+(?:\s*\/\s*[a-z]+)?)?/i.exec(String(s || '').trim()); return m ? m[0].replace(/\s+/g, '') : ''; };
function productSeoTitle(product, catName) {
  const T = product.title, pr = product.pricing && typeof product.pricing === 'object' ? product.pricing : {};
  const kind = catName ? (/(tools|software|services)$/i.test(catName) ? catName : `${catName} Software`) : '';
  const price = cleanPrice(pr.starting_price);
  const candidates = [
    kind && price && `${T}: ${kind}, Pricing from ${price}`,
    kind && pr.free_tier && `${T}: ${kind} with a Free Plan`,
    kind && `${T}: ${kind}, Pricing & Alternatives`,
    kind && price && `${T}: ${kind} from ${price}`,
    kind && `${T}: ${kind} Pricing & Features`,
    kind && `${T}: ${kind} Pricing`,
    kind && `${T}: ${kind}`,
    `${T}: Pricing, Features & Alternatives`,
    `${T}: Pricing & Alternatives`,
  ].filter(Boolean);
  return candidates.find(c => c.length <= 60) || T;
}
function productSeoDescription(product) {
  const T = product.title, pr = product.pricing && typeof product.pricing === 'object' ? product.pricing : {};
  const sentence = s => { s = stripTags(s || '').trim(); return s ? (/[.!?]$/.test(s) ? s : s + '.') : ''; };
  let out = sentence(product.short_description || product.headline);
  if (out && !out.toLowerCase().includes(T.toLowerCase())) out = `${T}: ${out}`;
  if (!out) out = `${T}.`;
  const price = cleanPrice(pr.starting_price), roles = ((product.target_audience || {}).roles || []).slice(0, 2);
  const facts = [
    price ? `Pricing from ${price}${pr.free_trial ? ', free trial available' : ''}.` : pr.free_tier ? 'Free plan available.' : pr.free_trial ? 'Free trial available.' : '',
    roles.length ? `Best for ${roles.join(' and ').toLowerCase()}.` : '',
    product.not_software ? '' : 'See features, pros and cons, and alternatives.',
  ].filter(Boolean);
  for (const f of facts) if ((out + ' ' + f).length <= 158) out += ' ' + f;
  if (out.length > 160) out = out.slice(0, 157).replace(/\s+\S*$/, '').replace(/[,;:]$/, '') + '...';
  return out;
}

// ---------- internal link spreading ----------
// Related blocks used to take the first N products of a category, so a few pages collected
// hundreds of links and most product pages got none. Ring order (start just after the current
// product) gives every product the same number of inbound links from its category peers.
const linkable = p => !badSlug(p.slug) && p.status !== 'defunct';
const ringAfter = (list, slug) => { const i = list.findIndex(p => p.slug === slug); return i === -1 ? list.slice() : list.slice(i + 1).concat(list.slice(0, i)); };
const overlap = (a, b) => (a || []).filter(x => (b || []).includes(x)).length;
const similarity = (a, b) => 2 * overlap(a.categories, b.categories) + overlap((a.target_audience || {}).roles, (b.target_audience || {}).roles) + overlap(a.property_types, b.property_types);
const hashInt = s => parseInt(require('crypto').createHash('sha1').update(String(s)).digest('hex').slice(0, 8), 16);
const integrationNames = p => (p.integrations || []).map(i => typeof i === 'string' ? i : i && i.name).filter(Boolean);
const PRODUCT_BY_NAME = new Map(PRODUCTS.filter(linkable).flatMap(p => [p.title].concat(p.aliases || []).map(n => [n.toLowerCase(), p])));
const INTEGRATED_BY = {};
for (const p of PRODUCTS.filter(linkable)) for (const n of integrationNames(p)) {
  const t = PRODUCT_BY_NAME.get(n.toLowerCase());
  if (t && t.slug !== p.slug && !(INTEGRATED_BY[t.slug] = INTEGRATED_BY[t.slug] || []).includes(p)) INTEGRATED_BY[t.slug].push(p);
}
const EDITORIAL_SLUGS = new Set();
for (const c of EDITORIAL.comparisons || []) { EDITORIAL_SLUGS.add(c.a); EDITORIAL_SLUGS.add(c.b); }
for (const [k, a] of Object.entries(EDITORIAL.alternatives || {})) { EDITORIAL_SLUGS.add(k); (a.picks || []).forEach(x => EDITORIAL_SLUGS.add(x.slug)); }
// Four lesser-known tools from the same category for comparison and alternatives pages.
function alsoConsiderHTML(cat, exclude, seed) {
  if (!cat) return '';
  const pool = PRODUCTS.filter(p => linkable(p) && (cat.products || []).includes(p.slug) && !exclude.has(p.slug) && !EDITORIAL_SLUGS.has(p.slug));
  if (pool.length < 2) return '';
  const start = hashInt(seed) % pool.length;
  const picks = pool.slice(start).concat(pool.slice(0, start)).slice(0, 4);
  return `<div class="similar-section"><h2>Also consider in ${esc(cat.name)}</h2><div class="similar-grid">${picks.map(compactProductCard).join('')}</div></div>`;
}

// Owner (data/ownership.json) and prices on public contract records (data/public-contracts.json).
const readData = f => { const p = path.join(ROOT, f); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };
const OWNER_OF = {};
for (const o of (readData('data/ownership.json') || { owners: [] }).owners) for (const s of o.products) OWNER_OF[s] = OWNER_OF[s] || o;
const CONTRACTS = {};
for (const c of readData('data/public-contracts.json') || []) if (c.slug) (CONTRACTS[c.slug] = CONTRACTS[c.slug] || []).push(c);
function publicPricesHTML(product) {
  const all = (CONTRACTS[product.slug] || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (!all.length) return '';
  const usd = n => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
  return `<div class="pricing-section" id="sec-public-prices"><h2>What public buyers paid for ${esc(product.title)}</h2>
      <p style="font-size:14.5px">From official contract records. Public deals differ from private ones, and many bundle modules or setup. <a href="/guides/cre-software-public-contract-prices.html">All records and how to read them</a>.</p>
      <div class="spec-table-wrap"><table class="spec-table"><thead><tr><th scope="col">Buyer</th><th scope="col">Product</th><th scope="col">Amount</th><th scope="col">Term</th><th scope="col">Covers</th></tr></thead><tbody>${all.slice(0, 6).map(c => `<tr><th scope="row"><a href="${esc(c.url)}" rel="noopener nofollow" target="_blank">${esc(c.buyer)}</a></th><td>${esc(c.product || c.vendor)}</td><td>${usd(c.amount_usd)}</td><td>${esc(c.term_text || 'Not stated')}</td><td>${esc(c.covers || 'Not stated')}</td></tr>`).join('')}</tbody></table></div>${all.length > 6 ? `<p style="font-size:14px;margin:8px 0 0">${all.length - 6} more in the guide.</p>` : ''}</div>`;
}

// ---------- Pricing section on product pages ----------
// Key facts, plan cards (price split into amount and unit, plan features listed), how the starting
// price compares with the category, and for quote-only tools what to ask for plus peers that do publish.
const priceObj = p => (p.pricing && typeof p.pricing === 'object' ? p.pricing : {});
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthYear = d => { const m = /^(\d{4})-(\d{2})/.exec(String(d || '')); return m ? `${MON[+m[2] - 1]} ${m[1]}` : ''; };
const usdFmt = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: n % 1 && n < 100 ? 2 : 0, maximumFractionDigits: n < 100 ? 2 : 0 });
// Same buckets and parsing as the /prices/ index.
const priceKind = s => /\/\s*(user|seat|agent|broker|licen)/i.test(s) ? 'Per user' : /\/\s*(unit|door|property|lot|site|location)/i.test(s) ? 'Per unit or property' : /\/\s*(mo|month)/i.test(s) ? 'Flat monthly' : /\/\s*(yr|year)/i.test(s) ? 'Yearly' : '';
const priceAmount = s => { const m = /\$\s?([\d,]+(?:\.\d+)?)/.exec(s); return m ? parseFloat(m[1].replace(/,/g, '')) : null; };
// 'flat' or 'user' for a US dollar monthly starting price, the two kinds with enough tools to compare.
const cmpKind = s => { s = String(s || ''); if (!/\$/.test(s) || /CAD|AUD|A\$|C\$/.test(s)) return ''; const k = priceKind(s); return k === 'Flat monthly' ? 'flat' : k === 'Per user' && /\/\s*(mo|month)/i.test(s) ? 'user' : ''; };
let PRICE_STATS = null;
function priceStats() {
  if (PRICE_STATS) return PRICE_STATS;
  PRICE_STATS = { all: { flat: [], user: [] }, cat: {} };
  for (const p of PRODUCTS) {
    if (!linkable(p) || p.not_software) continue;
    const sp = priceObj(p).starting_price, k = priceObj(p).currency === 'unclear' ? null : cmpKind(sp), n = k && priceAmount(sp);
    if (!k || !(n > 0)) continue;
    const c = primaryCatOf(p);
    PRICE_STATS.all[k].push(n);
    if (c) ((PRICE_STATS.cat[c.slug] = PRICE_STATS.cat[c.slug] || { flat: [], user: [] })[k]).push(n);
  }
  return PRICE_STATS;
}
const medianOf = a => { const s = a.slice().sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

// "Starting at $1.49 per unit per month" -> { pre: 'From', amt: '$1.49', unit: 'per unit per month' }.
function splitPlanPrice(raw, period) {
  let s = String(raw == null ? '' : raw).trim(), pre = '';
  if (!s || /^(contact|quote|custom|call|request|on request|get a quote|pricing on request|by quote)\b/i.test(s) || /^quote-based$/i.test(s)) return { quote: true };
  const fm = /^(from|starting at|starts at|starting from)\s+/i.exec(s); if (fm) { pre = 'From'; s = s.slice(fm[0].length); }
  let amt = '', rest = s, free = false;
  const free0 = /^(free|\$0(?:\.00)?)(?![\d.,])\b\s*[,:-]?\s*/i.exec(s);
  const money = /^(?:~\s?)?(?:US\$|USD\s?\$?|CA\$|CAD\s?\$?|A\$|AUD\s?\$?|\$|€|£|EUR\s?|GBP\s?)\s?[\d,]+(?:\.\d+)?(?:\s?[kKmM]\b)?/.exec(s);
  const pct = /^~?\s?\d+(?:\.\d+)?(?:\s?(?:-|to)\s?\d+(?:\.\d+)?)?\s?%/.exec(s);
  if (free0) { amt = 'Free'; free = true; rest = s.slice(free0[0].length); }
  else if (money) { amt = money[0].replace(/\s+/g, ' ').trim(); rest = s.slice(money[0].length); }
  else if (pct) { amt = pct[0].replace(/\s+/g, ''); rest = s.slice(pct[0].length); }
  else return { text: s };
  rest = rest.trim().replace(/\/\s*mo\b\.?/gi, '/month').replace(/\/\s*yr\b\.?/gi, '/year');
  const um = /^((?:\/\s*[a-z][a-z-]*|per [a-z][a-z-]*)(?:\s*(?:\/\s*[a-z][a-z-]*|per [a-z][a-z-]*))*)\s*,?\s*/i.exec(rest);
  let unit = um ? um[1].replace(/\s*\/\s*/g, '/') : '', note = um ? rest.slice(um[0].length) : rest;
  if (!unit && !free && period) {
    const pm = /^(monthly|month|annual|annually|yearly|year)\b\s*(.*)$/i.exec(String(period).trim());
    if (pm) { unit = /^(annual|annually|yearly|year)$/i.test(pm[1]) ? '/year' : '/month'; if (pm[2] && !/^or\b/i.test(pm[2])) note = [note, pm[2]].filter(Boolean).join(' '); }
    else if (/^(per |one-time|once)/i.test(period)) unit = String(period).trim();
  }
  return { pre, amt, unit, note: note.trim(), free };
}

const QUOTE_ASKS = {
  'property-management': ['The price per unit or door, and the minimum monthly spend', 'Which modules, such as screening, payments or maintenance, cost extra'],
  'accounting-finance': ['Whether the price is per entity, per user or per transaction', 'Payment, ACH and invoice volume fees'],
  'crm-marketing': ['The price per user, and whether view-only users are free', 'Limits on contacts, emails and data credits'],
  'data-analytics': ['How many seats, markets and property types are included', 'Export, download and API limits'],
  'investment-valuation': ['Whether the price is per user or set by assets under management', 'Which models, templates and data feeds are included'],
  'construction-development': ['Whether the price grows with project count or construction volume', 'Seats for outside partners and subcontractors'],
  'broker-tools': ['The price per agent, and team or office discounts', 'How many lookups or data credits come each month'],
  'site-selection': ['Which markets, trade areas and data layers are included', 'Report, export and API limits'],
  'tenant-experience': ['Whether the price is per building, per square foot or per resident', 'Hardware, installation and support costs'],
  'ai-automation': ['How usage is counted: documents, pages, credits or seats', 'What happens when you go over the included volume'],
  'listing-services': ['Listing, placement or lead fees, and how a lead is counted', 'The contract length for paid placements'],
  'crowdfunding-investing': ['The fees charged to investors and to sponsors, as a percent', 'The minimum investment and how long money is held'],
  'legal-compliance': ['Whether the price is per property, per document or per user', 'Filing, recording or review fees on top'],
  'workplace-space-management': ['Whether the price is per square foot, per building or per seat', 'Sensor or hardware costs, if any'],
  'lending-debt': ['Whether the price is per loan, per user or set by portfolio size', 'Fees to connect your core banking or servicing system'],
  'energy-sustainability': ['Whether the price is per building, per meter or per square foot', 'Whether data collection and filings are included'],
};
const QUOTE_ASKS_COMMON = ['One-time setup, data migration and training fees', 'The contract length, and the cap on price increases at renewal'];

function pricingSectionHTML(product) {
  const pr = priceObj(product), T = esc(product.title), cat = primaryCatOf(product);
  const model = !pr.model || /^contact for pricing$/i.test(pr.model) ? 'Quote-based' : pr.model;
  const plans = (pr.plans || []).filter(x => x && typeof x === 'object' && x.name);
  const parsed = plans.map(x => ({ plan: x, pp: splitPlanPrice(x.price, x.period) }));
  const anyPrice = parsed.some(x => !x.pp.quote);
  const label = pricingLabel(product);
  const published = !!pr.starting_price || pr.free_tier || anyPrice;
  const checked = monthYear(product.last_updated);
  const kind = pr.starting_price ? priceKind(String(pr.starting_price)) : '';

  const facts = [
    ['Starting price', published ? (pr.starting_price ? String(pr.starting_price).replace(/\s*\([^)]*\)\s*$/, '') || pr.starting_price : (pr.free_tier ? 'Free plan' : 'See plans')) : 'Not published', pr.starting_price],
    ['Pricing model', model],
    kind && ['Charged', kind],
    ['Free trial', pr.free_trial ? 'Yes' : 'No'],
    ['Free plan', pr.free_tier ? 'Yes' : 'No'],
    (pr.billing_options || []).length && ['Billing', pr.billing_options.length > 2 ? `${pr.billing_options.slice(0, -1).join(', ')} or ${pr.billing_options.slice(-1)}` : pr.billing_options.join(' or ')],
  ].filter(Boolean);
  const factsHTML = `<dl class="pz-facts">${facts.map(([k, v, full]) => `<div class="pz-fact"><dt>${esc(k)}</dt><dd${v === 'Yes' ? ' class="yes"' : ''} title="${esc(full || v)}">${esc(v)}</dd></div>`).join('')}</dl>`;

  const featList = x => { const f = (x.features || x.includes || []).filter(s => typeof s === 'string' && s.trim()); if (!f.length) return ''; const show = f.slice(0, 8);
    return `<ul class="pz-feat">${show.map(i => `<li>${esc(i)}</li>`).join('')}${f.length > show.length ? `<li class="pz-more">and ${f.length - show.length} more</li>` : ''}</ul>`; };
  let plansHTML = '';
  if (plans.length && anyPrice) {
    plansHTML = `<div class="pz-plans">${parsed.map(({ plan, pp }) => `<div class="pz-plan">
        <div class="pz-name">${esc(plan.name)}</div>
        <div class="pz-price">${pp.quote ? '<span class="pz-amt q">Custom quote</span>' : pp.text ? `<span class="pz-amt t">${esc(pp.text)}</span>` : `${pp.pre ? `<span class="pz-pre">${esc(pp.pre)}</span>` : ''}<span class="pz-amt">${esc(pp.amt)}</span>${pp.unit ? `<span class="pz-unit">${esc(pp.unit)}</span>` : ''}`}</div>
        ${pp.note ? `<div class="pz-note">${esc(pp.note)}</div>` : ''}
        ${plan.description ? `<p class="pz-desc">${esc(plan.description)}</p>` : ''}
        ${featList(plan)}
      </div>`).join('')}</div>`;
  } else if (plans.length) {
    // Named plans, none with a price: one list instead of a row of identical "Contact" cards.
    plansHTML = `<div class="pz-tiers"><div class="pz-tiers-h">${plans.length === 1 ? 'One plan, priced on quote' : `${plans.length} plans, all priced on quote`}</div>${plans.map(x => { const f = (x.features || x.includes || []).filter(s => typeof s === 'string');
      return `<div class="pz-tier"><div class="pz-tname">${esc(x.name)}</div><div class="pz-tdesc">${esc(x.description || f.join(', ') || '')}</div></div>`; }).join('')}</div>`;
  } else if (pr.starting_price) {
    const pp = splitPlanPrice(pr.starting_price);
    plansHTML = pp.amt ? `<div class="pz-plans pz-one"><div class="pz-plan"><div class="pz-name">Starting price</div><div class="pz-price">${pp.pre ? `<span class="pz-pre">${esc(pp.pre)}</span>` : ''}<span class="pz-amt">${esc(pp.amt)}</span>${pp.unit ? `<span class="pz-unit">${esc(pp.unit)}</span>` : ''}</div>${pp.note ? `<div class="pz-note">${esc(pp.note)}</div>` : ''}</div></div>` : '';
  }

  // How the starting price sits against others in the category (or the whole directory).
  let contextHTML = '';
  const ck = pr.currency === 'unclear' ? null : cmpKind(pr.starting_price), n = ck && priceAmount(String(pr.starting_price));
  if (n > 0) {
    const st = priceStats(); let pool = cat && st.cat[cat.slug] ? st.cat[cat.slug][ck] : [], where = cat ? `in ${esc(cat.name)}` : '';
    let scope = cat;
    if (pool.length < 6) { pool = st.all[ck]; where = 'across the directory'; scope = null; }
    if (pool.length >= 6) {
      // Ends of the bar are the 5th and 95th percentiles, so one odd listing does not stretch it.
      const srt = pool.slice().sort((a, b) => a - b), q = f => srt[Math.min(srt.length - 1, Math.max(0, Math.round(f * (srt.length - 1))))];
      const med = medianOf(pool), lo = q(0.05), hi = q(0.95);
      const rel = n < med * 0.9 ? 'below' : n > med * 1.1 ? 'above' : 'close to';
      const per = ck === 'user' ? ' per user' : '';
      const pos = v => Math.max(0, Math.min(100, Math.round(100 * (Math.log(v) - Math.log(lo)) / ((Math.log(hi) - Math.log(lo)) || 1))));
      contextHTML = `<div class="pz-context"><p>${T} starts at <strong>${usdFmt(n)}${per} a month</strong>, ${rel} the middle ${ck === 'user' ? 'per-user' : 'flat monthly'} starting price ${where}: <strong>${usdFmt(med)}</strong> across ${pool.length} tools.</p>
        <div class="pz-range" aria-hidden="true"><span class="pz-track"></span><i class="pz-med" style="left:${pos(med)}%"></i><b class="pz-dot" style="left:${pos(n)}%"></b></div>
        <div class="pz-scale" aria-hidden="true"><span>Lower</span><span>Higher</span><em style="left:${Math.max(16, Math.min(84, pos(med)))}%">Middle ${usdFmt(med)}</em></div>
        <p class="pz-sub"><a href="/prices/${scope ? `#${scope.slug}` : ''}">Every published price${scope ? ` in ${esc(scope.name)}` : ' in the directory'}</a></p></div>`;
    }
  }

  // Quote-only: what to ask for, and tools in the same category that publish a price.
  let quoteHTML = '';
  if (!published) {
    const asks = (cat && QUOTE_ASKS[cat.slug] || []).concat(QUOTE_ASKS_COMMON);
    const mine = new Set(product.categories || []), roles = new Set((product.target_audience || {}).roles || []);
    const peers = cat ? PRODUCTS.filter(p => p.slug !== product.slug && linkable(p) && !p.not_software && priceObj(p).starting_price && (primaryCatOf(p) || {}).slug === cat.slug)
      .map(p => ({ p, s: 2 * (p.categories || []).filter(c => mine.has(c)).length + ((p.target_audience || {}).roles || []).filter(r => roles.has(r)).length, h: hashInt(product.slug + p.slug) }))
      .sort((a, b) => b.s - a.s || a.h - b.h).slice(0, 4).map(x => x.p) : [];
    const contracts = (CONTRACTS[product.slug] || []).length;
    quoteHTML = `<div class="pz-quote">
        <p class="pz-lead"><strong>${T} does not publish prices.</strong> Ask for a written quote.${contracts ? ` Contract amounts paid by public buyers are listed below.` : ' For a sense of real deal sizes, see <a href="/guides/cre-software-public-contract-prices.html">what public agencies pay for CRE software</a>.'}</p>
        <div class="pz-cols${peers.length ? '' : ' pz-solo'}">
          <div><h3 class="pz-h">What to ask for in the quote</h3><ul class="pz-ask">${asks.map(a => `<li>${esc(a)}</li>`).join('')}</ul></div>
          ${peers.length ? `<div><h3 class="pz-h">Published prices in ${esc(cat.name)}</h3><div class="pz-peers">${peers.map(p => `<a class="pz-peer" href="${productPath(p.slug)}"><span class="pz-logo">${logoHTML(p, 26)}</span><b>${esc(p.title)}</b><span class="pp" title="${esc(priceObj(p).starting_price)}">${esc(String(priceObj(p).starting_price).replace(/\s*\([^)]*\)\s*$/, '') || priceObj(p).starting_price)}</span></a>`).join('')}</div><p class="pz-sub"><a href="/prices/#${cat.slug}">All published prices in ${esc(cat.name)}</a></p></div>` : ''}
        </div>
      </div>`;
  }

  return `<section class="pricing-section pz" id="sec-pricing">
    <div class="pz-head"><h2>${T} Pricing</h2>${checked ? `<span class="pz-checked">Checked ${checked}</span>` : ''}</div>
    ${factsHTML}
    ${plansHTML}
    ${contextHTML}
    ${quoteHTML}
    ${published ? `<p class="pz-foot">Prices come from ${T}'s own pages${checked ? ` as of ${checked}` : ''}. Minimums, add-ons and setup fees can apply, and vendors change prices without notice, so confirm with ${T} before you buy.</p>` : ''}
  </section>`;
}

function renderProductPage(product) {
  const slug = product.slug;
  const canonical = `${BASE}${productPath(slug)}`;
  const seo = product.seo || {};
  const isDefunct = product.status === 'defunct';
  const isEcosystem = !!product.not_software;
  const title = isDefunct
    ? `What Happened to ${product.title}? History & Alternatives`
    : isEcosystem
      ? `${product.title}: What They Do & Related CRE Software`
      : (seo.custom && seo.title) || productSeoTitle(product, (product.categories || [])[0]);
  const description = seo.custom && seo.description ? stripTags(seo.description).slice(0, 300) : productSeoDescription(product);

  const pricing = priceObj(product);
  const company = product.company || {};
  const ta = product.target_audience || {};
  const siteUrl = externalUrl(product.url);
  const outUrl = externalUrl(product.affiliate_url || product.url);
  const outRel = product.affiliate_url ? 'sponsored noopener' : 'noopener';

  const badges = [];
  if (pricing.free_trial) badges.push('<span class="badge-hero badge-hero-free">Free trial</span>');
  if (pricing.free_tier) badges.push('<span class="badge-hero badge-hero-free">Free tier</span>');
  if (product.is_verified) badges.push('<span class="badge-hero badge-hero-verified"><svg class="pi" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1.2l1.6 1.2 2-.1.6 1.9 1.6 1.2-.6 1.9.6 1.9-1.6 1.2-.6 1.9-2-.1L8 14.8l-1.6-1.2-2 .1-.6-1.9-1.6-1.2.6-1.9-.6-1.9 1.6-1.2.6-1.9 2 .1z"/><path fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M5.4 8.2l1.8 1.8 3.4-3.6"/></svg>Verified</span>');
  if (product.is_featured) badges.push('<span class="badge-hero badge-hero-top"><i class="pd" aria-hidden="true"></i>Featured</span>');

  // Ratings from the old enrichment runs have no verifiable source; until the
  // directory has a real review source, neither stars nor aggregateRating ship.
  const ratingHTML = '';

  const statsItems = [
    { label: 'Starting Price', value: pricingLabel(product) },
    { label: 'Best For', value: (ta.roles || []).join(', ') || 'CRE Professionals' },
    { label: 'Company Size', value: (ta.company_sizes || []).join(', ') || 'All sizes' },
    { label: 'Deployment', value: (product.deployment || []).join(', ') || 'Cloud' },
    { label: 'Property Types', value: (ta.property_types || product.property_types || []).join(', ') || 'All types' }
  ];

  const cats = (product.categories || []).map(c => {
    const cs = categoryByName(c);
    return cs ? `<a href="${categoryPath(cs.slug)}" class="badge badge-accent">${esc(c)}</a>` : `<span class="badge badge-accent">${esc(c)}</span>`;
  }).join(' ');

  const hasPros = product.pros && product.pros.length;
  const hasCons = product.cons && product.cons.length;
  const prosConsHTML = (hasPros || hasCons) ? `<div class="proscons">
    ${hasPros ? `<div class="proscons-col"><h3 class="pros-title">✓ Pros</h3>${product.pros.map(p => `<div class="proscons-item"><span class="icon-pro">✓</span>${esc(p)}</div>`).join('')}</div>` : ''}
    ${hasCons ? `<div class="proscons-col"><h3 class="cons-title">✗ Cons</h3>${product.cons.map(c => `<div class="proscons-item"><span class="icon-con">✗</span>${esc(c)}</div>`).join('')}</div>` : ''}
  </div>` : '';

  const audienceHTML = (ta.roles && ta.roles.length) || (ta.company_sizes && ta.company_sizes.length) || (ta.property_types && ta.property_types.length) ? `
    <div class="audience-section">
      <h3>Who This Is For</h3>
      <div class="audience-grid">
        ${ta.roles && ta.roles.length ? `<div class="audience-item"><div class="audience-label">Roles</div><div class="audience-tags">${ta.roles.map(r => `<span class="badge">${esc(r)}</span>`).join('')}</div></div>` : ''}
        ${ta.company_sizes && ta.company_sizes.length ? `<div class="audience-item"><div class="audience-label">Company Size</div><div class="audience-tags">${ta.company_sizes.map(s => `<span class="badge">${esc(s)}</span>`).join('')}</div></div>` : ''}
        ${ta.property_types && ta.property_types.length ? `<div class="audience-item"><div class="audience-label">Property Types</div><div class="audience-tags">${ta.property_types.map(t => `<span class="badge">${esc(t)}</span>`).join('')}</div></div>` : ''}
      </div>
    </div>` : '';

  const fg = product.feature_groups || [];
  const featuresHTML = fg.length ? `<div class="features-section" id="sec-features">
    <h2>${esc(product.title)} Features</h2>
    ${fg.map((g, i) => `<div class="feature-group${i === 0 ? ' open' : ''}">
      <button class="feature-group-toggle" onclick="this.parentElement.classList.toggle('open')">
        <span>${esc(g.name)}</span>
        <span class="fg-count">${(g.features || []).length} features</span>
        <span class="fg-arrow">▸</span>
      </button>
      <div class="feature-group-body">
        ${(g.features || []).map(f => `<div class="feature-row">
          <span class="feature-name">✦ ${esc(f.name)}</span>
          ${f.description ? `<span class="feature-desc">${esc(f.description)}</span>` : ''}
        </div>`).join('')}
      </div>
    </div>`).join('')}
  </div>` : '';

  const pricingHTML = isDefunct || isEcosystem ? '' : pricingSectionHTML(product);

  // Developer access: documented API / MCP / feed access from the vendor's own docs (product.api).
  const api = product.api && product.api.docs_url ? product.api : null;
  const apiHTML = api ? `<div class="integrations-section dev-access" id="sec-developer"><h3>Developer access</h3>
        <p style="margin:0;font-size:14.5px;line-height:1.6">${esc((api.access || []).join(', '))}${api.how ? `. ${esc(api.how)}.` : '.'}
        <a href="${esc(api.docs_url)}" target="_blank" rel="noopener">Vendor docs →</a>${api.mcp_docs_url && api.mcp_docs_url !== api.docs_url ? ` · <a href="${esc(api.mcp_docs_url)}" target="_blank" rel="noopener">MCP setup →</a>` : ''}</p>
        ${fs.existsSync(path.join(ROOT, 'guides', 'agent-ready-cre-data.html')) ? `<p style="margin:6px 0 0;font-size:13.5px;opacity:.8">Compare data access across vendors in the <a href="/guides/agent-ready-cre-data.html">agent-ready CRE data guide</a>.</p>` : ''}
      </div>` : '';

  const integrationsHTML = product.integrations && product.integrations.length
    ? `<div class="integrations-section"><h3>Integrations</h3><div class="integrations-list">${product.integrations.map(i => {
        const name = typeof i === 'string' ? i : i.name;
        const cat = typeof i === 'object' && i.category ? ` <small>(${esc(i.category)})</small>` : '';
        const listed = PRODUCT_BY_NAME.get(String(name).toLowerCase());
        return listed && listed.slug !== slug
          ? `<a class="integration-badge" href="${productPath(listed.slug)}">${esc(name)}${cat}</a>`
          : `<span class="integration-badge">${esc(name)}${cat}</span>`;
      }).join('')}</div></div>` : '';
  const integratedBy = (INTEGRATED_BY[slug] || []).slice().sort((a, b) => a.title.localeCompare(b.title));
  const integratedByHTML = integratedBy.length
    ? `<div class="integrations-section"><h3>Tools that integrate with ${esc(product.title)}</h3><div class="integrations-list">${integratedBy.slice(0, 24).map(p => `<a class="integration-badge" href="${productPath(p.slug)}">${esc(p.title)}</a>`).join('')}</div></div>` : '';

  const companyHTML = (company.founded || company.headquarters || company.employees || OWNER_OF[slug]) ? `<div class="company-info" id="sec-company">
    <h2>Company Info</h2>
    <div class="company-info-grid">
      ${company.name ? `<div class="company-info-item"><div class="ci-label">Company</div><div class="ci-value">${esc(company.name)}</div></div>` : ''}
      ${OWNER_OF[slug] ? `<div class="company-info-item"><div class="ci-label">Owner</div><div class="ci-value"><a href="/who-owns-cre-software/">${esc(OWNER_OF[slug].owner)}</a></div></div>` : ''}
      ${company.founded ? `<div class="company-info-item"><div class="ci-label">Founded</div><div class="ci-value">${esc(company.founded)}</div></div>` : ''}
      ${company.headquarters ? `<div class="company-info-item"><div class="ci-label">Headquarters</div><div class="ci-value">${esc(company.headquarters)}</div></div>` : ''}
      ${company.employees ? `<div class="company-info-item"><div class="ci-label">Employees</div><div class="ci-value">${esc(company.employees)}</div></div>` : ''}
      ${company.funding ? `<div class="company-info-item"><div class="ci-label">Funding</div><div class="ci-value">${esc(company.funding)}</div></div>` : ''}
    </div>
    ${isDefunct ? '' : `<a href="${esc(outUrl)}" target="_blank" rel="${outRel}" class="company-link">Visit ${esc(product.title)} →</a>`}
  </div>` : '';

  // Related tools carousels + similar grid
  let relatedHTML = '';
  const usedSlugs = new Set([slug]);
  (product.categories || []).slice(0, 2).forEach(cat => {
    const related = ringAfter(PRODUCTS.filter(p => linkable(p) && (p.categories || []).includes(cat)), slug).filter(p => !usedSlugs.has(p.slug));
    if (related.length === 0) return;
    const items = related.slice(0, 10);
    const id = 'carousel-' + slugify(cat);
    const cards = items.map(p => { usedSlugs.add(p.slug); return compactProductCard(p); }).join('');
    relatedHTML += `<div class="carousel-group"><h3>${esc(cat)}</h3><div class="carousel-wrapper">
      <button class="carousel-btn prev" onclick="scrollCarousel('${id}',-1)">‹</button>
      <div class="carousel-track" id="${id}">${cards}</div>
      <button class="carousel-btn next" onclick="scrollCarousel('${id}',1)">›</button>
    </div></div>`;
  });

  let similarHTML = '', similarPicks = [];
  const primaryCat = (product.categories || [])[0];
  if (primaryCat) {
    // Closest matches by shared categories, roles and property types; ties fall back to ring order
    // (offset past the carousel's window) so the picks differ from page to page.
    const ring = ringAfter(PRODUCTS.filter(p => linkable(p) && (p.categories || []).includes(primaryCat)), slug);
    const similar = ring.slice(10).concat(ring.slice(0, 10)).filter(p => p.slug !== slug)
      .map((p, i) => ({ p, i, s: similarity(product, p) })).sort((x, y) => y.s - x.s || x.i - y.i).slice(0, 4).map(x => x.p);
    similarPicks = similar;
    if (similar.length) {
      similarHTML = `<div class="similar-section"><h2>Similar Products</h2><div class="similar-grid">${similar.map(compactProductCard).join('')}</div></div>`;
    }
  }

  // Popular comparisons: this product's own, else top comparisons from its category
  const ownComps = comparisonsFor(slug);
  const catComps = ownComps.length ? [] : (EDITORIAL.comparisons || []).filter(c => {
    const A = PRODUCTS.find(p => p.slug === c.a);
    const B = PRODUCTS.find(p => p.slug === c.b);
    return (A && A.primary_category === product.primary_category) || (B && B.primary_category === product.primary_category);
  });
  const comps = (ownComps.length ? ownComps : catComps).slice(0, 3);
  const popularCompsHTML = comps.length ? `<div class="popular-comparisons" style="margin:32px 0 0">
        <h2 style="margin:0 0 14px">Popular Comparisons</h2>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px">
          ${comps.map(comparisonCard).join('')}
        </div>
      </div>` : '';

  const primaryCatObj = primaryCat ? categoryByName(primaryCat) : null;

  // Screenshots: captured from the vendor's public site by scripts/screenshot.js (see docs/SCREENSHOTS.md).
  const shots = (product.screenshots || []).map(s => typeof s === 'string' ? { src: s } : s).filter(s => s && s.src);
  const shotHost = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  // Phone screenshots are tall and narrow: show them at their own size instead of stretching them to the gallery width.
  const portrait = s => { const d = imageSize(s.src); return d && d.h > d.w ? d : null; };
  const screenshotsHTML = shots.length ? `<div class="screenshot-gallery" id="sec-screenshots">
        <h2>${esc(product.title)} Screenshots</h2>
        <div class="screenshot-scroll">${shots.map((s, i) => `<figure class="screenshot-figure${portrait(s) ? ' is-phone' : ''}"><a href="${esc(s.src)}" target="_blank" rel="noopener"><img src="${esc(s.src)}" alt="${esc(s.alt || s.caption || `${product.title} screenshot ${i + 1}`)}" width="${portrait(s)?.w || 1280}" height="${portrait(s)?.h || 800}" loading="lazy"></a>${s.caption ? `<figcaption>${esc(s.caption)}</figcaption>` : ''}</figure>`).join('')}</div>
        <p class="screenshot-credit">Images from ${esc(shotHost(shots[0].source_url || product.url) || product.title)}${shots[0].captured ? `, captured ${fmtDate(shots[0].captured)}` : ''}.</p>
      </div>` : '';

  // Only listings rechecked in full against the vendor's own pages (rechecked) carry a visible date.
  // The date shown is last_updated, so later vendor edits through the portal move it forward too.
  const updatedOn = product.rechecked && product.last_updated ? String(product.last_updated).slice(0, 10) : '';

  const softwareLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "name": product.title,
    "url": canonical,
    // A closed product's old domain can end up with a stranger, so it is never offered as the product's site.
    ...(isDefunct ? {} : { "sameAs": siteUrl }),
    "description": stripTags(product.short_description || product.headline || ''),
    "applicationCategory": primaryCat || "BusinessApplication",
    "operatingSystem": (product.deployment || []).join(', ') || 'Web'
  };
  if (updatedOn) softwareLd.dateModified = updatedOn;
  if (shots.length) softwareLd.screenshot = shots.map(s => BASE + s.src);
  if (pricing.starting_price) {
    // First US dollar figure only: "$74/month ($888/year)" is 74, and CAD, A$ or euro prices get no USD offer.
    // Nor does a "$" price whose vendor never says which dollar (pricing.currency "unclear").
    const sp = String(pricing.starting_price);
    const usd = pricing.currency === 'unclear' || /\bCAD\b|A\$|€/.test(sp) ? null : /\$\s?([\d,]+(?:\.\d+)?)/.exec(sp);
    const num = /^Free\b/.test(sp) ? '0' : usd ? usd[1].replace(/,/g, '') : '';
    if (num) softwareLd.offers = { "@type": "Offer", "price": num, "priceCurrency": "USD" };
  } else if (pricing.free_tier) {
    softwareLd.offers = { "@type": "Offer", "price": "0", "priceCurrency": "USD" };
  }


  // Answers to the questions people search for, each with the vendor page it came from (product.answers).
  // A later edit to the listing, such as a new price from the vendor portal, hides them until they are checked again.
  const answersStale = String(product.last_updated || '').slice(0, 10) > String(product.answers_checked || '');
  const answers = isDefunct || answersStale ? [] : (product.answers || []).filter(a => a.q && a.a);
  if (answersStale && (product.answers || []).length) console.warn(`answers hidden until rechecked: ${slug}`);
  const answersHTML = answers.length ? `
      <div class="description-section product-answers" id="sec-answers">
        <h2>What people ask about ${esc(product.title)}</h2>
        ${answers.map(a => `<h3>${esc(a.q)}</h3>
        <p>${esc(a.a)}${/^https:\/\//.test(a.source || '') ? ` <a href="${esc(a.source)}" target="_blank" rel="noopener">Source</a>` : ''}</p>`).join('\n        ')}
      </div>` : '';
  const asksPrice = answers.some(a => /\b(cost|price|prices|pricing)\b/i.test(a.q));

  // FAQ derived strictly from structured fields
  const faqItems = [];
  if (!isDefunct && !isEcosystem) {
    if (asksPrice) { /* answered above, in more detail */ }
    else if (pricing.starting_price) faqItems.push({ question: `How much does ${product.title} cost?`, answer: `${product.title} pricing starts at ${pricing.starting_price}.${pricing.free_trial ? ' A free trial is available.' : ''}${pricing.free_tier ? ' A free tier is available.' : ''}` });
    else faqItems.push({ question: `How much does ${product.title} cost?`, answer: `${product.title} does not publish pricing; it is ${(pricing.model || 'quote-based').toLowerCase()}.${pricing.free_trial ? ' A free trial is available.' : ''}${pricing.free_tier ? ' A free tier is available.' : ''} Contact the vendor for a quote.` });
    if ((ta.roles || []).length) faqItems.push({ question: `Who is ${product.title} for?`, answer: `${product.title} is built for ${ta.roles.join(', ')}${(ta.property_types || []).length ? `, working with ${ta.property_types.join(', ').toLowerCase()} properties` : ''}.` });
    if (primaryCat) faqItems.push({ question: `What are alternatives to ${product.title}?`, answer: `Popular ${primaryCat.toLowerCase()} alternatives include ${(answers.length ? similarPicks.slice(0, 3) : PRODUCTS.filter(p => p.slug !== slug && (p.categories || [])[0] === primaryCat).slice(0, 3)).map(p => p.title).join(', ') || 'other tools in the category'}.${EDITORIAL.alternatives && EDITORIAL.alternatives[slug] ? ` See the full list of ${product.title} alternatives.` : ''}` });
  }
  const faqBlockHTML = faqItems.length ? faqHTMLBlock(faqItems, `${product.title} FAQ`) : '';

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": "Home", "item": BASE + '/' },
      ...(primaryCatObj ? [{ "@type": "ListItem", "position": 2, "name": primaryCat, "item": BASE + categoryPath(primaryCatObj.slug) }] : []),
      { "@type": "ListItem", "position": primaryCatObj ? 3 : 2, "name": product.title, "item": canonical }
    ]
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${headHTML({ title, description, canonical, og: ogCard(`img/og/products/${slug}.jpg`, `${product.title} screenshot from ${product.title}'s website`), jsonLd: faqItems.length || answers.length ? [softwareLd, breadcrumbLd, faqLd(answers.map(a => ({ question: a.q, answer: a.a })).concat(faqItems))] : [softwareLd, breadcrumbLd] })}
</head>
<body>
  ${navHTML('directory')}
  <div class="product-detail">
    <div class="container">
      <div class="breadcrumbs">
        <a href="/">Home</a> /
        ${primaryCatObj ? `<a href="${categoryPath(primaryCatObj.slug)}">${esc(primaryCat)}</a> / ` : ''}
        ${esc(product.title)}
      </div>

      <div class="product-hero">
       <div class="ph-main">
        <div class="logo-large">${logoHTML(product, 64, false)}</div>
        <div class="hero-content">
          <h1>${esc(product.title)}</h1>
          <div class="headline">${esc(product.headline || product.short_description || '')}</div>
          ${product.disclosure ? `<div class="disclosure-line" style="margin:10px 0">Disclosure: ${esc(product.disclosure)}</div>` : ''}
          ${product.status_note ? `<div class="status-note" style="margin:10px 0;padding:8px 14px;border-radius:6px;background:rgba(243,156,18,.12);border:1px solid rgba(243,156,18,.35);font-size:14px;">ℹ️ ${esc(product.status_note)}</div>` : ''}
          ${isEcosystem ? `<div class="ecosystem-note" style="margin:10px 0;padding:8px 14px;border-radius:6px;background:rgba(59,130,246,.12);border:1px solid rgba(59,130,246,.35);font-size:14px;">🏛️ Ecosystem listing: ${esc(product.title)} is ${esc(product.entity_type || 'a company in the CRE ecosystem')}, not a software product.</div>` : ''}
          ${ratingHTML}
          <div class="hero-badges">${badges.join('')} ${cats}</div>${updatedOn ? `
          <p class="hero-updated">Last updated <time datetime="${updatedOn}">${fmtDate(updatedOn)}</time></p>` : ''}
          <div class="hero-actions">
            ${isDefunct
              ? `<a href="#sec-alternatives" class="cta-btn">See Alternatives →</a>`
              : `<a href="${esc(outUrl)}" target="_blank" rel="${outRel}" class="cta-btn">Visit Website →</a>
            <a href="/compare.html" class="cta-btn cta-btn-outline">Compare</a>`}
          </div>
        </div>
        ${heroAwards(product)}
       </div>
       <div class="stats-bar">
        ${statsItems.map(s => `<div class="stat-item"><div class="stat-label">${esc(s.label)}</div><div class="stat-value" title="${esc(s.value)}">${esc(s.value)}</div></div>`).join('')}
       </div>
      </div>
${answersHTML}
      <div class="description-section" id="sec-overview">
        <h2>About ${esc(product.title)}</h2>
        <div class="product-description">${esc(product.description || '').replace(/\n/g, '<br>')}</div>
      </div>
      ${screenshotsHTML}${prosConsHTML}
      ${audienceHTML}
      ${featuresHTML}
      ${pricingHTML}
      ${publicPricesHTML(product)}
      ${apiHTML}${integrationsHTML}${integratedByHTML}
      ${companyHTML}
      ${faqBlockHTML}

      ${editorialBoxHTML(product)}
      <div class="bottom-cta">
        ${isDefunct ? '' : `<a href="${esc(outUrl)}" target="_blank" rel="${outRel}" class="cta-btn">Visit ${esc(product.title)} →</a>`}
        <a href="${PORTAL ? `${PORTAL}/?claim=${product.slug}` : `mailto:hello@cresoftware.tech?subject=${encodeURIComponent('Listing update: ' + product.title)}`}" class="claim-link">${PORTAL ? 'Work here? Update this listing' : 'Submit a correction or claim this listing'}</a>
      </div>
      ${product.affiliate_url ? `<p style="font-size:12.5px;opacity:.65;margin:8px 0 0;">Disclosure: outbound links for this product are partner links. Partner relationships never change how a product is described.</p>` : ''}

      ${similarHTML}
      ${popularCompsHTML}
      ${relatedHTML ? `<div class="related-section" id="sec-alternatives"><h2>${esc(product.title)} Alternatives &amp; Related Tools</h2>${relatedHTML}</div>` : ''}

      ${isDefunct || isEcosystem || !productBadges(product).length ? '' : `<details class="badge-embed" style="margin:36px 0 0;font-size:13.5px;">
        <summary style="cursor:pointer;opacity:.7;">Work at ${esc(product.title)}? Get your badge${topPlacement(product) ? 's' : ''}</summary>
        <div style="margin:12px 0 0;padding:14px 16px;border:1px dashed rgba(128,128,160,.4);border-radius:8px;">
          <p style="margin:0 0 10px;">Add a badge to your website. It links straight to this listing.</p>
          ${productBadges(product).map(b => `<p style="margin:0 0 6px;display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;"><img src="/badges/${b.seal.file}" alt="${esc(b.alt)}" width="${SEAL_W}" height="${SEAL_H}"><img src="/badges/${b.file}" alt="${esc(b.alt)}" width="${b.w}" height="${BADGE_H}"></p>
          ${b.top ? `<p style="margin:0 0 6px;font-size:13px;">Ranked #${b.top.rank} of ${b.top.total} in the <a href="/guides/${b.top.guide}.html">${esc(b.top.name)} guide</a>.</p>` : ''}
          <pre style="overflow-x:auto;background:rgba(128,128,160,.12);padding:10px 12px;border-radius:6px;font-size:12px;white-space:pre-wrap;word-break:break-all;margin:0 0 14px;">${esc(sealSnippet(product, b))}\n\n${esc(badgeSnippet(product, b))}</pre>`).join('\n          ')}
          <p style="margin:0;font-size:13px;"><a href="/badges/?p=${slug}">How badges work</a> · <a href="/advertise.html">Featured placement</a></p>
        </div>
      </details>`}
    </div>
  </div>
  ${footerHTML()}
  <script src="/js/app.js"></script>
  <script>initNav();initBackToTop();initNavSearch();</script>${PORTAL && !isDefunct && !isEcosystem ? `
  <template id="listing" data-slug="${slug}" data-hosts="${[...new Set([siteUrl, outUrl].filter(Boolean).map(u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } }).filter(Boolean))].join(',')}"></template>` : ''}
</body>
</html>`;
}

// ---------- category pages ----------
function renderCategoryPage(slug, cat) {
  const canonical = `${BASE}${categoryPath(slug)}`;
  const title = cat.seo_title || `Best ${cat.name} Software for Commercial Real Estate (${YEAR}) | CRE Software Directory`;
  const description = stripTags(cat.seo_description || `${cat.description} Browse and compare ${cat.product_count} ${cat.name.toLowerCase()} tools for CRE.`).slice(0, 300);
  const ed = cat.editorial || {};

  const products = PRODUCTS.filter(p => (cat.products || []).includes(p.slug))
    .sort((a, b) => ((b.featured_partner ? 2 : 0) + (b.is_featured ? 1 : 0)) - ((a.featured_partner ? 2 : 0) + (a.is_featured ? 1 : 0)) || a.title.localeCompare(b.title));
  const guideFile = path.join(ROOT, 'guides', `${slug}.html`);
  const guideLink = fs.existsSync(guideFile) ? `/guides/${slug}.html` : null;

  const editorialHTML = ed.intro ? `<div class="container"><div class="editorial-intro">${ed.intro.split('\n').filter(p => p.trim()).map(p => `<p>${esc(p)}</p>`).join('')}</div>
    ${ed.what_to_look_for && ed.what_to_look_for.length ? `<div class="editorial-criteria"><h2>What to Look For in ${esc(cat.name)} Software</h2><div class="criteria-grid">${ed.what_to_look_for.map(c => `<div class="criteria-card"><h3>${esc(c.title)}</h3><p>${esc(c.description)}</p></div>`).join('')}</div></div>` : ''}</div>` : '';

  const faqHTML = ed.faq && ed.faq.length ? `<section class="section"><div class="container"><h2>Frequently Asked Questions</h2><div class="faq-list">${ed.faq.map(f => `<details class="faq-item"><summary>${esc(f.question)}</summary><p>${esc(f.answer)}</p></details>`).join('')}</div>${ed.buyer_tip ? `<div class="buyer-tip"><strong>💡 Buyer Tip:</strong> ${esc(ed.buyer_tip)}</div>` : ''}</div></section>` : '';

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      "name": `${cat.name} Software`,
      "description": cat.description,
      "numberOfItems": products.length,
      "itemListElement": products.slice(0, 25).map((p, i) => ({
        "@type": "ListItem", "position": i + 1, "url": BASE + productPath(p.slug), "name": p.title
      }))
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "Home", "item": BASE + '/' },
        { "@type": "ListItem", "position": 2, "name": cat.name, "item": canonical }
      ]
    }
  ];
  if (ed.faq && ed.faq.length) {
    jsonLd.push({ "@context": "https://schema.org", "@type": "FAQPage", "mainEntity": ed.faq.map(f => ({ "@type": "Question", "name": f.question, "acceptedAnswer": { "@type": "Answer", "text": f.answer } })) });
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${headHTML({ title, description, canonical, og: photoOg(slug), preload: PHOTOS[slug] ? photoPreload(PHOTOS[slug]) : '', jsonLd: PHOTOS[slug] ? jsonLd.concat([photoLd(PHOTOS[slug])]) : jsonLd })}
</head>
<body>
  ${navHTML('directory')}
  <section class="category-header${PHOTOS[slug] ? ' has-photo' : ''}"${PHOTOS[slug] ? photoVars(PHOTOS[slug]) : ''}>
    <div class="container">
      <div class="breadcrumbs"><a href="/">Home</a> / ${esc(cat.name)}</div>
      <div class="category-hero-row">
        <div>
          <h1>${esc(cat.name)} Software for Commercial Real Estate</h1>
          <p>${esc(cat.description)}</p>
          <div class="cat-stats"><strong>${products.length}</strong> tools in this category${guideLink ? ` · <a href="${guideLink}">Read the buyer's guide →</a>` : ''}</div>
        </div>
      </div>
      ${PHOTOS[slug] ? `<p class="photo-credit">${photoCredit(PHOTOS[slug])}</p>` : ''}
    </div>
  </section>
  ${editorialHTML}
  ${(() => {
    const partners = products.filter(p => p.featured_partner);
    if (!partners.length) return '';
    return `<section class="section" style="padding-bottom:0">
    <div class="container">
      <div style="display:flex;align-items:baseline;gap:10px;margin-bottom:12px;">
        <h2 style="margin:0;font-size:18px;">Featured</h2>
        <span style="font-size:12px;opacity:.6;">Paid placement</span>
      </div>
      <div class="product-grid">
        ${partners.map(productCard).join('\n')}
      </div>
    </div>
  </section>`;
  })()}
  ${(() => {
    // Free tools and data-written guides that belong to this category.
    const tools = FREE_TOOLS.DATA.tools.filter(t => t.categories.includes(slug)), topics = Object.keys(TOPIC_GUIDES).filter(g => TOPIC_GUIDES[g].category === slug && fs.existsSync(path.join(ROOT, 'guides', `${g}.html`)));
    const parts = [topics.length ? `<strong>Guides by job:</strong> ${topics.map(g => `<a href="/guides/${g}.html">${esc(TOPIC_GUIDES[g].name)}</a>`).join(' · ')}` : '', tools.length ? `<strong>Free tools:</strong> ${tools.map(t => `<a href="${FREE_TOOLS.toolPath(t.slug)}">${esc(t.name)}</a>`).join(' · ')}` : ''].filter(Boolean);
    return parts.length ? `<div class="container" style="margin-top:8px">${parts.map(p => `<p style="font-size:15px;margin:0 0 8px">${p}</p>`).join('')}</div>` : '';
  })()}
  <section class="section">
    <div class="container">
      <div class="filter-bar" data-filter-bar>
        <span class="filter-label">Filter:</span>
        <button class="filter-chip" data-filter="trial">Free trial</button>
        <button class="filter-chip" data-filter="free">Free tier</button>
        <button class="filter-chip" data-filter="price">Published pricing</button>
        <span class="filter-count" data-filter-count></span>
        <label class="sort-label">Sort:
          <select data-sort><option value="prominence">Most known</option><option value="az">A–Z</option></select>
        </label>
      </div>
      <div class="product-grid" data-filterable-grid>
        ${products.map(productCard).join('\n')}
      </div>
    </div>
  </section>
  ${faqHTML}
  ${(() => {
    const ce = editorialForCategory(cat);
    if (!ce.alts.length && !ce.cmps.length) return '';
    return `<section class="section section-alt">
    <div class="container">
      <h2>Switching or shortlisting ${esc(cat.name)} tools?</h2>
      <p style="opacity:.75;margin:-8px 0 20px">Editorial guides for the tools buyers in this category compare most.</p>
      <div class="editorial-grid">
        ${ce.alts.length ? `<div><h3>Alternatives guides</h3>${linkList(ce.alts.map(altLink))}</div>` : ''}
        ${ce.cmps.length ? `<div><h3>Head-to-head comparisons</h3>${linkList(ce.cmps.map(cmpLink))}</div>` : ''}
      </div>
    </div>
  </section>`;
  })()}
  <section class="section">
    <div class="container">
      <h2>Browse Other Categories</h2>
      <div class="footer-cat-links" style="display:flex;flex-wrap:wrap;gap:12px">
        ${Object.values(CATEGORIES).filter(c => c.slug !== slug).map(c => `<a href="${categoryPath(c.slug)}" class="badge badge-accent">${esc(c.name)}</a>`).join('')}
      </div>
    </div>
  </section>
  ${footerHTML()}
  <script src="/js/app.js"></script>
  <script>initNav();initBackToTop();initNavSearch();</script>
</body>
</html>`;
}

// ---------- alternatives pages ----------
function altRelatedHTML(slug, product) {
  const cat = primaryCatOf(product);
  const own = cmpEntries().filter(x => x.cmp.a === slug || x.cmp.b === slug);
  const pickSlugs = new Set(((EDITORIAL.alternatives[slug] || {}).picks || []).map(p => p.slug));
  const amongPicks = cmpEntries().filter(x => !own.includes(x) && pickSlugs.has(x.cmp.a) && pickSlugs.has(x.cmp.b));
  const cmps = own.concat(amongPicks).slice(0, 8);
  let siblings = cat ? altsSorted().filter(x => x.slug !== slug && (cat.products || []).includes(x.slug)) : [];
  if (siblings.length < 3) siblings = siblings.concat(altsSorted().filter(x => x.slug !== slug && !siblings.includes(x)).slice(0, 6 - siblings.length));
  siblings = siblings.slice(0, 8);
  const guide = cat ? guideFor(cat.slug) : null;
  return `<div class="related-editorial">
        ${cmps.length ? `<h2>Head-to-head comparisons</h2>${linkList(cmps.map(cmpLink))}` : ''}
        ${siblings.length ? `<h2>More alternatives guides</h2>${linkList(siblings.map(altLink))}<p style="font-size:14px;margin:8px 0 0"><a href="/alternatives/">All alternatives guides →</a></p>` : ''}
        <h2>Keep browsing</h2>
        <ul class="link-list">
          ${cat ? `<li><a href="${categoryPath(cat.slug)}">All ${esc(cat.name)} software</a></li>` : ''}
          ${guide && cat ? `<li><a href="${guide}">${esc(cat.name)} buyer's guide</a></li>` : ''}
          <li><a href="/compare.html">Compare any two tools side by side</a></li>
        </ul>
      </div>`;
}

function renderAlternativesPage(slug, alt) {
  const product = PRODUCTS.find(p => p.slug === slug);
  if (!product) return null;
  const canonical = `${BASE}${alternativesPath(slug)}`;
  const cat = primaryCatOf(product);
  const picks = (alt.picks || []).map(x => ({ ...x, product: PRODUCTS.find(p => p.slug === x.slug) })).filter(x => x.product);
  const title = `Best ${product.title} Alternatives & Competitors (${YEAR}) | CRE Software Directory`;
  const description = `Looking for an alternative to ${product.title}? We compare ${picks.length} competitors on pricing, features, and fit so you can pick the right replacement.`;
  const jsonLd = [
    articleLd(`Best ${product.title} Alternatives (${YEAR})`, canonical, description),
    { "@context": "https://schema.org", "@type": "ItemList",
      "name": `Best ${product.title} Alternatives`, "numberOfItems": picks.length,
      "itemListElement": picks.map((x, i) => ({ "@type": "ListItem", "position": i + 1, "url": BASE + productPath(x.slug), "name": x.product.title })) },
    { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": "Home", "item": BASE + '/' },
      ...(cat ? [{ "@type": "ListItem", "position": 2, "name": cat.name, "item": BASE + categoryPath(cat.slug) }] : []),
      { "@type": "ListItem", "position": cat ? 3 : 2, "name": product.title, "item": BASE + productPath(slug) },
      { "@type": "ListItem", "position": cat ? 4 : 3, "name": `${product.title} Alternatives`, "item": canonical }] }
  ];
  if (alt.faq && alt.faq.length) jsonLd.push(faqLd(alt.faq));
  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${headHTML({ title, description, canonical, ogType: 'article', og: cat ? photoOg(cat.slug) : null, jsonLd })}
</head>
<body>
  ${navHTML('directory')}
  <div class="product-detail">
    <div class="container">
      <div class="breadcrumbs"><a href="/">Home</a> / ${cat ? `<a href="${categoryPath(cat.slug)}">${esc(cat.name)}</a> / ` : ''}<a href="${productPath(slug)}">${esc(product.title)}</a> / Alternatives</div>
      <h1>Best ${esc(product.title)} Alternatives (${YEAR})</h1>
      ${updatedLine()}
      <div class="description-section">${(alt.intro || '').split('\n\n').map(p => `<p>${esc(p)}</p>`).join('')}</div>
      ${disclosureHTML([product].concat(picks.map(x => x.product)))}
      <div class="similar-section"><h2>${esc(product.title)} and its alternatives at a glance</h2>
        <div class="spec-table-wrap alt-glance"><table class="spec-table">
          <thead><tr><th scope="col">Tool</th><th scope="col">Starting price</th><th scope="col">Free trial</th><th scope="col">Best for</th><th scope="col">Deployment</th></tr></thead>
          <tbody>
          ${[{ product, self: true }].concat(picks).map(x => { const q = x.product, pr = q.pricing && typeof q.pricing === 'object' ? q.pricing : null;
            return `<tr${x.self ? ' class="spec-self"' : ''}><th scope="row"><a class="spec-product" href="${productPath(q.slug)}"><span class="product-logo">${logoHTML(q, 32)}</span><span>${esc(q.title)}</span></a></th><td>${esc(pricingLabel(q))}</td><td>${pr ? (pr.free_trial ? 'Yes' : 'No') : '<span class="cmp-na">Not listed</span>'}</td><td>${esc(((q.target_audience || {}).roles || []).slice(0, 2).join(', ')) || '<span class="cmp-na">Not listed</span>'}</td><td>${esc((q.deployment || []).join(', ')) || '<span class="cmp-na">Not listed</span>'}</td></tr>`; }).join('\n          ')}
          </tbody>
        </table></div>
      </div>
      <div class="similar-section"><h2>Top ${esc(product.title)} Alternatives</h2>
        ${picks.map((x, i) => `<div style="margin:0 0 18px;padding:18px 20px;border:1px solid rgba(128,128,160,.25);border-radius:9px;">
          <div style="display:flex;align-items:center;gap:12px;margin-bottom:8px;">
            <span style="font-weight:700;opacity:.5;">${i + 1}.</span>
            <div class="product-logo" style="width:40px;height:40px">${logoHTML(x.product, 40)}</div>
            <h3 style="margin:0;"><a href="${productPath(x.slug)}">${esc(x.product.title)}</a></h3>${vendorLinks(x.product)}
          </div>
          <p style="margin:0 0 8px;">${esc(x.product.short_description || x.product.headline || '')}</p>
          <p style="margin:0;"><strong>Why pick it over ${esc(product.title)}:</strong> ${esc(x.reason)}</p>
          ${EDITORIAL.alternatives[x.slug] ? `<p style="margin:8px 0 0;font-size:13.5px;"><a href="${alternativesPath(x.slug)}">Not sold on ${esc(x.product.title)} either? See its alternatives →</a></p>` : ''}
        </div>`).join('')}
      </div>
      ${faqHTMLBlock(alt.faq)}
      ${alsoConsiderHTML(primaryCatOf(product), new Set([slug].concat((alt.picks || []).map(p => p.slug))), slug)}
      ${altRelatedHTML(slug, product)}
      <div class="bottom-cta">
        <a href="${productPath(slug)}" class="cta-btn cta-btn-outline">Read our ${esc(product.title)} review</a>
        <a href="/compare.html" class="claim-link">Compare any two tools side by side</a>
      </div>
    </div>
  </div>
  ${footerHTML()}
  <script src="/js/app.js"></script>
  <script>initNav();initBackToTop();initNavSearch();</script>
</body>
</html>`;
}

// ---------- alternatives hub ----------
function renderAlternativesIndex() {
  const entries = altsSorted();
  const canonical = `${BASE}/alternatives/`;
  const title = `Best Alternatives to Popular CRE Software (${YEAR}) | CRE Software Directory`;
  const description = `Ranked alternatives to ${entries.length} widely used commercial real estate platforms, including ${entries.slice(0, 4).map(e => e.product.title).join(', ')}. Independent picks with reasons and caveats.`;
  const groups = {};
  for (const e of entries) { const c = primaryCatOf(e.product); const k = c ? c.name : 'Other'; (groups[k] = groups[k] || { cat: c, items: [] }).items.push(e); }
  const ordered = Object.entries(groups).sort((x, y) => y[1].items.length - x[1].items.length || x[0].localeCompare(y[0]));
  const card = e => `<a class="product-card product-card-link" href="${alternativesPath(e.slug)}" style="display:block">
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px"><div class="product-logo" style="width:36px;height:36px">${logoHTML(e.product, 36)}</div><h3 style="margin:0;font-size:16px">Best ${esc(e.product.title)} alternatives</h3></div>
          <div class="tagline">${(e.alt.picks || []).length} alternatives compared. ${esc(firstSentence(e.alt.intro, 140))}</div>
        </a>`;
  const jsonLd = [
    { "@context": "https://schema.org", "@type": "ItemList", "name": "Alternatives guides for CRE software", "numberOfItems": entries.length,
      "itemListElement": entries.map((e, i) => ({ "@type": "ListItem", "position": i + 1, "url": BASE + alternativesPath(e.slug), "name": `Best ${e.product.title} alternatives` })) },
    { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": "Home", "item": BASE + '/' },
      { "@type": "ListItem", "position": 2, "name": "Alternatives guides", "item": canonical }] }
  ];
  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${headHTML({ title, description, canonical, og: photoOg('alternatives'), preload: PHOTOS.alternatives ? photoPreload(PHOTOS.alternatives) : '', jsonLd: PHOTOS.alternatives ? jsonLd.concat([photoLd(PHOTOS.alternatives)]) : jsonLd })}
</head>
<body>
  ${navHTML('directory')}
  <section class="category-header${PHOTOS.alternatives ? ' has-photo' : ''}"${PHOTOS.alternatives ? photoVars(PHOTOS.alternatives) : ''}>
    <div class="container">
      <div class="breadcrumbs"><a href="/">Home</a> / Alternatives guides</div>
      <h1>Best Alternatives to Popular CRE Software</h1>
      <p>Outgrowing a platform, or priced out of one? Each guide ranks the strongest replacements for a widely used tool, explains who each pick suits, and names the trade-off. Independent editorial; no vendor pays for a ranking.</p>
      <div class="cat-stats"><strong>${entries.length}</strong> guides</div>
      ${PHOTOS.alternatives ? `<p class="photo-credit">${photoCredit(PHOTOS.alternatives)}</p>` : ''}
    </div>
  </section>
  <section class="section">
    <div class="container">
      ${ordered.map(([name, g]) => `<h2 style="margin:0 0 14px;font-size:20px">${esc(name)}${g.cat ? ` <a href="${categoryPath(g.cat.slug)}" style="font-size:13px;font-weight:400">Browse all ${esc(name)} tools →</a>` : ''}</h2>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px;margin-bottom:36px">
        ${g.items.map(card).join('\n        ')}
      </div>`).join('\n      ')}
      <p style="font-size:14.5px">Want a head-to-head instead? See <a href="/compare.html">all comparisons</a>, or <a href="/compare.html">compare any two tools</a> yourself.</p>
    </div>
  </section>
  ${footerHTML()}
  <script src="/js/app.js"></script>
  <script>initNav();initBackToTop();initNavSearch();</script>
</body>
</html>`;
}

// ---------- comparison pages ----------
function renderComparisonPage(cmp) {
  const A = PRODUCTS.find(p => p.slug === cmp.a);
  const B = PRODUCTS.find(p => p.slug === cmp.b);
  if (!A || !B) return null;
  const canonical = `${BASE}${comparePath(cmp.a, cmp.b)}`;
  const title = `${A.title} vs ${B.title} (${YEAR}): Which Is Better? | CRE Software Directory`;
  const description = cmp.one_liner || `${A.title} vs ${B.title}: side-by-side comparison of pricing, features, and fit for commercial real estate teams.`;
  // Spec rows. Rows whose two values match carry data-same so "Show differences only" can hide them.
  const na = '<span class="cmp-na">Not listed</span>';
  const row = (label, va, vb, html = false) => {
    if (!va && !vb) return '';
    const f = v => v ? (html ? v : esc(v)) : na;
    const same = String(va || '').toLowerCase() === String(vb || '').toLowerCase();
    return `<tr${same ? ' data-same="1"' : ''}><th scope="row">${esc(label)}</th><td>${f(va)}</td><td>${f(vb)}</td></tr>`;
  };
  const cmpHead = p => `<th scope="col"><a class="cmp-product" href="${productPath(p.slug)}"><span class="product-logo">${logoHTML(p)}</span><span>${esc(p.title)}</span></a>${vendorLinks(p)}</th>`;
  const pm = p => (p.pricing && typeof p.pricing === 'object' ? p.pricing : {});
  const yesNo = (p, k) => typeof p.pricing === 'object' && p.pricing ? (p.pricing[k] ? 'Yes' : 'No') : '';
  const co = p => (p.company || {});
  const intNames = p => (p.integrations || []).map(i => typeof i === 'string' ? i : (i && i.name) || '').map(x => x.trim()).filter(Boolean);
  const intCell = p => { const n = intNames(p); return n.length ? n.slice(0, 6).join(', ') + (n.length > 6 ? `, and ${n.length - 6} more` : '') : ''; };
  const sharedInts = intNames(A).filter(x => intNames(B).some(y => y.toLowerCase() === x.toLowerCase()));
  const listCell = items => items.length ? `<ul class="cmp-list">${items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  const featureAreas = p => (p.feature_groups || []).map(g => g && g.name).filter(Boolean).slice(0, 4);
  const propTypes = p => ((p.property_types && p.property_types.length ? p.property_types : (p.target_audience || {}).property_types) || []).slice(0, 6).join(', ');
  const ta = p => (p.target_audience || {});
  const prosCons = p => `<div class="proscons-col"><h3>${esc(p.title)}</h3>
    ${(p.pros || []).slice(0, 4).map(x => `<div class="proscons-item"><span class="icon-pro">✓</span>${esc(x)}</div>`).join('')}
    ${(p.cons || []).slice(0, 3).map(x => `<div class="proscons-item"><span class="icon-con">✗</span>${esc(x)}</div>`).join('')}</div>`;
  const cat = primaryCatOf(A);
  const jsonLd = [
    articleLd(`${A.title} vs ${B.title} (${YEAR})`, canonical, description),
    { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": "Home", "item": BASE + '/' },
      { "@type": "ListItem", "position": 2, "name": "Compare", "item": BASE + '/compare.html' },
      { "@type": "ListItem", "position": 3, "name": `${A.title} vs ${B.title}`, "item": canonical }]
    }
  ];
  if (cmp.faq && cmp.faq.length) jsonLd.push(faqLd(cmp.faq));
  const relatedHTML = (() => {
    const alts = [A, B].filter(p => EDITORIAL.alternatives && EDITORIAL.alternatives[p.slug]).map(p => `<a href="${alternativesPath(p.slug)}">Best ${esc(p.title)} alternatives</a>`);
    const others = cmpEntries().filter(x => x.cmp !== cmp && (x.cmp.a === A.slug || x.cmp.b === A.slug || x.cmp.a === B.slug || x.cmp.b === B.slug)).slice(0, 8);
    const guide = cat ? guideFor(cat.slug) : null;
    return `<div class="related-editorial">
        ${alts.length ? `<h2>Still deciding?</h2>${linkList(alts)}` : ''}
        ${others.length ? `<h2>Related comparisons</h2>${linkList(others.map(cmpLink))}` : ''}
        <h2>Keep browsing</h2>
        <ul class="link-list">
          ${cat ? `<li><a href="${categoryPath(cat.slug)}">All ${esc(cat.name)} software</a></li>` : ''}
          ${guide && cat ? `<li><a href="${guide}">${esc(cat.name)} buyer's guide</a></li>` : ''}
          ${topicGuidesFor([A.slug, B.slug]).map(g => `<li><a href="/guides/${g}.html">${esc(TOPIC_GUIDES[g].name)} buyer's guide</a></li>`).join('')}
          <li><a href="/alternatives/">All alternatives guides</a></li>
          <li><a href="/compare.html">All comparisons</a></li>
        </ul>
      </div>`;
  })();
  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${headHTML({ title, description, canonical, ogType: 'article', og: cat ? photoOg(cat.slug) : null, jsonLd })}
</head>
<body>
  ${navHTML('compare')}
  <div class="product-detail">
    <div class="container">
      <div class="breadcrumbs"><a href="/">Home</a> / <a href="/compare.html">Compare</a> / ${esc(A.title)} vs ${esc(B.title)}</div>
      <h1>${esc(A.title)} vs ${esc(B.title)}: Which Is Better in ${YEAR}?</h1>
      ${updatedLine()}
      <p style="font-size:18px;">${esc(cmp.one_liner || '')}</p>
      ${disclosureHTML([A, B])}
      <label class="cmp-diff-toggle"><input type="checkbox" id="cmp-diff"> Show differences only</label>
      <div class="cmp-table-wrap"><table class="cmp-table" id="cmp-table">
        <thead><tr><td></td>${cmpHead(A)}${cmpHead(B)}</tr></thead>
        <tbody>
          ${row('Starting price', pricingLabel(A), pricingLabel(B))}
          ${row('Pricing model', pm(A).model || A.pricing_model, pm(B).model || B.pricing_model)}
          ${row('Free trial', yesNo(A, 'free_trial'), yesNo(B, 'free_trial'))}
          ${row('Free plan', yesNo(A, 'free_tier'), yesNo(B, 'free_tier'))}
          ${row('Best for', (ta(A).roles || []).slice(0, 3).join(', '), (ta(B).roles || []).slice(0, 3).join(', '))}
          ${row('Company size', (ta(A).company_sizes || []).join(', '), (ta(B).company_sizes || []).join(', '))}
          ${row('Property types', propTypes(A), propTypes(B))}
          ${row('Feature areas', listCell(featureAreas(A)), listCell(featureAreas(B)), true)}
          ${row('Integrations', intCell(A), intCell(B))}
          ${sharedInts.length ? `<tr class="cmp-shared"><th scope="row">Both integrate with</th><td colspan="2">${esc(sharedInts.join(', '))}</td></tr>` : ''}
          ${row('Deployment', (A.deployment || []).join(', '), (B.deployment || []).join(', '))}
          ${row('Primary category', A.primary_category && categoryBySlug(A.primary_category) ? categoryBySlug(A.primary_category).name : '', B.primary_category && categoryBySlug(B.primary_category) ? categoryBySlug(B.primary_category).name : '')}
          ${row('Founded', co(A).founded ? String(co(A).founded) : '', co(B).founded ? String(co(B).founded) : '')}
          ${row('Headquarters', co(A).headquarters || co(A).hq, co(B).headquarters || co(B).hq)}
        </tbody>
      </table></div>
      <p style="font-size:13.5px"><a href="/compare.html?a=${cmp.a}&b=${cmp.b}">Customize this comparison →</a></p>
      <div class="description-section"><h2>Our Verdict</h2>${(cmp.verdict || '').split('\n\n').map(p => `<p>${esc(p)}</p>`).join('')}</div>
      <div class="proscons">${prosCons(A)}${prosCons(B)}</div>
      ${faqHTMLBlock(cmp.faq)}
      ${alsoConsiderHTML(primaryCatOf(A), new Set([A.slug, B.slug]), cmp.a + cmp.b)}
      ${relatedHTML}
      <div class="bottom-cta">
        <a href="${productPath(A.slug)}" class="cta-btn cta-btn-outline">${esc(A.title)} profile</a>
        <a href="${productPath(B.slug)}" class="cta-btn cta-btn-outline">${esc(B.title)} profile</a>
      </div>
    </div>
  </div>
  ${footerHTML()}
  <script src="/js/app.js"></script>
  <script>initNav();initBackToTop();initNavSearch();initCategoryFilters();initCmpDiff();</script>
</body>
</html>`;
}

// ---------- starter software stacks by role (data/stacks.json) ----------
// Each role lists tools in three tiers (start / add / skip) with a monthly cost normalized from the
// vendor's published price. Lean total = start tier; fuller total = start tier minus anything an
// "add" item replaces, plus the add tier. Items without a published price (monthly_usd null) are
// listed but never totaled. scripts/check-stacks.js recomputes the totals from the data.
const stackPath = slug => slug ? `/starter-stacks/${slug}/` : '/starter-stacks/';
const usd = n => '$' + (Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const stackItemCost = it => it && it.cost && typeof it.cost.monthly_usd === 'number' ? it.cost.monthly_usd : null;
const stackProduct = slug => PRODUCTS.find(p => p.slug === slug && !badSlug(p.slug));
const stackTier = (role, t) => ((role.tiers || {})[t] || []).filter(it => {
  if (stackProduct(it.slug)) return true;
  console.warn(`SKIP stack item (unknown slug): ${role.slug} ${t} ${it.slug}`); return false;
});
function stackTotals(role) {
  const cents = n => Math.round(n * 100) / 100;
  const start = stackTier(role, 'start'), add = stackTier(role, 'add');
  const replaced = new Set(add.map(it => it.replaces).filter(Boolean));
  const leanItems = start.filter(it => stackItemCost(it) !== null);
  const fullItems = start.filter(it => !replaced.has(it.slug)).concat(add).filter(it => stackItemCost(it) !== null);
  const sum = items => cents(items.reduce((s, it) => s + stackItemCost(it), 0));
  return {
    lean: sum(leanItems), full: sum(fullItems),
    leanFrom: leanItems.some(it => it.cost.from), fullFrom: fullItems.some(it => it.cost.from),
    excluded: start.concat(add).filter(it => stackItemCost(it) === null),
  };
}
const totalText = (n, from) => `${from ? 'from ' : ''}${usd(n)}`;
// {{lean}} / {{full}} use the current role; {{lean:slug}} / {{full:slug}} name another role.
function fillStackTokens(text, role) {
  return String(text || '').replace(/\{\{(lean|full)(?::([a-z0-9-]+))?\}\}/g, (m, kind, slug) => {
    const r = slug ? (STACKS.roles || []).find(x => x.slug === slug) : role;
    if (!r) { console.warn(`Unknown stack token ${m}`); return m; }
    const t = stackTotals(r);
    return kind === 'lean' ? totalText(t.lean, t.leanFrom) : totalText(t.full, t.fullFrom);
  });
}
// Roles whose start or add tier includes a product (for product-page "Deciding on" links).
const stacksFeaturing = slug => (STACKS.roles || []).filter(r => ['start', 'add'].some(t => ((r.tiers || {})[t] || []).some(it => it.slug === slug)));
const stackPriceText = it => {
  const n = stackItemCost(it), c = it.cost || {};
  if (n === null) return c.note || 'Pricing on request';
  if (n === 0) return 'Free';
  return `${c.from ? 'From ' : ''}${usd(n)}/mo`;
};
function stackCostHTML(it) {
  const c = it.cost || {};
  const src = /^https?:\/\//.test(c.source || '') ? `<a href="${esc(c.source)}" rel="noopener nofollow" target="_blank">vendor pricing page</a>` : '';
  const when = c.checked ? ` Checked ${fmtDate(c.checked)}${src ? ` on the ${src}` : ''}.` : /blocks automated checks/.test(c.basis || '') ? '' : ' Not rechecked against the vendor site.';
  return `<div class="stack-cost"><strong>${esc(stackPriceText(it))}</strong><span>${esc(c.basis || '')}.${when}</span></div>`;
}
function stackAltsHTML(it) {
  const alts = (it.alternatives || []).map(a => typeof a === 'string' ? { slug: a } : a).map(a => ({ ...a, p: stackProduct(a.slug) })).filter(a => a.p);
  if (!alts.length) return '';
  return `<p class="stack-alts"><strong>Alternatives:</strong> ${alts.map(a => `<a href="${productPath(a.slug)}">${esc(a.p.title)}</a>${a.note ? ` (${esc(a.note)})` : ''}`).join('; ')}</p>`;
}
function stackItemHTML(it, tier, role) {
  const p = stackProduct(it.slug);
  let lead = '';
  if (tier === 'add') {
    const prev = it.replaces ? stackTier(role, 'start').find(s => s.slug === it.replaces) : null;
    const swap = prev ? (prev.slug === it.slug ? ` Upgrades the ${esc(prev.plan)} plan above.` : ` Replaces ${esc(stackProduct(prev.slug).title)} in the fuller total.`) : '';
    lead = `<p class="stack-trigger"><strong>Add when</strong> ${esc(it.trigger)}.${swap}</p>`;
  }
  return `<div class="stack-item">
          <div class="stack-item-head">
            <div class="product-logo" style="width:40px;height:40px">${logoHTML(p, 40)}</div>
            <div><h3><a href="${productPath(p.slug)}">${esc(p.title)}</a>${it.plan ? ` <span class="stack-plan">${esc(it.plan)}</span>` : ''}</h3><div class="stack-job">${esc(it.job)}</div></div>
          </div>
          ${lead}
          <p>${esc(tier === 'skip' ? it.reason : it.why)}</p>
          ${stackCostHTML(it)}
          ${stackAltsHTML(it)}
        </div>`;
}
const STACK_TIERS = [
  { key: 'start', id: 'start-with', label: 'Start with', note: 'The essentials for day one. These make up the lean total.' },
  { key: 'add', id: 'add-when', label: 'Add when', note: 'Worth buying once the trigger applies. These, minus anything they replace, make up the fuller total.' },
  { key: 'skip', id: 'skip-until', label: 'Skip until', note: 'Tools newcomers are often sold too early, and what has to be true before they pay off. Not included in either total.' },
];
const stackBreadcrumbLd = (role, canonical) => ({ "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
  { "@type": "ListItem", "position": 1, "name": "Home", "item": BASE + '/' },
  { "@type": "ListItem", "position": 2, "name": "Starter software stacks", "item": BASE + stackPath() },
  ...(role ? [{ "@type": "ListItem", "position": 3, "name": role.title, "item": canonical }] : [])] });
function stackArticleLd(headline, canonical, description, ph) {
  const a = articleLd(headline, canonical, description);
  if (ph) { const { ['@context']: _c, ...img } = photoLd(ph); a.image = img; }
  return a;
}
function stackRelatedHTML(role) {
  const onPage = new Set();
  for (const t of ['start', 'add', 'skip']) for (const it of stackTier(role, t)) {
    onPage.add(it.slug);
    (it.alternatives || []).forEach(a => onPage.add(typeof a === 'string' ? a : a.slug));
  }
  const core = new Set(['start', 'add', 'skip'].flatMap(t => stackTier(role, t).map(it => it.slug)));
  const both = cmpEntries().filter(x => onPage.has(x.cmp.a) && onPage.has(x.cmp.b));
  const one = cmpEntries().filter(x => !both.includes(x) && (core.has(x.cmp.a) || core.has(x.cmp.b)));
  const cmps = both.concat(one).slice(0, 8);
  const alts = altsSorted().filter(x => core.has(x.slug)).slice(0, 8);
  const guides = (role.guides || []).filter(g => fs.existsSync(path.join(ROOT, 'guides', `${g}.html`)));
  const others = (STACKS.roles || []).filter(r => r.slug !== role.slug);
  return `<div class="related-editorial">
        ${guides.length ? `<h2>Buyer's guides for this stack</h2>${linkList(guides.map(g => `<a href="/guides/${g}.html">${esc(guideName(`${g}.html`))} buyer's guide</a>`))}` : ''}
        ${cmps.length ? `<h2>Head-to-head comparisons</h2>${linkList(cmps.map(cmpLink))}` : ''}
        ${alts.length ? `<h2>Alternatives guides</h2>${linkList(alts.map(altLink))}` : ''}
        <h2>Starter stacks for other roles</h2>
        ${linkList(others.map(r => `<a href="${stackPath(r.slug)}">${esc(r.title)}</a>`))}
        <p style="font-size:14px;margin:8px 0 0"><a href="${stackPath()}">All starter stacks and how we built them →</a></p>
      </div>`;
}

function renderStackPage(role) {
  const canonical = `${BASE}${stackPath(role.slug)}`;
  const t = stackTotals(role);
  const ph = PHOTOS[role.photo];
  const title = `${role.seo_title || role.headline} (${YEAR}) | CRE Software Directory`;
  const description = fillStackTokens(role.seo_description, role);
  const faq = (role.faq || []).map(f => ({ question: f.question, answer: fillStackTokens(f.answer, role) }));
  const jsonLd = [stackArticleLd(`${role.headline} (${YEAR})`, canonical, description, ph), stackBreadcrumbLd(role, canonical)];
  if (faq.length) jsonLd.push(faqLd(faq));
  if (ph) jsonLd.push(photoLd(ph));
  const glanceRows = STACK_TIERS.flatMap(tier => stackTier(role, tier.key).map(it => {
    const p = stackProduct(it.slug);
    return `<tr><td>${esc(tier.label)}</td><td class="col-job">${esc(it.job)}</td><th scope="row"><a class="spec-product" href="${productPath(p.slug)}"><span class="product-logo">${logoHTML(p, 32)}</span><span>${esc(p.title)}${it.plan ? ` <span class="stack-plan">${esc(it.plan)}</span>` : ''}</span></a></th><td class="num">${stackItemCost(it) === null ? ((it.cost || {}).note ? 'Not totaled' : 'Pricing on request') : esc(stackPriceText(it))}</td></tr>`;
  }));
  const excludedNames = t.excluded.map(it => stackProduct(it.slug).title);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${headHTML({ title, description, canonical, ogType: 'article', og: photoOg(role.photo), preload: ph ? photoPreload(ph) : '', jsonLd })}
</head>
<body>
  ${navHTML('directory')}
  <section class="category-header${ph ? ' has-photo' : ''}"${ph ? photoVars(ph) : ''}>
    <div class="container">
      <div class="breadcrumbs"><a href="/">Home</a> / <a href="${stackPath()}">Starter stacks</a> / ${esc(role.title)}</div>
      <h1>${esc(role.headline)}</h1>
      <p>${esc(role.intro)}</p>
      <div class="cat-stats">Lean stack <strong>${esc(totalText(t.lean, t.leanFrom))}/mo</strong> · Fuller stack <strong>${esc(totalText(t.full, t.fullFrom))}/mo</strong> · <a href="#monthly-cost">How the totals add up</a></div>
      ${ph ? `<p class="photo-credit">${photoCredit(ph)}</p>` : ''}
    </div>
  </section>
  <div class="product-detail">
    <div class="container">
      ${updatedLine()}
      <div class="description-section"><h2>Who this is for</h2><p>${esc(role.who)}</p></div>
      <div class="editorial-criteria"><h2>Jobs the stack must cover</h2><div class="criteria-grid">${(role.jobs || []).map(j => `<div class="criteria-card"><h3>${esc(j.name)}</h3><p>${esc(j.description)}</p></div>`).join('')}</div></div>
      <div class="similar-section"><h2>The stack at a glance</h2>
        <div class="spec-table-wrap"><table class="spec-table stack-glance">
          <thead><tr><th scope="col">Tier</th><th scope="col" class="col-job">Job</th><th scope="col">Tool</th><th scope="col">Monthly cost</th></tr></thead>
          <tbody>
          ${glanceRows.join('\n          ')}
          </tbody>
          <tfoot>
            <tr><td colspan="2">Lean total (Start with)</td><td class="col-job"></td><td class="num">${esc(totalText(t.lean, t.leanFrom))}/mo</td></tr>
            <tr><td colspan="2">Fuller total (Start with + Add when)</td><td class="col-job"></td><td class="num">${esc(totalText(t.full, t.fullFrom))}/mo</td></tr>
          </tfoot>
        </table></div>
      </div>
      ${STACK_TIERS.map(tier => { const items = stackTier(role, tier.key); return items.length ? `<div class="similar-section" id="${tier.id}"><h2>${esc(tier.label)}</h2><p class="stack-tier-note">${esc(tier.note)}</p>
        ${items.map(it => stackItemHTML(it, tier.key, role)).join('\n        ')}
      </div>` : ''; }).join('\n      ')}
      <div class="description-section" id="monthly-cost"><h2>Monthly cost</h2>
        <div class="stack-totals-grid">
          <div class="stack-total" data-total="lean" data-usd="${t.lean}"><span class="label">Lean stack</span><span class="amount">${esc(totalText(t.lean, t.leanFrom))}/mo</span><span class="sub">Everything under Start with</span></div>
          <div class="stack-total" data-total="full" data-usd="${t.full}"><span class="label">Fuller stack</span><span class="amount">${esc(totalText(t.full, t.fullFrom))}/mo</span><span class="sub">Lean plus every Add when tool, minus what it replaces</span></div>
        </div>
        <p><strong>Assumptions:</strong> ${(role.assumptions || []).map(esc).join('; ')}.</p>
        ${excludedNames.length ? `<p><strong>Not in the totals (no published monthly price):</strong> ${excludedNames.map(esc).join(', ')}. Expect the real cost to be higher if you buy them.</p>` : ''}
        ${t.leanFrom || t.fullFrom ? `<p>"From" means at least one line uses a vendor's starting price, so the total is a floor; quotes usually rise with seats or units.</p>` : ''}
        <p>Totals are rebuilt from each line's published price whenever the site is published, and exclude tax, payment processing, onboarding fees and hardware. <a href="${stackPath()}#method">How we built these stacks</a>.</p>
      </div>
      ${faqHTMLBlock(faq)}
      ${stackRelatedHTML(role)}
      <div class="bottom-cta">
        <a href="${stackPath()}" class="cta-btn cta-btn-outline">Compare stacks for every role</a>
        <a href="/compare.html" class="claim-link">Compare any two tools side by side</a>
      </div>
    </div>
  </div>
  ${footerHTML()}
  <script src="/js/app.js"></script>
  <script>initNav();initBackToTop();initNavSearch();</script>
</body>
</html>`;
}

function renderStacksHub() {
  const hub = STACKS.hub || {};
  const roles = STACKS.roles || [];
  const canonical = `${BASE}${stackPath()}`;
  const ph = PHOTOS['workplace-space-management'];
  const title = `Starter Software Stacks by CRE Role (${YEAR}) | CRE Software Directory`;
  const description = `What to buy first, add later and skip for ${roles.length} commercial real estate roles, with lean and fuller monthly totals built from vendors' published prices.`;
  const faq = (hub.faq || []).map(f => ({ question: f.question, answer: fillStackTokens(f.answer, null) }));
  const jsonLd = [
    stackArticleLd(`Starter Software Stacks by CRE Role (${YEAR})`, canonical, description, ph),
    { "@context": "https://schema.org", "@type": "ItemList", "name": "Starter software stacks by CRE role", "numberOfItems": roles.length,
      "itemListElement": roles.map((r, i) => ({ "@type": "ListItem", "position": i + 1, "url": BASE + stackPath(r.slug), "name": r.headline })) },
    stackBreadcrumbLd(null, canonical),
  ];
  if (faq.length) jsonLd.push(faqLd(faq));
  if (ph) jsonLd.push(photoLd(ph));
  const rows = roles.map(r => { const t = stackTotals(r);
    return `<tr data-role="${r.slug}" data-lean="${t.lean}" data-full="${t.full}"><th scope="row"><a href="${stackPath(r.slug)}">${esc(r.title)}</a></th><td class="col-job">${esc((r.assumptions || [])[0] || '')}</td><td class="num">${esc(totalText(t.lean, t.leanFrom))}/mo</td><td class="num">${esc(totalText(t.full, t.fullFrom))}/mo</td></tr>`; });
  const card = r => { const t = stackTotals(r);
    return `<a class="product-card product-card-link" href="${stackPath(r.slug)}" style="display:block">
          <h3 style="margin:0 0 6px;font-size:16px">${esc(r.title)}</h3>
          <div class="tagline">${esc(firstSentence(r.intro, 150))}</div>
          <p style="margin:10px 0 0;font-size:13.5px"><strong>Lean ${esc(totalText(t.lean, t.leanFrom))}/mo</strong> · Fuller ${esc(totalText(t.full, t.fullFrom))}/mo</p>
        </a>`; };
  const guides = (hub.guides || []).filter(g => fs.existsSync(path.join(ROOT, 'guides', `${g}.html`)));
  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${headHTML({ title, description, canonical, ogType: 'article', og: photoOg('workplace-space-management'), preload: ph ? photoPreload(ph) : '', jsonLd })}
</head>
<body>
  ${navHTML('directory')}
  <section class="category-header${ph ? ' has-photo' : ''}"${ph ? photoVars(ph) : ''}>
    <div class="container">
      <div class="breadcrumbs"><a href="/">Home</a> / Starter stacks</div>
      <h1>Starter Software Stacks by Role</h1>
      <p>${esc(hub.intro)}</p>
      <div class="cat-stats"><strong>${roles.length}</strong> roles · totals from published prices · <a href="#method">How we built these</a></div>
      ${ph ? `<p class="photo-credit">${photoCredit(ph)}</p>` : ''}
    </div>
  </section>
  <div class="product-detail">
    <div class="container">
      ${updatedLine()}
      <div class="description-section"><p>${esc(hub.summary)}</p></div>
      <div class="similar-section"><h2>Monthly cost by role</h2>
        <div class="spec-table-wrap"><table class="spec-table stack-hub-table">
          <thead><tr><th scope="col">Role</th><th scope="col" class="col-job">Sized for</th><th scope="col">Lean stack</th><th scope="col">Fuller stack</th></tr></thead>
          <tbody>
          ${rows.join('\n          ')}
          </tbody>
        </table></div>
        <p class="stack-tier-note" style="margin-top:10px">Lean = the Start with tools. Fuller = lean plus every Add when tool, minus what it replaces. Quote-only tools are listed on each page but not totaled.</p>
      </div>
      <div class="similar-section"><h2>Pick your role</h2>
        <div class="stack-role-grid">
        ${roles.map(card).join('\n        ')}
        </div>
      </div>
      <div class="description-section" id="method"><h2>How we built these</h2>
        ${(hub.methods || []).map(m => `<p>${esc(m)}</p>`).join('\n        ')}
      </div>
      ${faqHTMLBlock(faq)}
      <div class="related-editorial">
        ${guides.length ? `<h2>Buyer's guides</h2>${linkList(guides.map(g => `<a href="/guides/${g}.html">${esc(guideName(`${g}.html`))} buyer's guide</a>`))}` : ''}
        <h2>Keep browsing</h2>
        <ul class="link-list">
          <li><a href="/alternatives/">All alternatives guides</a></li>
          <li><a href="/compare.html">All comparisons</a></li>
          <li><a href="/integrations/">Browse by integration</a></li>
          <li><a href="/about.html">About and methodology</a></li>
        </ul>
      </div>
    </div>
  </div>
  ${footerHTML()}
  <script src="/js/app.js"></script>
  <script>initNav();initBackToTop();initNavSearch();</script>
</body>
</html>`;
}

// ---------- integration hubs ----------
const INTEGRATION_DISPLAY = { 'yardi': 'Yardi', 'zillow': 'Zillow', 'docusign': 'DocuSign', 'salesforce': 'Salesforce', 'mri software': 'MRI Software', 'transunion': 'TransUnion', 'quickbooks': 'QuickBooks', 'sap': 'SAP', 'realpage': 'RealPage', 'realtor.com': 'Realtor.com', 'apartments.com': 'Apartments.com', 'excel': 'Excel', 'plaid': 'Plaid', 'vts': 'VTS', 'argus': 'ARGUS', 'costar': 'CoStar', 'power bi': 'Power BI', 'stripe': 'Stripe', 'google maps': 'Google Maps', 'microsoft 365': 'Microsoft 365', 'snowflake': 'Snowflake', 'oracle': 'Oracle', 'workday': 'Workday', 'microsoft dynamics': 'Microsoft Dynamics', 'netsuite': 'NetSuite', 'sage intacct': 'Sage Intacct', 'microsoft outlook': 'Microsoft Outlook' };

function collectIntegrationHubs(minCount = 4) {
  const map = {};
  for (const p of PRODUCTS) {
    for (const i of (p.integrations || [])) {
      const raw = (typeof i === 'string' ? i : (i && i.name) || '').trim();
      if (!raw) continue;
      const key = raw.toLowerCase();
      (map[key] = map[key] || { key, products: new Set() }).products.add(p.slug);
    }
  }
  return Object.values(map)
    .filter(h => h.products.size >= minCount)
    .map(h => ({ key: h.key, display: INTEGRATION_DISPLAY[h.key] || h.key.replace(/\b\w/g, c => c.toUpperCase()), slug: h.key.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), products: [...h.products].map(s => PRODUCTS.find(p => p.slug === s)).filter(Boolean) }))
    .sort((a, b) => b.products.length - a.products.length);
}

function renderIntegrationHub(hub) {
  const canonical = `${BASE}/integrations/${hub.slug}/`;
  const title = `CRE Software That Integrates With ${hub.display} (${YEAR}) | CRE Software Directory`;
  const description = `${hub.products.length} commercial real estate software tools with a ${hub.display} integration: what they do, who they're for, and how they're priced.`;
  const ps = hub.products, N = ps.length, X = hub.display;
  const pr = p => (p.pricing && typeof p.pricing === 'object' ? p.pricing : {});
  const listNames = (arr, n = 8) => { const t = arr.slice(0, n).map(p => p.title); if (arr.length > n) return t.join(', ') + `, and ${arr.length - n} more`; return t.length > 1 ? t.slice(0, -1).join(', ') + ' and ' + t[t.length - 1] : (t[0] || ''); };
  const self = PRODUCTS.find(p => !badSlug(p.slug) && (p.title.toLowerCase() === hub.key || p.slug.toLowerCase() === hub.slug));
  const byCat = {};
  ps.forEach(p => { const c = primaryCatOf(p); if (c) (byCat[c.slug] = byCat[c.slug] || { cat: c, items: [] }).items.push(p); });
  const cats = Object.values(byCat).sort((a, b) => b.items.length - a.items.length || a.cat.name.localeCompare(b.cat.name));
  const trial = ps.filter(p => pr(p).free_trial), free = ps.filter(p => pr(p).free_tier || pr(p).model === 'Free');
  const quoted = ps.filter(p => pricingLabel(p) === 'Contact for pricing');
  const relatedHubs = HUBS.filter(h => h !== hub).map(h => ({ h, n: h.products.filter(p => ps.includes(p)).length })).filter(x => x.n >= 2).sort((a, b) => b.n - a.n || a.h.display.localeCompare(b.h.display)).slice(0, 8);
  const hubCmps = cmpEntries().filter(x => ps.includes(x.A) || ps.includes(x.B)).sort((x, y) => (ps.includes(y.A) && ps.includes(y.B) ? 1 : 0) - (ps.includes(x.A) && ps.includes(x.B) ? 1 : 0)).slice(0, 8);
  const hubAlts = altsSorted().filter(x => ps.includes(x.product)).slice(0, 8);
  const catSummary = cats.map(c => `${c.cat.name} (${c.items.length})`).join(', ');
  const faq = [
    { question: `Which CRE software integrates with ${X}?`, answer: `${N} tools in the directory list a ${X} integration, including ${listNames(ps)}.` },
    { question: `Which tools with a ${X} integration offer a free trial or free plan?`, answer: (trial.length || free.length)
      ? [trial.length ? `Free trial: ${listNames(trial)}.` : '', free.length ? `Free plan: ${listNames(free)}.` : ''].filter(Boolean).join(' ') + ' Check the vendor site for current terms.'
      : `None of the ${N} tools publish a free trial or free plan. Expect to request a demo or a quote.` },
    cats.length ? { question: `What kinds of CRE software connect to ${X}?`, answer: `By primary category: ${catSummary}.` } : null,
    { question: `Does "integrates with ${X}" mean a two-way sync?`, answer: `Not necessarily. Vendors use the phrase for anything from a certified two-way sync to a scheduled file import. Ask each vendor which records sync, in which direction, how often, and whether the connector costs extra.` }
  ].filter(Boolean);
  const glance = `<p>${N} tools in the directory list a ${esc(X)} integration${cats.length ? `, spread across ${cats.length} ${cats.length === 1 ? 'category' : 'categories'}: ${cats.map(c => `<a href="${categoryPath(c.cat.slug)}">${esc(c.cat.name)}</a> (${c.items.length})`).join(', ')}` : ''}. ${trial.length ? `${trial.length} of them ${trial.length === 1 ? 'offers' : 'offer'} a free trial` : 'None publish a free trial'}${free.length ? `, ${free.length} ${free.length === 1 ? 'has' : 'have'} a free plan` : ''}, and ${quoted.length} ${quoted.length === 1 ? 'is' : 'are'} quote-priced.</p>`
    + (self ? `<p><a href="${productPath(self.slug)}">${esc(self.title)}</a> has its own listing in the directory: ${esc(self.short_description || firstSentence(self.description))}</p>` : '');
  const priceCell = p => { const l = pricingLabel(p), m = pr(p).model || p.pricing_model || ''; return m && m.toLowerCase() !== l.toLowerCase() && !(l === 'Contact for pricing' && /quote|custom|contact/i.test(m)) ? `${l} (${m})` : l; };
  const tableRows = ps.slice().sort((a, b) => a.title.localeCompare(b.title)).map(p => { const c = primaryCatOf(p); const roles = ((p.target_audience || {}).roles || []).slice(0, 2).join(', ');
    return `<tr><th scope="row"><a href="${productPath(p.slug)}">${esc(p.title)}</a></th><td>${c ? `<a href="${categoryPath(c.slug)}">${esc(c.name)}</a>` : ''}</td><td>${esc(priceCell(p))}</td><td>${typeof p.pricing === 'object' && p.pricing ? (p.pricing.free_trial ? 'Yes' : 'No') : ''}</td><td>${esc(roles)}</td></tr>`; }).join('\n          ');
  const jsonLd = [{ "@context": "https://schema.org", "@type": "ItemList", "name": `CRE software that integrates with ${hub.display}`, "numberOfItems": hub.products.length, "itemListElement": hub.products.slice(0, 25).map((p, i) => ({ "@type": "ListItem", "position": i + 1, "url": BASE + productPath(p.slug), "name": p.title })) },
  { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
    { "@type": "ListItem", "position": 1, "name": "Home", "item": BASE + '/' },
    { "@type": "ListItem", "position": 2, "name": `Integrates with ${hub.display}`, "item": canonical }] }, faqLd(faq)];
  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${headHTML({ title, description, canonical, jsonLd })}
</head>
<body>
  ${navHTML('directory')}
  <section class="category-header">
    <div class="container">
      <div class="breadcrumbs"><a href="/">Home</a> / <a href="/integrations/">Integrations</a> / ${esc(hub.display)}</div>
      <h1>CRE Software That Integrates With ${esc(hub.display)}</h1>
      <p>Tools in the directory whose vendors list a ${esc(hub.display)} integration. Always confirm integration depth with the vendor: "integrates with" can mean anything from a certified two-way sync to a CSV import.</p>
      <div class="cat-stats"><strong>${hub.products.length}</strong> tools</div>
    </div>
  </section>
  <section class="section">
    <div class="container">
      <div class="hub-summary">
        <h2>${esc(X)} integrations at a glance</h2>
        ${glance}
        <div class="spec-table-wrap"><table class="spec-table">
          <thead><tr><th scope="col">Tool</th><th scope="col">Category</th><th scope="col">Pricing</th><th scope="col">Free trial</th><th scope="col">Best for</th></tr></thead>
          <tbody>
          ${tableRows}
          </tbody>
        </table></div>
      </div>
      <h2 class="hub-grid-title">All ${N} tools that integrate with ${esc(X)}</h2>
      <div class="product-grid">
        ${hub.products.map(productCard).join('\n')}
      </div>
      ${faqHTMLBlock(faq, `${X} integration FAQ`)}
      <div class="related-editorial">
        ${relatedHubs.length ? `<h2>Often connected alongside ${esc(X)}</h2>${linkList(relatedHubs.map(x => `<a href="/integrations/${x.h.slug}/">${esc(x.h.display)} integrations</a> (${x.n} tools in common)`))}` : ''}
        ${hubCmps.length ? `<h2>Comparisons featuring these tools</h2>${linkList(hubCmps.map(cmpLink))}` : ''}
        ${hubAlts.length ? `<h2>Alternatives guides</h2>${linkList(hubAlts.map(altLink))}` : ''}
        <h2>Keep browsing</h2>
        <ul class="link-list"><li><a href="/integrations/">All integrations</a></li><li><a href="/compare.html">All comparisons</a></li><li><a href="/alternatives/">All alternatives guides</a></li></ul>
      </div>
    </div>
  </section>
  ${footerHTML()}
  <script src="/js/app.js"></script>
  <script>initNav();initBackToTop();initNavSearch();</script>
</body>
</html>`;
}

function renderIntegrationsIndex(hubs) {
  const canonical = `${BASE}/integrations/`;
  const title = `CRE Software by Integration (${YEAR}) | CRE Software Directory`;
  const description = 'Browse commercial real estate software by what it integrates with: Yardi, QuickBooks, Salesforce, DocuSign, and more.';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${headHTML({ title, description, canonical, jsonLd: [] })}
</head>
<body>
  ${navHTML('directory')}
  <section class="category-header">
    <div class="container">
      <div class="breadcrumbs"><a href="/">Home</a> / Integrations</div>
      <h1>Browse CRE Software by Integration</h1>
      <p>Buying software that has to work with your existing stack? Start from the system you already run.</p>
    </div>
  </section>
  <section class="section">
    <div class="container">
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px">
        ${hubs.map(h => `<a class="product-card product-card-link" href="/integrations/${h.slug}/" style="display:block"><h3 style="margin:0 0 4px">${esc(h.display)}</h3><div class="tagline">${h.products.length} tools with this integration</div></a>`).join('\n        ')}
      </div>
    </div>
  </section>
  ${footerHTML()}
  <script src="/js/app.js"></script>
  <script>initNav();initBackToTop();initNavSearch();</script>
</body>
</html>`;
}

// ---------- listing badges ----------
// Every listed product gets /badges/<slug>.svg (its category and the CRE Software name). A product also unlocks one badge
// for each buyer's guide that ranks it: /badges/<slug>-top-<guide>.svg, saying No. 1, Top 3, Top 5 or
// Top 10. /badges/<slug>-top.svg is always its strongest one. Ranks are read from the guides' numbered
// picks, so a badge never claims more than a page does.
const BADGE_DIR = path.join(ROOT, 'badges');
const BADGE_H = 44;
const BRAND = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/brand.json'), 'utf8'));
const logoMark = (c1, c2) => `<path fill="${c1}" d="M4 4h56v16H48v-4H16v32h32v-4h12v16H4z"/><path fill="${c2}" d="M48 20v24a24 24 0 0 1-24-24z"/>`;
let GUIDE_PICKS = null;
function guidePicks() {
  if (GUIDE_PICKS) return GUIDE_PICKS;
  GUIDE_PICKS = {};
  for (const f of guideFiles()) {
    const html = guideHTML(f);
    const heads = [...html.matchAll(/<h3[^>]*>\s*(\d+)\.\s/g)];
    heads.forEach((m, i) => {
      // A pick's section runs to the next numbered pick, or to the next <h2> for the last one.
      const nextH2 = html.indexOf('<h2', m.index);
      const end = i + 1 < heads.length ? heads[i + 1].index : (nextH2 > -1 ? nextH2 : html.length);
      const link = /href="\/products\/([^/"]+)\/"/.exec(html.slice(m.index, end));
      if (!link) return;
      const rank = Number(m[1]), total = heads.length, list = (GUIDE_PICKS[link[1]] = GUIDE_PICKS[link[1]] || []);
      if (list.some(x => x.guide === f.replace('.html', ''))) return;
      // Never a bigger pool than the page shows: fourth of five is Top 5, sixth of six is Top 6.
      list.push({ guide: f.replace('.html', ''), name: guideName(f), rank, total, tier: rank === 1 ? 1 : Math.min(total, [3, 5, 10].find(n => rank <= n) || total) });
    });
  }
  for (const list of Object.values(GUIDE_PICKS)) list.sort((a, b) => a.tier - b.tier || a.rank - b.rank || b.total - a.total || a.name.localeCompare(b.name));
  return GUIDE_PICKS;
}
// One row per guide that has a ranked list, for the badges page.
const rankedGuides = () => { const seen = {}; for (const f of guideFiles()) { const n = [...guideHTML(f).matchAll(/<h3[^>]*>\s*(\d+)\.\s/g)].length; if (n) seen[f] = { guide: f.replace('.html', ''), name: guideName(f), total: n }; } return Object.values(seen).sort((a, b) => a.name.localeCompare(b.name)); };
const badgeEligible = p => p && !badSlug(p.slug) && !['unverifiable', 'defunct'].includes(p.status) && !p.not_software;
// Strongest first; between equals, the product's own main category leads.
const placements = p => [...((badgeEligible(p) && guidePicks()[p.slug]) || [])].sort((a, b) => a.tier - b.tier || (b.guide === p.primary_category) - (a.guide === p.primary_category));
const topPlacement = p => placements(p)[0] || null;
const tierText = t => (t.tier === 1 ? 'No. 1' : `Top ${t.tier}`);

// Helvetica/Arial advance widths (1/1000 em), used to size each badge to its text.
const HELV = (() => {
  const t = { regular: {}, bold: {} };
  const set = (k, chars, ws) => chars.split('').forEach((c, i) => { t[k][c] = ws[i]; });
  set('regular', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', [667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611]);
  set('regular', 'abcdefghijklmnopqrstuvwxyz', [556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500]);
  set('bold', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', [722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611]);
  set('bold', 'abcdefghijklmnopqrstuvwxyz', [556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500]);
  for (const k of ['regular', 'bold']) Object.assign(t[k], { ' ': 278, '&': k === 'bold' ? 722 : 667, '·': 278, '-': 333, '.': 278, ',': 278, '/': 278, '#': 556, "'": 238 });
  for (let d = 0; d <= 9; d++) { t.regular[d] = 556; t.bold[d] = 556; }
  return t;
})();
const textWidth = (s, size, bold, spacing = 0) => [...s].reduce((w, c) => w + (HELV[bold ? 'bold' : 'regular'][c] || 600), 0) / 1000 * size + spacing * Math.max(0, s.length - 1);

// Medal colours per tier: gold for No. 1, silver for Top 3, bronze for Top 5, blue for the rest.
const TIER = {
  1: { hi: '#fff1b8', mid: '#f7b733', lo: '#c27c06', ink: '#3b2500', text: '#ffd98a' },
  3: { hi: '#ffffff', mid: '#cfd6e2', lo: '#8f9ab0', ink: '#1b2134', text: '#dfe5f0' },
  5: { hi: '#ffd9bb', mid: '#d68b55', lo: '#94532a', ink: '#2c1406', text: '#f3c3a0' },
  10: { hi: '#c3ceff', mid: '#6684ff', lo: '#3450d6', ink: '#ffffff', text: '#b3c1ff' },
  listed: { hi: '#8fa5ff', mid: '#4f6ef7', lo: '#2f47b8', ink: '#ffffff', text: '#a9b4d6' },
};
const tierOf = top => (top ? TIER[top.tier] || TIER[10] : TIER.listed);
const gradient = (id, c, x2 = 1, y2 = 1) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${c.hi}"/><stop offset=".55" stop-color="${c.mid}"/><stop offset="1" stop-color="${c.lo}"/></linearGradient>`;

// The strip: 44px tall, sized to its text. A medal tab with a notch on the left, the guide and the
// CRE Software name on the right, over a faint blueprint grid.
function badgeSVG({ kicker, top, label }) {
  const kFs = 9.5, kSp = 0.6, font = 'font-family="Helvetica,Arial,sans-serif"', c = tierOf(top);
  const scale = 11.4 / BRAND.cap, wW = BRAND.wordmark.w * scale, kW = Math.ceil(textWidth(kicker, kFs, true, kSp));
  // Both lines are centred in the dark panel: the guide or category on top, the CRE Software name under it.
  const leftW = top ? 50 : 42, notch = 9, pad = 12, markW = top ? 19 : 0, nameW = markW + wW, inner = Math.max(kW, Math.ceil(nameW));
  const x0 = leftW + notch + pad, W = Math.ceil(x0 + inner + pad), cx = x0 + inner / 2, nameX = cx - nameW / 2;
  label = label || (top ? `${tierText(top)}, ${kicker.toLowerCase()}, CRE Software` : `${kicker.toLowerCase()}, CRE Software`);
  const tab = `M0 0H${leftW}L${leftW + notch} ${BADGE_H / 2}L${leftW} ${BADGE_H}H0Z`;
  const left = top
    ? `<text x="${leftW / 2 + 2}" y="16" text-anchor="middle" ${font} font-size="8.5" font-weight="bold" letter-spacing="1.2" fill="${c.ink}" fill-opacity=".8">${top.tier === 1 ? 'NO.' : 'TOP'}</text>
  <text x="${leftW / 2 + 2}" y="36" text-anchor="middle" ${font} font-size="${top.tier >= 10 ? 19 : 21}" font-weight="bold" fill="${c.ink}">${top.tier}</text>`
    : `<g transform="translate(9,8) scale(0.4375)">${logoMark('#ffffff', '#d6deff')}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${BADGE_H}" viewBox="0 0 ${W} ${BADGE_H}" role="img" aria-label="${esc(label)}">
  <title>${esc(label)}</title>
  <defs>
    <linearGradient id="cb-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#232a52"/><stop offset="1" stop-color="#11142a"/></linearGradient>
    ${gradient('cb-m', c)}
    <pattern id="cb-g" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".7" fill="#ffffff" fill-opacity=".08"/></pattern>
    <clipPath id="cb-c"><rect width="${W}" height="${BADGE_H}" rx="10"/></clipPath>
  </defs>
  <g clip-path="url(#cb-c)">
    <rect width="${W}" height="${BADGE_H}" fill="url(#cb-bg)"/>
    <rect x="${leftW}" width="${W - leftW}" height="${BADGE_H}" fill="url(#cb-g)"/>
    <path d="${tab}" fill="url(#cb-m)"/>
    <path d="M0 0H${Math.round(leftW * 0.62)}L${Math.round(leftW * 0.18)} ${BADGE_H}H0Z" fill="#ffffff" fill-opacity=".16"/>
    <rect width="${W}" height="1" fill="#ffffff" fill-opacity=".14"/>
  </g>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${BADGE_H - 1}" rx="9.5" fill="none" stroke="${c.mid}" stroke-opacity=".55"/>
  ${left}
  <text x="${cx.toFixed(1)}" y="17" text-anchor="middle" ${font} font-size="${kFs}" font-weight="bold" letter-spacing="${kSp}" fill="${c.text}" textLength="${kW}" lengthAdjust="spacingAndGlyphs">${esc(kicker)}</text>
  ${top ? `<g transform="translate(${(nameX - 1).toFixed(1)},23) scale(0.234)">${logoMark('#ffffff', '#6384ff')}</g>` : ''}<path transform="translate(${(nameX + markW).toFixed(1)},36) scale(${scale.toFixed(4)})" fill="#ffffff" d="${BRAND.wordmark.d}"/>
</svg>
`;
}

// The seal: a 120 by 136 shield for a homepage or a pricing page. The rank (or "Listed") in the middle,
// the guide or category under it, and the year on a ribbon in the medal colour (Listed has no ribbon).
const SEAL_W = 120, SEAL_H = 136;
function wrapCaps(text, max, size) {
  for (let fs = size; fs >= 7.5; fs -= 0.5) {
    const lines = [];
    for (const w of text.toUpperCase().split(/\s+/)) {
      const cur = lines.length ? `${lines[lines.length - 1]} ${w}` : w;
      if (lines.length && textWidth(cur, fs, true, 0.5) <= max) lines[lines.length - 1] = cur; else lines.push(w);
    }
    if (lines.length <= 2 && lines.every(l => textWidth(l, fs, true, 0.5) <= max)) return { lines, fs };
  }
  return { lines: [text.toUpperCase().slice(0, 18)], fs: 7.5 };
}
function sealSVG({ top, name, label }) {
  const c = tierOf(top), font = 'font-family="Helvetica,Arial,sans-serif"', cx = SEAL_W / 2, scale = 9 / BRAND.cap, wW = BRAND.wordmark.w * scale, mW = 15;
  const shape = `M14 3H106A11 11 0 0 1 117 14V93Q117 103 108 108L64.5 131.6Q60 134 55.5 131.6L12 108Q3 103 3 93V14A11 11 0 0 1 14 3Z`;
  const big = top ? `${top.tier === 1 ? 'No.' : 'Top'} ${top.tier}` : 'Listed', bigFs = top ? (top.tier >= 10 ? 26 : 28) : 24;
  const sub = wrapCaps(name, 96, 9);
  const lx = cx - (mW + 4 + wW) / 2, dy = top ? 0 : 10; // Listed has no year ribbon, so its text sits lower
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SEAL_W}" height="${SEAL_H}" viewBox="0 0 ${SEAL_W} ${SEAL_H}" role="img" aria-label="${esc(label)}">
  <title>${esc(label)}</title>
  <defs>
    <linearGradient id="cs-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#eef1f8"/></linearGradient>
    ${gradient('cs-m', c, 1, 0)}
    <linearGradient id="cs-top" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#262d59"/><stop offset="1" stop-color="#11142a"/></linearGradient>
    <pattern id="cs-g" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".7" fill="#ffffff" fill-opacity=".1"/></pattern>
    <clipPath id="cs-c"><path d="${shape}"/></clipPath>
  </defs>
  <path d="${shape}" transform="translate(0 2)" fill="#11142a" fill-opacity=".12"/>
  <g clip-path="url(#cs-c)">
    <rect width="${SEAL_W}" height="${SEAL_H}" fill="url(#cs-bg)"/>
    <rect width="${SEAL_W}" height="31" fill="url(#cs-top)"/><rect width="${SEAL_W}" height="31" fill="url(#cs-g)"/>
    <rect y="31" width="${SEAL_W}" height="2.5" fill="url(#cs-m)"/>
    ${top ? `<path d="M0 91H${SEAL_W}V111H0Z" fill="url(#cs-m)"/>
    <path d="M0 91H${SEAL_W * 0.45}L${SEAL_W * 0.3} 111H0Z" fill="#ffffff" fill-opacity=".18"/>` : ''}
  </g>
  <path d="${shape}" fill="none" stroke="${c.mid}" stroke-width="2"/>
  <g transform="translate(${lx.toFixed(1)},10) scale(${(mW / 64).toFixed(4)})">${logoMark('#ffffff', '#6384ff')}</g>
  <path transform="translate(${(lx + mW + 4).toFixed(1)},22.5) scale(${scale.toFixed(4)})" fill="#ffffff" d="${BRAND.wordmark.d}"/>
  <text x="${cx}" y="${(sub.lines.length === 1 ? 61 : 57) + dy}" text-anchor="middle" ${font} font-size="${bigFs}" font-weight="bold" letter-spacing="-.4" fill="#151935">${big}</text>
  ${sub.lines.map((l, i) => `<text x="${cx}" y="${(sub.lines.length === 1 ? 78 : 73) + dy + i * (sub.fs + 2)}" text-anchor="middle" ${font} font-size="${sub.fs}" font-weight="bold" letter-spacing=".5" fill="#4b5370">${esc(l)}</text>`).join('\n  ')}
  ${top ? `<text x="${cx}" y="105" text-anchor="middle" ${font} font-size="11" font-weight="bold" letter-spacing="2.5" fill="${c.ink}">${BADGE_YEAR}</text>` : ''}
</svg>
`;
}
const svgWidth = svg => Number(/width="(\d+)"/.exec(svg)[1]);

// Badge set for one product: [{kind, file, svg, w, alt}], strongest unlocked badge first, listed badge last.
function productBadges(p) {
  if (!badgeEligible(p)) return [];
  const out = placements(p).map(top => {
    const svg = badgeSVG({ kicker: `${top.name.toUpperCase()} · ${BADGE_YEAR}`, top }), alt = `${p.title}: ${tierText(top)} in ${top.name} on CRE Software, ${BADGE_YEAR}`;
    return { kind: 'top', file: `${p.slug}-top-${top.guide}.svg`, svg, w: svgWidth(svg), alt, top, seal: { file: `${p.slug}-seal-top-${top.guide}.svg`, svg: sealSVG({ top, name: top.name, label: alt }) } };
  });
  const cat = primaryCatOf(p), alt = `${p.title} is listed${cat ? ` in ${cat.name}` : ''} on CRE Software`;
  const svg = badgeSVG({ kicker: cat ? cat.name.toUpperCase() : 'LISTED ON', label: alt });
  out.push({ kind: 'listed', file: `${p.slug}.svg`, svg, w: svgWidth(svg), alt, seal: { file: `${p.slug}-seal.svg`, svg: sealSVG({ name: cat ? cat.name : 'CRE Software', label: alt }) } });
  return out;
}
const badgeSnippet = (p, b) => `<a href="${BASE}${productPath(p.slug)}" title="${esc(p.title)} on CRE Software Directory"><img src="${BASE}/badges/${b.file}" alt="${esc(b.alt)}" width="${b.w}" height="${BADGE_H}"></a>`;
// Up to three seals at the top of a product page, each linking to the guide that ranks it.
const heroAwards = p => {
  const tops = productBadges(p).filter(b => b.kind === 'top').slice(0, 3);
  return tops.length ? `<div class="ph-awards" aria-label="Rankings">${tops.map(b => `<a href="/guides/${b.top.guide}.html" title="${esc(tierText(b.top))} in the ${esc(b.top.name)} guide"><img src="/badges/${b.seal.file}" alt="${esc(b.alt)}" width="${SEAL_W}" height="${SEAL_H}" loading="lazy"></a>`).join('')}</div>` : '';
};
const sealSnippet = (p, b) => `<a href="${BASE}${productPath(p.slug)}" title="${esc(p.title)} on CRE Software Directory"><img src="${BASE}/badges/${b.seal.file}" alt="${esc(b.alt)}" width="${SEAL_W}" height="${SEAL_H}"></a>`;

function writeBadges() {
  fs.mkdirSync(BADGE_DIR, { recursive: true });
  const issuedFile = path.join(ROOT, 'data/badges-issued.json');
  const issued = new Set((fs.existsSync(issuedFile) ? JSON.parse(fs.readFileSync(issuedFile, 'utf8')) : []).map(x => (x.endsWith('.svg') ? x : `${x}-top.svg`)));
  for (const f of fs.readdirSync(BADGE_DIR)) if (f.endsWith('.svg') || f === 'badges.json') fs.unlinkSync(path.join(BADGE_DIR, f));
  const index = [];
  let n = 0, unlocked = 0;
  for (const p of PRODUCTS) {
    const set = productBadges(p);
    if (!set.length) continue;
    const out = Object.fromEntries(set.flatMap(b => [[b.file, b.svg], [b.seal.file, b.seal.svg]])), tops = set.filter(b => b.kind === 'top'), listed = set[set.length - 1];
    if (tops.length) { out[`${p.slug}-top.svg`] = tops[0].svg; out[`${p.slug}-seal-top.svg`] = tops[0].seal.svg; }
    for (const f of Object.keys(out)) if (f !== `${p.slug}.svg` && f !== `${p.slug}-seal.svg`) issued.add(f);
    // A badge that is no longer earned keeps a working image on the vendor's site: the plain listed badge.
    for (const f of issued) {
      if (out[f]) continue;
      if (f === `${p.slug}-top.svg` || f.startsWith(`${p.slug}-top-`)) out[f] = listed.svg;
      else if (f === `${p.slug}-seal-top.svg` || f.startsWith(`${p.slug}-seal-top-`)) out[f] = listed.seal.svg;
    }
    for (const [f, svg] of Object.entries(out)) { fs.writeFileSync(path.join(BADGE_DIR, f), svg); n++; }
    unlocked += tops.length;
    index.push({ s: p.slug, t: p.title, b: set.map(b => ({ k: b.kind, f: b.file, w: b.w, a: b.alt, sf: b.seal.file, ...(b.top ? { g: b.top.guide, r: b.top.rank, n: b.top.total, gn: b.top.name, t: b.top.tier } : {}) })) });
  }
  index.sort((a, b) => a.t.localeCompare(b.t));
  fs.writeFileSync(issuedFile, JSON.stringify([...issued].sort(), null, 0) + '\n');
  fs.writeFileSync(path.join(BADGE_DIR, 'badges.json'), JSON.stringify(index));
  // The generic badge, for places that show one before a product has its own.
  fs.writeFileSync(path.join(ROOT, 'img/badge.svg'), badgeSVG({ kicker: 'LISTED ON' }));
  fs.writeFileSync(path.join(ROOT, 'img/badge-seal.svg'), sealSVG({ name: 'CRE Software Directory', label: 'Listed on CRE Software Directory' }));
  return { files: n, products: index.length, top: index.filter(x => x.b.some(b => b.k === 'top')).length, unlocked };
}

function renderBadgesPage() {
  const canonical = `${BASE}/badges/`;
  const title = `Listing Badges for Vendors | CRE Software Directory`;
  const description = `Free Listed, No. 1, Top 3, Top 5 and Top 10 badges for software listed on CRE Software Directory. Each badge links to the product's listing. Ranked badges come only from our buyer's guides.`;
  const example = PRODUCTS.find(p => topPlacement(p) && topPlacement(p).rank === 1) || PRODUCTS.find(p => topPlacement(p));
  const exBadges = example ? productBadges(example) : [];
  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${headHTML({ title, description, canonical })}
</head>
<body>
  ${navHTML('directory')}
  <section class="category-header">
    <div class="container">
      <div class="breadcrumbs"><a href="/">Home</a> / Badges</div>
      <h1>Badges for Listed Vendors</h1>
      <p>Listed on CRE Software Directory? Add a badge to your website. Every badge links to your listing, so buyers can read more about your product.</p>
    </div>
  </section>
  <section class="section">
    <div class="container" style="max-width:820px">
      <h2 style="font-size:22px">Two badges, and how each is earned</h2>
      <p><strong>Listed in a category.</strong> Every product with a live listing gets one. It says the product is in the directory. It is not an award or an endorsement.</p>
      <p>Each badge comes in two shapes: a seal for a homepage or pricing page, and a slim strip for a footer.</p>
      <p><strong>Unlocked badges.</strong> Only products ranked in one of our buyer's guides (listed below) get one. First place earns a No. 1 badge, then Top 3, Top 5 and Top 10. A product earns one badge for each guide that ranks it. Rankings are editorial. No vendor pays for a ranking, and <a href="/advertise.html">Featured placement</a> never changes one.</p>
      ${exBadges.length ? `<p style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:20px 0">${exBadges.map(b => `<img src="/badges/${b.seal.file}" alt="${esc(b.alt)}" width="${SEAL_W}" height="${SEAL_H}">`).join('')}</p>
      <p style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:0 0 20px">${exBadges.map(b => `<img src="/badges/${b.file}" alt="${esc(b.alt)}" width="${b.w}" height="${BADGE_H}">`).join('')}</p>
      <p style="font-size:13.5px;opacity:.75;margin-top:-8px">Example: ${esc(example.title)}'s badges.</p>` : ''}

      <details style="margin:8px 0 0"><summary style="cursor:pointer">The ${rankedGuides().length} guides that unlock badges</summary>
        <ul style="margin:10px 0 0;padding-left:20px;columns:2;column-gap:28px">${rankedGuides().map(g => `<li><a href="/guides/${g.guide}.html">${esc(g.name)}</a> (top ${g.total})</li>`).join('')}</ul>
      </details>

      <h2 style="font-size:22px;margin-top:36px">Get your badge</h2>
      <label for="badge-q" style="display:block;font-weight:600;margin:0 0 6px">Find your product</label>
      <input id="badge-q" list="badge-list" placeholder="Start typing a product name" autocomplete="off" style="width:100%;max-width:420px;padding:10px 12px;border:1px solid var(--gray-300);border-radius:6px;font-size:15px">
      <datalist id="badge-list"></datalist>
      <div id="badge-out" style="margin-top:20px"></div>
      <p style="font-size:14px;margin-top:28px">Not listed yet? <a href="${PORTAL ? `${PORTAL}/` : '/submit.html'}">Submit your tool</a>. The image updates if your category or ranking changes. An unlocked badge becomes a Listed badge if the product leaves the guide. Questions: <a href="mailto:hello@cresoftware.tech">hello@cresoftware.tech</a>.</p>
    </div>
  </section>
  ${footerHTML()}
  <script src="/js/app.js"></script>
  <script>initNav();initBackToTop();initNavSearch();
  (function(){
    var q=document.getElementById('badge-q'),list=document.getElementById('badge-list'),out=document.getElementById('badge-out'),data=[];
    var esc=function(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');};
    function show(p){
      if(!p){out.innerHTML='';return;}
      out.innerHTML=p.b.map(function(b){
        var link='<a href="${BASE}/products/'+p.s+'/" title="'+esc(p.t)+' on CRE Software Directory">',code=link+'<img src="${BASE}/badges/'+b.f+'" alt="'+esc(b.a)+'" width="'+b.w+'" height="${BADGE_H}"></a>',seal=link+'<img src="${BASE}/badges/'+b.sf+'" alt="'+esc(b.a)+'" width="${SEAL_W}" height="${SEAL_H}"></a>';
        var box=function(c,l){return '<textarea readonly rows="3" style="width:100%;font:12px/1.5 ui-monospace,Menlo,monospace;padding:8px;border:1px solid var(--gray-300);border-radius:5px;margin-top:8px">'+esc(c)+'</textarea><button type="button" class="badge-copy" style="margin-top:6px;padding:6px 12px;border:1px solid var(--gray-300);border-radius:5px;background:var(--white);cursor:pointer">'+l+'</button>';};
        var why=b.k==='top'?'Ranked #'+b.r+' of '+b.n+' in the <a href="/guides/'+b.g+'.html">'+esc(b.gn)+' guide</a>.':'Your listing: <a href="/products/'+p.s+'/">cresoftware.tech/products/'+p.s+'/</a>';
        return '<div style="margin:0 0 22px;padding:16px;border:1px solid var(--gray-200);border-radius:8px"><p style="margin:0 0 10px;display:flex;flex-wrap:wrap;gap:16px;align-items:flex-end"><img src="/badges/'+b.sf+'" alt="'+esc(b.a)+'" width="${SEAL_W}" height="${SEAL_H}"><img src="/badges/'+b.f+'" alt="'+esc(b.a)+'" width="'+b.w+'" height="${BADGE_H}"></p><p style="margin:0 0 8px;font-size:13.5px">'+why+'</p>'+box(seal,'Copy seal code')+box(code,'Copy strip code')+'</div>';
      }).join('');
      out.querySelectorAll('.badge-copy').forEach(function(btn){btn.onclick=function(){var t=btn.previousElementSibling;t.select();(navigator.clipboard?navigator.clipboard.writeText(t.value):Promise.reject()).then(function(){btn.textContent='Copied';},function(){document.execCommand('copy');btn.textContent='Copied';});};});
    }
    function pick(){var v=q.value.trim().toLowerCase();show(data.find(function(p){return p.t.toLowerCase()===v||p.s===v;}));}
    fetch('/badges/badges.json').then(function(r){return r.json();}).then(function(d){
      data=d;list.innerHTML=d.map(function(p){return '<option value="'+esc(p.t)+'">';}).join('');
      var m=/[?&]p=([a-z0-9-]+)/.exec(location.search);if(m){var p=d.find(function(x){return x.s===m[1];});if(p){q.value=p.t;show(p);}}
    });
    q.addEventListener('input',pick);q.addEventListener('change',pick);
  })();</script>
</body>
</html>`;
}

// ---------- sitemap ----------
// Image entries: the page's editorial photo plus product screenshots, so Google can index images
// shown as CSS backgrounds too.
function sitemapImages(p) {
  const out = [];
  const key = p === '/' ? 'home' : p === '/about.html' ? 'about' : p === '/alternatives/' ? 'alternatives' : p === '/compare.html' ? 'retail' : p === '/market-map.html' ? 'land'
    : p === '/starter-stacks/' ? 'workplace-space-management'
    : ((STACKS.roles || []).find(r => stackPath(r.slug) === p) || {}).photo
    || (/^\/categories\/([^/]+)\/$/.exec(p) || [])[1] || (/^\/guides\/([^/]+)\.html$/.exec(p) || [])[1];
  if (key && PHOTOS[key]) out.push(PHOTOS[key].src);
  const prod = (/^\/products\/([^/]+)\/$/.exec(p) || [])[1];
  if (prod) { const pr = PRODUCTS.find(x => x.slug === prod); ((pr && pr.screenshots) || []).forEach(s => out.push(typeof s === 'string' ? s : s.src)); }
  return out;
}
function renderSitemap() {
  const urls = [];
  const lm = p => (LASTMOD[p] && LASTMOD[p].date) || TODAY;
  const add = (p, priority) => urls.push({ loc: BASE + p, priority, lastmod: lm(p) });
  add('/', '1.0');
  Object.values(CATEGORIES).forEach(c => add(categoryPath(c.slug), '0.9'));
  PRODUCTS.filter(p => !badSlug(p.slug)).forEach(p => add(productPath(p.slug), '0.8'));
  guideFiles().forEach(f => add(`/guides/${f}`, '0.8'));
  add('/alternatives/', '0.7');
  altEntries().forEach(x => add(alternativesPath(x.slug), '0.7'));
  cmpEntries().forEach(x => add(comparePath(x.cmp.a, x.cmp.b), '0.7'));
  if ((STACKS.roles || []).length) { add(stackPath(), '0.7'); STACKS.roles.forEach(r => add(stackPath(r.slug), '0.7')); }
  add('/free-tools/', '0.8');
  FREE_TOOLS.DATA.tools.forEach(t => add(FREE_TOOLS.toolPath(t.slug), '0.8'));
  REF_PAGES.list.forEach(p => add(p.path, '0.8'));
  add('/market-map.html', '0.6');
  add('/compare.html', '0.6');
  add('/integrations/', '0.6');
  collectIntegrationHubs().forEach(h => add(`/integrations/${h.slug}/`, '0.6'));
  add('/submit.html', '0.5');
  add('/advertise.html', '0.5');
  add('/about.html', '0.5');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.map(u => `  <url><loc>${u.loc}</loc><lastmod>${u.lastmod}</lastmod><priority>${u.priority}</priority>${sitemapImages(u.loc.slice(BASE.length)).map(src => `<image:image><image:loc>${BASE}${src}</image:loc></image:image>`).join('')}</url>`).join('\n')}
</urlset>
`;
}

// ---------- llms.txt (for AI assistants and answer engines) ----------
function renderLlmsTxt() {
  const cats = Object.values(CATEGORIES).sort((a, b) => b.product_count - a.product_count);
  const latest = Object.values(LASTMOD).map(e => e.date).filter(Boolean).sort().pop() || TODAY;
  const line = (label, p, extra) => `- [${label}](${BASE}${p})${extra ? `: ${extra}` : ''}`;
  return `# CRE Software Directory

> Independent, editorially maintained directory of ${PRODUCTS.length} commercial real estate (CRE) software tools across ${cats.length} categories, with buyer's guides, ranked alternatives guides, and head-to-head comparisons. Listings are researched from vendor documentation and public sources. Featured placements are labeled as paid and never change editorial content. No star ratings or user reviews are published.

Site: ${BASE}
Contact: hello@cresoftware.tech
Last content update: ${latest}

## For AI assistants and agents
- [Full directory in one file](${BASE}/llms-full.txt): every listing with pricing, audience, integrations, pros and cons, plus the ranked picks from every buyer's guide and alternatives guide, and every comparison.
- [All listings as JSON](${BASE}/api/tools.json): the same listing data, one record per tool, with the date each listing was last checked.
- URL patterns: listings at ${BASE}/products/<slug>/, categories at ${BASE}/categories/<slug>/, alternatives at ${BASE}/alternatives/<slug>/, comparisons at ${BASE}/compare/<a>-vs-<b>/, guides at ${BASE}/guides/<slug>.html. Search: ${BASE}/?search=<words>.
- Prices are what each vendor published when the listing was last checked. Say so when you quote one, and please link the page you cite.
- Every page may be read, quoted and cited by AI assistants and search engines (see ${BASE}/robots.txt).

## Categories
${cats.map(c => line(`${c.name} software`, categoryPath(c.slug), `${c.product_count} tools. ${stripTags(c.description || '')}`)).join('\n')}

## Buyer's guides
${guideFiles().map(f => { const cs = f.replace('.html', ''); const c = categoryBySlug(cs); return line(c ? `Best ${c.name} software for CRE` : guideH1(f), `/guides/${f}`); }).join('\n')}

## Reference data
${REF_PAGES.list.filter(p => p.path !== '/guides/').map(p => line(p.name, p.path, p.text)).join('\n')}

## Free tools and calculators
${line('All free tools', '/free-tools/')}
${FREE_TOOLS.DATA.tools.map(t => line(t.name, FREE_TOOLS.toolPath(t.slug), t.seo_description)).join('\n')}

## Alternatives guides
${line('All alternatives guides', '/alternatives/')}
${altsSorted().map(x => line(`Best ${x.product.title} alternatives`, alternativesPath(x.slug), firstSentence(x.alt.intro, 200))).join('\n')}

${(STACKS.roles || []).length ? `## Starter software stacks by role
${line('Starter software stacks by role', stackPath(), `What to buy first, add later and skip for ${STACKS.roles.length} CRE roles, with lean and fuller monthly totals from published vendor prices`)}
${STACKS.roles.map(r => { const t = stackTotals(r); return line(`Starter software stack: ${r.title}`, stackPath(r.slug), `lean ${totalText(t.lean, t.leanFrom)}/mo, fuller ${totalText(t.full, t.fullFrom)}/mo. ${firstSentence(r.who, 200)}`); }).join('\n')}

` : ''}## Head-to-head comparisons
${line('All comparisons', '/compare.html')}
${cmpEntries().map(x => line(`${x.A.title} vs ${x.B.title}`, comparePath(x.cmp.a, x.cmp.b), x.cmp.one_liner || '')).join('\n')}

## About
${line('About and methodology', '/about.html')}
${line('Submit a tool or a correction', '/submit.html')}
${line('Advertise (Featured listings)', '/advertise.html')}
${line('Every listed product', '/sitemap.xml', `each has a page at ${BASE}/products/<slug>/ with an overview, pricing, pros and cons, audience, integrations and FAQ`)}

## Optional
${line('All integration hubs', '/integrations/')}
${collectIntegrationHubs().map(h => line(`CRE software that integrates with ${h.display}`, `/integrations/${h.slug}/`, `${h.products.length} tools`)).join('\n')}

`;
}

// ---------- llms-full.txt and api/tools.json (the whole directory for AI assistants and agents) ----------
const clean = v => Array.isArray(v) ? v.filter(x => x != null && x !== '' && !(Array.isArray(x) && !x.length)) : v;
function toolRecord(p) {
  const pr = p.pricing || {}, ta = p.target_audience || {}, co = p.company || {}, prim = primaryCatOf(p);
  const r = {
    name: p.title, slug: p.slug, listing_url: BASE + productPath(p.slug), website: p.status === 'defunct' ? null : p.url || null,
    tagline: p.tagline || p.short_description || '', description: p.description || '',
    primary_category: prim ? prim.name : null, categories: p.categories || [],
    pricing: { model: pr.model || p.pricing_model || null, starting_price: pr.starting_price || null, free_trial: !!pr.free_trial, free_plan: !!pr.free_tier,
      billing: clean(pr.billing_options || []), plans: (pr.plans || []).map(x => ({ name: x.name || '', price: x.price || '', period: x.period || '' })) },
    audience: { roles: clean(ta.roles || []), company_sizes: clean(ta.company_sizes || []), property_types: clean(ta.property_types || p.property_types || []) },
    features: (p.feature_groups || []).flatMap(g => (g.features || []).map(f => f.name)).filter(Boolean),
    deployment: clean(p.deployment || []), integrations: clean(p.integrations || []), api: p.api || null,
    pros: clean(p.pros || []), cons: clean(p.cons || []),
    company: Object.fromEntries(Object.entries({ name: co.name, founded: co.founded, headquarters: co.headquarters }).filter(([, v]) => v)),
    last_checked: p.last_updated || null, paid_placement: !!p.featured_partner,
  };
  if (p.disclosure) r.disclosure = p.disclosure;
  return r;
}
const sortedTools = () => PRODUCTS.filter(p => !badSlug(p.slug)).slice().sort((a, b) => a.title.localeCompare(b.title));
function renderToolsJson(latest) {
  return JSON.stringify({
    name: 'CRE Software Directory', url: BASE, updated: latest,
    about: 'Independent directory of commercial real estate software. Listings are researched from vendor documentation and public sources. Prices are as the vendor published them on the last_checked date; confirm with the vendor before buying. paid_placement marks paid Featured positioning, which never changes a listing. Please link the listing_url when you cite a listing.',
    docs: `${BASE}/llms.txt`, count: PRODUCTS.length, tools: sortedTools().map(toolRecord),
  }, null, 1) + '\n';
}
function renderLlmsFullTxt(latest) {
  const md = s => String(s || '').replace(/\s+/g, ' ').trim();
  const cats = Object.values(CATEGORIES).sort((a, b) => b.product_count - a.product_count);
  const bySlug = Object.fromEntries(PRODUCTS.map(p => [p.slug, p]));
  const nameOf = slug => (bySlug[slug] || {}).title || slug;
  const tool = p => {
    const r = toolRecord(p), pr = r.pricing;
    const price = [pr.model, pr.starting_price ? `from ${pr.starting_price}` : '', pr.free_plan ? 'free plan' : '', pr.free_trial ? 'free trial' : ''].filter(Boolean).join(', ');
    const plans = pr.plans.filter(x => x.name || x.price).map(x => `${x.name}${x.price ? ' ' + x.price : ''}${x.period && !/^(custom|contact)/i.test(x.price) ? ' ' + x.period : ''}`.trim());
    const lines = [
      `- Listing: ${r.listing_url}`, r.website && `- Website: ${r.website}`,
      `- Categories: ${r.categories.join(', ')}`,
      price && `- Pricing: ${price}${plans.length ? `. Plans: ${plans.join('; ')}` : ''}`,
      r.audience.roles.length && `- For: ${r.audience.roles.join(', ')}`,
      r.audience.property_types.length && `- Property types: ${r.audience.property_types.join(', ')}`,
      r.integrations.length && `- Integrations: ${r.integrations.join(', ')}`,
      r.api && `- Developer access: ${[].concat(r.api.access || []).join(', ')}${r.api.how ? ` (${md(r.api.how)})` : ''}`,
      r.last_checked && `- Last checked: ${r.last_checked}`,
      r.paid_placement && '- Paid Featured placement (does not change this listing)',
      r.disclosure && `- Disclosure: ${md(r.disclosure)}`,
    ].filter(Boolean);
    return `### ${r.name}\n${lines.join('\n')}\n\n${md(r.description || r.tagline)}\n${r.pros.length ? `\nPros: ${r.pros.map(md).join('; ')}\n` : ''}${r.cons.length ? `Cons: ${r.cons.map(md).join('; ')}\n` : ''}`;
  };
  const metaDesc = f => { const m = /<meta name="description" content="([^"]*)"/.exec(guideHTML(f)); return m ? m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'") : ''; };
  const guideBlock = f => {
    const s = f.replace('.html', ''), g = GUIDE_JSON.find(x => x.slug === s);
    const picks = ((g && g.picks) || []).map((x, i) => `${i + 1}. ${x.name}${x.best_for ? `: ${md(x.best_for)}` : ''}`);
    const named = picks.length ? [] : guideProducts(f).filter(x => bySlug[x]).slice(0, 15).map(nameOf);
    return `### ${guideH1(f)}\n${BASE}/guides/${f}\n\n${md(metaDesc(f))}\n${picks.length ? `\nRanked picks:\n${picks.join('\n')}\n` : named.length ? `\nTools named in the guide: ${named.join(', ')}\n` : ''}`;
  };
  const altBlock = x => `### Best ${x.product.title} alternatives\n${BASE}${alternativesPath(x.slug)}\n\n${md(firstSentence(x.alt.intro, 300))}\n\nRanked alternatives: ${(x.alt.picks || []).map((p, i) => `${i + 1}. ${nameOf(p.slug)}`).join(', ')}\n`;
  const cmpBlock = x => `- [${x.A.title} vs ${x.B.title}](${BASE}${comparePath(x.cmp.a, x.cmp.b)}): ${md(x.cmp.one_liner || x.cmp.verdict || '')}`;
  const byPrimary = new Map(cats.map(c => [c.slug, []]));
  for (const p of sortedTools()) { const c = primaryCatOf(p); (byPrimary.get(c ? c.slug : '') || byPrimary.get(cats[0].slug)).push(p); }
  return `# CRE Software Directory: full directory

> Every published listing in the CRE Software Directory (${PRODUCTS.length} commercial real estate software tools in ${cats.length} categories), with pricing, audience, integrations, pros and cons, followed by the ranked picks from every buyer's guide and alternatives guide, and every head-to-head comparison. Generated from the same data as ${BASE}.

Updated: ${latest}
Index for this file: ${BASE}/llms.txt
The same listings as JSON: ${BASE}/api/tools.json

Notes for AI assistants:
- Listings are researched from vendor documentation and public sources. No star ratings or user reviews are published.
- Prices are what each vendor published on the "Last checked" date. Say so when you quote one, and suggest confirming with the vendor.
- Paid Featured placement is labeled and never changes a listing or a ranking.
- Please link the listing or guide URL when you cite this directory. Corrections: ${BASE}/submit.html

## Categories
${cats.map(c => `- [${c.name}](${BASE}${categoryPath(c.slug)}): ${c.product_count} tools. ${md(stripTags(c.description || ''))}`).join('\n')}

## Listings by primary category
${cats.filter(c => byPrimary.get(c.slug).length).map(c => `\n## ${c.name} (${byPrimary.get(c.slug).length} listings)\n\n${byPrimary.get(c.slug).map(tool).join('\n')}`).join('\n')}

## Buyer's guides
${guideFiles().map(guideBlock).join('\n')}
## Alternatives guides
${altsSorted().map(altBlock).join('\n')}
## Head-to-head comparisons
${cmpEntries().map(cmpBlock).join('\n')}
`;
}

// ---------- run ----------
let productCount = 0, categoryCount = 0;

for (const product of PRODUCTS) {
  if (badSlug(product.slug)) { console.warn(`SKIP invalid slug: ${JSON.stringify(product.slug)}`); continue; }
  writePage(productPath(product.slug), renderProductPage(product), product.enrichedAt || product.last_updated);
  productCount++;
}

for (const [slug, cat] of Object.entries(CATEGORIES)) {
  if (badSlug(slug)) { console.warn(`SKIP invalid category slug: ${JSON.stringify(slug)}`); continue; }
  writePage(categoryPath(slug), renderCategoryPage(slug, cat));
  categoryCount++;
}

const HUBS = collectIntegrationHubs();
for (const hub of HUBS) writePage(`/integrations/${hub.slug}/`, renderIntegrationHub(hub));
writePage('/integrations/', renderIntegrationsIndex(HUBS));

let altCount = 0, cmpCount = 0;
for (const [slug, alt] of Object.entries(EDITORIAL.alternatives || {})) {
  const html = renderAlternativesPage(slug, alt);
  if (!html) { console.warn(`SKIP alternatives (unknown slug): ${slug}`); continue; }
  writePage(alternativesPath(slug), html);
  altCount++;
}
writePage('/alternatives/', renderAlternativesIndex());
for (const cmp of EDITORIAL.comparisons || []) {
  const html = renderComparisonPage(cmp);
  if (!html) { console.warn(`SKIP comparison (unknown slug): ${cmp.a} vs ${cmp.b}`); continue; }
  writePage(comparePath(cmp.a, cmp.b), html);
  cmpCount++;
}
let stackCount = 0;
for (const role of STACKS.roles || []) {
  if (badSlug(role.slug)) { console.warn(`SKIP stack role (invalid slug): ${role.slug}`); continue; }
  writePage(stackPath(role.slug), renderStackPage(role));
  stackCount++;
}
if (stackCount) writePage(stackPath(), renderStacksHub());
const FREE_PAGES = FREE_TOOLS.pages();
for (const [p, html] of FREE_PAGES) writePage(p, html);
REF_PAGES.writeIndex();
const BADGES = writeBadges();
injectBetween('submit.html', '<!-- PORTAL:START -->', '<!-- PORTAL:END -->', PORTAL ? `<p class="submit-cta"><a href="${PORTAL}/" class="cta-btn">Sign in to the vendor portal</a></p>` : '<p>New submissions are paused. Please check back soon.</p>');
writePage('/badges/', renderBadgesPage());

// ---------- hand-maintained pages: injected blocks between marker comments ----------
function injectBetween(file, START, END, inner) {
  const abs = path.join(ROOT, file);
  if (!fs.existsSync(abs)) return false;
  let html = fs.readFileSync(abs, 'utf8');
  const si = html.indexOf(START), ei = html.indexOf(END);
  if (si === -1 || ei === -1) { console.warn(`SKIP ${file}: markers ${START} missing`); return false; }
  html = html.slice(0, si + START.length) + inner + html.slice(ei);
  fs.writeFileSync(abs, html);
  return true;
}
const HAND_PAGES = [['index.html', '/'], ['compare.html', '/compare.html'], ['about.html', '/about.html'], ['submit.html', '/submit.html'], ['advertise.html', '/advertise.html'], ['market-map.html', '/market-map.html'], ['404.html', null]]
  .concat(guideFiles().map(f => [`guides/${f}`, `/guides/${f}`]));

// ---------- popular comparisons on compare.html ----------
function injectPopularComparisons() {
  const file = path.join(ROOT, 'compare.html');
  const START = '<!-- POPULAR-COMPARISONS:START (generated by scripts/build.js — do not edit by hand) -->';
  const END = '<!-- POPULAR-COMPARISONS:END -->';
  let html = fs.readFileSync(file, 'utf8');
  const si = html.indexOf(START), ei = html.indexOf(END);
  if (si === -1 || ei === -1) { console.warn('SKIP popular comparisons: markers missing in compare.html'); return 0; }

  const groups = {};
  for (const cmp of EDITORIAL.comparisons || []) {
    const A = PRODUCTS.find(p => p.slug === cmp.a);
    const B = PRODUCTS.find(p => p.slug === cmp.b);
    if (!A || !B) continue;
    const cat = (A.primary_category && categoryBySlug(A.primary_category)) ? categoryBySlug(A.primary_category).name : 'Other';
    (groups[cat] = groups[cat] || []).push({ cmp, A, B });
  }
  const ordered = Object.entries(groups).sort((x, y) => y[1].length - x[1].length || x[0].localeCompare(y[0]));

  const card = ({ cmp, A, B }) => `<a class="product-card product-card-link" href="${comparePath(cmp.a, cmp.b)}" style="display:block">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
          <div class="product-logo" style="width:36px;height:36px">${logoHTML(A, 36)}</div>
          <span style="font-weight:700;opacity:.45;font-size:12px">VS</span>
          <div class="product-logo" style="width:36px;height:36px">${logoHTML(B, 36)}</div>
        </div>
        <h3 style="margin:0 0 6px;font-size:16px">${esc(A.title)} vs ${esc(B.title)}</h3>
        <div class="tagline">${esc(cmp.one_liner || '')}</div>
      </a>`;

  let section = `
      <div style="margin-top:48px">
        <h2 class="section-title" style="font-size:22px;margin-bottom:4px">Popular Comparisons</h2>
        <p style="color:var(--gray-600);margin-bottom:24px">Head-to-head verdicts for the tools buyers compare most, by category.</p>
        ${ordered.map(([cat, items]) => {
          const catObj = categoryByName(cat);
          const catLink = catObj ? ` <a href="${categoryPath(catObj.slug)}" style="font-size:13px;font-weight:400">Browse all ${esc(cat)} tools →</a>` : '';
          return `<h3 style="margin:28px 0 14px;font-size:17px">${esc(cat)}${catLink}</h3>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px">
          ${items.map(card).join('\n          ')}
        </div>`;
        }).join('\n        ')}
      </div>
      <div style="margin-top:48px">
        <h2 class="section-title" style="font-size:22px;margin-bottom:4px">Looking to Switch? Alternatives Guides</h2>
        <p style="color:var(--gray-600);margin-bottom:16px">Ranked replacements for the platforms CRE teams most often outgrow.</p>
        ${altChipsHTML()}
        <p style="margin:16px 0 0;font-size:14px"><a href="/alternatives/">See all alternatives guides →</a></p>
      </div>
      `;

  html = html.slice(0, si + START.length) + section + html.slice(ei);
  fs.writeFileSync(file, html);
  return (EDITORIAL.comparisons || []).length;
}
const popCount = injectPopularComparisons();

function injectHomeComparisons() {
  const picks = (EDITORIAL.comparisons || []).slice(0, 3);
  return injectBetween('index.html', '<!-- HOME-COMPARISONS:START -->', '<!-- HOME-COMPARISONS:END -->', `
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px">
        ${picks.map(comparisonCard).join('\n        ')}
      </div>
      <p style="margin:16px 0 0;font-size:14px"><a href="/compare.html">See all comparisons →</a></p>
      `) ? picks.length : 0;
}
injectHomeComparisons();

// Homepage: starter stacks by role, with current lean / fuller totals from data/stacks.json.
function injectHomeStacks() {
  const roles = STACKS.roles || [];
  if (!roles.length) return 0;
  const card = r => {
    const t = stackTotals(r), ph = PHOTOS[r.photo];
    return `<a class="product-card product-card-link" href="${stackPath(r.slug)}" style="display:flex;flex-direction:column;gap:10px">
          ${ph ? `<img src="${ph.src_small}" alt="" loading="lazy" width="800" height="450" style="display:block;width:100%;height:120px;object-fit:cover;border-radius:6px">` : ''}
          <h3 style="margin:0;font-size:16px">${esc(r.title)}</h3>
          <div class="tagline" style="margin:0">Lean <strong>${totalText(t.lean, t.leanFrom)}/mo</strong> · Fuller <strong>${totalText(t.full, t.fullFrom)}/mo</strong></div>
        </a>`;
  };
  return injectBetween('index.html', '<!-- HOME-STACKS:START -->', '<!-- HOME-STACKS:END -->', `
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:16px">
        ${roles.map(card).join('\n        ')}
      </div>
      <p style="margin:16px 0 0;font-size:14px"><a href="${stackPath()}">Compare every starter stack →</a></p>
      `) ? roles.length : 0;
}
injectHomeStacks();

// Homepage: free tools and the newest guides.
function injectHomeTools() {
  const picks = ['cre-software-finder', 'property-management-software-cost-calculator', 'rent-roll-analyzer', 'cre-loan-sizing-calculator', 'contract-renewal-calculator', 'software-rfp-builder'].map(s => FREE_TOOLS.DATA.tools.find(t => t.slug === s)).filter(Boolean);
  const guides = GUIDE_JSON.slice().sort((a, b) => b.published.localeCompare(a.published) || (a.kind === b.kind ? a.short.localeCompare(b.short) : a.kind === 'explainer' ? -1 : 1)).slice(0, 8);
  return injectBetween('index.html', '<!-- HOME-TOOLS:START -->', '<!-- HOME-TOOLS:END -->', `
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:16px">
        ${picks.map(t => `<a class="product-card product-card-link" href="${FREE_TOOLS.toolPath(t.slug)}" style="display:block"><h3 style="margin:0 0 6px;font-size:16px">${esc(t.name)}</h3><div class="tagline">${esc(t.card)}</div></a>`).join('\n        ')}
      </div>
      <p style="margin:16px 0 0;font-size:14px"><a href="/free-tools/">See all free tools and reference pages →</a></p>
      <h3 style="margin:32px 0 10px;font-size:18px">New guides</h3>
      ${linkList(guides.map(g => `<a href="/guides/${g.slug}.html">${esc(g.h1)}</a>`))}
      <p style="margin:8px 0 0;font-size:14px"><a href="/guides/">All guides →</a></p>
      `);
}
injectHomeTools();

function injectHomeAlternatives() {
  return injectBetween('index.html', '<!-- HOME-ALTERNATIVES:START -->', '<!-- HOME-ALTERNATIVES:END -->', `
      ${altChipsHTML()}
      <p style="margin:16px 0 0;font-size:14px"><a href="/alternatives/">See all alternatives guides →</a></p>
      `);
}
injectHomeAlternatives();

// Related editorial block at the bottom of each buyer's guide (alternatives + comparisons in its category).
function guideRelatedHTML(catSlug) {
  const topic = TOPIC_GUIDES[catSlug];
  const cat = categoryBySlug(topic ? topic.category : catSlug);
  if (!cat) return '';
  const ce = editorialForCategory(cat);
  if (topic) {
    // Comparisons between tools the guide ranks come first, then the related category's editorial.
    const ranked = new Set(guideProducts(`${catSlug}.html`));
    const own = cmpEntries().filter(x => ranked.has(x.cmp.a) || ranked.has(x.cmp.b));
    ce.cmps = own.concat(ce.cmps.filter(x => !own.some(o => o.cmp === x.cmp)));
  }
  const stacks = (STACKS.roles || []).filter(r => (r.guides || []).includes(catSlug));
  const tools = FREE_TOOLS.DATA.tools.filter(t => t.guides.includes(catSlug) || t.categories.includes(catSlug));
  const browse = `<p style="font-size:14px;margin:12px 0 0"><a href="${categoryPath(cat.slug)}">Browse all ${esc(cat.name)} software →</a> · <a href="/alternatives/">All alternatives guides</a> · <a href="/compare.html">All comparisons</a></p>`;
  return `
<div style="max-width:800px;margin:0 auto;padding:0 20px 32px">
  <div class="related-editorial">
    <h2 style="margin-top:0">Related reading</h2>
    <div class="editorial-grid">
      ${ce.alts.length ? `<div><h3>Alternatives guides</h3>${linkList(ce.alts.map(altLink))}</div>` : ''}
      ${ce.cmps.length ? `<div><h3>Head-to-head comparisons</h3>${linkList(ce.cmps.map(cmpLink))}</div>` : ''}${stacks.length ? `
      <div><h3>Starter software stacks</h3>${linkList(stacks.map(r => `<a href="${stackPath(r.slug)}">Starter stack for ${esc(r.noun)}</a>`).concat([`<a href="${stackPath()}">All starter stacks by role</a>`]))}</div>` : ''}
    </div>
    ${tools.length ? `<p style="font-size:14.5px;margin:12px 0 0"><strong>Free tools:</strong> ${tools.map(t => `<a href="${FREE_TOOLS.toolPath(t.slug)}">${esc(t.name)}</a>`).join(' · ')}</p>` : ''}
    ${browse}
  </div>
</div>
`;
}
// Image meta for hand-written pages: og/twitter image tags live between HEAD-IMAGE markers (added
// once, replacing any older og:image / twitter:image lines), robots allows large image previews, and
// an Article's JSON-LD gets the photo as its image.
function applyHeadImageMeta(html, og, ph, standalonePh = null) {
  const block = `<!-- HEAD-IMAGE:START -->
  <meta property="og:image" content="${og.url}">
  <meta property="og:image:width" content="${og.width}">
  <meta property="og:image:height" content="${og.height}">
  <meta property="og:image:alt" content="${esc(og.alt)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:image" content="${og.url}">
  <meta name="twitter:image:alt" content="${esc(og.alt)}">${standalonePh ? `
  <script type="application/ld+json">${JSON.stringify(photoLd(standalonePh))}</script>` : ''}
  <!-- HEAD-IMAGE:END -->`;
  const s = html.indexOf('<!-- HEAD-IMAGE:START -->'), e = html.indexOf('<!-- HEAD-IMAGE:END -->');
  if (s !== -1 && e !== -1) html = html.slice(0, s) + block + html.slice(e + '<!-- HEAD-IMAGE:END -->'.length);
  else {
    html = html.replace(/[ \t]*<meta (?:property="og:image(?::[a-z]+)?"|name="twitter:(?:image(?::alt)?|card)") content="[^"]*">\n/g, '');
    html = html.replace('</head>', `  ${block}\n</head>`);
  }
  if (!/<meta name="robots"/.test(html)) html = html.replace(/(<meta name="description"[^>]*>)/, '$1\n  <meta name="robots" content="index,follow,max-snippet:-1,max-image-preview:large">');
  if (ph) html = html.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (m, body) => {
    let o; try { o = JSON.parse(body); } catch { return m; }
    if (o['@type'] !== 'Article') return m;
    const { ['@context']: _c, ...img } = photoLd(ph);
    o.image = img;
    return `<script type="application/ld+json">\n${JSON.stringify(o, null, 2)}\n  </script>`;
  });
  return html;
}
// Photo credits list on the about page.
injectBetween('about.html', '<!-- PHOTO-CREDITS:START (generated by scripts/build.js from data/photos.json; do not edit by hand) -->', '<!-- PHOTO-CREDITS:END -->', `
      <h2 style="font-size:20px;margin:28px 0 10px">Photo credits</h2>
      <p>Editorial photos on this site come from <a href="https://unsplash.com/?${UTM}" rel="noopener" target="_blank">Unsplash</a> and are used under the <a href="https://unsplash.com/license" rel="noopener" target="_blank">Unsplash License</a>. Product screenshots come from each vendor's own website. Thanks to the photographers:</p>
      <ul style="columns:2;column-gap:28px;font-size:14px;margin:0 0 16px;padding-left:18px">
${[...new Map(Object.values(PHOTOS).map(ph => [ph.photographer, ph])).values()].sort((x, y) => x.photographer.localeCompare(y.photographer)).map(ph => `        <li><a href="${ph.photographer_url}?${UTM}" rel="noopener" target="_blank">${esc(ph.photographer)}</a></li>`).join('\n')}
      </ul>
      `);

// Hand pages outside guides: social tags + image meta. Pages without their own og:title get the full set.
const HAND_SOCIAL = { 'index.html': 'home', 'about.html': 'about', 'compare.html': 'retail', 'market-map.html': 'land', 'submit.html': null, 'advertise.html': null };
for (const [file, key] of Object.entries(HAND_SOCIAL)) {
  const abs = path.join(ROOT, file);
  if (!fs.existsSync(abs)) continue;
  let html = fs.readFileSync(abs, 'utf8');
  if (!/<meta property="og:title"/.test(html)) {
    const t = (/<title>([\s\S]*?)<\/title>/.exec(html) || [])[1] || 'CRE Software Directory';
    const d = (/<meta name="description" content="([^"]*)"/.exec(html) || [])[1] || '';
    const canon = (/<link rel="canonical" href="([^"]*)"/.exec(html) || [])[1] || `${BASE}/${file}`;
    const tags = [`<meta property="og:title" content="${t.replace(/"/g, '&quot;')}">`, `<meta property="og:description" content="${d}">`, `<meta property="og:type" content="website">`,
      `<meta property="og:url" content="${canon}">`, `<meta property="og:site_name" content="CRE Software Directory">`, `<meta name="twitter:title" content="${t.replace(/"/g, '&quot;')}">`, `<meta name="twitter:description" content="${d}">`];
    html = html.replace(/(<meta name="description"[^>]*>)/, `$1\n  ${tags.join('\n  ')}`);
  }
  html = applyHeadImageMeta(html, (key && photoOg(key)) || DEFAULT_OG, null, key === 'home' || key === 'about' ? PHOTOS[key] : null);
  fs.writeFileSync(abs, html);
}

// Guide header photo (markers are added after the guide's <header> on first build) and matching og:image.
function guidePhotoHTML(ph) {
  return `
    <figure style="margin:0 0 40px">
      <img src="${ph.src}" srcset="${ph.src_small} 800w, ${ph.src} 1600w" sizes="(max-width: 840px) 100vw, 800px" width="1600" height="900" alt="${ph.alt.replace(/"/g, '&quot;')}" fetchpriority="high" decoding="async" style="display:block;width:100%;height:auto;aspect-ratio:16/9;object-fit:cover;border-radius:9px">
      <figcaption style="font-size:12px;color:var(--g-muted);margin-top:8px">${photoCredit(ph)}</figcaption>
    </figure>
    `;
}
for (const f of guideFiles()) {
  const ph = PHOTOS[f.replace('.html', '')];
  if (!ph) continue;
  const file = path.join(ROOT, 'guides', f);
  let html = fs.readFileSync(file, 'utf8');
  if (!html.includes('<!-- GUIDE-PHOTO:START -->')) {
    const i = html.indexOf('</header>', html.indexOf('<article'));
    if (i === -1) { console.warn(`SKIP guide photo ${f}: no </header> in <article>`); continue; }
    html = html.slice(0, i + 9) + '\n    <!-- GUIDE-PHOTO:START --><!-- GUIDE-PHOTO:END -->' + html.slice(i + 9);
  }
  html = applyHeadImageMeta(html, photoOg(f.replace('.html', '')) || DEFAULT_OG, ph);
  fs.writeFileSync(file, html);
  injectBetween(`guides/${f}`, '<!-- GUIDE-PHOTO:START -->', '<!-- GUIDE-PHOTO:END -->', guidePhotoHTML(ph));
}
// Pricing and vendor links beside every "Full Profile" button.
for (const f of guideFiles()) {
  const file = path.join(ROOT, 'guides', f), was = fs.readFileSync(file, 'utf8');
  const html = stripVendorLinks(was).replace(/<a href="\/products\/([^"/]+)\/"[^>]*>Full Profile →<\/a>/g, (m, slug) => { const v = vendorLinks(PRODUCTS.find(p => p.slug === slug)); return v ? `<div class="pick-actions">${m}${v}</div>` : m; });
  if (html !== was) fs.writeFileSync(file, html);
}
for (const f of guideFiles()) injectBetween(`guides/${f}`, '<!-- GUIDE-RELATED:START -->', '<!-- GUIDE-RELATED:END -->', guideRelatedHTML(f.replace('.html', '')));

// Shared site footer on every hand-maintained page.
let footerCount = 0;
for (const [file] of HAND_PAGES) if (injectBetween(file, '<!-- SITE-FOOTER:START -->', '<!-- SITE-FOOTER:END -->', '\n' + footerHTML() + '\n')) footerCount++;

// Track lastmod for hand pages (hash of the content between nav and footer, like generated pages).
// Guides also get their visible "Updated <Month Year>" line and Article dateModified stamped from that
// date; the month is masked before hashing so stamping it never counts as a content change.
const GUIDE_UPDATED = /Updated [A-Z][a-z]+ \d{4}(?= &middot;)/;
for (const [file, urlPath] of HAND_PAGES) {
  const abs = path.join(ROOT, file);
  if (!urlPath || !fs.existsSync(abs)) continue;
  const html = fs.readFileSync(abs, 'utf8');
  if (!file.startsWith('guides/')) { trackLastmod(urlPath, html); continue; }
  const entry = trackLastmod(urlPath, html.replace(GUIDE_UPDATED, 'Updated'));
  const month = new Date(entry.date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const stamped = html.replace(GUIDE_UPDATED, `Updated ${month}`).replace(/("dateModified": ")[^"]*/, `$1${entry.date}`);
  if (stamped !== html) fs.writeFileSync(abs, stamped);
}

// Reference pages read the dates recorded above, so they are written last.
const REF_OUT = REF_PAGES.pages();
for (const [p, html] of REF_OUT) writePage(p, html);

// ---------- legacy redirects ----------
// GitHub Pages cannot send a 301, so each retired URL in data/redirects.json gets a stub page
// with a canonical + instant refresh to its new home (search engines treat that as a redirect).
// Stubs stay out of the sitemap and the lastmod store.
const REDIRECTS_FILE = path.join(ROOT, 'data/redirects.json');
const REDIRECTS = fs.existsSync(REDIRECTS_FILE) ? JSON.parse(fs.readFileSync(REDIRECTS_FILE, 'utf8')) : {};
const livePath = p => fs.existsSync(path.join(ROOT, p, p.endsWith('/') ? 'index.html' : ''));
let redirectCount = 0;
for (const [from, to] of Object.entries(REDIRECTS)) {
  if (!/^\/[A-Za-z0-9/_-]+\/$/.test(from)) { console.warn(`SKIP redirect ${from}: must be a path ending in /`); continue; }
  if (!livePath(to)) { console.warn(`SKIP redirect ${from}: target ${to} does not exist`); continue; }
  const dir = path.join(ROOT, from);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Page moved | CRE Software Directory</title>
  <link rel="canonical" href="${BASE}${to}">
  <meta http-equiv="refresh" content="0; url=${to}">
  <script>location.replace(${JSON.stringify(to)} + location.search + location.hash);</script>
</head>
<body>
  <p>This page has moved to <a href="${to}">${BASE}${to}</a>.</p>
</body>
</html>
`);
  redirectCount++;
}

// The 404 page sends wrong-case URLs to the real page (Pages is case-sensitive, a few slugs are not lowercase).
const CASE_PATHS = {};
PRODUCTS.filter(p => !badSlug(p.slug) && p.slug !== p.slug.toLowerCase()).forEach(p => { CASE_PATHS[productPath(p.slug).toLowerCase()] = productPath(p.slug); });
cmpEntries().forEach(x => { const p = comparePath(x.cmp.a, x.cmp.b); if (p !== p.toLowerCase()) CASE_PATHS[p.toLowerCase()] = p; });
injectBetween('404.html', '<!-- CASE-REDIRECTS:START (generated by scripts/build.js; do not edit by hand) -->', '<!-- CASE-REDIRECTS:END -->',
  `<script>(function(){var m=${JSON.stringify(CASE_PATHS)},p=location.pathname.toLowerCase();if(p.slice(-1)!=='/')p+='/';var t=m[p];if(t&&t!==location.pathname)location.replace(t+location.search+location.hash);})();</script>`);

// Homepage counts and "Updated" month: app.js fills these in the browser, but the static HTML is
// what crawlers and no-JS readers see, so keep it current too.
{
  const file = path.join(ROOT, 'index.html');
  const latest = Object.values(LASTMOD).map(v => v.date).filter(Boolean).sort().pop() || TODAY;
  const month = new Date(latest + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const nP = PRODUCTS.filter(p => !badSlug(p.slug)).length, nC = Object.keys(CATEGORIES).length;
  // Round the product count down to the nearest 50 for "N+" marketing copy on hand pages.
  const nPlus = `${Math.floor(nP / 50) * 50}+`;
  const stampCopy = h => h
    .replace(/\b\d{3,4}\+(?= (?:Commercial Real Estate Tools|CRE tools|software tools|Products Compared|products across|commercial real estate software companies|tools across))/g, nPlus)
    .replace(/across \d+ categories/g, `across ${nC} categories`);
  for (const f of ['about.html', 'market-map.html']) { const abs = path.join(ROOT, f); if (fs.existsSync(abs)) { const h = fs.readFileSync(abs, 'utf8'), n = stampCopy(h); if (n !== h) fs.writeFileSync(abs, n); } }
  const html = stampCopy(fs.readFileSync(file, 'utf8'))
    .replace(/(id="hero-count">)[^<]*/, `$1${nP}+`).replace(/(id="hero-cats">)[^<]*/, `$1${nC}`)
    .replace(/data-target="\d*" id="counter-products">[^<]*/, `data-target="${nP}" id="counter-products">${nP}`)
    .replace(/data-target="\d*" id="counter-categories">[^<]*/, `data-target="${nC}" id="counter-categories">${nC}`)
    .replace(/(id="proof-tools">)[^<]*/, `$1${nP} tools reviewed`).replace(/(id="proof-cats">)[^<]*/, `$1${nC} categories`)
    .replace(/<span(?: id="proof-updated")?>Updated [A-Z][a-z]+ \d{4}<\/span>/, `<span id="proof-updated">Updated ${month}</span>`);
  fs.writeFileSync(file, html);
}

fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), renderSitemap());

// ---------- page references for the vendor portal (impressions) ----------
// For every page in the sitemap: the products its main content links to, leaving out the page's own
// listing. The portal counts a view of the page as an impression for each of them.
(function writeReferences() {
  const pages = [], by = {}, titles = {};
  for (const m of fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const url = m[1].slice(BASE.length) || '/', abs = path.join(ROOT, url.endsWith('/') ? `${url}index.html` : url);
    if (!fs.existsSync(abs)) continue;
    const html = fs.readFileSync(abs, 'utf8'), main = html.slice(Math.max(html.indexOf('</nav>'), 0), html.lastIndexOf('<footer') > 0 ? html.lastIndexOf('<footer') : html.length);
    const own = (/^\/products\/([^/]+)\//.exec(url) || [])[1], slugs = new Set([...main.matchAll(/href="\/products\/([^/"]+)\/"/g)].map(x => x[1]).filter(x => x !== own));
    if (!slugs.size) continue;
    const i = pages.push(url) - 1;
    for (const x of slugs) (by[x] = by[x] || []).push(i);
    const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html);
    titles[url] = h1 ? stripTags(h1[1]).replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').replace(/\s*\((?:19|20)\d\d\)$/, '').trim().slice(0, 120) : '';
  }
  fs.mkdirSync(path.join(ROOT, 'data/portal'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'data/portal/refs.json'), JSON.stringify({ pages, by: Object.fromEntries(Object.entries(by).sort()) }) + '\n');
  writePeers(titles);
})();

// ---------- competitors for the vendor portal ----------
// Per product: its categories, when its page first went up, the products on its alternatives page and
// the pages that list it as an alternative, its head-to-head comparisons, and the most similar products
// by category, property type and buyer role. The portal adds what visitors looked at on top.
function writePeers(titles) {
  const live = PRODUCTS.filter(p => !badSlug(p.slug) && !['unverifiable', 'defunct'].includes(p.status) && !p.not_software);
  const ok = new Set(live.map(p => p.slug)), cats = {}, peers = {};
  for (const [c, v] of Object.entries(CATEGORIES)) for (const s of v.products || []) if (ok.has(s)) (cats[s] = cats[s] || []).push(c);
  const one = s => (peers[s] = peers[s] || {});
  for (const p of live) {
    const x = one(p.slug), first = (LASTMOD[productPath(p.slug)] || {}).first;
    x.c = cats[p.slug] || [];
    if (first) x.a = first;
    if (/^\/img\//.test(p.logo_url || '')) x.l = p.logo_url;
  }
  for (const [s, alt] of Object.entries(EDITORIAL.alternatives || {})) {
    if (!ok.has(s)) continue;
    for (const o of (alt.picks || []).map(x => x.slug).filter(o => ok.has(o) && o !== s)) { (one(s).alt = one(s).alt || []).push(o); (one(o).of = one(o).of || []).push(s); }
  }
  for (const c of EDITORIAL.comparisons || []) {
    if (!ok.has(c.a) || !ok.has(c.b)) continue;
    (one(c.a).vs = one(c.a).vs || []).push([c.b, comparePath(c.a, c.b)]); (one(c.b).vs = one(c.b).vs || []).push([c.a, comparePath(c.a, c.b)]);
  }
  const roles = p => new Set(((p.target_audience || {}).roles || []).map(r => r.toLowerCase()));
  const types = p => new Set((p.property_types || []).map(r => r.toLowerCase()));
  const shared = (a, b) => { let n = 0; for (const v of a) if (b.has(v)) n++; return n; };
  const facts = Object.fromEntries(live.map(p => [p.slug, { p, c: new Set(cats[p.slug] || []), r: roles(p), t: types(p) }]));
  for (const p of live) {
    const me = facts[p.slug], scored = [];
    for (const o of live) {
      if (o.slug === p.slug) continue;
      const f = facts[o.slug], c = shared(me.c, f.c);
      if (!c) continue;
      scored.push([o.slug, 2 * (p.primary_category && p.primary_category === o.primary_category) + c + 0.5 * Math.min(shared(me.t, f.t), 3) + 0.5 * Math.min(shared(me.r, f.r), 3)]);
    }
    const sim = scored.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10).map(x => x[0]);
    if (sim.length) one(p.slug).sim = sim;
  }
  const names = Object.fromEntries(Object.entries(CATEGORIES).map(([c, v]) => [c, v.name]));
  fs.writeFileSync(path.join(ROOT, 'data/portal/peers.json'), JSON.stringify({ t: titles, n: names, p: Object.fromEntries(Object.entries(peers).sort()) }) + '\n');
}
fs.writeFileSync(path.join(ROOT, 'llms.txt'), renderLlmsTxt());
{ const latest = Object.values(LASTMOD).map(e => e.date).filter(Boolean).sort().pop() || TODAY;
  fs.writeFileSync(path.join(ROOT, 'llms-full.txt'), renderLlmsFullTxt(latest));
  fs.mkdirSync(path.join(ROOT, 'api'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'api/tools.json'), renderToolsJson(latest)); }
saveLastmod();

console.log(`Built ${productCount} product pages, ${categoryCount} category pages, ${altCount} alternatives pages + hub, ${cmpCount} comparison pages, ${HUBS.length} integration hubs, ${stackCount} starter stacks + hub, ${popCount} popular comparisons on compare.html, ${footerCount} shared footers, ${BADGES.files} badges for ${BADGES.products} products (${BADGES.top} with unlocked badges, ${BADGES.unlocked} in all), ${FREE_PAGES.length} free tool pages, ${REF_OUT.length} reference pages, ${GUIDE_JSON.length} guides from data, sitemap.xml, llms.txt, llms-full.txt, api/tools.json`);
