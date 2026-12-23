const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const page = (env, title, sub, main, script = '') => `<!DOCTYPE html>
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
<footer class="foot"><div class="wrap"><a href="${esc(env.SITE)}">Back to the directory</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a>${env.CONTACT_EMAIL ? `<a href="mailto:${esc(env.CONTACT_EMAIL)}">Contact</a>` : ''}</div></footer>
${script}
</body>
</html>`;

export const shell = (which, env) => page(env, which === 'admin' ? 'Review queue' : 'Vendor portal', which === 'admin' ? 'Review' : 'Vendor portal',
  '<main class="wrap" id="app" tabindex="-1"><p class="muted">Loading...</p></main>', `<script type="module" src="/assets/${which}.js"></script>`);

export const privacy = env => page(env, 'Privacy', 'Vendor portal', `<main class="wrap prose" id="app"><h1>Privacy in the vendor portal</h1>
<p class="lead">This covers vendor accounts. Reading the directory needs no account.</p>
<h2>What we keep</h2><ul><li>Your email, and your name and job title if you add them.</li><li>Drafts, submissions, images, messages and requests you send us.</li><li>Which listings you can edit, and a record of decisions about them.</li><li>When you agreed to our terms, whether you asked for marketing email, and when you changed your mind.</li><li>The page or kind of site you came from when you signed up, such as a listing page or a search engine.</li><li>A scrambled form of your network address for up to two days, to stop abuse.</li></ul>
<h2>Portal visits</h2><p>We count how many people open the portal, ask for a code and sign up each day. These are daily totals with no visitor behind them.</p>
<h2>Listing statistics</h2><p>Pages on the directory count views, and we count clicks to a vendor's website from listings, guides and comparisons. We use no cookies and keep no record of visitors. A scrambled key that changes every day, kept for two days, makes sure one person counts once a day and lets us count which other pages the same person opened that day.</p><p>We keep daily totals only: views, clicks, the kind of place a visit came from (a search engine, an AI assistant or another website, by name, never the full address), the country, other pages opened the same day, and how many visits looked automated. Vendors see these for their own listing. They never see another vendor's numbers.</p>
<h2>Why</h2><p>To sign you in, to check that you work with the company, to review and publish listing changes, and to email you about them. We do not sell your details or give them to advertisers.</p>
<h2>Marketing email</h2><p>We send news, tips and offers only if you ticked the box for it. It is never needed to use the portal. Stop at any time with the link in each email, or under Account. You will still get messages about your own listing.</p>
<h2>What is public</h2><p>Approved listing facts and images. Your email, name, notes and messages are never published. Colleagues who manage the same listing can see your email, name and job title.</p>
<h2>Who handles it</h2><p>Cloudflare hosts the portal and its database. An email service delivers our messages. GitHub stores the published listing facts.</p>
<h2>How long</h2><p>Drafts left alone for a year are deleted. Private copies of images are deleted 90 days after a decision. Everything else stays until you delete your account.</p>
<h2>Your choices</h2><p>Under Account you can turn marketing email on or off, download your information, sign out everywhere, or delete your account. Deleting it removes your details, drafts, messages and access. Published listings stay, without your name.</p>
${env.CONTACT_EMAIL ? `<p>Questions: <a href="mailto:${esc(env.CONTACT_EMAIL)}">${esc(env.CONTACT_EMAIL)}</a></p>` : ''}<p><a href="/">Back to the portal</a></p></main>`);

// The date here is the version people agree to (TERMS in consent.js). Change both together.
export const terms = env => page(env, 'Terms', 'Vendor portal', `<main class="wrap prose" id="app"><h1>Terms for vendor accounts</h1>
<p class="lead">In force from December 22, 2026. They cover the CRE Software Directory vendor portal. "We" means CRE Software Directory.</p>
<h2>Your account</h2><ul><li>Use your own email, and only manage products you are allowed to speak for.</li><li>You are responsible for what is done from your account. Tell us if you think someone else is using it.</li><li>An account is free. If you buy a paid placement, we agree that with you separately.</li></ul>
<h2>What you send us</h2><ul><li>Send facts that are true and that buyers can check, and only text, logos and images you have the right to share.</li><li>You keep what you own. You let us publish, edit, shorten and translate it, free of charge, to run and promote the directory, including on our social channels and in search and AI results.</li><li>No malware, spam, hidden text or attempts to get around review.</li></ul>
<h2>What we decide</h2><ul><li>We review every listing and change. We may edit, decline or remove one.</li><li>Pros, cons, rankings and guides are written by us. Paying for placement never changes them.</li><li>Use our badge only while your product is listed, and do not change what it says.</li></ul>
<h2>Email</h2><p>We email sign-in codes and messages about your listing, because the portal does not work without them. News, tips and offers are separate: we send those only if you tick the box, and you can stop at any time.</p>
<h2>Your details</h2><p>The <a href="/privacy">privacy page</a> says what we keep, why and for how long.</p>
<h2>What we do not promise</h2><p>We try to keep the directory and its numbers right and online, but we provide them as they are, without warranties. We do not promise any number of visits, leads or sales. As far as the law allows, we are not liable for lost profits or indirect losses from using the portal.</p>
<h2>Ending it</h2><p>You can delete your account at any time under Account. Published listing facts stay. We may close an account that breaks these terms.</p>
<h2>Changes</h2><p>If we change these terms in a way that matters, we will ask you to agree again the next time you sign in.</p>
${env.CONTACT_EMAIL ? `<p>Questions: <a href="mailto:${esc(env.CONTACT_EMAIL)}">${esc(env.CONTACT_EMAIL)}</a></p>` : ''}<p><a href="/">Back to the portal</a></p></main>`);
