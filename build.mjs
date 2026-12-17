#!/usr/bin/env node
// Builds the static site into _site/ from links.json. No dependencies.
//
// The WeChat QR comes only from the WECHAT_QR_PNG_B64 environment variable
// (a GitHub Actions secret) and is inlined only into pages whose link is live
// at build time. A link outside its window gets a page with no QR in it.
//
// The build never fails half-way: a bad link entry or a missing secret is left
// out (fail closed), written to the job summary, and counted in the
// `problems` step output so the workflow can turn red after it has deployed.
// That way a mistake can never keep an expired QR online.
//
// Local preview at another moment: QR_NOW=2026-12-20T12:00+08:00 node build.mjs
// (QR_NOW is ignored on GitHub Actions.)

import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const OUT = join(ROOT, '_site');
const BASE = '/onezion-qr';
const REPO_URL = 'https://github.com/onezion12344/onezion-qr';
const OWNER_URL = 'https://onezion12344.github.io/';
// Cloudflare Web Analytics site token for onezion12344.github.io. Public (it
// ships in every page's HTML), not a secret. One Web Analytics site for the
// hostname covers both the main site and these /onezion-qr/ pages. Replace the
// placeholder with the token from Cloudflare dashboard -> Web Analytics ->
// onezion12344.github.io -> Manage site (manual JS snippet).
const CF_WEB_ANALYTICS_TOKEN = 'REPLACE_WITH_CLOUDFLARE_WEB_ANALYTICS_TOKEN';
// Cookieless beacon. Cloudflare Web Analytics does not log query strings, so
// scans are counted by the distinct scene path (/onezion-qr/w/<slug>/);
// links.json maps each slug to its printed-code source.
const ANALYTICS_BEACON = `<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='${JSON.stringify({ token: CF_WEB_ANALYTICS_TOKEN })}'></script>`;
const HKT_OFFSET_MS = 8 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ON_ACTIONS = process.env.GITHUB_ACTIONS === 'true';

const problems = [];
function problem(message) {
  problems.push(message);
  console.log(`::error::${message}`);
}

const now = !ON_ACTIONS && process.env.QR_NOW ? Date.parse(process.env.QR_NOW) : Date.now();
if (Number.isNaN(now)) throw new Error('QR_NOW is not a valid date');

// ---------- input ----------

const TIME_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)$/;
const parseTime = (s) => (typeof s === 'string' && TIME_RE.test(s) && !Number.isNaN(Date.parse(s)) ? Date.parse(s) : null);

function loadLinks() {
  let raw;
  try {
    raw = JSON.parse(readFileSync(join(ROOT, 'links.json'), 'utf8'));
  } catch (err) {
    problem(`links.json could not be read: ${err.message}. No relay pages were built.`);
    return [];
  }
  if (!Array.isArray(raw?.links)) {
    problem('links.json needs a top-level "links" array. No relay pages were built.');
    return [];
  }
  const links = [];
  const seen = new Set();
  raw.links.forEach((l, i) => {
    const errs = [];
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(l?.slug ?? '')) errs.push('slug must be lowercase letters, digits and dashes');
    else if (seen.has(l.slug)) errs.push('slug is used twice');
    if (typeof l?.label !== 'string' || !l.label.trim()) errs.push('label is required');
    if (!/^[a-z0-9][a-z0-9._-]{0,80}$/.test(l?.source ?? '')) errs.push('source must be lowercase letters, digits, dots, dashes or underscores');
    const start = parseTime(l?.start);
    const end = parseTime(l?.end);
    if (start === null) errs.push('start must look like 2026-12-19T00:00+08:00');
    if (end === null) errs.push('end must look like 2026-12-26T23:59+08:00');
    if (start !== null && end !== null && end <= start) errs.push('end must be after start');
    if (errs.length) {
      problem(`links.json entry ${i}${l?.slug ? ` (${l.slug})` : ''}: ${errs.join('; ')}. This link was left out of the site.`);
      return;
    }
    seen.add(l.slug);
    links.push({ slug: l.slug, label: l.label.trim(), source: l.source, start, end });
  });
  return links;
}

function loadQrDataUri() {
  const b64 = (process.env.WECHAT_QR_PNG_B64 || '').replace(/\s+/g, '');
  if (!b64) return null;
  const png = Buffer.from(b64, 'base64');
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (png.length < 64 || !png.subarray(0, 8).equals(signature)) {
    problem('WECHAT_QR_PNG_B64 is set but is not a base64-encoded PNG.');
    return null;
  }
  return `data:image/png;base64,${png.toString('base64')}`;
}

// ---------- formatting ----------

const pad = (n) => String(n).padStart(2, '0');
const hkt = (ms) => new Date(ms + HKT_OFFSET_MS);
const fmtDay = (ms) => { const d = hkt(ms); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const fmtTime = (ms) => { const d = hkt(ms); return `${fmtDay(ms)}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} HKT`; };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const CSS = readFileSync(join(ROOT, 'src/style.css'), 'utf8').trim();

function page({ title, body, index = false, script = '' }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="${index ? 'index, follow' : 'noindex, noarchive'}">
<title>${esc(title)}</title>
<meta name="description" content="OneZion QR: a small relay so a printed QR can expire.">
<style>
${CSS}
</style>
</head>
<body>
<header class="head"><div class="wrap">
<a class="brand" href="${BASE}/">OneZion QR</a>
<p class="what">A small relay so a printed QR can expire.</p>
</div></header>
<main><div class="wrap">
${body.trim()}
</div></main>
<footer class="foot"><div class="wrap">
<span>OneZion QR</span>
<a href="${REPO_URL}">Source on GitHub</a>
<a href="${OWNER_URL}">onezion12344.github.io</a>
</div></footer>
${script}
${ANALYTICS_BEACON}
</body>
</html>
`;
}

const siteButton = `<p><a class="button" href="${OWNER_URL}">Visit onezion12344.github.io</a></p>`;
const metaLine = (l) => `<p class="meta">code ${esc(l.slug)} · src ${esc(l.source)} · ${esc(fmtTime(l.start))} – ${esc(fmtTime(l.end))}</p>`;

const labelLine = (l) => `<p class="label">${esc(l.label)}</p>`;

function expiredInner(l) {
  const when = fmtDay(l.start) === fmtDay(l.end) ? `on ${fmtDay(l.end)}` : `from ${fmtDay(l.start)} to ${fmtDay(l.end)}`;
  return `
<h1>This code has expired</h1>
<p class="lede">Thanks for scanning. This code was live ${esc(when)} and has now been switched off. You can still find me here:</p>
${siteButton}
${metaLine(l)}`;
}

const expiredBody = (l) => `${labelLine(l)}${expiredInner(l)}`;

function upcomingBody(l) {
  return `
${labelLine(l)}
<h1>This code is not active yet</h1>
<p class="lede">It opens on ${esc(fmtTime(l.start))}. Until then, you can find me here:</p>
${siteButton}
${metaLine(l)}`;
}

function unavailableBody(l) {
  return `
${labelLine(l)}
<h1>This code is unavailable right now</h1>
<p class="lede">Something went wrong on my side. Please try again later, or find me here:</p>
${siteButton}
${metaLine(l)}`;
}

function activeBody(l, qrDataUri) {
  return `
${labelLine(l)}
<div id="live">
<h1>Add me on WeChat</h1>
<figure class="qr"><img src="${qrDataUri}" width="700" height="700" alt="WeChat QR code for OneZion"></figure>
<ul class="how">
<li><b>In WeChat:</b> press and hold the code, then choose the option to scan the QR code in the image.</li>
<li><b>In another browser:</b> save the image, then in WeChat open Scan and pick it from your photos.</li>
<li><b>On a computer:</b> scan the screen with WeChat.</li>
</ul>
<p class="meta">code ${esc(l.slug)} · src ${esc(l.source)} · valid until ${esc(fmtTime(l.end))}</p>
</div>
<div id="gone" hidden>
${expiredInner(l).trim()}
</div>`;
}

// Backstop for the gap between the end of a window and the next hourly
// rebuild: if the viewer's clock is past the end, drop the QR from the page.
// The rebuild is what actually removes it from the site.
function expiryScript(l) {
  return `<script>
(function () {
  var end = ${l.end};
  function expire() {
    var live = document.getElementById('live');
    if (live) live.parentNode.removeChild(live);
    document.getElementById('gone').hidden = false;
    document.title = ${JSON.stringify(`Expired · ${l.label} · OneZion QR`)};
  }
  var left = end - Date.now();
  if (left <= 0) expire();
  else if (left < 2147483647) setTimeout(expire, left);
})();
</script>
`;
}

// ---------- build ----------

function write(rel, content) {
  const file = join(OUT, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

const links = loadLinks();
const stateOf = (l) => (now < l.start ? 'upcoming' : now > l.end ? 'expired' : 'active');
const anyActive = links.some((l) => stateOf(l) === 'active');
const qrDataUri = anyActive ? loadQrDataUri() : null;
if (anyActive && !qrDataUri && !problems.some((p) => p.startsWith('WECHAT_QR_PNG_B64'))) {
  problem('A link is live but the WECHAT_QR_PNG_B64 secret is empty, so its page says "unavailable".');
}

rmSync(OUT, { recursive: true, force: true });

const report = [];
for (const l of links) {
  let state = stateOf(l);
  let html;
  if (state === 'active' && qrDataUri) {
    html = page({ title: `${l.label} · OneZion QR`, body: activeBody(l, qrDataUri), script: expiryScript(l) });
  } else if (state === 'active') {
    state = 'unavailable';
    html = page({ title: `${l.label} · OneZion QR`, body: unavailableBody(l) });
  } else if (state === 'upcoming') {
    html = page({ title: `Not active yet · ${l.label} · OneZion QR`, body: upcomingBody(l) });
  } else {
    html = page({ title: `Expired · ${l.label} · OneZion QR`, body: expiredBody(l) });
  }
  write(`w/${l.slug}/index.html`, html);
  report.push({ slug: l.slug, source: l.source, state, qr_in_page: state === 'active', start: fmtTime(l.start), end: fmtTime(l.end) });
}

write('index.html', page({
  title: 'OneZion QR',
  index: true,
  body: `
<p class="label">OneZion QR</p>
<h1>A small relay so a printed QR can expire</h1>
<p class="lede">A printed or on-screen QR points to a page here. While its time window is open, the page shows my WeChat QR. After the window closes, the page says the code has expired, and the WeChat QR is no longer part of this site at all.</p>
<p class="lede">Looking for me?</p>
${siteButton}`,
}));

write('404.html', page({
  title: 'Unknown code · OneZion QR',
  body: `
<p class="label">Not found</p>
<h1>This code is not recognised</h1>
<p class="lede">The link may be mistyped, or the code was retired. You can find me here:</p>
${siteButton}`,
}));

const builtAt = new Date(now).toISOString();
write('build.json', `${JSON.stringify({
  built_at: builtAt,
  built_at_hkt: fmtTime(now),
  commit: process.env.GITHUB_SHA || null,
  run: process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null,
  links: report,
  problems: problems.length,
}, null, 2)}\n`);

// ---------- report ----------

console.log(`Built ${links.length} link page(s) at ${fmtTime(now)} (${builtAt})`);
for (const r of report) console.log(`  ${r.slug}: ${r.state} (${r.start} – ${r.end})`);

if (process.env.GITHUB_STEP_SUMMARY) {
  const rows = report.map((r) => `| ${r.slug} | ${r.source} | ${r.state} | ${r.qr_in_page ? 'yes' : 'no'} | ${r.start} – ${r.end} |`);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, [
    `### OneZion QR build, ${fmtTime(now)}`,
    '',
    '| slug | src | state | QR in page | window |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
    ...(problems.length ? ['**Problems**', '', ...problems.map((p) => `- ${p}`), ''] : []),
  ].join('\n'));
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `problems=${problems.length}\n`);
if (problems.length) console.log(`${problems.length} problem(s); the site was still built and fails closed for those links.`);
