# CRE Software Directory

Source for [cresoftware.tech](https://cresoftware.tech), a directory of commercial real estate software. Static site hosted on GitHub Pages (deploys from `main`).

## How the site is built

All product and category pages are **generated** from the data files. Do not edit files under `products/` or `categories/` by hand; edit the data and rebuild.

```
data/products.json     # 208 product records (the source of truth)
data/categories.json   # 14 categories: membership, descriptions, editorial, FAQ
scripts/build.js       # static site generator (zero dependencies)
```

Rebuild after any data change:

```bash
node scripts/build.js
```

This regenerates:

- `products/<slug>/index.html` — one page per product
- `categories/<slug>/index.html` — one page per category
- `alternatives/<slug>/index.html` + `alternatives/index.html` — alternatives guides and hub (from `data/editorial.json`)
- `compare/<a>-vs-<b>/index.html` — comparison pages (from `data/editorial.json`)
- `starter-stacks/<role>/index.html` + `starter-stacks/index.html` — starter software stacks by role (from `data/stacks.json`)
- `integrations/<hub>/index.html` + `integrations/index.html` — integration hubs
- `sitemap.xml` — real URLs with lastmod
- `llms.txt` — site map for AI assistants and answer engines
- `llms-full.txt` — every listing, guide pick, alternatives ranking and comparison in one Markdown file for AI assistants
- `api/tools.json` — every published listing as JSON (pricing, audience, features, integrations, pros and cons, last checked date)
- Blocks inside hand-maintained pages between marker comments (`SITE-FOOTER`, `HOME-COMPARISONS`, `HOME-ALTERNATIVES`, `POPULAR-COMPARISONS`, `GUIDE-RELATED`). Never edit between markers; the build overwrites them.

`data/lastmod.json` stores a content hash per URL. A page's sitemap `lastmod` (and the visible "Updated" date on editorial pages) only moves when the content between the nav and the footer changes, so leave that file alone and commit it with the rest of the build output.

Commit the regenerated output along with the data change.

## Starter stacks

`data/stacks.json` holds one entry per role with three tiers (`start`, `add`, `skip`). Each item names a product slug, the job it covers, alternatives, and a `cost` with `monthly_usd` (normalized from the vendor's published price, or `null` when sold by quote), the `basis` of that figure, the `checked` date and the vendor `source` URL (`"listing"` when the vendor site blocks automated checks). `from: true` marks a starting price. The lean total is the start tier; the fuller total adds the add tier and drops any start item an add item `replaces`. Text fields can use `{{lean}}` / `{{full}}` (or `{{lean:<role>}}`) and the build fills in the current totals. After a rebuild, run `node scripts/check-stacks.js` to recompute every total from the data and compare it with the generated pages.

## Guides written as data

`data/guides/<slug>.json` becomes `guides/<slug>.html` (`scripts/pages/json-guides.js`). The file holds the TL;DR, sections, ranked picks, FAQ, method and numbered sources. Text uses `**bold**`, `[label](url)` and `[^3]` for a citation. `photo` names an existing key in `data/photos.json`. The guide is registered, linked in the footer (in its `FOOTER_GUIDE_GROUPS` group in `scripts/build.js`, or its category's group if it is not listed), sitemap and llms.txt, and ranked picks feed the Top badges. Check one with `node scripts/check-guides.js <slug>`. Rank only tools whose own pages could be read, cite every fact, and publish no price the vendor does not publish.

## Free tools

`data/free-tools.json` holds the copy for `/free-tools/` and each tool page (`scripts/pages/free-tools.js`). The code is `js/tools/<slug>.js`: a declarative tool has `fields` and a pure `calc()`, which the build also runs to print a worked example; a custom tool has `mount()`. `js/tools/kit.js` draws the form, results, CSV and calendar files. Run `node scripts/test-tools.js` after any change. Dated data: `pm-pricing-data.js` (vendor prices, checked December 1, 2026), `contract-terms-data.js` (public terms), `ll97-data.js` (NYC rule).

## Reference pages

`scripts/pages/reference-pages.js` builds `/prices/`, `/free-software/`, `/api-directory/`, `/whats-new/` (with `feed.xml`), `/guides/` and `/workspace/` from the product data, `/who-owns-cre-software/` from `data/ownership.json` and `/cre-deadlines/` from `data/deadlines.json`. It also writes `data/tool-index.json`, the small product file the finder, stack checker and workspace load.

## Workspace and reader accounts

`js/workspace.js` runs on every page. It keeps saved tools, notes, prices, renewal dates and calculator runs in the visitor's browser. Reader accounts are off until `accounts_url` is set in `data/site.json`; then every page also loads `js/accounts.js`, which adds emailed-code sign-in and sync on `/workspace/`.

## Hand-maintained pages

- `index.html` (homepage), `market-map.html`, `compare.html`, `submit.html`
- `guides/*.html` — editorial buyer's guides (nav, related-reading block and footer are injected by the build)
  - Category guides are named after a category slug. Topic guides that cover one job across categories (e.g. `ai-underwriting-software.html`) must be registered in `TOPIC_GUIDES` in `scripts/build.js` with a footer label and the category whose editorial feeds their related-reading block.
- `css/style.css`, `js/app.js` (homepage/compare interactivity + shared helpers)

## Legacy URLs

The old hash-based routes (`product.html#slug`, `category.html#slug`) are redirect
shells that forward to `/products/<slug>/` and `/categories/<slug>/`. Keep them.

## Adding a product

1. Add a record to `data/products.json` (copy an existing well-filled record as a template; `slug` must be URL-safe: letters, digits, hyphens).
2. Add the slug to the right category's `products` array in `data/categories.json` (one primary category; at most two).
3. Run `node scripts/build.js` and commit.

## Images

- Editorial photos: `data/photos.json` (Unsplash, credits shown on each page and listed on the about page), files in `img/photos/` (1600px and 800px WebP). A new category or topic guide needs an entry keyed by its slug.
- Social cards: `scripts/og-images.sh` builds 1200x630 JPEGs in `img/og/` from the photos and from each product's first screenshot. Re-run it after adding photos or screenshots.
- The build writes og/twitter image tags (with size and alt), ImageObject JSON-LD with photographer credit and license, an image sitemap, and header-photo preloads.

## IndexNow

`.github/workflows/indexnow.yml` pings IndexNow (Bing and partners; Bing feeds ChatGPT search) after every push to main that changes `sitemap.xml`, once GitHub Pages serves the new sitemap. It submits only URLs whose lastmod changed (`scripts/indexnow.js`). Run the workflow manually with "all" to resubmit everything. The key file is the 32-character `.txt` at the site root; do not delete it.
