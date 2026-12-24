// tools/test-validate-graph.js
// validateGraph-style structural check (lib/web-studio/validate-graph.js,
// docs/web-studio-redblue-gap.md item 1c-i). Proves: the tolerant finder is comment-aware and
// linear; @context/@type/@graph are read the way the operator specified; a type named
// "constructor"/"toString" never crashes or false-matches; adversarial depth and width never
// crash, hang, or throw; and the REAL output of aeo-emit.js/articles.js's emitters reports zero
// problems, with and without a domain — the ground truth that this check must never false-alarm on.
'use strict';
const { assert, cleanupAndFinish } = require('./test-util');
const VG = require('../lib/web-studio/validate-graph');
const aeoEmit = require('../lib/web-studio/aeo-emit');
const articles = require('../lib/web-studio/articles');

console.log('validate-graph');

const wrap = (attrs, text) => `<script ${attrs}>${text}</script>`;
const ld = (obj) => wrap('type="application/ld+json"', JSON.stringify(obj));
const page = (...scripts) => `<!doctype html><html><head><title>t</title>${scripts.join('')}</head><body></body></html>`;

// --- findLdBlocks: tolerant of unquoted/spaced/upper-case/charset type=, comment-aware, linear ----
const variants = [
  ['unquoted', 'type=application/ld+json'],
  ['spaced =', 'type = "application/ld+json"'],
  ['upper case', 'TYPE="APPLICATION/LD+JSON"'],
  ['charset suffix', 'type="application/ld+json; charset=utf-8"'],
];
for (const [name, attrs] of variants) {
  const blocks = VG.findLdBlocks(wrap(attrs, '{"a":1}'));
  assert(blocks.length === 1 && blocks[0].closed && blocks[0].text === '{"a":1}', `findLdBlocks recognizes ${name} (got ${JSON.stringify(blocks)})`);
}
const allFour = VG.findLdBlocks(variants.map(([, attrs]) => wrap(attrs, '{}')).join(''));
assert(allFour.length === 4, `all four tolerant forms are found together (got ${allFour.length})`);
assert(VG.findLdBlocks(wrap('src="x.js"', 'void 0')).length === 0, 'a plain <script> with no ld+json type is not found');
assert(VG.findLdBlocks(wrap('data-type="application/ld+json"', '{}')).length === 0, 'a differently-named attribute ending in "type" is not mistaken for it');

const commented = `<!-- ${ld({ a: 1 })} -->` + ld({ b: 2 });
const foundInComment = VG.findLdBlocks(commented);
assert(foundInComment.length === 1 && foundInComment[0].text === '{"b":2}', 'a block mentioned inside an HTML comment is ignored, only the real one is found');

const unclosedHtml = ld({ before: 1 }) + '<script type="application/ld+json">{"a":1}' + '<script type="application/ld+json">{"b":2}';
const unclosed = VG.findLdBlocks(unclosedHtml);
assert(unclosed.length === 2 && unclosed[0].closed === true && unclosed[1].closed === false,
  `the first block is still found; the second (never closed) is reported closed:false and scanning stops — a THIRD opening tag is never separately found (got ${JSON.stringify(unclosed)})`);

for (const [name, fixture] of [['<script ', '<script '.repeat(350000)], ['<script', '<script'.repeat(350000)], ['<!--', '<!--'.repeat(350000)]]) {
  const t0 = Date.now();
  VG.findLdBlocks(fixture);
  assert(Date.now() - t0 < 2000, `1MB+ of unclosed "${name}" does not stall the server (took >2s)`);
}

// --- read the page the way a browser does ----------------------------------------------------------
const count = (html) => VG.findLdBlocks(html).length;
const real = ld({ b: 2 });
assert(count('<script>var a = "<!--";</script>' + real) === 1, 'a "<!--" inside an ordinary script does not hide the blocks after it');
assert(count('<script>var a = \'<script type="application/ld+json">x\';</script>') === 0, 'JSON-LD text inside an ordinary script is not a block');
assert(count('<!-->' + real) === 1 && count('<!--->' + real) === 1, 'an empty comment does not hide the blocks after it');
assert(count('<scripts type="application/ld+json">') === 0, '<scripts> is another tag');
assert(count(wrap('data-a="a>b" type="application/ld+json"', '{}')) === 1, 'a ">" inside a quoted attribute does not end the tag');
assert(count(wrap('data-a="x type=application/ld+json"', '{}')) === 0, 'a type written inside another attribute is not the type');
assert(count(wrap('type="module" type="application/ld+json"', '{}')) === 0, 'the first type wins, as in a browser');
assert(VG.findLdBlocks('<script type="application/ld+json">{}</script ><script>1</script>')[0].text === '{}', 'a "</script >" with a space closes the block');

for (const [name, text] of [['<script>', '<script>'], ['<script></script>', '<script></script>'], ['empty comments', '<!---->'], ['quotes', '<script a="'], ['attributes', '<script a=b c '], ['spaces', '<script type                    ']]) {
  const t0 = Date.now();
  VG.findLdBlocks(text.repeat(Math.ceil(1e6 / text.length)));
  assert(Date.now() - t0 < 2000, `1 MB of ${name} is read in one pass (took ${Date.now() - t0} ms)`);
}

// --- isSchemaOrgContext: http/https, with/without trailing slash, bare/array/object -------------
for (const ctx of ['https://schema.org', 'http://schema.org/', ['https://schema.org', 'https://example.com/other'], { '@vocab': 'https://schema.org/' }]) {
  assert(VG.isSchemaOrgContext(ctx) === true, `${JSON.stringify(ctx)} is accepted as schema.org`);
}
for (const ctx of ['https://notschema.org', {}, undefined, null, ['https://example.com']]) {
  assert(VG.isSchemaOrgContext(ctx) === false, `${JSON.stringify(ctx)} is rejected`);
}

// --- typeNames: string/array, full-URI normalization, junk dropped, own-key-only lookup ----------
assert(JSON.stringify(VG.typeNames(['Article', 'BlogPosting'])) === '["Article","BlogPosting"]', 'typeNames keeps every array entry');
assert(JSON.stringify(VG.typeNames(['https://schema.org/Product'])) === '["Product"]', 'a full https URI is normalized to the bare type name');
assert(JSON.stringify(VG.typeNames(['http://schema.org/Product'])) === '["Product"]', 'http (not just https) is also normalized');
assert(JSON.stringify(VG.typeNames([null, 123, '   ', 'Article'])) === '["Article"]', 'null/number/blank array entries are dropped without crashing');
assert(JSON.stringify(VG.typeNames(null)) === '[]' && JSON.stringify(VG.typeNames(undefined)) === '[]', 'null/undefined @type gives []');
assert(JSON.stringify(VG.typeNames('')) === '[]' && JSON.stringify(VG.typeNames('   ')) === '[]', 'a blank/whitespace-only bare @type gives []');
assert(JSON.stringify(VG.typeNames([])) === '[]' && JSON.stringify(VG.typeNames([null, '  '])) === '[]', 'an empty or junk-only @type array gives []');
assert(Object.getPrototypeOf(VG.REQUIRED_PROPS) === null, 'REQUIRED_PROPS has no prototype — a type key can never shadow Object.prototype');
assert(VG.REQUIRED_PROPS.constructor === undefined && VG.REQUIRED_PROPS.toString === undefined, 'REQUIRED_PROPS has no inherited constructor/toString');
assert(JSON.stringify(VG.REQUIRED_PROPS.Organization) === '["name"]', 'Organization requires only name (a site with no domain has no url, by design)');
assert(JSON.stringify(VG.REQUIRED_PROPS.Article) === '["headline","publisher"]', 'Article/BlogPosting/TechArticle require headline+publisher, not datePublished');

// --- @type missing/null/blank/[]/junk-only -> exactly "Node without @type" -----------------------
for (const [name, rawType] of [['missing', undefined], ['null', null], ['empty string', ''], ['whitespace', '   '], ['empty array', []], ['junk-only array', [null, '  ']]]) {
  const r = VG.auditGraph(page(ld({ '@context': 'https://schema.org', '@type': rawType })));
  assert(JSON.stringify(r.problems) === '["Node without @type"]', `@type ${name} gives exactly "Node without @type" (got ${JSON.stringify(r.problems)})`);
}

// --- a type literally named "constructor"/"toString" never crashes and never false-matches -------
for (const t of ['constructor', 'toString']) {
  const r = VG.auditGraph(page(ld({ '@type': t })));
  assert(!r.problems.some((p) => p.includes(t + ' is missing')), `@type "${t}" is not matched against an inherited Object.prototype member (got ${JSON.stringify(r.problems)})`);
}
{
  const r = VG.auditGraph(page(ld({ '@type': 'constructor', headline: 'x' })));
  assert(!r.problems.some((p) => /constructor/i.test(p) && /missing/.test(p)), '"constructor" with a headline is not accidentally treated as satisfying any required property');
}

// --- @type array: every entry checked; a URI entry normalized; junk entries dropped --------------
{
  const r = VG.auditGraph(page(ld({ '@context': 'https://schema.org', '@type': ['Article', 'BlogPosting'], headline: 'H' })));
  assert(r.problems.filter((p) => /is missing required property "publisher"/.test(p)).length === 2,
    `both Article and BlogPosting in an @type array are checked (got ${JSON.stringify(r.problems)})`);
}
{
  const r = VG.auditGraph(page(ld({ '@context': 'https://schema.org', '@type': ['https://schema.org/Product'], name: 'N' })));
  assert(r.problems.length === 0, 'a full-URI @type entry is read as its bare type and satisfied');
}
{
  const r = VG.auditGraph(page(ld({ '@context': 'https://schema.org', '@type': [null, 123, '   ', 'Organization'], name: 'x' })));
  assert(r.problems.length === 0, 'junk entries alongside a valid one are dropped without crashing or false-flagging');
}

// --- whitespace-only text counts as missing, same as "" and [] -----------------------------------
{
  const r = VG.auditGraph(page(ld({ '@context': 'https://schema.org', '@type': 'Article', headline: '   ', publisher: { '@id': 'x' } })));
  assert(JSON.stringify(r.problems) === '["Article is missing required property \\"headline\\""]', `whitespace-only headline is reported missing (got ${JSON.stringify(r.problems)})`);
}

// --- REQUIRED_PROPS deviations from redblue's table -----------------------------------------------
assert(VG.auditGraph(page(ld({ '@context': 'https://schema.org', '@type': 'Organization', name: 'Acme' }))).problems.length === 0,
  'Organization with name and no url has zero problems');
assert(VG.auditGraph(page(ld({ '@context': 'https://schema.org', '@type': 'Article', headline: 'H', publisher: { '@id': 'x' } }))).problems.length === 0,
  'Article with headline+publisher and no datePublished has zero problems (a real date was never fabricated)');
{
  const r = VG.auditGraph(page(ld({ '@context': 'https://schema.org', '@type': 'Article', publisher: { '@id': 'x' } })));
  assert(r.problems.length === 1 && /headline/.test(r.problems[0]), `a genuinely missing headline is still reported (got ${JSON.stringify(r.problems)})`);
}

// --- null/undefined/non-object documents and @graph entries contribute no nodes, no problems -----
for (const raw of ['null', '42', '"x"', 'true']) {
  const r = VG.auditGraph(page(ld(JSON.parse(raw))));
  assert(r.problems.length === 0, `a bare ${raw} document contributes zero problems (got ${JSON.stringify(r.problems)})`);
}
{
  const doc = { '@context': 'https://schema.org', '@graph': [null, 42, 'x', true, { '@type': 'Article', headline: 'H', publisher: { '@id': 'x' } }] };
  assert(VG.auditGraph(page(ld(doc))).problems.length === 0, 'non-object @graph entries are skipped; the one real node is still checked and valid');
}

// --- {} alone: one problem, the operator's rule ----------------------------------------------------
{
  const r = VG.auditGraph(page(ld({})));
  assert(JSON.stringify(r.problems) === '["Node without @type"]', `an empty object reports exactly "Node without @type" (got ${JSON.stringify(r.problems)})`);
}

// --- @context inheritance through @graph, at any depth, and per-node override ---------------------
{
  const inherits = { '@context': 'https://schema.org', '@graph': [{ '@type': 'Article', headline: 'H', publisher: { '@id': 'x' } }] };
  assert(VG.auditGraph(page(ld(inherits))).problems.length === 0, 'a @graph child with no @context of its own inherits the container\'s valid one');
}
{
  const ownWrong = { '@context': 'https://schema.org', '@graph': [{ '@context': 'https://notschema.org', '@type': 'Article', headline: 'H', publisher: { '@id': 'x' } }] };
  const r = VG.auditGraph(page(ld(ownWrong)));
  assert(JSON.stringify(r.problems) === '["Missing @context https://schema.org"]', `a @graph child with its OWN wrong @context is flagged even though the container's is valid (got ${JSON.stringify(r.problems)})`);
}
{
  const nested2 = { '@context': 'https://schema.org', '@graph': [{ '@graph': [{ '@type': 'Article', headline: 'H', publisher: { '@id': 'x' } }] }] };
  assert(VG.auditGraph(page(ld(nested2))).problems.length === 0, '@graph nested two levels deep is still unwrapped and the innermost node checked');
}

// --- a container with @graph AND its own @type is checked as a node too, in addition to its children
{
  const both = { '@context': 'https://schema.org', '@type': 'Organization', '@graph': [{ '@type': 'Article', headline: 'H', publisher: { '@id': 'x' } }] };
  const r = VG.auditGraph(page(ld(both)));
  assert(JSON.stringify(r.problems) === '["Organization is missing required property \\"name\\""]',
    `a @graph+@type container is checked as a node (missing its own name) while its valid child reports nothing (got ${JSON.stringify(r.problems)})`);
}
// ...but a pure @graph wrapper with no @type of its own is NOT checked as a node itself
{
  const wrapperOnly = { '@context': 'https://schema.org', '@graph': [{ '@type': 'Article', headline: 'H', publisher: { '@id': 'x' } }] };
  assert(VG.auditGraph(page(ld(wrapperOnly))).problems.length === 0, 'a pure @graph wrapper (no own @type) is not flagged "Node without @type"');
}
// a @graph value that is neither an array nor an object is itself a problem
{
  const badGraph = { '@context': 'https://schema.org', '@type': 'Organization', name: 'Acme', '@graph': 'oops' };
  assert(JSON.stringify(VG.auditGraph(page(ld(badGraph))).problems) === '["@graph is not an array or object"]', 'a non-array/object @graph value is reported');
}

// --- block count and "no structured data" (prepares 1c-ii's panel) --------------------------------
assert(VG.auditGraph(page()).blockCount === 0, 'a page with zero JSON-LD blocks has blockCount 0');
{
  const r = VG.auditGraph(page(wrap('type="application/ld+json"', '{not valid json')));
  assert(r.blockCount === 1 && JSON.stringify(r.problems) === '["Structured data block is not valid JSON"]', `invalid JSON is one block, one problem (got ${JSON.stringify(r)})`);
}
{
  const r = VG.auditGraph('<script type="application/ld+json">{"a":1}');
  assert(r.blockCount === 1 && JSON.stringify(r.problems) === '["Structured data block is never closed"]', `an unclosed block is one block, one problem (got ${JSON.stringify(r)})`);
}

// --- never throws, even on genuinely malformed/adversarial input ----------------------------------
for (const bad of [undefined, null, 123, {}, '<script type="application/ld+json">' + '\u0000'.repeat(10)]) {
  let threw = false;
  try { VG.auditGraph(bad); } catch { threw = true; }
  assert(!threw, `auditGraph never throws on ${JSON.stringify(String(bad)).slice(0, 30)}`);
}

// --- adversarial depth: 50,000 nested arrays pass JSON.parse but would overflow a recursive walk --
// NOTE: built as TEXT ('['.repeat(n)+']'.repeat(n)), not via JSON.stringify(realNestedArray) — on
// this Node build, JSON.stringify itself recurses and overflows building a real 50,000-deep array
// (confirmed: it throws before ever reaching JSON.parse), while JSON.parse of the equivalent text
// does not. The plan assumed JSON.stringify could build this fixture; this is the corrected
// construction, verified to still exercise the same hazard (a naive recursive WALK of the parsed
// value overflows; JSON.parse and this module's explicit-stack walk do not).
{
  const text = '['.repeat(50000) + ']'.repeat(50000);
  const t0 = Date.now();
  const r = VG.auditGraph(page(wrap('type="application/ld+json"', text)));
  assert(Date.now() - t0 < 2000, '50,000 levels of nested arrays does not hang (>2s)');
  assert(JSON.stringify(r.problems) === '[]', `a pure array nest has no object nodes, so zero problems (got ${JSON.stringify(r.problems)})`);
}

// --- adversarial width: a valid fixture well under the cap completes fast with zero problems ------
{
  const wide = Array.from({ length: 5000 }, () => ({ '@context': 'https://schema.org', '@type': 'Organization', name: 'Acme' }));
  const t0 = Date.now();
  const r = VG.auditGraph(page(wrap('type="application/ld+json"', JSON.stringify(wide))));
  assert(Date.now() - t0 < 2000, '5,000 valid sibling nodes does not stall (>2s)');
  assert(r.problems.length === 0, `tens-of-thousands-scale valid siblings report zero problems (got ${r.problems.length})`);
}

// --- a large or deeply nested @context, and a failure in one block --------------------------------
{
  const t0 = Date.now();
  VG.auditGraph(page(ld({ '@context': Array(50000).fill('x'), '@graph': Array(10000).fill({ '@type': 'WebPage' }) })));
  assert(Date.now() - t0 < 2000, 'a large @context is judged once, not once per node');
  const deep = wrap('type="application/ld+json"', '{"@type":"WebPage","@context":' + '['.repeat(50000) + ']'.repeat(50000) + '}');
  const r = VG.auditGraph(page(ld({}), deep));
  assert(r.blockCount === 2 && JSON.stringify(r.problems) === '["Node without @type","Missing @context https://schema.org"]', `a deeply nested @context does not crash (got ${JSON.stringify(r)})`);
}
{
  const original = Array.isArray;
  let r;
  Array.isArray = () => { throw new Error('boom'); };
  try { r = VG.auditGraph('<script type="application/ld+json">{bad</script>' + ld({})); } finally { Array.isArray = original; }
  assert(r.blockCount === 2 && JSON.stringify(r.problems) === '["Structured data block is not valid JSON","Structured data check failed unexpectedly"]', `an unexpected failure keeps the block count and the other problems (got ${JSON.stringify(r)})`);
}
{
  const S = 'https://schema.org';
  const r = VG.auditGraph(page(ld({ '@context': S, '@graph': [{ '@type': 'Product' }, { '@type': 'Organization' }] })));
  assert(/^Product/.test(r.problems[0]) && /^Organization/.test(r.problems[1]), 'problems come out in page order');
  for (const type of [5, true, {}]) assert(JSON.stringify(VG.auditGraph(page(ld({ '@context': S, '@type': type }))).problems) === '["Node without @type"]', `@type ${JSON.stringify(type)} is no type`);
}

// --- the visited-node cap itself: proven RED before being trusted ---------------------------------
{
  const tooWide = Array.from({ length: 25000 }, () => ({ '@context': 'https://schema.org', '@type': 'Organization', name: 'Acme' }));
  const r = VG.auditGraph(page(wrap('type="application/ld+json"', JSON.stringify(tooWide))));
  assert(JSON.stringify(r.problems) === '["Too much structured data to check — stopped early"]',
    `exceeding the node cap reports exactly one "stopped early" problem, not a silent truncation (got ${JSON.stringify(r.problems).slice(0, 100)})`);
}

// --- real emitter output, with and without a domain: zero problems, the ground truth --------------
const zero = (html, label) => assert(VG.auditGraph(html).problems.length === 0, `${label} has zero problems (got ${JSON.stringify(VG.auditGraph(html).problems)})`);
const ldPage = (objOrArr) => page(...[].concat(objOrArr).map(ld));

for (const plan of [
  { siteName: 'Acme', domain: 'example.com', pages: [{ path: '/', title: 'Home' }] },
  { siteName: 'Acme', pages: [{ path: '/', title: 'Home' }] },
]) {
  const tag = plan.domain ? 'with a domain' : 'without a domain';
  zero(ldPage(aeoEmit.siteLdObjects(plan)), `siteLdObjects() ${tag}`);
  zero(ldPage(aeoEmit.pageLdObject(plan, { path: '/', title: 'Home', description: 'd' })), `pageLdObject() default WebPage ${tag}`);
  zero(ldPage(aeoEmit.pageLdObject(plan, {
    path: '/widget', title: 'Widget', schemaType: 'Product',
    schemaData: { name: 'Widget', brand: 'Acme', sku: 'W1', price: '9.99', currency: 'USD', availability: 'InStock' },
  })), `pageLdObject() complete Product ${tag}`);
  zero(ldPage(aeoEmit.pageLdObject(plan, {
    path: '/consulting', title: 'Consulting', schemaType: 'Service', schemaData: { areaServed: ['NYC', 'NJ'] },
  })), `pageLdObject() complete Service ${tag}`);
  zero(ldPage(aeoEmit.pageLdObject(plan, {
    path: '/store', title: 'Store', schemaType: 'LocalBusiness',
    schemaData: {
      name: 'Store', phone: '555-1234', latitude: 40.7, longitude: -74, openingHours: ['Mo-Fr 9-5'],
      address: { streetAddress: '1 Main St', addressLocality: 'NYC', addressRegion: 'NY', postalCode: '10001', addressCountry: 'US' },
    },
  })), `pageLdObject() complete LocalBusiness ${tag}`);
  zero(ldPage(aeoEmit.faqLdObject({ sections: [{ type: 'faq', items: [{ q: 'Q1', a: 'A1' }, { q: 'Q2', a: 'A2' }] }] })), `faqLdObject() ${tag}`);

  const withArticles = { ...plan, articles: [{ slug: 'post-1', title: 'My Post', excerpt: 'Excerpt text.', html: '<p>Full article body text.</p>', publishedAt: '2026-01-01T00:00:00Z', author: 'Jane Doe', category: 'News', image: 'https://example.com/img.jpg' }] };
  const expanded = articles.expandArticlePages(withArticles);
  const articlePage = expanded.pages.find((p) => p._article === 'post-1');
  zero(ldPage(articlePage.extraLd), `the real articleLd() output, complete data, ${tag}`);

  // the deliberate, honest omission case: no real date to publish, articleLd leaves datePublished
  // out on purpose (articles.js) — this must never be read as a defect.
  const noDate = { ...plan, articles: [{ slug: 'post-2', title: 'No Date Post', html: '<p>Body.</p>' }] };
  const expandedNoDate = articles.expandArticlePages(noDate);
  const noDatePage = expandedNoDate.pages.find((p) => p._article === 'post-2');
  assert(!('datePublished' in noDatePage.extraLd[0]), `articleLd() really omits datePublished with no real date ${tag} (sanity check on the fixture itself)`);
  zero(ldPage(noDatePage.extraLd), `articleLd() with no real date ${tag}`);
}

cleanupAndFinish();
