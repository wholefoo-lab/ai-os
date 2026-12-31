// Render tests for the P3 section library (testimonials, pricing, faq, stats, team, steps)
// + FAQPage JSON-LD + knowledge extraction for the new item fields.
// Also covers the `answer` section (docs/web-studio-redblue-gap.md item 4a): a human-written
// direct-answer block whose heading/body fold into the page's single FAQPage node when the
// heading is a real question, alongside any faq items, in page order — never a second QAPage node.
const { renderSection, renderPage, buildSiteKnowledge, expandDynamicPages } = require('../lib/web-studio/pipeline.js');
const aeoEmit = require('../lib/web-studio/aeo-emit.js');
const VG = require('../lib/web-studio/validate-graph.js');

const { assert, done } = require('./test-util');
require('./test-util').requireFinish();

// --- renderers
const testimonial = renderSection({ type: 'testimonials', heading: 'What clients say', items: [{ quote: 'Best <ever>', name: 'Ann Lee', role: 'CEO, Acme' }] }, {});
assert(testimonial.includes('&ldquo;Best &lt;ever&gt;&rdquo;') && testimonial.includes('Ann Lee'), 'testimonials render + escape HTML in quotes');

const pricing = renderSection({ type: 'pricing', heading: 'Plans', items: [
  { name: 'Basic', price: '$29', period: '/mo', features: ['One site', 'Email support'], cta: { label: 'Start', href: '/#contact' } },
  { name: 'Pro', price: '$99', period: '/mo', features: ['Everything in Basic'], highlight: true, cta: { label: 'Go Pro', href: '/#contact' } },
] }, {});
assert(pricing.includes('$29') && pricing.includes('One site') && pricing.includes('Go Pro'), 'pricing renders names/prices/features/ctas');
assert(pricing.includes('ring-brand'), 'highlighted plan gets the emphasis ring');

const faqSection = { type: 'faq', heading: 'FAQ', items: [{ q: 'Do you take insurance?', a: 'Yes, most major plans.' }, { q: 'Hours?', a: 'Mon-Sat 8-6.' }] };
const faq = renderSection(faqSection, {});
assert(faq.includes('<details') && faq.includes('Do you take insurance?') && faq.includes('Yes, most major plans.'), 'faq renders as zero-JS details/summary accordion');

// --- answer section (4a): heading+body, escaped, renders nothing when both are blank
const answerFull = renderSection({ type: 'answer', heading: 'Do you ship <internationally>?', body: 'Yes, <worldwide>.' }, {});
assert(answerFull.includes('Do you ship &lt;internationally&gt;?') && answerFull.includes('Yes, &lt;worldwide&gt;.'), 'answer renders heading+body, escaped');
const answerStatement = renderSection({ type: 'answer', heading: 'Our hours', body: 'Mon-Fri 9-5.' }, {});
assert(answerStatement.includes('Our hours') && answerStatement.includes('Mon-Fri 9-5.'), 'answer renders a non-question heading too (visible markup only cares about having text)');
const answerHeadingOnly = renderSection({ type: 'answer', heading: 'Just a heading?', body: '' }, {});
assert(answerHeadingOnly.includes('Just a heading?') && !answerHeadingOnly.includes('<p class="mt-3'), 'answer with blank body renders only the heading');
const answerBodyOnly = renderSection({ type: 'answer', heading: '', body: 'Just a body.' }, {});
assert(answerBodyOnly.includes('Just a body.') && !answerBodyOnly.includes('<h2'), 'answer with blank heading renders only the body');
const answerEmpty = renderSection({ type: 'answer', heading: '', body: '' }, {});
assert(answerEmpty === '', 'answer with neither heading nor body renders nothing at all (not an empty wrapper)');
const answerMissing = renderSection({ type: 'answer' }, {});
assert(answerMissing === '', 'answer with missing heading/body fields renders nothing at all');

// One reading of the fields for the card and the structured data: a number is text in both.
const answerNumber = { type: 'answer', heading: ' How many hours? ', body: 24 };
assert(renderSection(answerNumber, {}).includes('>24</p>') && renderSection(answerNumber, {}).includes('>How many hours?</h2>'), 'answer shows a numeric body, and trims');
assert(aeoEmit.faqLdObject({ sections: [answerNumber] }).mainEntity[0].acceptedAnswer.text === '24', 'and the structured data says the same');
for (const v of [null, false, NaN, {}, [], '  ']) {
  const s = { type: 'answer', heading: 'Q?', body: v };
  assert(!renderSection(s, {}).includes('<p') && aeoEmit.faqLdObject({ sections: [s] }) === null, `a body of ${JSON.stringify(v)} is no answer in either`);
}

const stats = renderSection({ type: 'stats', items: [{ value: '1,200+', label: 'patients served' }] }, {});
assert(stats.includes('1,200+') && stats.includes('patients served'), 'stats render');

const team = renderSection({ type: 'team', items: [{ name: 'Jane Roe', role: 'Founder', bio: 'Started in 2010.' }] }, {});
assert(team.includes('JR') && team.includes('Founder'), 'team renders with CSS initials avatar');

const steps = renderSection({ type: 'steps', heading: 'How it works', items: [{ title: 'Book', body: 'Pick a time.' }, { title: 'Visit', body: 'We handle the rest.' }] }, {});
assert(steps.includes('<ol') && steps.includes('Book') && steps.includes('>2<'), 'steps render numbered');

// unknown type still degrades to prose (regression)
const unknown = renderSection({ type: 'wat', body: 'x' }, {});
assert(unknown.includes('<section'), 'unknown type falls back to prose');

// --- FAQPage JSON-LD
const page = { path: '/', title: 'Home', sections: [faqSection, { type: 'hero', heading: 'Hi' }] };
const ld = aeoEmit.faqLdObject(page);
assert(ld && ld['@type'] === 'FAQPage' && ld.mainEntity.length === 2 && ld.mainEntity[0].acceptedAnswer.text === 'Yes, most major plans.', 'faqLdObject builds FAQPage from faq items');
assert(aeoEmit.faqLdObject({ sections: [{ type: 'faq', items: [] }] }) === null, 'no empty FAQPage emitted');
const astro = renderPage(page, undefined, { siteName: 'T', pages: [] });
assert(astro.includes('FAQPage') && astro.includes('application/ld+json'), 'renderPage embeds FAQPage JSON-LD');

// --- 4a: answer sections fold into the SAME FAQPage node, in page order, never a second QAPage node
const answerSection = { type: 'answer', heading: 'Do you ship internationally?', body: 'Yes, to most countries.' };

// Regression (operator-named): a page with faq and NO answer section is byte-identical to before.
const faqOnlyBefore = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: [
  { '@type': 'Question', name: 'Do you take insurance?', acceptedAnswer: { '@type': 'Answer', text: 'Yes, most major plans.' } },
  { '@type': 'Question', name: 'Hours?', acceptedAnswer: { '@type': 'Answer', text: 'Mon-Sat 8-6.' } },
] };
assert(JSON.stringify(aeoEmit.faqLdObject(page)) === JSON.stringify(faqOnlyBefore), 'a page with no answer section gives byte-identical faqLdObject output to before this change');

const pageAnswerAfter = { path: '/', title: 'Home', sections: [faqSection, answerSection] };
const ldAfter = aeoEmit.faqLdObject(pageAnswerAfter);
assert(ldAfter && ldAfter['@type'] === 'FAQPage' && ldAfter.mainEntity.length === 3, 'faq + answer -> one FAQPage node with 3 entries, not a second node');
assert(ldAfter.mainEntity[2].name === 'Do you ship internationally?' && ldAfter.mainEntity[2].acceptedAnswer.text === 'Yes, to most countries.', 'answer section placed after faq lands last, in page order');

const pageAnswerBefore = { path: '/', title: 'Home', sections: [answerSection, faqSection] };
const ldBefore = aeoEmit.faqLdObject(pageAnswerBefore);
assert(ldBefore.mainEntity.length === 3 && ldBefore.mainEntity[0].name === 'Do you ship internationally?', 'answer section placed before faq lands first — true document-order interleaving, not "faq always first"');

const notAQuestion = aeoEmit.faqLdObject({ path: '/', sections: [{ type: 'answer', heading: 'Our hours', body: 'Mon-Fri 9-5.' }] });
assert(notAQuestion === null, 'a heading not ending in "?" contributes nothing to mainEntity (still renders visibly, just not marked up as Q&A)');

const blankHeading = aeoEmit.faqLdObject({ sections: [{ type: 'answer', heading: '', body: 'Yes.' }] });
const blankBody = aeoEmit.faqLdObject({ sections: [{ type: 'answer', heading: 'Is this blank?', body: '' }] });
const blankBoth = aeoEmit.faqLdObject({ sections: [{ type: 'answer', heading: '', body: '' }] });
assert(blankHeading === null && blankBody === null && blankBoth === null, 'a blank heading, blank body, or both excludes the answer section from FAQPage');

// The structured data the PAGE carries, read back out of renderPage's own output.
const pageSource = renderPage(pageAnswerAfter, undefined, { siteName: 'T', pages: [pageAnswerAfter] });
const pageNodes = [].concat(JSON.parse(pageSource.match(/^const pageLd = (.*);$/m)[1]));
assert(pageNodes.filter((n) => n['@type'] === 'FAQPage').length === 1 && !pageSource.includes('QAPage'), 'a rendered faq + answer page carries exactly one FAQPage and no QAPage');
const pageAudit = VG.auditGraph(`<html><head><script type="application/ld+json">${JSON.stringify(pageNodes).replace(/</g, '\\u003c')}</script></head></html>`);
assert(pageAudit.blockCount === 1 && pageAudit.problems.length === 0, 'auditGraph reports zero problems for the structured data of the rendered page');

// auditGraph reports zero problems against the real faqLdObject output for the mixed fixture
const ldScript = `<script type="application/ld+json">${JSON.stringify(ldAfter)}</script>`;
const fixturePage = `<!doctype html><html><head><title>t</title>${ldScript}</head><body></body></html>`;
const audit = VG.auditGraph(fixturePage);
assert(Array.isArray(audit.problems) && audit.problems.length === 0, `auditGraph reports zero problems for the faq+answer FAQPage fixture (got ${JSON.stringify(audit.problems)})`);

// --- knowledge extraction picks up new fields
const plan = { siteName: 'T', pages: [{ path: '/', title: 'Home', sections: [faqSection,
  { type: 'pricing', items: [{ name: 'Basic', price: '$29', period: '/mo', features: ['One site'] }] },
  { type: 'stats', items: [{ value: '15', label: 'years' }] }] }] };
const know = buildSiteKnowledge(plan)[0].text;
assert(know.includes('Do you take insurance?') && know.includes('$29') && know.includes('years'), `site-chat knowledge carries faq/pricing/stats content`);
const okf = aeoEmit.okfBundle(plan, {});
const home = okf.find((f) => f.relPath === 'pages/home.md').body;
assert(home.includes('**Do you take insurance?**') && home.includes('$29 /mo — One site') && home.includes('**15** years'), 'OKF bundle formats faq/pricing/stats per type');

// --- sources section (4d): numbered citations list. Title+url rules, invalid urls, edge-case rows.
// Ported concept (not code) from redblue's Sources/Source blocks (packages/cms/redblue/cms/blocks.py:240-250).
const SRC_CASES = [
  { items: [{ title: 'A "cool" <source>', url: 'https://example.com/a' }], want: '<a href="https://example.com/a" target="_blank" rel="noopener noreferrer" class="underline hover:text-brand">A &quot;cool&quot; &lt;source&gt;</a>', label: 'title+url -> link, escaped title as link text' },
  { items: [{ url: 'https://example.com/b' }], want: '<a href="https://example.com/b" target="_blank" rel="noopener noreferrer" class="underline hover:text-brand">https://example.com/b</a>', label: 'url-only -> link whose text is the address itself' },
  { items: [{ title: 'A Book' }], want: '<li>A Book</li>', notWant: '<a', label: 'title-only -> plain text, no link' },
  { items: [{ title: 'Bad', url: 'javascript:alert(1)' }], want: '<li>Bad</li>', notWant: '<a', label: 'javascript: url -> title shown, not linked' },
  { items: [{ title: 'Mail', url: 'mailto:a@b.com' }], want: '<li>Mail</li>', notWant: '<a', label: 'mailto: url -> title shown, not linked' },
  { items: [{ title: 42 }], want: '<li>42</li>', label: 'a numeric title renders as text' },
  { items: [{ title: 'Spacey', url: 'https://example.com/a b' }], want: '<li>Spacey</li>', notWant: '<a', label: 'a space in the url invalidates it; falls back to title-only' },
  { items: [{ title: 'Quoted', url: 'https://example.com/"x"' }], want: '<li>Quoted</li>', notWant: '<a', label: 'a quote in the url invalidates it; falls back to title-only' },
  { items: [{ title: 'Braced {x}', url: 'https://example.com/{id}' }], want: 'href="https://example.com/%7Bid%7D"', also: 'Braced &#123;x&#125;', label: '{}/braces in title/url round-trip through safeHref/esc without breaking markup' },
];
for (const c of SRC_CASES) {
  const out = renderSection({ type: 'sources', items: c.items }, {});
  assert(out.includes(c.want), `${c.label}: expected to include ${JSON.stringify(c.want)} (got ${out})`);
  if (c.notWant) assert(!out.includes(c.notWant), `${c.label}: must not include ${JSON.stringify(c.notWant)}`);
  if (c.also) assert(out.includes(c.also), `${c.label}: expected to also include ${JSON.stringify(c.also)}`);
  assert(!out.includes('href="#"'), `${c.label}: never falls back to href="#"`);
}
assert(renderSection({ type: 'sources', items: [{ title: 'A', url: 'https://example.com' }] }, {}).includes('target="_blank" rel="noopener noreferrer" class="underline hover:text-brand"'), 'every link opens in a new tab, carries rel=noopener noreferrer, and looks like a link');

const srcBlank = renderSection({ type: 'sources', heading: 'Sources', items: [{ title: '', url: '' }] }, {});
assert(srcBlank === '', 'a blank row contributes nothing; zero usable rows render nothing at all, not even the heading');
const srcNullEntry = renderSection({ type: 'sources', items: [null, { title: 'Real' }] }, {});
assert(srcNullEntry.includes('<li>Real</li>') && !srcNullEntry.toLowerCase().includes('null'), 'a null entry in items is skipped without throwing');
for (const badItems of ['not-an-array', { title: 'x' }]) {
  assert(renderSection({ type: 'sources', heading: 'H', items: badItems }, {}) === '', `items of ${JSON.stringify(badItems)} behaves like an empty list`);
}
assert(renderSection({ type: 'sources', heading: 'H' }, {}) === '', 'a missing items key behaves like an empty list');

// sourceParts directly: heading trim, number-is-a-title, blank-is-not-a-title
assert(JSON.stringify(aeoEmit.sourceParts({ heading: '  My Sources  ', items: [] })) === JSON.stringify({ heading: 'My Sources', items: [] }), 'sourceParts trims the heading');
for (const v of [null, false, NaN, {}, [], '  ']) {
  assert(aeoEmit.sourceParts({ items: [{ title: v, url: 'https://example.com' }] }).items[0].title === undefined, `a title of ${JSON.stringify(v)} is not a title`);
}
assert(aeoEmit.sourceParts({ items: [{ title: 0, url: '' }] }).items[0].title === 0, 'a title of 0 counts (fact() treats finite 0 as real)');

// --- citation JSON-LD: valid-url rows only, attached to the plain WebPage node, never Product/Service/LocalBusiness
const wpPlain = aeoEmit.pageLdObject({}, { path: '/', title: 'T', sections: [{ type: 'sources', items: [{ title: 'Paper A', url: 'https://example.com/a' }] }] });
assert(JSON.stringify(wpPlain.citation) === JSON.stringify([{ '@type': 'CreativeWork', name: 'Paper A', url: 'https://example.com/a' }]), 'a valid-url+title row becomes one citation entry: @type, name, url');
const wpUrlOnly = aeoEmit.pageLdObject({}, { path: '/', title: 'T', sections: [{ type: 'sources', items: [{ url: 'https://example.com/b' }] }] });
assert(!('name' in wpUrlOnly.citation[0]), 'a url-only row has no name key in its citation entry');
const wpInvalid = aeoEmit.pageLdObject({}, { path: '/', title: 'T', sections: [{ type: 'sources', items: [{ title: 'Nope', url: 'javascript:x' }] }] });
assert(!('citation' in wpInvalid), 'zero valid-url rows means no citation key at all');
const wpNoSources = aeoEmit.pageLdObject({}, { path: '/', title: 'Home', sections: [faqSection] });
assert(!('citation' in wpNoSources), 'a page without a sources section carries no citation key at all (regression)');
const wpProduct = aeoEmit.pageLdObject({}, { path: '/', title: 'T', schemaType: 'Product', schemaData: { name: 'Widget' },
  sections: [{ type: 'sources', items: [{ title: 'Spec sheet', url: 'https://example.com/spec' }] }] });
assert(!('citation' in wpProduct), 'a Product-typed page never gets a citation property, even with a valid sources row');

// Full-page check: render a REAL page and run auditGraph on the actual output, not just the helper
const pageWithSources = { path: '/', title: 'Sources Page', sections: [{ type: 'sources', heading: 'Sources', items: [
  { title: 'Paper A', url: 'https://example.com/a' }, { url: 'https://example.com/b' } ] }] };
const srcPageSource = renderPage(pageWithSources, undefined, { siteName: 'T', domain: 'example.com', pages: [pageWithSources] });
const srcPageLd = JSON.parse(srcPageSource.match(/^const pageLd = (.*);$/m)[1]);
assert(!Array.isArray(srcPageLd) && srcPageLd['@type'] === 'WebPage' && srcPageLd.citation.length === 2, 'the rendered page embeds the expected citation array on its single WebPage node, not a second node');
assert((srcPageSource.match(/application\/ld\+json/g) || []).length === 1, 'exactly one JSON-LD script tag on the rendered page');
const srcFixture = `<!doctype html><html><head><title>t</title><script type="application/ld+json">${JSON.stringify(srcPageLd).replace(/</g, '\\u003c')}</script></head></html>`;
const srcAudit = VG.auditGraph(srcFixture);
assert(srcAudit.blockCount === 1 && srcAudit.problems.length === 0, `auditGraph reports zero problems for a page whose WebPage node carries a nested citation array (got ${JSON.stringify(srcAudit.problems)})`);

// --- text exports: buildSiteKnowledge + okfBundle route sources through sourceParts (title+url,
// url-only, title-only, blank row, null row — never a dropped address, blank bullet, or a crash)
const srcPlan = { siteName: 'T', pages: [{ path: '/', title: 'Home', sections: [
  { type: 'sources', heading: 'Sources', items: [
    { title: 'Paper A', url: 'https://example.com/a' },
    { url: 'https://example.com/b' },
    { title: 'Book Only' },
    { title: '', url: '' },
    null,
  ] },
] }] };
const knowSrc = buildSiteKnowledge(srcPlan)[0].text;
assert(knowSrc.includes('Paper A: https://example.com/a'), 'buildSiteKnowledge: a title+url row keeps both pieces');
assert(knowSrc.includes('https://example.com/b') && !knowSrc.includes('undefined'), 'buildSiteKnowledge: a url-only row is the bare url, never "undefined"');
assert(knowSrc.includes('Book Only'), 'buildSiteKnowledge: a title-only row is the bare title');
const okfSrc = aeoEmit.okfBundle(srcPlan, {});
const homeSrc = okfSrc.find((f) => f.relPath === 'pages/home.md').body;
assert(homeSrc.includes('[Paper A](https://example.com/a)'), 'okfBundle: a title+url row renders a markdown link');
// okfBundle is markdown, so a url-only row still renders as a (markdown) link — the address is both
// the link text and the target, per the plan's own render rule "url only: the address is the link
// text" applied uniformly; unlike buildSiteKnowledge (plain text, no markdown), which renders the
// bare address instead (see its own assertion above).
assert(homeSrc.includes('[https://example.com/b](https://example.com/b)'), 'okfBundle: a url-only row renders a markdown link whose text is the address itself');
assert(homeSrc.includes('- Book Only'), 'okfBundle: a title-only row renders the bare title');

// An address needs a site in it, and a block that shows nothing is absent from every output.
for (const url of ['https://', 'http://', 'https:///', 'https://?x', 'https://exa mple.com', 'www.example.com']) {
  const s = { type: 'sources', heading: 'Sources', items: [{ url }] };
  const p = { path: '/', title: 'Home', sections: [s] };
  assert(renderSection(s, {}) === '' && !('citation' in aeoEmit.pageLdObject({}, p)), `${url} on its own is not a source`);
  assert(buildSiteKnowledge({ pages: [p] })[0].text === '', `${url}: the chat digest has no heading for an empty block`);
  assert(!aeoEmit.okfBundle({ siteName: 'T', pages: [p] }, {}).some((x) => x.body.includes('Sources')), `${url}: nor has the OKF bundle`);
}
assert(knowSrc.startsWith('Sources ') && homeSrc.includes('## Sources'), 'a block with rows keeps its heading in both exports');
assert(buildSiteKnowledge({ pages: [{ path: '/', sections: [{ type: 'sources', items: [{ title: 0 }] }] }] })[0].text === '0', 'a title of 0 is exported, as it is shown');
const okfBrackets = aeoEmit.okfBundle({ siteName: 'T', pages: [{ path: '/', sections: [{ type: 'sources', items: [
  { title: 'Law [2nd ed.]', url: 'https://example.com/Law_(book)' }] }] }] }, {}).find((x) => x.relPath === 'pages/home.md').body;
assert(okfBrackets.includes('- [Law \\[2nd ed.\\]](https://example.com/Law_%28book%29)'), 'brackets in a title or address do not end the markdown link early');
assert(renderSection(srcPlan.pages[0].sections[0], {}).includes('break-words'), 'a long address wraps instead of widening the page');

// --- Dynamic page: a {{url}} placeholder left blank for one row keeps that row's title, text-only
// (never a link to '', never a crash)
const dynPlan = { siteName: 'T', domain: 'example.com', pages: [], dynamic: {
  pathPrefix: 'docs',
  template: { path: '/docs/template', title: '{{name}}', sections: [{ type: 'sources', items: [{ title: '{{name}} source', url: '{{url}}' }] }] },
  items: [{ slug: 'alpha', name: 'Alpha', url: 'https://example.com/alpha' }, { slug: 'beta', name: 'Beta' }],
} };
const expanded = expandDynamicPages(dynPlan);
const betaOut = renderSection(expanded.pages.find((p) => p.path === '/docs/beta').sections[0], {});
assert(betaOut.includes('<li>Beta source</li>') && !betaOut.includes('<a'), 'a dynamic-page row with an empty {{url}} substitution keeps the title, unlinked, rather than crashing or linking to an empty href');
const alphaOut = renderSection(expanded.pages.find((p) => p.path === '/docs/alpha').sections[0], {});
assert(alphaOut.includes('href="https://example.com/alpha"'), 'a dynamic-page row with a real {{url}} substitution links correctly');

// --- comparison section (4c): accessible table + disclosure. Ported concept (not code) from
// redblue's ComparisonRow/Comparison blocks (packages/cms/redblue/cms/blocks.py:228-237) and its
// separate publish-time disclosure check (packages/growth/redblue/growth/quality.py:38-40).
const cmpFull = renderSection({ type: 'comparison', heading: 'Plan A <vs> Plan B', columns: ['Plan A', 'Plan <B>'], rows: [
  { feature: 'Price <tag>', values: ['$10', '$20'] },
  { feature: 'Support', values: ['Email', '24/7'] },
], verdict: 'Plan <B> wins on support.', disclosure: 'We may earn a commission from some links.' }, {});
assert(cmpFull.includes('<table') && cmpFull.includes('<thead') && cmpFull.includes('<tbody'), 'comparison renders an accessible table');
assert(cmpFull.includes('<th scope="col"') && cmpFull.includes('Plan &lt;B&gt;'), 'column headers are escaped th scope="col" cells');
assert(/<th scope="row"[^>]*>Price &lt;tag&gt;<\/th>/.test(cmpFull), 'row feature names are escaped th scope="row" cells');
assert(cmpFull.includes('<td class="px-4 py-2 text-ink/80">$10</td>') && cmpFull.includes('24/7'), 'cell values render, escaped');
assert(cmpFull.includes('Plan &lt;B&gt; wins on support.'), 'the optional verdict renders, escaped');
assert(cmpFull.includes('We may earn a commission from some links.'), 'the disclosure renders');
assert(cmpFull.includes('Plan A &lt;vs&gt; Plan B'), 'the heading renders, escaped');

// --- disclosure gate: absent, blank, whitespace, null, false -> renders nothing at all
const cmpRowsOk = { columns: ['A', 'B'], rows: [{ feature: 'X', values: ['1', '2'] }] };
for (const disclosure of [undefined, '', '   ', null, false]) {
  const out = renderSection({ type: 'comparison', ...cmpRowsOk, disclosure }, {});
  assert(out === '', `disclosure of ${JSON.stringify(disclosure)} renders nothing at all, not a partial table`);
}
const { disclosure: _omit, ...cmpRowsOkNoDisclosure } = cmpRowsOk;
assert(renderSection({ type: 'comparison', ...cmpRowsOkNoDisclosure }, {}) === '', 'a missing disclosure key renders nothing at all');

// --- rows gate: absent, empty, non-array, no usable feature -> renders nothing at all
const cmpDisclosureOk = { disclosure: 'Disclosed.' };
for (const rows of [undefined, [], 'not-an-array', [{}], [{ feature: '' }], [{ feature: '   ' }]]) {
  const out = renderSection({ type: 'comparison', ...cmpDisclosureOk, columns: ['A'], rows }, {});
  assert(out === '', `rows of ${JSON.stringify(rows)} renders nothing at all`);
}

// A null entry mixed into otherwise-valid rows is skipped without throwing (mirrors srcNullEntry)
const cmpNullRow = renderSection({ type: 'comparison', columns: ['A'], rows: [null, { feature: 'Real', values: ['1'] }], disclosure: 'D.' }, {});
assert(/<th scope="row"[^>]*>Real<\/th>/.test(cmpNullRow) && !cmpNullRow.toLowerCase().includes('>null<'), 'a null entry in rows is skipped without throwing');

// A row's values shorter than columns renders an empty cell, never the literal string "undefined"
const cmpShortValues = renderSection({ type: 'comparison', columns: ['A', 'B', 'C'], rows: [{ feature: 'X', values: ['only-one'] }], disclosure: 'D.' }, {});
assert(cmpShortValues.includes('<td class="px-4 py-2 text-ink/80"></td>'), 'a missing value renders an empty cell');
assert(!cmpShortValues.includes('undefined'), 'never the literal string "undefined"');

// Non-array/absent columns with valid rows+disclosure still renders (no column-count gate)
for (const columns of [undefined, 'not-an-array', []]) {
  const out = renderSection({ type: 'comparison', columns, rows: [{ feature: 'X', values: ['1'] }], disclosure: 'D.' }, {});
  assert(out.includes('<table') && /<th scope="row"[^>]*>X<\/th>/.test(out), `columns of ${JSON.stringify(columns)} still renders the table (no column-count gate)`);
}

// Garbage verdict values (0, false) are treated as absent, same as other optional fields elsewhere
for (const verdict of [0, false]) {
  const out = renderSection({ type: 'comparison', columns: ['A'], rows: [{ feature: 'X', values: ['1'] }], disclosure: 'D.', verdict }, {});
  assert(!out.includes('<p class="mt-6'), `a verdict of ${JSON.stringify(verdict)} is treated as absent`);
}

done();
