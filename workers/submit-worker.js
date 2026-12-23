/**
 * cre-submit: the old submission form's address. The form closed on 2026-12-21 and new tools now go
 * through the vendor portal (workers/portal), where people confirm their email first.
 *
 * This worker stores nothing. It points anyone (or anything) still posting here to the submit page.
 * Deploy: cd workers && npx wrangler deploy
 */
const SUBMIT = 'https://cresoftware.tech/submit.html';
const CORS = {
  'Access-Control-Allow-Origin': 'https://cresoftware.tech',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (request.method === 'GET' || request.method === 'HEAD') return Response.redirect(SUBMIT, 302);
    return Response.json({ ok: false, error: `This form has closed. Submit your tool at ${SUBMIT}` }, { status: 410, headers: CORS });
  },
};
