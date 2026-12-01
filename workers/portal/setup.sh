#!/bin/bash
# Puts the vendor portal live. Safe to run again: it skips secrets that are already set.
# You type the secrets yourself; nothing is written to disk.
set -euo pipefail
cd "$(dirname "$0")"
W="npx --yes wrangler@4"
say() { printf '\n\033[1m%s\033[0m\n' "$1"; }

say "1. Cloudflare sign-in"
$W whoami >/dev/null 2>&1 || $W login
$W whoami | grep -iE "account|email" | head -3 || true

say "2. Database tables"
$W d1 migrations apply cre-submissions --remote

say "3. First deploy (nobody can sign in until email is set up)"
$W deploy

say "4. Secrets"
HAVE=$($W secret list 2>/dev/null || echo "")
need() { if echo "$HAVE" | grep -q "\"$1\""; then echo "  $1 is set"; return 1; fi; return 0; }
need AUTH_SECRET && openssl rand -hex 32 | $W secret put AUTH_SECRET
need ADMIN_EMAILS && { echo "  Reviewer emails, separated by commas:"; $W secret put ADMIN_EMAILS; }
need GITHUB_TOKEN && { echo "  Fine-grained GitHub token for sichuanlambda/cre-directory only, Contents read and write:"; $W secret put GITHUB_TOKEN; }
need RESEND_API_KEY && { echo "  Resend API key, limited to sending:"; $W secret put RESEND_API_KEY; }
need MAIL_FROM && { echo "  From address, such as: CRE Software Directory <listings@cresoftware.tech>"; $W secret put MAIL_FROM; }
need MAIL_REPLY_TO && { echo "  Reply address. Use an inbox that receives mail:"; $W secret put MAIL_REPLY_TO; }
need CONTACT_EMAIL && { echo "  Public contact email for the privacy page. Use an inbox that receives mail:"; $W secret put CONTACT_EMAIL; }

say "Done. Next:"
cat <<'TXT'
  - Open the address printed above and sign in at /admin. Check the Health page.
  - Send yourself a test edit and approve it.
  - Then put the address in data/site.json as "portal_url", in a pull request. That switches on the
    links from product pages, the footer and the submit page.
TXT
