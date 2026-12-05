const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const page = (env, title, sub, main, script = '') => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="robots" content="noindex"><meta name="color-scheme" content="light">
<title>${title} | CRE Software Directory</title>
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml"><link rel="icon" href="/assets/favicon-32.png" type="image/png" sizes="32x32"><link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
<link rel="stylesheet" href="/assets/portal.css">
</head>
<body data-site="${esc(env.SITE)}">
<a class="skip" href="#app">Skip to content</a>
<header class="top"><div class="wrap"><a class="brand" href="/"><img src="/assets/logo-on-dark.svg" alt="CRE Software" width="134" height="24"><small>${sub}</small></a><nav id="nav" aria-label="Account"></nav></div></header>
${main}
<footer class="foot"><div class="wrap"><a href="${esc(env.SITE)}">Back to the directory</a><a href="/privacy">Privacy</a>${env.CONTACT_EMAIL ? `<a href="mailto:${esc(env.CONTACT_EMAIL)}">Contact</a>` : ''}</div></footer>
${script}
</body>
</html>`;

export const shell = (which, env) => page(env, which === 'admin' ? 'Review queue' : 'Vendor portal', which === 'admin' ? 'Review' : 'Vendor portal',
  '<main class="wrap" id="app" tabindex="-1"><p class="muted">Loading...</p></main>', `<script type="module" src="/assets/${which}.js"></script>`);

export const privacy = env => page(env, 'Privacy', 'Vendor portal', `<main class="wrap prose" id="app"><h1>Privacy in the vendor portal</h1>
<p class="lead">This covers vendor accounts. Reading the directory needs no account.</p>
<h2>What we keep</h2><ul><li>Your email, and your name and job title if you add them.</li><li>Drafts, submissions, images, messages and requests you send us.</li><li>Which listings you can edit, and a record of decisions about them.</li><li>A scrambled form of your network address for up to two days, to stop abuse.</li></ul>
<h2>Listing statistics</h2><p>Pages on the directory count views, and listing pages count clicks to a vendor's website. We use no cookies and keep no record of visitors. A scrambled key that changes every day, kept for two days, makes sure one person counts once a day and lets us count which other pages the same person opened that day.</p><p>We keep daily totals only: views, clicks, the kind of place a visit came from (a search engine, an AI assistant or another website, by name, never the full address), the country, other pages opened the same day, and how many visits looked automated. Vendors see these for their own listing. They never see another vendor's numbers.</p>
<h2>Why</h2><p>To sign you in, to check that you work with the company, to review and publish listing changes, and to email you about them. We do not sell it or use it for advertising.</p>
<h2>What is public</h2><p>Approved listing facts and images. Your email, name, notes and messages are never published. Colleagues who manage the same listing can see your email, name and job title.</p>
<h2>Who handles it</h2><p>Cloudflare hosts the portal and its database. An email service delivers our messages. GitHub stores the published listing facts.</p>
<h2>How long</h2><p>Drafts left alone for a year are deleted. Private copies of images are deleted 90 days after a decision. Everything else stays until you delete your account.</p>
<h2>Your choices</h2><p>Under Account you can download your information, sign out everywhere, or delete your account. Deleting it removes your details, drafts, messages and access. Published listings stay, without your name.</p>
${env.CONTACT_EMAIL ? `<p>Questions: <a href="mailto:${esc(env.CONTACT_EMAIL)}">${esc(env.CONTACT_EMAIL)}</a></p>` : ''}<p><a href="/">Back to the portal</a></p></main>`);
