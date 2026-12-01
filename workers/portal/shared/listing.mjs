// Rules for vendor-edited listings. Shared by the portal worker (when a vendor saves or submits and
// when we approve) and by scripts/portal-apply.mjs (when an approved change is merged), so a change
// is checked again at publish time against exactly the same rules.

export const CATEGORIES = ['Property Management', 'CRM & Marketing', 'Investment & Valuation', 'Data & Analytics', 'Construction & Development', 'Broker Tools', 'Site Selection', 'Tenant Experience', 'Accounting & Finance', 'AI & Automation', 'Listing Services', 'Crowdfunding & Investing', 'Legal & Compliance', 'Workplace & Space Management', 'Lending & Debt', 'Energy & Sustainability'];
export const COMPANY_SIZES = ['Solo', 'Small', 'Mid-Market', 'Enterprise', 'Government'];
export const PROPERTY_TYPES = ['Commercial', 'Residential', 'Retail', 'Multifamily', 'Industrial', 'Office', 'Land', 'Mixed-Use', 'Healthcare', 'Single-Family Rental', 'Hospitality', 'Short-Term Rental', 'Student Housing', 'Senior Living'];
export const PRICING_MODELS = ['Quote-based', 'Subscription', 'Freemium', 'Free', 'One-time purchase', 'Transaction-based'];
export const DEPLOYMENTS = ['Cloud', 'Mobile', 'Desktop', 'On-Premise', 'API'];

// Vendors propose facts. Pros, cons, rankings, placement, verification and ratings stay editorial.
export const FIELDS = {
  title: { label: 'Product name', type: 'text', min: 2, max: 60, required: true, strict: true },
  url: { label: 'Website', type: 'url', required: true },
  tagline: { label: 'Tagline', type: 'text', min: 10, max: 110, required: true },
  short_description: { label: 'Short description', type: 'text', min: 20, max: 160, required: true },
  description: { label: 'Full description', type: 'long', min: 120, max: 1300, required: true },
  categories: { label: 'Categories', type: 'enum', options: CATEGORIES, min: 1, max: 3, required: true },
  roles: { label: 'Who uses it', type: 'list', max: 8, itemMax: 40 },
  company_sizes: { label: 'Company sizes', type: 'enum', options: COMPANY_SIZES, max: 5 },
  property_types: { label: 'Property types', type: 'enum', options: PROPERTY_TYPES, max: 14 },
  deployment: { label: 'Deployment', type: 'enum', options: DEPLOYMENTS, max: 5 },
  pricing_model: { label: 'Pricing model', type: 'choice', options: PRICING_MODELS, required: true },
  starting_price: { label: 'Starting price', type: 'text', max: 60 },
  free_trial: { label: 'Free trial', type: 'bool' },
  free_tier: { label: 'Free plan', type: 'bool' },
  plans: { label: 'Plans', type: 'rows', max: 6, columns: { name: 40, price: 60, description: 160 }, needs: ['name', 'price'] },
  feature_groups: { label: 'Features', type: 'groups', max: 6, itemsMax: 8, nameMax: 50, descMax: 200 },
  integrations: { label: 'Integrations', type: 'list', max: 40, itemMax: 40 },
  company_name: { label: 'Company legal or trading name', type: 'text', max: 80 },
  founded: { label: 'Year founded', type: 'year' },
  headquarters: { label: 'Headquarters', type: 'text', max: 80 },
  api_docs_url: { label: 'Public API or MCP docs', type: 'url' },
};
export const FIELD_KEYS = Object.keys(FIELDS);
export const IMAGE_LIMITS = { logo: 300 * 1024, screenshot: 700 * 1024, screenshots: 3 };

// js/app.js inserts product text into the page without escaping, and JSON-LD is written into <script>
// tags, so markup characters are refused outright rather than escaped. Control and invisible
// direction characters are refused too (they can hide text from a reviewer).
const FORBIDDEN = /[<>`\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;
const FORBIDDEN_STRICT = /["\\{}]/;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const str = v => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim() : '');

export function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}
export const slugify = s => String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
export const validSlug = s => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{0,59}$/i.test(s);

const BUILDER_HOSTS = ['github.io', 'vercel.app', 'netlify.app', 'pages.dev', 'workers.dev', 'web.app', 'firebaseapp.com', 'herokuapp.com', 'onrender.com', 'fly.dev', 'rork.app', 'lovable.app', 'replit.app', 'notion.site', 'webflow.io', 'framer.website', 'framer.app', 'wixsite.com', 'wordpress.com', 'squarespace.com', 'myshopify.com', 'carrd.co', 'bubbleapps.io', 'zilla.so', 'here.now', 'chatgpt.site', 'sites.google.com', 'blogspot.com'];
const FREE_MAIL = ['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'yahoo.com', 'ymail.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'pm.me', 'gmx.com', 'gmx.de', 'mail.com', 'zoho.com', 'yandex.com', 'yandex.ru', 'qq.com', '163.com', '126.com', 'mail.ru', 'fastmail.com', 'hey.com', 'duck.com', 'tutanota.com'];
export const isBuilderHost = h => BUILDER_HOSTS.some(b => h === b || h.endsWith('.' + b));
export const isFreeMail = d => FREE_MAIL.includes(d);
export const emailDomain = e => String(e).split('@').pop().toLowerCase();

// True only when the mailbox proves control of the listing's own domain: the same host, or the
// listing is on a subdomain of the email domain. Shared hosts and free mail never count.
export function emailProvesDomain(email, listingHost) {
  const d = emailDomain(email), h = String(listingHost || '').toLowerCase().replace(/^www\./, '');
  if (!d || !h || !d.includes('.') || isFreeMail(d) || isBuilderHost(d) || isBuilderHost(h)) return false;
  return h === d || h.endsWith('.' + d);
}

function checkText(v, f, err, strict) {
  const s = str(v);
  if (typeof v !== 'string' && v != null) { err('must be text'); return ''; }
  if (FORBIDDEN.test(s)) err('cannot contain < > ` or hidden characters');
  if (strict && FORBIDDEN_STRICT.test(s)) err('cannot contain quotes, backslashes or braces');
  if (f.type !== 'long' && s.includes('\n')) err('must be one line');
  if (s && f.min && s.length < f.min) err(`needs at least ${f.min} characters`);
  if (f.max && s.length > f.max) err(`is over ${f.max} characters`);
  return s;
}
function checkUrl(v, err) {
  const s = str(v);
  if (!s) return '';
  let u;
  try { u = new URL(s); } catch { err('must be a full https:// address'); return s; }
  if (u.protocol !== 'https:') err('must start with https://');
  if (u.username || u.password || u.port) err('cannot include a login or port');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname) || /^[\d.]+$/.test(u.hostname)) err('must use a normal domain name');
  if (s.length > 200 || /[\s"'<>`\\{}|^]/.test(s)) err('contains characters we do not accept');
  return s;
}

// Returns { value, errors } for one field.
// `legacy` is the listing's current value: options it already uses stay allowed.
export function checkField(key, raw, legacy) {
  const f = FIELDS[key], errors = [];
  const err = m => { const t = `${f.label} ${m}.`; if (!errors.includes(t)) errors.push(t); };
  let value;
  switch (f.type) {
    case 'text': case 'long': value = checkText(raw, f, err, f.strict); break;
    case 'url': value = checkUrl(raw, err); break;
    case 'bool': value = raw === true; if (raw != null && typeof raw !== 'boolean') err('must be yes or no'); break;
    case 'year': {
      value = raw === '' || raw == null ? null : Number(raw);
      if (value !== null && (!Number.isInteger(value) || value < 1850 || value > new Date().getUTCFullYear())) err('must be a real year');
      break;
    }
    case 'choice': value = str(raw); if (value && !f.options.includes(value) && value !== legacy) err('is not one of the options'); break;
    case 'enum': {
      value = Array.isArray(raw) ? [...new Set(raw.map(str))].filter(Boolean) : [];
      if (value.some(x => !f.options.includes(x) && !(Array.isArray(legacy) && legacy.includes(x)))) err('has a value that is not one of the options');
      if (f.min && value.length < f.min) err(`needs at least ${f.min}`);
      if (value.length > f.max) err(`allows at most ${f.max}`);
      break;
    }
    case 'list': {
      value = Array.isArray(raw) ? [...new Set(raw.map(str))].filter(Boolean) : [];
      if (value.length > f.max) err(`allows at most ${f.max}`);
      value.forEach(x => checkText(x, { type: 'text', max: f.itemMax }, err));
      break;
    }
    case 'rows': {
      const rows = Array.isArray(raw) ? raw.filter(isObj) : [];
      if (rows.length > f.max) err(`allows at most ${f.max}`);
      value = rows.map(r => Object.fromEntries(Object.entries(f.columns).map(([c, max]) => [c, checkText(r[c] == null ? '' : r[c], { type: 'text', max }, err)])))
        .filter(r => Object.values(r).some(Boolean));
      if (value.some(r => f.needs.some(c => !r[c]))) err(`need a ${f.needs.join(' and a ')} in every row`);
      break;
    }
    case 'groups': {
      const gs = Array.isArray(raw) ? raw.filter(isObj) : [];
      if (gs.length > f.max) err(`allows at most ${f.max} groups`);
      value = gs.map(g => ({
        name: checkText(g.name == null ? '' : g.name, { type: 'text', max: f.nameMax }, err),
        features: (Array.isArray(g.features) ? g.features.filter(isObj) : []).map(x => ({
          name: checkText(x.name == null ? '' : x.name, { type: 'text', max: f.nameMax }, err),
          description: checkText(x.description == null ? '' : x.description, { type: 'text', max: f.descMax }, err),
        })).filter(x => x.name || x.description),
      })).filter(g => g.name || g.features.length);
      if (value.some(g => !g.name || !g.features.length || g.features.some(x => !x.name))) err('need a name on every group and feature');
      if (value.some(g => g.features.length > f.itemsMax)) err(`allow at most ${f.itemsMax} per group`);
      break;
    }
  }
  const empty = value === '' || value == null || (Array.isArray(value) && !value.length);
  if (f.required && empty) err('is required');
  return { value, errors };
}

export const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Checks only the given keys, so an old value that predates these rules never blocks an unrelated edit.
export function checkListing(data, keys = FIELD_KEYS, base = null) {
  const value = {}, errors = {};
  for (const k of keys) {
    const r = checkField(k, data?.[k], base?.[k]);
    value[k] = r.value;
    if (r.errors.length) errors[k] = r.errors;
  }
  const now = k => (k in value ? value[k] : data?.[k]);
  if ((keys.includes('starting_price') || keys.includes('pricing_model')) && now('starting_price') && now('pricing_model') === 'Quote-based') errors.starting_price = ['Leave the starting price empty when pricing is quote-based.'];
  return { value, errors, ok: !Object.keys(errors).length };
}

// The vendor-editable view of a products.json record.
export function project(p) {
  const pr = isObj(p.pricing) ? p.pricing : {}, ta = isObj(p.target_audience) ? p.target_audience : {}, co = isObj(p.company) ? p.company : {};
  const names = a => (Array.isArray(a) ? a : []).map(i => (isObj(i) ? i.name : i)).filter(x => typeof x === 'string' && x);
  const t = v => (typeof v === 'string' ? v : '');
  return {
    title: t(p.title), url: t(p.url), tagline: t(p.tagline), short_description: t(p.short_description), description: t(p.description),
    categories: names(p.categories), roles: names(ta.roles), company_sizes: names(ta.company_sizes), property_types: names(p.property_types),
    deployment: names(p.deployment), pricing_model: t(pr.model) || t(p.pricing_model), starting_price: pr.starting_price == null ? '' : String(pr.starting_price),
    free_trial: pr.free_trial === true, free_tier: pr.free_tier === true,
    plans: (Array.isArray(pr.plans) ? pr.plans : []).filter(isObj).map(x => ({ name: t(x.name), price: x.price == null ? '' : String(x.price), description: t(x.description) })),
    feature_groups: (Array.isArray(p.feature_groups) ? p.feature_groups : []).filter(isObj).map(g => ({ name: t(g.name), features: (Array.isArray(g.features) ? g.features : []).map(x => (isObj(x) ? { name: t(x.name), description: t(x.description) } : { name: String(x), description: '' })) })),
    integrations: names(p.integrations), company_name: t(co.name), founded: Number.isInteger(co.founded) && co.founded > 0 ? co.founded : null, headquarters: t(co.headquarters),
    api_docs_url: isObj(p.api) ? t(p.api.docs_url) : '',
  };
}

// What a buyer would miss. Shown to vendors as a checklist; it has no effect on ranking or review.
export function completeness(d, { logo, screenshots } = {}) {
  const checks = [
    ['Plain tagline', !!d.tagline], ['Full description of 300 characters or more', (d.description || '').length >= 300], ['Who uses it', (d.roles || []).length > 0], ['Company sizes', (d.company_sizes || []).length > 0],
    ['Property types', (d.property_types || []).length > 0], ['Price or plans', !!d.starting_price || (d.plans || []).length > 0 || d.pricing_model === 'Quote-based' || d.pricing_model === 'Free'],
    ['Two feature groups', (d.feature_groups || []).length >= 2], ['Integrations', (d.integrations || []).length > 0], ['Company name and headquarters', !!d.company_name && !!d.headquarters], ['Year founded', !!d.founded],
    ['Logo', !!logo], ['A screenshot', (screenshots || 0) > 0],
  ];
  return { score: Math.round(100 * checks.filter(c => c[1]).length / checks.length), missing: checks.filter(c => !c[1]).map(c => c[0]) };
}

export function diff(base, next) {
  return FIELD_KEYS.filter(k => !same(base?.[k], next?.[k]));
}

// Writes the changed keys into a products.json record. Untouched fields keep their exact stored form.
export function applyChanges(p, next, keys) {
  const ensure = k => { if (!isObj(p[k])) p[k] = {}; return p[k]; };
  for (const k of keys) {
    const v = next[k];
    switch (k) {
      case 'title': case 'short_description': case 'description': p[k] = v; break;
      case 'tagline': p.tagline = v; p.headline = v; break;
      case 'url': p.url = v; p.domain = hostOf(v); break;
      case 'categories': p.categories = v; p.primary_category = v[0].toLowerCase().replace(/[^a-z0-9]+/g, '-'); break;
      case 'roles': ensure('target_audience').roles = v; break;
      case 'company_sizes': ensure('target_audience').company_sizes = v; break;
      case 'property_types': p.property_types = v; ensure('target_audience').property_types = v; break;
      case 'deployment': p.deployment = v; break;
      case 'pricing_model': ensure('pricing').model = v; p.pricing_model = v; p.is_free = v === 'Free'; break;
      case 'starting_price': ensure('pricing').starting_price = v || null; break;
      case 'free_trial': case 'free_tier': case 'plans': ensure('pricing')[k] = v; break;
      case 'feature_groups': p.feature_groups = v; break;
      case 'integrations': {
        const old = new Map((Array.isArray(p.integrations) ? p.integrations : []).map(i => [isObj(i) ? i.name : i, i]));
        p.integrations = v.map(n => old.get(n) ?? n);
        break;
      }
      case 'company_name': ensure('company').name = v; break;
      case 'founded': if (v) ensure('company').founded = v; else delete ensure('company').founded; break;
      case 'headquarters': if (v) ensure('company').headquarters = v; else delete ensure('company').headquarters; break;
      case 'api_docs_url': if (v) ensure('api').docs_url = v; else if (isObj(p.api)) delete p.api.docs_url; break;
    }
  }
  return p;
}

// Things a reviewer should look at twice. Never shown to the vendor and never a pass or fail.
export function reviewFlags({ kind, base, next, keys, email }) {
  const out = [], host = hostOf(next.url), text = JSON.stringify(keys.map(k => next[k]));
  if (!emailProvesDomain(email, host)) out.push(isFreeMail(emailDomain(email)) ? 'Submitter uses a free email address, so it does not prove they work there.' : `Submitter's email domain (${emailDomain(email)}) does not match the site (${host}).`);
  if (isBuilderHost(host)) out.push('Hosted on a builder or staging domain.');
  if (/[\u2013\u2014]/.test(text)) out.push('Contains a long dash; house style avoids them.');
  if (/best[- ]in[- ]class|industry[- ]leading|world[- ]class|cutting[- ]edge|revolutionary|game[- ]chang|seamless|\bthe leading\b|#1\b|number one/i.test(text)) out.push('Contains marketing superlatives.');
  if (/\b\d[\d,.]*\s*(\+|%|k\b|m\b|million|billion|customers|users|clients|companies)|\$\s?\d[\d,.]*\s?(m|b|million|billion)\b/i.test(JSON.stringify([next.tagline, next.short_description, next.description]))) out.push('Makes a numeric claim in the copy; check a source.');
  if (kind === 'edit') {
    if (keys.includes('url') && hostOf(base.url) !== host) out.push(`Website moves to a different domain: ${hostOf(base.url)} to ${host}.`);
    if (keys.includes('title')) out.push('Product name changes. The page address stays the same.');
    if (keys.includes('categories')) out.push('Categories change.');
    if (['pricing_model', 'starting_price', 'plans', 'free_trial', 'free_tier'].some(k => keys.includes(k))) out.push('Pricing changes; check it against their pricing page.');
  }
  return out;
}

// PNG, JPEG or WebP by content, never by name. SVG is refused (it can carry scripts).
export function sniffImage(bytes) {
  const b = bytes, a = (i, s) => [...s].every((c, j) => b[i + j] === c.charCodeAt(0));
  if (b.length > 24 && b[0] === 0x89 && a(1, 'PNG\r\n\u001a\n')) return 'png';
  if (b.length > 24 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 24 && a(0, 'RIFF') && a(8, 'WEBP')) return 'webp';
  return null;
}
