# Vendor portal

Vendors sign in with a code sent to their email, claim or submit a listing, and propose changes.
Nothing reaches the site until a reviewer approves it. It is a separate Cloudflare Worker from
`cre-submit`, so the public form keeps working whatever happens here.

## How a change reaches the site

    vendor saves a draft  ->  sends for review (locked)  ->  reviewer sees live vs proposed
      ->  ask for changes / decline (vendor is emailed)
      ->  approve: one commit adds data/portal/approved/<id>.json and any images
            ->  Build workflow: scripts/portal-apply.mjs checks it again and merges it, then build.js
            ->  vendor is emailed that it is live, with the listing and badge links

- **Vendors can propose:** name, website, descriptions, categories, audience, pricing, features,
  integrations, company facts, logo and screenshots. The list is `FIELDS` in `shared/listing.mjs`.
- **Only we write:** pros, cons, rankings, Featured placement, verification, status, page address.
- **Access:** an email on the listing's own domain gets edit access at once (edits are still
  reviewed). Everyone else waits for a reviewer. Free mail and builder hosts never count as proof.
- **New listings** need an independent source plus at least two pros and two cons from the reviewer.
- **Approvals apply to the version that was on screen.** If the vendor or the live listing changes
  in between, the approval is refused and the reviewer sees the new comparison.
- `js/app.js` prints product text without escaping, so `< > \`` and hidden characters are refused when
  saving, when approving and again when publishing. Do not loosen this without fixing `js/app.js`.

## Try it locally

    node workers/portal/test/preview.mjs    # portal :8790, site :8792, mail at :8790/dev/outbox
    node workers/portal/test/e2e.mjs        # full test run

Both use a scratch copy and a stand-in GitHub. Reviewer sign-in is admin@cresoftware.test.

## Go live

Needs an email sender that can send from a domain we control (Resend, with its DNS records added).

    cd workers/portal
    npx wrangler login
    npx wrangler d1 migrations apply cre-submissions --remote
    openssl rand -hex 32 | npx wrangler secret put AUTH_SECRET
    npx wrangler secret put ADMIN_EMAILS      # reviewers, comma separated
    npx wrangler secret put GITHUB_TOKEN      # fine-grained, this repo only, Contents read and write
    npx wrangler secret put RESEND_API_KEY
    npx wrangler secret put MAIL_FROM         # CRE Software Directory <listings@...>
    npx wrangler secret put MAIL_REPLY_TO     # optional: an inbox that receives mail
    npx wrangler deploy

Without the email settings the portal answers "Email is not set up yet" and nobody can sign in.
To stop it: `npx wrangler delete --name cre-portal`. The site and its data are not affected.

## Records

Accounts and drafts live in the private D1 database `cre-submissions`, next to the old `submissions`
table. The repo only ever receives listing facts: no emails, names or notes. People can delete their
account from the portal. `audit_log` keeps who decided what, by account id.
