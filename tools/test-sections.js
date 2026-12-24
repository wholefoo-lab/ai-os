// Render tests for the P3 section library (testimonials, pricing, faq, stats, team, steps)
// + FAQPage JSON-LD + knowledge extraction for the new item fields.
// Also covers the `answer` section (docs/web-studio-redblue-gap.md item 4a): a human-written
// direct-answer block whose heading/body fold into the page's single FAQPage node when the
// heading is a real question, alongside any faq items, in page order — never a second QAPage node.
const { renderSection, renderPage, buildSiteKnowledge } = require('../lib/web-studio/pipeline.js');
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

done();
