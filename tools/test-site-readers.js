// The modules that read other people's sites and feeds (content-scrape, design-extract, trends) must
// (1) return exactly what the regular expressions they replaced returned and (2) stay linear on hostile
// input. ORACLE below is those expressions, kept only here, and only ever run on short generated text.
'use strict';
const { assert, done, requireFinish } = require('./test-util');
requireFinish();

let served = '';
const sf = require.resolve('../lib/net/safe-fetch');
require.cache[sf] = { id: sf, filename: sf, loaded: true, exports: { safeFetch: async () => served } }; // no network
const scan = require('../lib/aeo/html-scan');
const { scrapeSite } = require('../lib/web-studio/content-scrape');
const { extractProfile } = require('../lib/web-studio/design-extract');
const { fetchTrending, parseFeedItems } = require('../lib/trends');

// --- 1. identical results -------------------------------------------------------------------------
const inner = (h, names, opts) => [...scan.elements(h, names, opts)].map((e) => [e.name, e.inner]);
const pairs = (h, re) => [...h.matchAll(re)].map((m) => [m[1].toLowerCase(), m[2]]);
const PAIRS = {
  headings: [(h) => pairs(h, /<(h[1-3])[^>]*>([\s\S]*?)<\/\1>/gi), (h) => inner(h, ['h1', 'h2', 'h3'])],
  paragraphs: [(h) => pairs(h, /<(p)[^>]*>([\s\S]*?)<\/p>/gi), (h) => inner(h, ['p'])],
  feedItems: [(h) => pairs(h, /<(item|entry)\b([\s\S]*?)<\/\1>/gi), (h) => inner(h, ['item', 'entry'], { wordEnd: true, anyOpen: true })],
  dropScript: [(h) => h.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' '), (h) => scan.dropElement(h, 'script')],
  anchors: [(h) => [...h.matchAll(/<a\b[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ href: m[1], inner: m[2] })), scan.anchors],
  linkHref: [(h) => (h.match(/<link[^>]*href=["']([^"']+)["']/i) || [])[1] || '', scan.linkHref],
  stylesheets: [(h) => [...h.matchAll(/<link[^>]+rel=["']?stylesheet["']?[^>]*>/gi)].map((m) => m[0]), scan.stylesheetLinks],
  description: [(h) => (h.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["'][^>]*>/i)
    || h.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["'][^>]*>/i) || [])[1] || '', scan.looseDescription],
};
const COMMON = [' ', 'x', '>', '>', '<', '"', "'", '\n', '\u0130', '\u017f'];
const PARTS = {
  headings: ['<h1>', '<H2 ', '<h2>', '<h3>', '</h1>', '</h2>', '</H3>'],
  paragraphs: ['<p>', '<p ', '<path>', '</p>', '</P>'],
  feedItems: ['<item>', '<item ', '<items>', '<entry>', '</item>', '</ENTRY>'],
  dropScript: ['<script>', '<script ', '<scripty>', '</script>', '</SCRIPT>'],
  anchors: ['<a', '<a ', '<abbr ', 'href="', "href='", 'HREF="y"', '</a>', '</A>'],
  linkHref: ['<link', '<link ', '<LINK ', 'href="', "href='y'", 'href=""'],
  stylesheets: ['<link', '<link ', 'rel=stylesheet', 'rel="stylesheet"', "REL='stylesheet"],
  description: ['<meta', '<meta ', 'name="description"', "name='description'", 'content="', "content='y'", 'CONTENT="z"'],
};
let seed = 7;
const rand = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
for (const [name, [oracle, actual]] of Object.entries(PAIRS)) {
  const parts = PARTS[name];
  let differs = '', found = 0;
  for (let i = 0; i < 40000 && !differs; i++) {
    let page = '';
    for (let k = 1 + rand(14); k > 0; k--) page += rand(3) ? parts[rand(parts.length)] : COMMON[rand(COMMON.length)];
    const want = oracle(page);
    if (want.length && want !== page) found++;
    if (JSON.stringify(want) !== JSON.stringify(actual(page))) differs = ': ' + JSON.stringify(page);
  }
  assert(!differs, `${name}: 40,000 generated pages give the same result as the old expression${differs}`);
  assert(found > 500, `${name}: the generated pages really do contain matches (${found})`);
}

// --- 2. the modules use them ----------------------------------------------------------------------
const PAGE = `<html><head><title>Joe &amp; Sons</title><meta name="description" content="Family plumbers"><link rel="stylesheet" href="/a.css">
<style>h1, h2 { color: #ff0000; font-family: 'Playfair Display', serif } body { margin: 0; font-family: Inter; }</style><script>var x = "<p>not a real paragraph</p>";</script></head>
<body><nav><a href="/pricing">Prices</a> <a href="https://other.test/">Other</a></nav><h1>Welcome</h1><p>We have fixed pipes since 1980.</p>
<ul><li>Drains</li></ul><p>Write to joe.sons+web@example.co.uk or call (555) 123-4567.</p></body></html>`;

(async () => {
  served = PAGE;
  const site = await scrapeSite('https://joe.test/');
  const home = site.pages[0];
  assert(site.title === 'Joe & Sons' && home.description === 'Family plumbers', 'scrape: title and description');
  assert(site.pages.length === 2 && site.pages[1].url === 'https://joe.test/pricing' && site.navLabels.join() === 'Prices', 'scrape: follows same-site links only');
  assert(home.headings[0].level === 1 && home.headings[0].text === 'Welcome' && home.listItems[0].endsWith('Drains'), 'scrape: headings and list items');
  assert(home.paragraphs.length === 2 && home.paragraphs[0] === 'We have fixed pipes since 1980.', 'scrape: paragraphs, and none from inside a script');
  assert(home.contactInfo.emails[0] === 'joe.sons+web@example.co.uk' && home.contactInfo.phones[0] === '(555) 123-4567', 'scrape: contact details');

  const profile = await extractProfile('https://joe.test/');
  assert(profile.title === 'Joe &amp; Sons', 'design: title');
  assert(profile.fonts.body === 'Inter' && profile.tokens.brand === '#ff0000', 'design: body font and brand color');
  served = '<style>h1{color:red} h1,h2{font-family:Lora;font-family:Karla}p{font-family:Nope}</style>';
  assert((await extractProfile('https://joe.test/')).fonts.display === 'Karla', 'design: the last font in the first h1 rule that has one');

  const feed = '<rss><item><title><![CDATA[Big <b>news</b> &amp; more]]></title><link>https://n.test/1</link></item>'
    + '<entry><title>Atom</title><link rel="x" href="https://n.test/2"/></entry><item><link>https://n.test/3</link></item></rss>';
  assert(JSON.stringify(parseFeedItems(feed)) === JSON.stringify([{ title: 'Big news & more', url: 'https://n.test/1' }, { title: 'Atom', url: 'https://n.test/2' }]), 'trends: RSS and Atom items');

  // --- 3. hostile input stays fast ----------------------------------------------------------------
  const LIMIT_MS = 6000; // each takes about a second at most; the old code needed minutes to forever
  const quick = async (name, size, unit, run, before = '', after = '') => {
    served = before + unit.repeat(Math.floor(size / unit.length)) + after;
    const t = Date.now(); await run(); const ms = Date.now() - t;
    assert(ms < LIMIT_MS, `${name}: ${ms} ms`);
  };
  const scrape = () => scrapeSite('https://joe.test/'), design = () => extractProfile('https://joe.test/');
  const trends = async () => { parseFeedItems(served); };
  for (const unit of ['<', '<a ', '<a href="x" ', '<a href="x">', '<a href="x>', '<nav>', '<script ', '<script>', '<h1>', '<h1 ', '<p>', '<li>',
    '<title ', '<meta name="description" ', '<meta content="x" ', '<meta content="x>', 'a.', 'a@', '1', '&amp;', ' ']) {
    await quick(`scrape, 1.5 MB of ${unit}`, 1_500_000, unit, scrape);
  }
  for (const unit of ['<style ', '<style>', '<link ', '<link rel=stylesheet ', '<link rel=stylesheet href="x>', '<title ', 'class="']) {
    await quick(`design, 3 MB of ${unit}`, 3_000_000, unit, design);
  }
  for (const unit of [' body', ' body{', ' body{font-family:;', ' h1{}', 'font-family:', '#']) {
    await quick(`design, 3 MB of CSS ${unit}`, 3_000_000, unit, design, '<style>', '</style>');
  }
  await quick('design, 3 MB of selectors sharing one rule', 3_000_000, ' body', design, '<style>', '{}</style>');
  for (const unit of ['<item>', '<item ', '<title ', '<title>', '<link ', '<link>', '<link href="x" ', '<![CDATA[', '<']) {
    await quick(`trends, 4 MB of ${unit}`, 4_000_000, unit, trends);
    await quick(`trends, 4 MB of ${unit} in one item`, 4_000_000, unit, trends, '<item><title>', '</title></item>');
  }
  served = feed;
  const got = await fetchTrending({ sources: ['google_news'] });
  assert(got.google_news.items.length === 2, 'trends: the live source uses the same reader');
  done();
})();
