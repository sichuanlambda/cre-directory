# Vendor portal

Vendors sign in with a code sent to their email, then submit or manage their listing. Every change is
reviewed before it goes live. It is a separate Cloudflare Worker from `cre-submit`, so the public form
keeps working whatever happens here.

## For vendors

Built for one product per person. A second one is under Account.

- **Overview:** what state the listing is in, the badge, the last 30 days, what is missing.
- **Edit:** saves as they type. Changes go through review and the live listing stays up meanwhile. While
  something is in review they can keep editing and send updates.
- **Analytics:** impressions, listing views and clicks to their website, per week. An impression is a view of
  any page the product appears on (`data/portal/refs.json`, written by the build).
- **Badges:** Listed, plus one unlocked for every guide that ranks them (No. 1, Top 3, Top 5, Top 10), with a
  check that one is on their homepage.
- **Questions for our reviewers:** a private thread about one submission. Both sides get an email.
- **Ask our editors:** for the parts we write (pros, cons, guides).

## For reviewers (`/admin`)

Queue, access requests, editorial requests, the old form's submissions, people, activity and health.
Approve all or some of the fields and images, fix the wording first, ask for changes, or decline.

## How a change reaches the site

    vendor sends for review (a working copy keeps their later edits apart)
      ->  reviewer sees live vs proposed, for exactly what was sent
      ->  approve: one commit adds data/portal/approved/<id>.json and any images
            ->  Build workflow: scripts/portal-apply.mjs checks it again and merges it, then build.js
            ->  vendor is emailed that it is live, with the listing and badge links
            ->  anything they had not sent yet becomes their next draft

- **Vendors can propose:** the fields in `FIELDS` in `shared/listing.mjs`, a logo and screenshots.
- **Only we write:** pros, cons, rankings, Featured placement, verification, status, page address.
- **Access:** an email on the listing's own domain gets edit access at once. Everyone else waits for a
  reviewer. Free mail and builder hosts never count as proof.
- **New listings** need an independent source plus at least two pros and two cons from the reviewer.
- **An approval covers the version that was on screen.** If the vendor sends an update or the live
  listing changes first, it is refused and the reviewer sees the new comparison.
- `js/app.js` makes product text safe where data loads, and the portal refuses `< > \`` and hidden
  characters when saving, approving and publishing. Keep both.

## Analytics

`js/listing-stats.js` runs on the site only when `data/site.json` has a portal address. A view counts
once a person has spent a few seconds on the page and done something, once a day. No cookies, nothing about
visitors is stored. Numbers start the day the portal goes live.

Listing pages also report each load at once, with a hint when the browser is driven by a program. With
the user agent and the network (cloud and hosting networks count as automated), that splits visits into
people, quick exits and automated. Views also record where the person came from (a directory page, a
search engine, an AI assistant, another site), the country, and other listings and pages the same person
opened that day (`stats_trail`, keyed by a daily scrambled key and deleted after two days). The Market tab
combines those co-views with `data/portal/peers.json` from the build: comparisons, alternatives pages,
similar products and newly listed products. Vendors never see another vendor's numbers.

## Try it locally

    node workers/portal/test/preview.mjs --seed   # portal :8790, site :8792, mail at :8790/dev/outbox
    node workers/portal/test/e2e.mjs              # full test run, also on every pull request
    node workers/portal/test/readers.mjs          # reader accounts; its own ports, so both can run

Both use a scratch copy and a stand-in GitHub. Reviewer sign-in is admin@cresoftware.test.

## Go live

Needs an email sender that can send from a domain we control (Resend, with its DNS records added).

    ./workers/portal/setup.sh

It signs in to Cloudflare, adds the tables, deploys, and asks for each secret. Then open `/admin`, check
Health, try one edit, and put the address in `data/site.json` in a pull request. That switches on the links
from product pages, the footer and the submit page, and the counter.

To stop it: empty `portal_url`, then `npx wrangler delete --name cre-portal`. The site is not affected.

## Reader accounts

Buyers sign in from the public site, so `/r` takes a bearer token and only answers the origin in `SITE`. The
emailed code and the `users` table are shared with vendors and nothing else is: a reader token never works on
`/api`, a vendor cookie never works on `/r`, and a code asked for on one side cannot be used on the other.

- `POST /r/auth/code {email}`, `POST /r/auth/verify {challenge, code}` gives `{token, email, expires}` (60 days,
  ten at most per person). `POST /r/auth/sign-out`, `/r/auth/sign-out-everywhere`.
- `GET|PATCH|DELETE /r/me`, `GET /r/me/export`. Deleting one side keeps the other.
- `GET|PUT /r/workspace`: `{baseVersion, data}`, or 409 with the newer copy. 200 KB at most, so leave `data` out
  of runs. `clean()` in `src/readers.js` follows `clean()` in `js/workspace.js`; keep them in step.
- `POST /r/prices`, `GET /r/prices/:slug[?basis=]`: give one to see any. Grouped figures only, from eight reports by people
  at five or more companies (free mail is not a company), 36 months back, two significant figures.
- `GET /r/unsubscribe` asks, its POST does it. The signature in the link is the permission, so it has no origin rule.
- Vendors get `saves` in their listing numbers, from five readers up.

Email (`src/reader-jobs.js`), from 14:00 UTC, 30 per run, one of each kind per person per day: renewal notice
dates 60, 30 and 7 days ahead, and saved tools whose price text changed or that left `data/tool-index.json` on the
site. The first comparison is silent. An index that lost over 40% of its tools is ignored, and prices that nearly all
change at once are taken as our rewording. A failed send is tried again the next day.

Go live: `npx wrangler d1 migrations apply cre-submissions --remote`, then deploy, in that order, because vendor
sign-in uses the new tables too. No new secrets or settings.

## Records

Accounts, drafts and counts live in the private D1 database `cre-submissions`, next to the old
`submissions` table. The repo only ever receives listing facts: no emails, names or notes. People can
download their information or delete their account. `/privacy` says what is kept and for how long.
