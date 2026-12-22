// The AEO scorer reads pages submitted by anonymous visitors, so it must (1) stay linear on hostile
// input and (2) score exactly as the regular expressions it replaced did. ORACLE below is those
// expressions, kept only here, and only ever run on short generated pages.
'use strict';
const fs = require('fs');
const path = require('path');
const { assert, done, serverSource } = require('./test-util');
const scan = require('../lib/aeo/html-scan');
const { extractSignals, scoreReadability } = require('../lib/aeo/readability');
const { parseBlocks, isBlocked } = require('../lib/aeo/crawlers');

const ORACLE = {
  titleText: (h) => (h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '',
  jsonLdBlocks: (h) => [...h.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]),
  stripStyle: (h) => h.replace(/<style[\s\S]*?<\/style>/gi, ' '),
  stripTags: (h) => h.replace(/<[^>]+>/g, ' '),
  metaDescription: (h) => (h.match(/<meta[^>]+name=["']description["'][^>]+content=(["'])([\s\S]*?)\1/i) || [])[2]
    || (h.match(/<meta[^>]+content=(["'])([\s\S]*?)\1[^>]+name=["']description["']/i) || [])[2] || '',
};
const ACTUAL = { ...scan, stripStyle: (h) => scan.stripElement(h, 'style') };
const same = (h) => Object.keys(ORACLE).find((k) => JSON.stringify(ORACLE[k](h)) !== JSON.stringify(ACTUAL[k](h)));

// --- 1. identical results -------------------------------------------------------------------------
const PARTS = ['<meta', '<meta ', ' ', 'x', '>', '<', '"', "'", 'name="description"', "name='description'", 'NAME="Description"',
  'content="', "content='", 'Content="', '<title', '<title>', '</title>', '<script', '<script type="application/ld+json">',
  "type='application/ld+json'", '</script>', '</SCRIPT>', '<style', '</style>', '\n', '\u0130', '\u017f', '\u212a', '/'];
let seed = 7;
const rand = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
let differs = null, described = 0;
for (let i = 0; i < 100000 && !differs; i++) {
  let page = '';
  for (let k = 1 + rand(16); k > 0; k--) page += PARTS[rand(rand(2) ? PARTS.length : 14)];
  const bad = same(page);
  if (bad) differs = bad + ' on ' + JSON.stringify(page);
  if (scan.metaDescription(page)) described++;
}
assert(!differs, `100,000 generated pages give the same result as the old expressions${differs ? ': ' + differs : ''}`);
assert(described > 500, `the generated pages really do contain descriptions (${described})`);

const dash = path.join(__dirname, '..', 'dashboard');
const pages = [dash, path.join(dash, 'docs')].flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith('.html')).map((f) => path.join(d, f)));
const real = pages.map((f) => fs.readFileSync(f, 'utf8'));
assert(real.length > 20 && real.every((h) => !same(h)), `all ${real.length} of our own pages give the same result`);

const page = "<title>A title</title><meta name=\"description\" content=\"One person's voice\"><h1>Hi</h1><script type=\"application/ld+json\">{\"@type\":\"FAQPage\"}</script><p>Text.</p>";
const sig = extractSignals(page);
assert(sig.title === 'A title' && sig.metaDesc === "One person's voice" && sig.hasFaqSchema && sig.words === 4, 'extractSignals uses the scans');
assert(scoreReadability(sig).breakdown.faq_format.score === 15, 'and the score still follows from them');

// --- 2. hostile input stays fast ------------------------------------------------------------------
const SIZE = 3_000_000; // the most scoreUrl downloads
const LIMIT_MS = 5000;  // each takes well under a second; the old code needed minutes to forever
const fill = (s) => s.repeat(Math.floor(SIZE / s.length));
const quick = (name, fn) => { const t = Date.now(); fn(); const ms = Date.now() - t; assert(ms < LIMIT_MS, `${name}: ${ms} ms`); };
for (const [name, unit] of Object.entries({
  'unclosed <title': '<title ', 'title never closed': '<title>', 'unclosed <script': '<script a ',
  'JSON-LD never closed': '<script type="application/ld+json">', 'script never closed': '<script>', 'style never closed': '<style>',
  'bare <': '<', 'unclosed <meta name': '<meta name="description" ', 'unclosed <meta content': '<meta content="x" ',
  'closed <meta content': '<meta content="x">', 'both attributes': '<meta content="x" name="description" ',
  'names in one tag': 'name="description" ', 'quotes': '"', 'spaces': ' ', 'ampersands': '&a',
})) quick(`3 MB of ${name}`, () => extractSignals(fill(unit)));
quick('3 MB: one <meta, many contents, then a name', () => extractSignals('<meta ' + fill('content="x ') + '>' + 'name="description"'));
quick('3 MB: one <meta, many names, no closing quote', () => extractSignals('<meta ' + fill("name='description' ") + 'content="x'));

for (const [name, text] of Object.entries({
  hashes: '#'.repeat(512000) + '\rx', 'user-agent spaces': 'user-agent:' + ' '.repeat(512000) + 'x\ry', slashes: '/'.repeat(512000) + '\nx',
})) quick(`robots.txt of ${name}`, () => parseBlocks(text));

const robots = parseBlocks('User-agent: GPTBot # ours\r\nDisallow: / # all\r\n\r\nUser-agent: *\r\nAllow: /\r\n');
assert(isBlocked(robots, 'GPTBot') && !isBlocked(robots, 'CCBot'), 'robots.txt is still read correctly, comments and CRLF included');

// --- 3. the public form ---------------------------------------------------------------------------
const src = serverSource();
const at = src.indexOf("app.post('/api/seo/free-audit'");
const route = src.slice(at, src.indexOf('\n});', at));
const bound = route.indexOf('v.length > 2000');
assert(bound > 0 && bound < route.indexOf('freeAuditLog.find('), 'the free audit bounds its input before using it');
const cleanup = /\.replace\(\/\\\/\.\*\$\//; // .replace(/\/.*$/ — quadratic on "////…\n"
const libs = ['lib/aeo/crawlers.js', 'lib/leads/local-seo.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
assert(![src, ...libs].some((s) => cleanup.test(s)), 'no domain clean-up uses the quadratic pattern');

done();
