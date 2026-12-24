// tools/test-link-audit.js
// Site-wide orphan-page and broken-internal-link audit (lib/web-studio/link-audit.js,
// docs/web-studio-redblue-gap.md item 3). Builds real on-disk dist/-shaped fixtures with an orphan
// page and a dangling href, proves both are reported, proves a fully-linked fixture reports clean,
// and proves the resolution/matching logic against the exact literal values the operator specified
// (browser-accurate relative resolution, nginx-order file matching, %20/&amp; decoding, own-domain
// matching, linear time on pathological unclosed markup) — then runs the real dashboard panel
// function, exactly as tools/test-page-weight.js already does for wsRenderPageWeight.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { assert, cleanupAndFinish, readRepoFile } = require('./test-util');
const LA = require('../lib/web-studio/link-audit');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'link-audit-'));
const write = (root, rel, content) => {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
};

console.log('link-audit');

// --- extractLinkHrefs: <a> hrefs only, across comments/script/style/tag-name boundaries -----------
const doc = '<a href="a.html">A</a>'
  + '<script>var x = "<a href=fake.html>";</script>'
  + '<style>a[href="z.css"]{color:red}</style>'
  + '<!-- <a href="hidden.html">H</a> -->'
  + '<AREA HREF="not-a.html">'
  + "<A HREF='b.html' target=_blank>B</A>"
  + '<a>no href</a>';
assert(JSON.stringify(LA.extractLinkHrefs(doc)) === JSON.stringify(['a.html', 'b.html']),
  `extractLinkHrefs ignores script/style/comment content, a non-<a> tag, and an <a> with no href (got ${JSON.stringify(LA.extractLinkHrefs(doc))})`);

for (const [name, fixture] of [['<a ', '<a '.repeat(350000)], ['<a', '<a'.repeat(350000)], ['<!--', '<!--'.repeat(350000)]]) {
  const t0 = Date.now();
  LA.extractLinkHrefs(fixture);
  assert(Date.now() - t0 < 2000, `1MB of unclosed "${name}" does not stall the server (took >2s)`);
}

// --- resolveLinkPath: browser-accurate relative resolution, against the operator's literal cases --
assert(LA.resolveLinkPath('about/index.html', 'team/') === 'about/team/',
  '"team/" from about/index.html (served at /about/) resolves to /about/team/, slash kept');
assert(LA.resolveLinkPath('about/index.html', './') === 'about/',
  '"./" from about/index.html resolves to /about/');
assert(LA.resolveLinkPath('blog/post/index.html', '../') === 'blog/',
  '"../" from blog/post/index.html resolves to /blog/');
for (const [href, want] of [['/x', 'x'], ['/x/', 'x/'], ['/x/.', 'x/'], ['/x/y/..', 'x/'], ['/x/..', ''], ['x..', 'about/x..'], ['x.', 'about/x.'], ['/x/?a#b', 'x/']]) {
  assert(LA.resolveLinkPath('about/index.html', href) === want, `"${href}" keeps a final slash only when it names a folder (got ${JSON.stringify(LA.resolveLinkPath('about/index.html', href))})`);
}
assert(LA.resolveLinkPath('about/index.html', '/css/site.css') === 'css/site.css',
  'a root-absolute href resolves from the site root, ignoring the page folder');
assert(LA.resolveLinkPath('about/index.html', '../../x') === 'x',
  'a climb above the root floors at the root instead of escaping negative');
assert(LA.resolveLinkPath('index.html', '../../x') === 'x',
  'a climb above the root from the home page itself also floors at the root');
assert(LA.resolveLinkPath('index.html', 'my%20site.css') === 'my site.css', '%20 decodes correctly');
assert(LA.resolveLinkPath('index.html', 'a&amp;b.css') === 'a&b.css', '&amp; decodes correctly');
assert(LA.resolveLinkPath('index.html', '100%.css') === '100%.css', 'a stray % does not throw');

assert(LA.resolveLinkPath('about/index.html', 'https://example.com/about', 'example.com') === 'about',
  'an absolute link to the configured domain is internal');
assert(LA.resolveLinkPath('about/index.html', 'https://www.example.com/about', 'example.com') === 'about',
  'a www. link matches a bare configured domain');
assert(LA.resolveLinkPath('about/index.html', 'https://example.com/about', 'www.example.com') === 'about',
  'a bare link matches a www.-configured domain');
assert(LA.resolveLinkPath('about/index.html', 'https://other.com/about', 'example.com') === null,
  'a different host is external');
assert(LA.resolveLinkPath('about/index.html', 'https://example.com/about', '') === null,
  'an absolute link is external when no domain is configured');
assert(LA.resolveLinkPath('about/index.html', '//host/path', 'example.com') === null,
  'a protocol-relative link is ignored, never reported broken');
assert(LA.resolveLinkPath('about/index.html', 'mailto:x@y.com') === null, 'mailto: is ignored');
assert(LA.resolveLinkPath('about/index.html', 'tel:12345') === null, 'tel: is ignored');
assert(LA.resolveLinkPath('about/index.html', 'javascript:void(0)') === null, 'javascript: is ignored');
assert(LA.resolveLinkPath('about/index.html', '#section') === null, 'a bare #fragment is ignored');
assert(LA.resolveLinkPath('about/index.html', '') === null, 'an empty href (same-page) is ignored');

// "./" and "../" that land on the home page are the home page, not a path called "."
for (const [page, href] of [['index.html', './'], ['index.html', '.'], ['about/index.html', '../'], ['about/index.html', '..'], ['index.html', '../']]) {
  assert(LA.resolveLinkPath(page, href) === '', `"${href}" from ${page} is the home page (got ${JSON.stringify(LA.resolveLinkPath(page, href))})`);
}
assert(LA.resolveLinkPath('index.html', '/a//b//../c//') === 'a/b/c/', 'doubled slashes resolve as a browser and nginx do');
assert(LA.resolveLinkPath('a/b/index.html', '../c/./d/../e.html') === 'a/c/e.html', 'dots in the middle of a path resolve');

// entities are decoded before "?" and "#" are looked for; %XX after, and only in the path
for (const [href, want] of [
  ['it&#39;s.html', "it's.html"], ['it&#x27;s.html', "it's.html"], ['a&#38;b.html', 'a&b.html'], ['it&apos;s.html', "it's.html"],
  ['a&amp;#38;b', 'a&'], ['p.html?x=1&#38;y=2', 'p.html'], ['p.html&#35;top', 'p.html'], ['&#0;x', '&'], ['&#9999999;x', '&'],
  ['mailto&#58;me@x.com', null], ['c%23.html', 'c#.html'], ['why%3F.html', 'why?.html'], ['a%3Ab.html', 'a:b.html'],
  ['https://example.com?utm=1', ''], ['https://example.com.evil.com/b', null], ['https:/b', null], ['ftp://example.com/b', null],
]) {
  const got = LA.resolveLinkPath('index.html', href, 'example.com');
  assert(got === want, `${href} resolves to ${JSON.stringify(want)} (got ${JSON.stringify(got)})`);
}

assert(LA.resolveLinkPath('index.html', 'https:///about', '') === null, 'an absolute link with no host is not internal when no domain is configured');

{
  const t0 = Date.now();
  assert(LA.resolveLinkPath('index.html', '/' + '../'.repeat(300000) + 'x') === 'x', 'a very long climb still stops at the root');
  assert(Date.now() - t0 < 2000, 'a 900 KB "../" chain does not stall the server (took >2s)');
}

// --- collectFileNames: every file under root, of any type, name-only ------------------------------
const distNames = path.join(dir, 'names', 'dist');
write(distNames, 'index.html', '<p>home</p>');
write(distNames, 'about/index.html', '<p>about</p>');
write(distNames, 'assets/photo.jpg', 'binary-ish');
const fileNames = LA.collectFileNames(distNames);
assert(fileNames instanceof Set, 'collectFileNames returns a Set');
assert(fileNames.has('index.html') && fileNames.has('about/index.html') && fileNames.has('assets/photo.jpg'),
  `collectFileNames lists every file of any type, by name only (got ${JSON.stringify([...fileNames])})`);

// --- matchBuiltFile: the nginx try_files order --------------------------------------------------
const names = new Set(['about.html', 'blog/index.html', 'assets/doc.pdf']);
assert(LA.matchBuiltFile(names, 'about') === 'about.html', '/about matches about.html');
assert(LA.matchBuiltFile(names, 'about.html') === 'about.html', '/about.html matches the exact file');
assert(LA.matchBuiltFile(names, 'blog') === 'blog/index.html', '/blog matches blog/index.html');
assert(LA.matchBuiltFile(names, 'blog/index.html') === 'blog/index.html', '/blog/index.html matches the exact file');
assert(LA.matchBuiltFile(names, 'assets/doc.pdf') === 'assets/doc.pdf', 'a non-HTML file (PDF) matches as a file');
assert(LA.matchBuiltFile(names, 'missing') === null, 'a path with no matching file of any kind is unmatched');
assert(LA.matchBuiltFile(new Set(['index.html']), '') === 'index.html', 'the empty/root path matches index.html');

// "/about/" is served from about/index.html only; a folder without one hides about.html
assert(LA.matchBuiltFile(names, 'about/') === null, '/about/ is broken when only about.html exists');
assert(LA.matchBuiltFile(names, 'blog/') === 'blog/index.html', '/blog/ matches blog/index.html');
assert(LA.matchBuiltFile(names, 'assets/doc.pdf/') === null, 'a file with a slash after it is broken');
assert(LA.matchBuiltFile(new Set(['a.html', 'a/b/c.html']), 'a') === null && LA.matchBuiltFile(new Set(['a/b.html', 'a/b/c.html']), 'a/b') === null,
  'a folder without index.html is broken at any depth, even beside a page of the same name');
assert(/try_files \\?\$uri \\?\$uri\/ \\?\$uri\.html =404;/.test(readRepoFile('deploy/hosting/site-vhost.sh')), 'the hosting vhost still uses the order these rules copy');

// --- auditLinks: on-disk correctness fixture -------------------------------------------------------
const distBad = path.join(dir, 'bad', 'dist');
write(distBad, 'index.html', '<a href="about/">About</a>');
write(distBad, 'about/index.html', '<a href="/missing/">Missing</a>');
write(distBad, 'orphan/index.html', '<p>reachable from nowhere</p>');
const readPages = (root, paths) => paths.map((p) => ({ path: p, html: fs.readFileSync(path.join(root, p), 'utf8') }));
const badPages = readPages(distBad, ['index.html', 'about/index.html', 'orphan/index.html']);
const badResult = LA.auditLinks(distBad, badPages);
assert(!badResult.error, 'a valid fixture with a home page never returns an error');
assert(!badResult.tooLarge, 'a fixture where every HTML file was collected is not tooLarge');
assert(JSON.stringify(badResult.orphans) === JSON.stringify(['orphan/index.html']),
  `orphan/index.html, reachable from nowhere, is reported as an orphan (got ${JSON.stringify(badResult.orphans)})`);
assert(badResult.brokenLinks.length === 1 && badResult.brokenLinks[0].target === '/missing/',
  `the dangling /missing/ link is reported broken (got ${JSON.stringify(badResult.brokenLinks)})`);
assert(JSON.stringify(badResult.brokenLinks[0].from) === JSON.stringify(['about/index.html']),
  'the broken link records which page it was found on');

// --- auditLinks: clean fixture — same shape, fully linked, no dead links --------------------------
const distClean = path.join(dir, 'clean', 'dist');
write(distClean, 'index.html', '<a href="about/">About</a>');
write(distClean, 'about/index.html', '<a href="/orphan/">Orphan</a>');
write(distClean, 'orphan/index.html', '<p>now reachable</p>');
const cleanPages = readPages(distClean, ['index.html', 'about/index.html', 'orphan/index.html']);
const cleanResult = LA.auditLinks(distClean, cleanPages);
assert(!cleanResult.error, 'the clean fixture never returns an error');
assert(cleanResult.orphans.length === 0, `the clean fixture has no orphans (got ${JSON.stringify(cleanResult.orphans)})`);
assert(cleanResult.brokenLinks.length === 0, `the clean fixture has no broken links (got ${JSON.stringify(cleanResult.brokenLinks)})`);

// --- two pages that link only to each other are both orphans (nav is never seeded) -----------------
const distMutual = path.join(dir, 'mutual', 'dist');
write(distMutual, 'index.html', '<p>no outbound links at all</p>');
write(distMutual, 'a/index.html', '<a href="/b/">B</a>');
write(distMutual, 'b/index.html', '<a href="/a/">A</a>');
const mutualPages = readPages(distMutual, ['index.html', 'a/index.html', 'b/index.html']);
const mutualResult = LA.auditLinks(distMutual, mutualPages);
assert(JSON.stringify(mutualResult.orphans.slice().sort()) === JSON.stringify(['a/index.html', 'b/index.html']),
  `two pages linking only to each other are both orphans, proving the nav is never seeded (got ${JSON.stringify(mutualResult.orphans)})`);

// --- no home page -> error, never a crash or a false-clean result ----------------------------------
const distNoHome = path.join(dir, 'no-home', 'dist');
write(distNoHome, 'about/index.html', '<p>no index.html at the root</p>');
const noHomeResult = LA.auditLinks(distNoHome, readPages(distNoHome, ['about/index.html']));
assert(!!noHomeResult.error, `a site with no home page returns { error } (got ${JSON.stringify(noHomeResult)})`);

// --- broken links are read from every page, not only the ones the home page leads to ----------------
const distUnreached = path.join(dir, 'unreached', 'dist');
write(distUnreached, 'index.html', '<a href="./">Home</a><a href="it&#39;s/">Its</a>');
write(distUnreached, "it's/index.html", '<a href="../">Home</a><a href="/.well-known/security.txt">Security</a>');
write(distUnreached, 'lost/index.html', '<a href="/gone/">Gone</a>');
write(distUnreached, '404.html', '<a href="/gone/">Gone</a>');
write(distUnreached, '.well-known/security.txt', 'Contact: x');
const unreached = LA.auditLinks(distUnreached, readPages(distUnreached, ['index.html', "it's/index.html", 'lost/index.html', '404.html']));
assert(JSON.stringify(unreached.orphans) === JSON.stringify(['lost/index.html']),
  `only the unlinked page is an orphan (got ${JSON.stringify(unreached.orphans)})`);
assert(JSON.stringify(unreached.brokenLinks) === JSON.stringify([
  { target: '/.well-known/security.txt', from: ["it's/index.html"] }, // our hosting refuses every dot folder
  { target: '/gone/', from: ['404.html', 'lost/index.html'] },
]), `dead links on an orphan page and on 404.html are reported, and nothing else is (got ${JSON.stringify(unreached.brokenLinks)})`);
assert(/location ~ \/\\+\. \{ deny all/.test(readRepoFile('deploy/hosting/site-vhost.sh')), 'the hosting vhost still refuses dot folders');

// --- 404.html is never reported as an orphan, however it's otherwise unreached ---------------------
const dist404 = path.join(dir, '404', 'dist');
write(dist404, 'index.html', '<p>home, no links</p>');
write(dist404, '404.html', '<p>not found page</p>');
const result404 = LA.auditLinks(dist404, readPages(dist404, ['index.html', '404.html']));
assert(!result404.orphans.includes('404.html'), '404.html is never reported as an orphan');

// --- too-large: more HTML on disk than was collected (simulating wsCollectHtml's 500-page cap) -----
const distBig = path.join(dir, 'big', 'dist');
write(distBig, 'index.html', '<a href="/about/">About</a>');
write(distBig, 'about/index.html', '<a href="/missing/">Missing</a>');
write(distBig, 'extra/index.html', '<p>exists on disk but was not collected</p>'); // simulates the cap
const bigCollected = readPages(distBig, ['index.html', 'about/index.html']); // "extra/" not passed in
const bigResult = LA.auditLinks(distBig, bigCollected);
assert(bigResult.tooLarge === true, `more HTML on disk than collected pages is reported tooLarge (got ${JSON.stringify(bigResult)})`);
assert(bigResult.orphans.length === 0, 'orphans are not reported when the site is too large to check fully');
assert(bigResult.brokenLinks.length === 1 && bigResult.brokenLinks[0].target === '/missing/',
  'broken links among the collected pages are still reported even when tooLarge');

// ...and when the page left out is the home page itself: the real collector, on a site with a large folder
const serverSrc = readRepoFile('server.js');
const collectAt = serverSrc.indexOf('function wsCollectHtml(');
const wsCollectHtml = new Function('fs', 'path', serverSrc.slice(collectAt, serverSrc.indexOf('\n}\n', collectAt) + 2) + '; return wsCollectHtml;')(fs, path);
const distHuge = path.join(dir, 'huge', 'dist');
write(distHuge, 'index.html', '<a href="/blog/p1/">First</a>');
for (let i = 1; i <= 510; i++) write(distHuge, `blog/p${i}/index.html`, i === 1 ? '<a href="/dead/">Dead</a>' : 'x');
const hugePages = wsCollectHtml(distHuge);
assert(hugePages.length === 500 && !hugePages.some((p) => p.path === 'index.html'), 'the fixture is right: the collector leaves the home page out');
const huge = LA.auditLinks(distHuge, hugePages);
assert(!huge.error && huge.tooLarge === true && huge.orphans.length === 0, `a home page past the cap is a site too large to check, not a missing home page (got ${JSON.stringify(huge).slice(0, 120)})`);
assert(JSON.stringify(huge.brokenLinks) === JSON.stringify([{ target: '/dead/', from: ['blog/p1/index.html'] }]), 'its dead links are still reported');
const swapped = LA.auditLinks(distBig, [...bigCollected, { path: 'gone-since/index.html', html: '' }]);
assert(swapped.tooLarge === true, 'the pages are compared by name: an extra one does not hide a missing one');

// --- never throws, even when the filesystem walk breaks mid-way ------------------------------------
const realReaddir = fs.readdirSync;
fs.readdirSync = () => { throw new Error('EACCES'); };
const brokenFs = LA.auditLinks(distBad, badPages);
fs.readdirSync = realReaddir;
assert(!!brokenFs.error, 'an unreadable filesystem returns { error } instead of throwing');

// --- own-domain matching end-to-end: an absolute https://www.<domain> link resolves normally -------
const distDomain = path.join(dir, 'domain', 'dist');
write(distDomain, 'index.html', '<a href="https://www.example.com/about">About</a>');
write(distDomain, 'about/index.html', '<p>reached via the absolute own-domain link</p>');
const domainResult = LA.auditLinks(distDomain, readPages(distDomain, ['index.html', 'about/index.html']), 'example.com');
assert(!domainResult.error, 'own-domain fixture never errors');
assert(domainResult.orphans.length === 0, 'about/index.html is reached via its own-domain absolute link, not an orphan');
assert(domainResult.brokenLinks.length === 0, 'the own-domain absolute link is not reported broken');

// --- no domain set (how every imported site starts): full addresses may be the site's own, and the report says so ----
const distNoDomain = path.join(dir, 'no-domain', 'dist');
write(distNoDomain, 'index.html', '<a href="https://www.acme.com/about/">A</a><a href="HTTP://acme.com:80/gone/">G</a><a href="https://x.com/acme">X</a><a href="mailto:a@b.co">M</a><a href="https:///y">Y</a><a href="//cdn.co/z">Z</a>');
write(distNoDomain, 'about/index.html', '<p>about</p>');
const noDomainPages = readPages(distNoDomain, ['index.html', 'about/index.html']);
const noDomain = LA.auditLinks(distNoDomain, noDomainPages, null);
assert(JSON.stringify(noDomain.uncheckedHosts) === JSON.stringify(['acme.com', 'x.com']), `the hosts that were not checked are named, most linked first (got ${JSON.stringify(noDomain.uncheckedHosts)})`);
const withDomain = LA.auditLinks(distNoDomain, noDomainPages, 'acme.com');
assert(!withDomain.uncheckedHosts.length && !withDomain.orphans.length && withDomain.brokenLinks[0].target === '/gone/', 'with the domain set the same links are checked, and nothing is left unchecked');
assert(!cleanResult.uncheckedHosts.length, 'a site without a domain and without full addresses has nothing unchecked');

// --- a lone "%": nginx answers 400, whatever is on disk --------------------------------------------
const distPercent = path.join(dir, 'percent', 'dist');
write(distPercent, 'index.html', '<a href="100%-wool.html">bad</a><a href="50%25-off.html?a=5%">good</a><a href="caf%C3%A9.html#9%">good</a><a href="old%E9.html">not UTF-8</a>');
for (const f of ['100%-wool.html', '50%-off.html', 'caf\u00e9.html']) write(distPercent, f, 'x');
const percent = LA.auditLinks(distPercent, readPages(distPercent, ['index.html', '100%-wool.html', '50%-off.html', 'caf\u00e9.html']));
assert(JSON.stringify(percent.brokenLinks.map((b) => b.target).sort()) === JSON.stringify(['/100%-wool.html', '/old%E9.html']) && JSON.stringify(percent.orphans) === JSON.stringify(['100%-wool.html']),
  `a link with a lone % is broken and reaches nothing; %25 and a % after ? or # are fine (got ${JSON.stringify(percent)})`);

// --- the panel: the real dashboard function, run on real results ------------------------------------
const js = readRepoFile('dashboard/js/web-studio.js');
const panelStart = js.indexOf('function wsRenderLinkAudit(');
const panelSource = js.slice(panelStart, js.indexOf('\n}\n', panelStart) + 2);
const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const renderLinks = new Function('escapeHtml', panelSource + '; return wsRenderLinkAudit;')(escapeHtml);
const markup = (linkAudit) => { const host = {}; renderLinks(host, linkAudit); return host.innerHTML; };
const CANNOT_CHECK = 'could not be checked';

// defects
const defectsMarkup = markup(badResult);
assert(defectsMarkup.includes('orphan/index.html') && defectsMarkup.includes('/missing') && !defectsMarkup.includes(CANNOT_CHECK),
  'panel: defects render both the orphan page and the broken link target');

// clean
const cleanMarkup = markup(cleanResult);
assert(/No orphan pages found/.test(cleanMarkup) && /No broken internal links found/.test(cleanMarkup) && !cleanMarkup.includes(CANNOT_CHECK),
  'panel: a clean result shows clean copy for both lists, never the "could not be checked" text');

// error / missing
for (const [name, value] of [['error', { error: 'boom' }], ['missing', undefined], ['null', null]]) {
  const m = markup(value);
  assert(m.includes(CANNOT_CHECK), `panel: a ${name} linkAudit shows "could not be checked"`);
  assert(!/No orphan pages found/.test(m), `panel: a ${name} linkAudit never reads as clean`);
}

// too large: not an error, not fully clean
const tooLargeMarkup = markup({ tooLarge: true, orphans: [], brokenLinks: [{ target: '/missing', from: ['about/index.html'] }] });
assert(!tooLargeMarkup.includes(CANNOT_CHECK), 'panel: tooLarge is not rendered as a failure');
assert(/too (many|large)/i.test(tooLargeMarkup), 'panel: tooLarge shows a note that the site is too large for a full check');
assert(!/No orphan pages found/.test(tooLargeMarkup), 'panel: tooLarge never claims the orphan check came back clean');
assert(tooLargeMarkup.includes('/missing'), 'panel: tooLarge still shows broken links for the collected pages');

const tooLargeClean = markup({ tooLarge: true, orphans: [], brokenLinks: [] });
assert(/>Not checked\.</.test(tooLargeClean) && !/>Not checked\.</.test(cleanMarkup), 'panel: only tooLarge says the orphan check was not made');
assert(!/No broken internal links found/.test(tooLargeClean) && /on the pages that were checked/.test(tooLargeClean),
  'panel: tooLarge with no broken links says only the checked pages were clean');

// no domain: never reads as clean, names the addresses, and does not claim the orphan check was skipped
const noDomainMarkup = markup({ ...noDomain, orphans: [] });
assert(/no domain set/.test(noDomainMarkup) && /acme\.com, x\.com\)/.test(noDomainMarkup) && !/No broken internal links found/.test(noDomainMarkup) && /among the links that were checked/.test(noDomainMarkup),
  'panel: unchecked full addresses are named, and "no broken links" is not claimed');
assert(!/no domain set/.test(cleanMarkup) && !/no domain set/.test(markup({ ...cleanResult, uncheckedHosts: undefined })), 'panel: ...and only then');
const manyHosts = markup({ ...cleanResult, uncheckedHosts: ['a.co', 'b.co', '<img src=y>', 'd.co', 'e.co'] });
assert(/ and 2 more\)/.test(manyHosts) && !manyHosts.includes('d.co') && !manyHosts.includes('<img src=y>'), 'panel: at most three addresses are named, escaped');

// escaping
const xssMarkup = markup({ orphans: ['<img src=x>'], brokenLinks: [{ target: '<svg onload=1>', from: ['<script>x</script>'] }] });
assert(!xssMarkup.includes('<img src=x>') && !xssMarkup.includes('<svg onload=1>') && !xssMarkup.includes('<script>x</script>'),
  'panel: orphan paths, broken-link targets and from-pages are all escaped');

// cap: 60 of each -> 50 shown + "and 10 more"
const manyOrphans = Array.from({ length: 60 }, (_, i) => `page-${i}/index.html`);
const manyBroken = Array.from({ length: 60 }, (_, i) => ({ target: `/missing-${i}`, from: ['index.html'] }));
const capMarkup = markup({ orphans: manyOrphans, brokenLinks: manyBroken });
assert(capMarkup.includes('page-49/index.html') && !capMarkup.includes('page-50/index.html'),
  'panel: exactly the first 50 orphans are shown');
assert(capMarkup.includes('/missing-49') && !capMarkup.includes('/missing-50'),
  'panel: exactly the first 50 broken links are shown');
assert((capMarkup.match(/10 more/g) || []).length === 2, 'panel: both lists show "...and 10 more" past the 50 cap');

// wiring
assert(js.includes('<div id="wsLinkAudit"></div>')
  && js.includes("wsRenderLinkAudit(document.getElementById('wsLinkAudit'), d.linkAudit);"),
  'panel: wsRenderAeo wires wsRenderLinkAudit into the Links section');
const appHtml = readRepoFile('dashboard/app.html');
assert(/web-studio\.js\?v=10/.test(appHtml), 'dashboard/app.html bumps the web-studio.js cache-bust');

cleanupAndFinish(dir);
