const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const page = (env, title, sub, main, script = '', home = '/') => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="robots" content="noindex"><meta name="color-scheme" content="light">
<title>${title} | CRE Software Directory</title>
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml"><link rel="icon" href="/assets/favicon-32.png" type="image/png" sizes="32x32"><link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
<link rel="stylesheet" href="/assets/portal.css">
</head>
<body data-site="${esc(env.SITE)}">
<a class="skip" href="#app">Skip to content</a>
<header class="top"><div class="wrap"><a class="brand" href="${esc(home)}"><img src="/assets/logo-on-dark.svg" alt="CRE Software" width="134" height="24"><small>${sub}</small></a><nav id="nav" aria-label="Account"></nav></div></header>
${main}
<footer class="foot"><div class="wrap"><a href="${esc(env.SITE)}">Back to the directory</a><a href="/privacy">Privacy</a>${env.CONTACT_EMAIL ? `<a href="mailto:${esc(env.CONTACT_EMAIL)}">Contact</a>` : ''}</div></footer>
${script}
</body>
</html>`;

export const shell = (which, env) => page(env, which === 'admin' ? 'Review queue' : 'Vendor portal', which === 'admin' ? 'Review' : 'Vendor portal',
  '<main class="wrap" id="app" tabindex="-1"><p class="muted">Loading...</p></main>', `<script type="module" src="/assets/${which}.js"></script>`);

export const privacy = env => page(env, 'Privacy', 'Vendor portal', `<main class="wrap prose" id="app"><h1>Privacy for accounts</h1>
<p class="lead">This covers vendor accounts, and reader accounts in their own section below. Reading the directory needs no account.</p>
<h2>What we keep</h2><ul><li>Your email, and your name and job title if you add them.</li><li>Drafts, submissions, images, messages and requests you send us.</li><li>Which listings you can edit, and a record of decisions about them.</li><li>A scrambled form of your network address for up to two days, to stop abuse.</li></ul>
<h2>Listing statistics</h2><p>Pages on the directory count views, and listing pages count clicks to a vendor's website. We use no cookies and keep no record of visitors. A scrambled key that changes every day, kept for two days, makes sure one person counts once a day and lets us count which other pages the same person opened that day.</p><p>We keep daily totals only: views, clicks, the kind of place a visit came from (a search engine, an AI assistant or another website, by name, never the full address), the country, other pages opened the same day, and how many visits looked automated. Vendors see these for their own listing. They never see another vendor's numbers.</p>
<h2>Why</h2><p>To sign you in, to check that you work with the company, to review and publish listing changes, and to email you about them. We do not sell it or use it for advertising.</p>
<h2>What is public</h2><p>Approved listing facts and images. Your email, name, notes and messages are never published. Colleagues who manage the same listing can see your email, name and job title.</p>
<h2>Who handles it</h2><p>Cloudflare hosts the portal and its database. An email service delivers our messages. GitHub stores the published listing facts.</p>
<h2>How long</h2><p>Drafts left alone for a year are deleted. Private copies of images are deleted 90 days after a decision. Everything else stays until you delete your account.</p>
<h2>Your choices</h2><p>Under Account you can download your information, sign out everywhere, or delete your account. Deleting it removes your details, drafts, messages and access. Published listings stay, without your name.</p>
<h2>Reader accounts</h2><p>These keep your saved tools the same on every device. Without one, your workspace stays in your browser and we never see it.</p>
<ul><li><strong>What we keep:</strong> your email, your workspace (saved tools, notes, prices, renewal dates, calculator results and the details you gave about your business), your email settings, which reminders we sent, and any prices you report to us.</li>
<li><strong>Why:</strong> to sync your workspace, to remind you before a renewal notice date, and to tell you when a tool you saved changes its listed price or leaves the directory. Each email has a link that stops that kind of email. We do not sell any of it or use it for advertising.</li>
<li><strong>What is public:</strong> nothing. Prices you report are shown only to other readers who reported one, as grouped figures from at least eight people at five or more companies. Vendors see only how many readers saved their listing, and only from five up.</li>
<li><strong>How long:</strong> until you delete your account. A sign-in ends after 60 days.</li>
<li><strong>Your choices:</strong> from your workspace you can download everything, sign out everywhere, or delete your account. Deleting it removes your workspace, settings, price reports and sign-ins. If you also have a vendor account, that one stays until you delete it, and the other way round.</li></ul>
${env.CONTACT_EMAIL ? `<p>Questions: <a href="mailto:${esc(env.CONTACT_EMAIL)}">${esc(env.CONTACT_EMAIL)}</a></p>` : ''}<p><a href="/">Back to the portal</a></p></main>`);

const KIND = { reminders: 'renewal reminders', alerts: 'alerts about tools you saved' };
export const unsubscribePage = (env, state, kind) => page(env, 'Email settings', 'Reader account', `<main class="wrap prose" id="app">${
  state === 'bad' ? '<h1>This link does not work</h1><p>It may have been cut short in the email. You can also change your emails in your workspace.</p>'
  : state === 'done' ? `<h1>Done</h1><p>You will not get ${KIND[kind]} any more. You can turn them on again in your workspace.</p>`
  : `<h1>Stop ${KIND[kind]}?</h1><p>Other emails from us are not affected.</p><form method="post"><button class="btn primary">Stop these emails</button></form>`
}<p><a href="${esc(env.SITE)}/workspace/">Go to your workspace</a></p></main>`, '', env.SITE);
