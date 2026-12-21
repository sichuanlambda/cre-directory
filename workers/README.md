# Submission worker (retired form)

The open submit form closed on 2026-12-21; new tools go through the vendor
portal in `workers/portal`. `submit-worker.js` still answers at
`https://cre-submit.nathaninproduct.workers.dev`, stores nothing, and points
callers to the submit page. To redeploy: `cd workers && npx wrangler deploy`.

Old submissions stay in the private Cloudflare D1 database `cre-submissions`
(table `submissions`, schema in `schema.sql`), emails included, with redacted
copies in `data/submissions/`.

## Reading the database

```bash
cd workers
npx wrangler d1 execute cre-submissions --remote --json \
  --command "SELECT * FROM submissions WHERE status = 'pending' ORDER BY submitted_at"
```

After a submission is handled, record it so the queue stays accurate:

```bash
npx wrangler d1 execute cre-submissions --remote --command \
  "UPDATE submissions SET status = 'processed', product_slug = '<slug>', processed_at = date('now') WHERE id = '<id>'"
```

Use `status = 'rejected'` with `rejected_reason` for spam, duplicates and
non-CRE tools. The row `id` matches the pending file name without `.json`.
