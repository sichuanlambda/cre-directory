import { HttpError } from './util.js';
import { validSlug } from '../shared/listing.mjs';

// Reads the small per-listing files the build writes, never the 2.7 MB products.json.
async function getJson(env, path, fresh) {
  const r = await fetch(`${env.DATA_BASE}/${path}${fresh ? `?t=${Date.now()}` : ''}`, fresh ? { cf: { cacheTtl: 0 } } : { cf: { cacheTtl: 120, cacheEverything: true } });
  if (r.status === 404) return null;
  if (!r.ok) throw new HttpError(502, 'The directory data is not reachable right now. Please try again.');
  return r.json();
}
export const index = (env, fresh) => getJson(env, 'index.json', fresh).then(x => x || []);
export const refs = env => getJson(env, 'refs.json').then(x => x || { pages: [], by: {} });
export const peers = env => getJson(env, 'peers.json').then(x => x || { t: {}, n: {}, p: {} });
export const ledger = env => getJson(env, 'applied.json', true).then(x => x || {});
export async function listing(env, slug, fresh) {
  if (!validSlug(slug)) throw new HttpError(404, 'Listing not found.');
  const l = await getJson(env, `listings/${slug}.json`, fresh);
  if (!l) throw new HttpError(404, 'Listing not found.');
  return l;
}
// Domain registration date, for the reviewer. Best effort.
export async function domainCreated(host) {
  const parts = host.split('.');
  const two = parts.length > 2 && /^(co|com|org|net|gov|ac)$/.test(parts.at(-2)) && parts.at(-1).length === 2;
  const d = parts.slice(two ? -3 : -2).join('.');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+){1,2}$/.test(d)) return null;
  try {
    const r = await fetch(`https://rdap.org/domain/${d}`, { signal: AbortSignal.timeout(4000) });
    const e = r.ok && ((await r.json()).events || []).find(x => x.eventAction === 'registration');
    return e ? String(e.eventDate).slice(0, 10) : null;
  } catch { return null; }
}
