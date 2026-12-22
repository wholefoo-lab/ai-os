// tools/test-page-weight.js
// Build-time page-weight budget check (lib/web-studio/page-weight.js, docs/web-studio-redblue-gap.md
// item 6). Builds a real on-disk dist/-shaped fixture with a small page, a bloated page, and asset
// links that resolve relative to the page's own folder, root-absolute, and one that escapes the
// walked root — then proves the checker flags only the bloated page, with its byte count
// cross-checked against independent fs.statSync() calls, and that the escaping link is never
// added (there is no fs.readFileSync of asset CONTENTS anywhere in this module — only fs.statSync
// during the walk, and only within the given root — so an out-of-root href can only ever
// contribute 0 bytes).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { assert, cleanupAndFinish, readRepoFile } = require('./test-util');
const PW = require('../lib/web-studio/page-weight');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-weight-'));
const dist = path.join(dir, 'dist');

const write = (rel, content) => {
  const full = path.join(dist, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
};

// --- fixture -------------------------------------------------------------------------------------
const indexHtml = '<!doctype html><html><head><link rel="stylesheet" href="css/site.css"></head>'
  + '<body><h1>Home</h1></body></html>';
write('index.html', indexHtml);

const siteCss = 'body{margin:0}';
const extraCss = '.extra{color:red}';
write('css/site.css', siteCss);
write('css/extra.css', extraCss);

// Root-absolute AND one-level-relative links from a one-level-deep page.
const aboutHtml = '<!doctype html><html><head>'
  + '<link rel="stylesheet" href="/css/site.css">'
  + '<link rel="stylesheet" href="../css/extra.css">'
  + '</head><body><h1>About</h1></body></html>';
write('about/index.html', aboutHtml);

// Oversized asset, plus a link that escapes the walked root entirely.
const bigJs = 'x'.repeat(200 * 1024);
const bigJsPath = write('assets/big.js', bigJs);
const heavyHtml = '<!doctype html><html><head>'
  + '<script src="../assets/big.js"></script>'
  + '<link rel="stylesheet" href="../../outside.css">'
  + '</head><body><h1>Heavy</h1></body></html>';
write('heavy/index.html', heavyHtml);

// Written OUTSIDE dist/ (dist's parent) — never walked, so it can never end up in the asset map,
// and the implementation never opens asset CONTENTS at all (only fs.statSync during the walk).
// Deliberately huge and distinctive so if it were ever counted, the bloated page's total would be
// far larger than htmlBytes + big.js alone.
const outsideCss = 'OUTSIDE'.repeat(100 * 1024);
fs.writeFileSync(path.join(dir, 'outside.css'), outsideCss);

console.log('page-weight');

// --- extractAssetHrefs: stylesheet <link>s and <script src>s, attribute order independent ---------
const hrefOrderDoc = '<head><link href="a.css" rel="stylesheet">'
  + '<link rel="stylesheet" href="b.css">'
  + '<link rel="icon" href="favicon.ico">'
  + '<script src="c.js"></script></head>';
assert(JSON.stringify(PW.extractAssetHrefs(hrefOrderDoc)) === JSON.stringify(['a.css', 'b.css', 'c.js']),
  `extractAssetHrefs finds stylesheets in either attribute order and skips a non-stylesheet <link> (got ${JSON.stringify(PW.extractAssetHrefs(hrefOrderDoc))})`);

const hrefs = (doc) => JSON.stringify(PW.extractAssetHrefs(doc));
assert(hrefs('<link rel=stylesheet href=/a.css><script src=b.js></script><script defer src=c.js></script>') === '["/a.css","b.js","c.js"]',
  'unquoted attributes (minified HTML) are read');
assert(hrefs("<LINK REL='preload stylesheet' HREF='a.css'><link rel=STYLESHEET href=b.css>") === '["a.css","b.css"]', 'single quotes, upper case and a multi-word rel are read');
assert(hrefs('<script data-src="a.js"></script><link rel="stylesheet" data-href="b.css"><script>var src="c.js"</script>') === '[]',
  'data-src, data-href and inline script text are not linked files');
const t0 = Date.now();
PW.extractAssetHrefs('<link '.repeat(50000));
assert(Date.now() - t0 < 2000, 'a page of unclosed tags does not stall the server (took 10 s before the fix)');
assert(PW.resolveAssetPath('index.html', 'my%20site.css') === 'my site.css', 'a URL-encoded file name matches the file on disk');
assert(PW.resolveAssetPath('index.html', '100%.css') === '100%.css', 'a stray % does not throw');
assert(PW.resolveAssetPath('index.html', '%2e%2e/outside.css') === '../outside.css', 'an encoded ../ still only yields an out-of-root lookup key');

// --- scorePageWeight: pure — no fs access, just already-read HTML + a Map of asset sizes ----------
const dedupeHtml = '<link rel="stylesheet" href="css/a.css"><link rel="stylesheet" href="css/a.css">';
const scored = PW.scorePageWeight('index.html', dedupeHtml, new Map([['css/a.css', 100]]));
assert(scored.htmlBytes === Buffer.byteLength(dedupeHtml, 'utf8'), 'scorePageWeight counts the HTML bytes directly');
assert(scored.assetBytes === 100, `a stylesheet linked twice is counted ONCE, not twice (got ${scored.assetBytes})`);
assert(scored.overBudget === false, 'a 100-byte asset plus tiny HTML is nowhere near the 150KB budget');

// --- resolveAssetPath: page-folder-relative, root-absolute, and root-escaping ---------------------
assert(PW.resolveAssetPath('about/index.html', '/css/site.css') === 'css/site.css',
  'a root-absolute href resolves from the site root');
assert(PW.resolveAssetPath('about/index.html', '../css/extra.css') === 'css/extra.css',
  'a relative href resolves against the PAGE\'s own folder, not the site root');
const escaped = PW.resolveAssetPath('heavy/index.html', '../../outside.css');
assert(escaped.startsWith('../'), `an href that escapes the root normalizes to a key starting with "../" (got ${escaped})`);

// --- collectAssetSizes: the one directory walk ----------------------------------------------------
const sizes = PW.collectAssetSizes(dist);
assert(sizes.get('css/site.css') === fs.statSync(path.join(dist, 'css/site.css')).size, 'css/site.css size matches fs.statSync');
assert(sizes.get('css/extra.css') === fs.statSync(path.join(dist, 'css/extra.css')).size, 'css/extra.css size matches fs.statSync');
assert(sizes.get('assets/big.js') === fs.statSync(bigJsPath).size, 'assets/big.js size matches fs.statSync');
assert(sizes.get('outside.css') === undefined, 'outside.css (outside the walked root) is not in the asset map');

// --- auditPageWeight: the fs-facing entry point -----------------------------------------------------
const files = [
  { path: 'index.html', html: indexHtml },
  { path: 'about/index.html', html: aboutHtml },
  { path: 'heavy/index.html', html: heavyHtml },
];
const result = PW.auditPageWeight(dist, files);
assert(result.budgetBytes === PW.PAGE_WEIGHT_BUDGET_BYTES, 'reports the flat 150KB budget');
assert(result.budgetBytes === 150 * 1024, 'the flat budget is exactly 150KB (153600 bytes)');

const byPath = new Map(result.pages.map((p) => [p.path, p]));
assert(byPath.get('index.html').overBudget === false, 'the small page is not flagged');
assert(byPath.get('about/index.html').overBudget === false, 'the page with relative + root-absolute links is not flagged');
assert(byPath.get('heavy/index.html').overBudget === true, 'the bloated page IS flagged');

const expectedHeavyTotal = Buffer.byteLength(heavyHtml, 'utf8') + fs.statSync(bigJsPath).size;
assert(byPath.get('heavy/index.html').totalBytes === expectedHeavyTotal,
  `bloated page totalBytes matches an independently re-derived sum (expected ${expectedHeavyTotal}, got ${byPath.get('heavy/index.html').totalBytes}) — proving outside.css contributed 0 bytes`);

const flagged = result.pages.filter((p) => p.overBudget);
assert(flagged.length === 1, `exactly one page is flagged (got ${flagged.length})`);

// --- never throws, even against a nonexistent root -------------------------------------------------
const missing = PW.auditPageWeight(path.join(dir, 'does-not-exist'), []);
assert(Array.isArray(missing.pages) && missing.pages.length === 0, 'a nonexistent root returns an empty pages array without throwing');

// --- a check that breaks says so, instead of looking like a pass -------------------------------------
const realReaddir = fs.readdirSync;
fs.readdirSync = (d, ...rest) => { if (String(d).endsWith('assets')) throw new Error('EACCES'); return realReaddir(d, ...rest); };
const broken = PW.auditPageWeight(dist, files);
fs.readdirSync = realReaddir;
assert(!!broken.error && broken.pages.length === 0, 'an unreadable folder is reported as a failed check, not an under-count');

// --- the panel: the dashboard's own function, run on real results -------------------------------------
const js = readRepoFile('dashboard/js/web-studio.js');
const start = js.indexOf('function wsRenderPageWeight(');
const fnSource = js.slice(start, js.indexOf('\n}\n', start) + 2);
const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const render = new Function('escapeHtml', fnSource + '; return wsRenderPageWeight;')(escapeHtml);
const markup = (pageWeight) => { const host = {}; render(host, pageWeight); return host.innerHTML; };
const OK_TEXT = 'All pages are within budget';
assert(markup(PW.auditPageWeight(dist, files.slice(0, 2))).includes(OK_TEXT), 'panel: light pages read as within budget');
assert(markup(result).includes('heavy/index.html') && !markup(result).includes(OK_TEXT), 'panel: a heavy page is listed');
for (const [name, value] of [['failed', broken], ['missing', undefined], ['empty', { budgetBytes: 1, pages: [] }]]) {
  assert(/could not be measured/.test(markup(value)) && !markup(value).includes(OK_TEXT), `panel: a ${name} check never reads as within budget`);
}
const edge = (path) => ({ budgetBytes: 153600, pages: [{ path, totalBytes: 153601, overBudget: true }] });
assert(markup(edge('a.html')).includes('151 KB'), 'panel: one byte over 150 KB does not display as 150 KB');
assert(!markup(edge('<img src=x>')).includes('<img'), 'panel: page paths are escaped');
assert(js.includes('<div id="wsPageWeight"></div>')
  && js.includes("wsRenderPageWeight(document.getElementById('wsPageWeight'), d.pageWeight);"), 'panel: wsRenderAeo shows it');

cleanupAndFinish(dir);
