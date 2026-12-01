export const shell = (page, site) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="robots" content="noindex">
<title>${page === 'admin' ? 'Review queue' : 'Vendor portal'} | CRE Software Directory</title>
<link rel="stylesheet" href="/assets/portal.css">
</head>
<body data-site="${site}">
<header class="top"><div class="wrap"><a class="brand" href="/">CRE <span>Software</span><small>${page === 'admin' ? 'Review queue' : 'Vendor portal'}</small></a><nav id="nav"></nav></div></header>
<main class="wrap" id="app" aria-live="polite"><p class="muted">Loading...</p></main>
<footer class="wrap foot"><a href="${site}">Back to the directory</a><span>We use your email to sign you in, to check you work with the company, and to tell you about your listing. It is never shown on the site.</span></footer>
<script type="module" src="/assets/${page}.js"></script>
</body>
</html>`;
