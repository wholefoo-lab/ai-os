// tools/test-target-questions.js
// The target-question report (docs/web-studio-redblue-gap.md item 5), server side: the saved list, the
// word comparison, and the route. The panel is in tools/test-questions-panel.js.
'use strict';
const nodeAssert = require('assert');
const { serverSource, makeRunner } = require('./test-util');
const { normalizeTargetQuestions } = require('../lib/web-studio/target-questions');
const { questionCoverage: coverage } = require('../lib/web-studio/question-coverage');
const { htmlToText } = require('../lib/web-studio/sanitize-html');
const { renderPage } = require('../lib/web-studio/pipeline');
const { t, finish } = makeRunner();
const same = nodeAssert.deepStrictEqual;

console.log('target-questions');

// ---------- the list ---------------------------------------------------------------------------------
t('trims, and drops blank lines and repeats', () => {
  same(normalizeTargetQuestions(['  Do you ship? ', '', '   ', 'do you SHIP?', 'Any\n discounts?']), { questions: ['Do you ship?', 'Any discounts?'] });
});
t('an empty list is valid and clears the saved one', () => same(normalizeTargetQuestions([]), { questions: [] }));
t('50 questions pass and 51 do not; repeats are not counted', () => {
  const list = (n) => Array.from({ length: n }, (_, i) => `Question ${i}`);
  nodeAssert.strictEqual(normalizeTargetQuestions([...list(50), 'question 3']).questions.length, 50);
  nodeAssert.match(normalizeTargetQuestions(list(51)).errors[0], /51 questions.*limit is 50/);
});
t('200 characters pass and 201 do not', () => {
  nodeAssert.strictEqual(normalizeTargetQuestions(['x'.repeat(200)]).questions.length, 1);
  nodeAssert.match(normalizeTargetQuestions(['x'.repeat(201)]).errors[0], /201 characters.*limit is 200/);
});
t('anything but a list of text is refused', () => {
  for (const bad of [undefined, null, 'text', 5, {}, ['ok', 5], [null], [['nested']]]) nodeAssert.ok(normalizeTargetQuestions(bad).errors, JSON.stringify(bad));
});

// ---------- the comparison ------------------------------------------------------------------------------
const ld = (data) => `<script type="application/ld+json">${typeof data === 'string' ? data : JSON.stringify(data)}</script>`;
const q = (name, text) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } });
const faq = (...items) => ld({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items });
const row = (question, ...html) => coverage([question], html.map((h, i) => ({ path: `p${i + 1}.html`, html: h }))).rows[0];
const status = (...args) => row(...args).status;

t('each status, with its page', () => {
  same(row('Do you ship to Canada?', '<p>Hi</p>', faq(q('Do you ship to Canada?', 'Yes.'))),
    { question: 'Do you ship to Canada?', status: 'answered', page: 'p2.html', matchedQuestion: 'Do you ship to Canada?' });
  same(row('Do you ship to Canada?', '<p>We ship to Canada.</p>'), { question: 'Do you ship to Canada?', status: 'mentioned', page: 'p1.html' });
  same(row('Do you ship to Canada?', '<p>Hello</p>'), { question: 'Do you ship to Canada?', status: 'missing', page: '' });
  same(row('What is it?', '<p>What is it?</p>'), { question: 'What is it?', status: 'tooGeneral', page: '' });
});
t('the answer counts as well as its question', () => nodeAssert.strictEqual(status('Do you ship to Canada?', faq(q('Where do you deliver?', 'We ship to Canada.'))), 'answered'));
t('75% is enough and 74% is not', () => {
  nodeAssert.strictEqual(status('red green blue pink', faq(q('Colours', 'red green blue'))), 'answered');
  nodeAssert.strictEqual(status('red green blue pink', '<p>red green blue</p>'), 'mentioned');
  const words = Array.from({ length: 100 }, (_, i) => `w${i}`);
  nodeAssert.strictEqual(status(words.join(' '), `<p>${words.slice(0, 74).join(' ')}</p>`), 'missing');
  nodeAssert.strictEqual(status(words.join(' '), faq(q('List', words.slice(0, 74).join(' ')))), 'missing');
});
t('an answer about Mexico does not answer Canada', () => nodeAssert.strictEqual(status('Do you ship to Canada?', faq(q('Do you ship to Mexico?', 'Yes.'))), 'missing'));
t('the best match wins, and the first page wins a tie', () => {
  nodeAssert.strictEqual(row('red green blue pink', faq(q('A', 'red green blue')), faq(q('B', 'red green blue pink')), faq(q('C', 'red green blue pink'))).page, 'p2.html');
});
t('short words and numbers count', () => nodeAssert.strictEqual(status('AI 24', '<p>AI</p>'), 'missing'));
t('contractions match the long form, both ways and with either apostrophe', () => {
  for (const [asked, have] of [["What's your return policy?", 'What is your return policy?'], ['What is the price?', 'What\u2019s the price?'],
    ["Don't you deliver?", 'Do you deliver?'], ["Can't I pay cash?", 'Can I pay cash?'], ["What's included?", 'What&#39;s included? What&rsquo;s included?']]) {
    nodeAssert.strictEqual(status(asked, faq(q(have, 'See below.'))), 'answered', asked);
  }
});
t('accents match however they are written, and stay part of the word', () => {
  const asked = 'Is the caf\u00e9 open?';
  for (const cafe of ['CAF\u00c9', 'cafe\u0301', 'caf&eacute;', 'caf&#233;', 'caf&#xE9;']) {
    nodeAssert.strictEqual(status(asked, `<p>${cafe} open</p>`), 'mentioned', cafe);
    nodeAssert.strictEqual(status(asked, faq(q('Hours', `${cafe} open`))), 'answered', cafe);
  }
  nodeAssert.strictEqual(status('caf\u00e9', '<p>caf</p>'), 'missing');
});
t('markup and entities in structured data are not words', () => {
  nodeAssert.strictEqual(status('strong amp nbsp', faq(q('Hi', '<strong>a</strong>&nbsp;&amp;'))), 'missing');
  same(row('Bread & butter?', faq(q('Bread &amp; butter?', 'Yes'))).matchedQuestion, 'Bread & butter?');
});
t('an answer with no text is not an answer', () => {
  for (const empty of ['', '   ', '<p></p>', '&nbsp;', null, 5]) nodeAssert.strictEqual(status('Do you ship?', faq(q('Do you ship?', empty))), 'missing', JSON.stringify(empty));
  nodeAssert.strictEqual(status('Do you ship?', faq({ '@type': 'Question', name: 'Do you ship?' })), 'missing');
});
t('structured data in other shapes is read', () => {
  const ask = 'Do you ship?';
  const shapes = {
    'QAPage with one Question': ld({ '@type': 'https://schema.org/QAPage', mainEntity: q(ask, 'Yes') }),
    'a list of blocks': ld([{ '@type': 'WebPage' }, { '@type': 'FAQPage', mainEntity: [q(ask, 'Yes')] }]),
    'a list of answers': faq({ '@type': 'Question', name: ask, acceptedAnswer: [{ text: '' }, { text: 'Yes' }] }),
    'an answer that is only text': faq({ '@type': 'Question', name: ask, acceptedAnswer: 'Yes' }),
    'WordPress: questions listed by @id': ld({ '@graph': [{ '@type': ['WebPage', 'FAQPage'], mainEntity: [{ '@id': '#q1' }] }, { '@id': '#q1', ...q(ask, 'Yes') }] }),
    'an answer listed by @id': ld({ '@graph': [{ '@type': 'FAQPage', mainEntity: [{ name: ask, acceptedAnswer: { '@id': '#a' } }] }, { '@id': '#a', text: 'Yes' }] }),
    'a good block after a broken one': ld('{broken') + faq(q(ask, 'Yes')),
  };
  for (const [name, html] of Object.entries(shapes)) nodeAssert.strictEqual(status(ask, html), 'answered', name);
});
t('a Question outside an FAQPage or QAPage, or in a comment, is not counted', () => {
  nodeAssert.strictEqual(status('Do you ship?', ld(q('Do you ship?', 'Yes'))), 'missing');
  nodeAssert.strictEqual(status('Do you ship?', `<!-- ${faq(q('Do you ship?', 'Yes'))} -->`), 'missing');
});
t('no pages: missing. No questions: no page is read', () => {
  same(coverage(['Do you ship?'], []).rows[0].status, 'missing');
  const trap = [{ path: 'a', get html() { throw new Error('read'); } }];
  for (const none of [[], ['', '  '], undefined, null]) same(coverage(none, trap), { rows: [] });
  same(coverage(['Do you ship?'], trap), { rows: [], error: true }); // the trap works, and a failure is reported
});
t('bad input never throws', () => {
  for (const files of [undefined, null, 'x', {}, [null, 5, {}, { path: 'a' }, { path: 'a', html: 5 }]]) nodeAssert.strictEqual(coverage(['Do you ship?'], files).rows[0].status, 'missing');
  for (const questions of [5, {}, [5, null, {}]]) same(coverage(questions, []), { rows: [] });
  const deep = '['.repeat(50000) + ']'.repeat(50000);
  for (const data of ['null', '5', '[]', deep, `{"@type":"FAQPage","mainEntity":${deep}}`, '{"@type":"FAQPage","mainEntity":{"@id":"#x"}}', '{"@type":"FAQPage","@id":"#x","mainEntity":{"@id":"#x"}}']) {
    same(coverage(['Do you ship?'], [{ path: 'a', html: ld(data) }]).rows[0].status, 'missing', data.slice(0, 60));
  }
});
t('works on what renderPage writes', () => {
  const page = { path: '/', title: 'Home', sections: [
    { type: 'faq', items: [{ q: 'Do you ship to Canada?', a: 'Yes, to every province.' }] },
    { type: 'answer', heading: 'What is your return policy?', body: 'Send it back within 30 days.' },
    { type: 'prose', heading: 'Opening hours', body: 'Our bakery opens on Sunday morning.' }] };
  // Astro is not run here, so do its one step: put the page's own data into the page's own script tag.
  const source = renderPage(page, { title: 'Home', description: 'd' }, { siteName: 'S', pages: [page] });
  const data = JSON.parse(source.match(/^const pageLd = (.*);$/m)[1]);
  const html = source.replace(/<script type="application\/ld\+json" set:html=\{.*?\} \/>/, () => ld(data)).replace(/^---[\s\S]*?\n---\n/, '');
  nodeAssert.ok(html.includes('"FAQPage"') && !html.includes('const pageLd'), 'the script tag was filled in');
  same(coverage(['Do you ship to Canada?', "What's your return policy?", 'Is the bakery open Sunday morning?', 'Do you ship to Mexico?'], [{ path: 'index.html', html }]).rows.map((r) => r.status),
    ['answered', 'answered', 'mentioned', 'missing']);
});

// ---------- speed: one page must not hold up the server ------------------------------------------------------
t('hostile pages are read in one pass', () => {
  const n = 1e6;
  const many = Array.from({ length: 8000 }, (_, i) => ({ name: `n${i}`, acceptedAnswer: { '@id': '#a' } }));
  const pages = { '<': '<'.repeat(n), '<script>': '<script>'.repeat(n / 8), '<style': '<style '.repeat(n / 7), '&': '&'.repeat(n), "'": "'".repeat(n),
    'one long answer, 8000 questions': ld({ '@graph': [{ '@type': 'FAQPage', mainEntity: many }, { '@id': '#a', text: Array.from({ length: 60000 }, (_, i) => `w${i}`).join(' ') }] }) };
  for (const [name, html] of Object.entries(pages)) {
    const start = Date.now();
    coverage(Array.from({ length: 50 }, (_, i) => `ship canada ${i}`), [{ path: 'a', html }]);
    const ms = Date.now() - start;
    nodeAssert.ok(ms < 4000, `${name}: ${ms} ms`);
  }
});
t('htmlToText gives what its one-regex version gave', () => {
  const old = (html) => html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/\s+/g, ' ').trim();
  const bits = ['<script>', '</script>', '<STYLE x>', '</style>', '</SCRIPT>', '<scripty>', '<script-x>', '<p>', '</p>', '<', '>', '<>', 'a', ' b ', '\n', '&amp;', '&lt;', '</script >'];
  let seed = 7;
  const next = () => (seed = (seed * 48271) % 2147483647);
  for (let i = 0; i < 20000; i++) {
    const html = Array.from({ length: 1 + (next() % 12) }, () => bits[next() % bits.length]).join('');
    nodeAssert.strictEqual(htmlToText(html), old(html), JSON.stringify(html));
  }
});

// ---------- the route --------------------------------------------------------------------------------------
const src = serverSource();
const at = src.indexOf("app.put('/api/web-studio/sites/:id/target-questions'");
const route = src.slice(at, src.indexOf('\n});\n', at) + 5);
// Runs the real route with stand-ins for everything around it.
function put(body, { site = { id: 's1', plan: { pages: [] }, targetQuestions: ['Old?'] }, saves = true } = {}) {
  const log = [];
  const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; } };
  const known = {
    app: { put: (_path, guard, handler) => { log.push(guard); handler({ body }, res); } },
    requireClientOrAdmin: 'guard', webStudioSites: [site], webStudioTargetQuestions: { normalizeTargetQuestions },
    wsFindSite: (_req, r) => (site || (r.status(404).json({ error: 'Site not found' }), null)),
    saveState: (key) => { log.push(`save ${key}`); return saves; }, broadcast: (m) => log.push(m.event),
  };
  new Function(...Object.keys(known), route)(...Object.values(known)); // a build or deploy call would be an unknown name
  return { site, res, log };
}
t('the route saves the list and does nothing else', () => {
  const { site, res, log } = put({ questions: [' Do you ship? '] });
  same([res.code, res.body, site], [200, { ok: true, targetQuestions: ['Do you ship?'] }, { id: 's1', plan: { pages: [] }, targetQuestions: ['Do you ship?'] }]);
  same(log, ['guard', 'save web_studio_sites', 'web_studio_site']);
  same(put({ questions: [] }).site.targetQuestions, []);
});
t('the route saves nothing when the list is refused', () => {
  for (const body of [undefined, {}, { questions: 'x' }, { questions: ['x'.repeat(201)] }]) {
    const { site, res, log } = put(body);
    same([res.code, typeof res.body.error, site.targetQuestions, log], [400, 'string', ['Old?'], ['guard']]);
  }
});
t('a failed save puts the old list back and says so', () => {
  const { site, res, log } = put({ questions: ['New?'] }, { saves: false });
  same([res.code, site.targetQuestions, log.includes('web_studio_site')], [500, ['Old?'], false]);
});
t("another client's site is a 404", () => same(put({ questions: ['New?'] }, { site: null }).res.code, 404));
t('the report uses the pages the /aeo route already read', () => {
  const aeo = src.slice(src.indexOf("app.get('/api/web-studio/sites/:id/aeo'"));
  const body = aeo.slice(0, aeo.indexOf('\n});\n'));
  nodeAssert.ok(body.includes('webStudioQuestionCoverage.questionCoverage(targetQuestions, files)') && /targetQuestions,\s+questionCoverage,/.test(body));
  nodeAssert.strictEqual(body.split('wsCollectHtml(').length, 2);
});

finish();
