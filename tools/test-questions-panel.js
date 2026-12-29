// tools/test-questions-panel.js
// "Questions to answer" in the AEO panel (docs/web-studio-redblue-gap.md item 5). Runs the real panel
// code from dashboard/js/web-studio.js, wsLoadAeo to wsSaveQuestions, on a small stand-in for the page.
'use strict';
const nodeAssert = require('assert');
const { readRepoFile, makeRunner } = require('./test-util');
const { t, finish } = makeRunner();
const same = nodeAssert.deepStrictEqual;

console.log('questions-panel');

const js = readRepoFile('dashboard/js/web-studio.js');
const from = js.indexOf('const wsAeo = {'), to = js.indexOf('\nasync function wsApplyAeoFixes');
nodeAssert.ok(from > 0 && to > from, 'the panel code was found');
const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');

// Elements exist when their id is in the markup last drawn; drawing the panel again replaces them all.
function browser(fetchJSON) {
  let els = {};
  const element = () => ({ on: {}, html: '', addEventListener(ev, fn) { this.on[ev] = fn; }, querySelectorAll: () => [], get innerHTML() { return this.html; }, set innerHTML(v) { this.html = v; } });
  const panel = { ...element(), get innerHTML() { return this.html; }, set innerHTML(v) { this.html = v; els = {}; } };
  const document = { getElementById(id) {
    if (id === 'wsAeoPanel') return panel;
    const drawn = [panel, ...Object.values(els)].some((e) => e.html.includes(`id="${id}"`));
    if (!els[id] && drawn) {
      els[id] = element();
      if (id === 'wsQuestionsInput') els[id].value = unescape(els.wsQuestions.html.match(/<textarea[^>]*>([\s\S]*?)<\/textarea>/)[1]);
    }
    return els[id] || null;
  } };
  const wsState = { currentId: 'A' };
  const api = new Function('document', 'escapeHtml', 'fetchJSON', 'wsState', 'wsApplyAeoFixes',
    js.slice(from, to) + '\nreturn { wsLoadAeo, wsRenderAeo, wsRenderQuestions, wsAeo };')(document, escapeHtml, fetchJSON, wsState, () => {});
  const get = (id) => document.getElementById(id);
  return { api, wsState, panel, get, box: () => get('wsQuestionsInput'), html: () => get('wsQuestions').html,
    type: (v) => { get('wsQuestionsInput').value = v; get('wsQuestionsInput').on.input({ target: { value: v } }); },
    click: (id) => get(id).on.click(), open: (id) => { wsState.currentId = id; return api.wsLoadAeo(); } };
}
const score = (targetQuestions, rows = [], extra) => ({ summary: {}, pages: [], fixes: [{ id: 'f1', issue: 'x', path: 'p', reason: 'r' }], fixable: true, linkAudit: {}, targetQuestions, questionCoverage: { rows }, ...extra });
const saved = { A: ['Do you ship?'], B: ['Other site?'] };
const reads = (url) => score(saved[url.match(/sites\/(\w+)\//)[1]]);

const draw = (...args) => { const host = {}; browser().api.wsRenderQuestions(host, ...args); return host.innerHTML; };
const ROWS = [{ question: 'Q-answered', status: 'answered', page: 'faq.html', matchedQuestion: 'Q-match' }, { question: 'Q-general', status: 'tooGeneral', page: '' },
  { question: 'Q-mentioned', status: 'mentioned', page: 'about.html' }, { question: 'Q-missing', status: 'missing', page: '' }];
const FOUR = ROWS.map((r) => r.question);

t('every label, missing first, with the page and the matching question', () => {
  const html = draw(FOUR, { rows: ROWS }, {}).split('</textarea>')[1];
  const order = ['Q-missing', 'Not found', 'Q-mentioned', 'about.html', 'Mentioned, no direct answer', 'Q-general', 'Too general to check', 'Q-answered', 'Matches &quot;Q-match&quot; on faq.html', 'Likely answered'].map((s) => html.indexOf(s));
  nodeAssert.ok(order.every((n, i) => n >= 0 && (i === 0 || n > order[i - 1])), order.join(' '));
});
t('says that it compares words, and how to answer a question', () => nodeAssert.match(draw([], { rows: [] }, {}), /compares words, not meaning, so read the page to be sure.*add an answer block or an FAQ/));
t('says when not every page was read, in the words the structured data part uses', () => {
  for (const audit of [{ tooLarge: true }, { error: 'x' }, undefined]) nodeAssert.match(draw(FOUR, { rows: ROWS }, audit), /could not be fully checked for your questions: (some of its pages were not read|there is no way to tell)/);
  nodeAssert.ok(!draw(FOUR, { rows: ROWS }, {}).includes('could not be'));
  nodeAssert.ok(!draw([], { rows: [] }, { tooLarge: true }).includes('could not be'), 'nothing was asked, so nothing is incomplete');
});
t('a check that failed says so', () => {
  for (const failed of [{ rows: [], error: true }, undefined, {}, { rows: 'x' }, { rows: [null, { status: 'constructor' }] }]) nodeAssert.match(draw(['Q?'], failed, {}), /could not be checked/);
});
t('without the saved list there is no box to save an empty one from', () => {
  for (const none of [undefined, null, 'x']) { const html = draw(none, { rows: [] }, {}); nodeAssert.ok(!html.includes('<textarea') && html.includes('could not be loaded')); }
});
t('HTML in a question, a page, a match or a message is shown as text', () => {
  const x = '</textarea><img src=x onerror=1>';
  for (const status of ['answered', 'mentioned']) nodeAssert.ok(!draw([x], { rows: [{ question: x, status, page: x, matchedQuestion: x }] }, {}, { text: x, error: x }).includes('<img'));
});

process.exitCode = 1; // finish() sets the real one; a promise that never settles would otherwise exit 0
(async () => {
  const at = async (name, fn) => { let err; try { await fn(); } catch (e) { err = e; } t(name, () => { if (err) throw err; }); };

  await at('typed questions survive every button that redraws, and stay with their own site', async () => {
    const b = browser(async (url) => reads(url));
    await b.open('A');
    same(b.box().value, 'Do you ship?');
    b.type('Unsaved <A> & more');
    for (const id of ['wsAeoAll', 'wsAeoNone', 'wsAeoRefresh']) { await b.click(id); same(b.box().value, 'Unsaved <A> & more', id); }
    await b.open('B');
    same(b.box().value, 'Other site?');
    b.type('Unsaved B');
    await b.open('A');
    same(b.box().value, 'Unsaved <A> & more');
  });
  await at('saving sends one question per line, then shows the saved list', async () => {
    const sent = []; let list = ['Old?'];
    const b = browser(async (url, opts) => { if (!opts) return score(list); sent.push([url, opts]); list = ['One?', 'Two?']; return { ok: true }; });
    await b.open('A');
    b.type('One?\nTwo?\n\none?');
    await b.click('wsQuestionsSave');
    same(sent, [['/api/web-studio/sites/A/target-questions', { method: 'PUT', body: { questions: ['One?', 'Two?', '', 'one?'] } }]]);
    same(b.box().value, 'One?\nTwo?');
  });
  await at('a failed save shows the message, keeps the text, and stays off other sites', async () => {
    for (const [answer, message] of [[{ error: 'Too <many>' }, 'Too &lt;many&gt;'], [undefined, 'could not be saved'], [{}, 'could not be saved']]) {
      const b = browser(async (url, opts) => (opts ? answer : reads(url)));
      await b.open('A');
      b.type('Mine');
      await b.click('wsQuestionsSave');
      nodeAssert.ok(b.html().includes(message) && !b.html().includes('disabled'), message);
      same(b.box().value, 'Mine');
      await b.open('B');
      b.type('x'); b.api.wsRenderAeo();
      nodeAssert.ok(!b.html().includes(message));
    }
  });
  await at('the button is off while saving, and what is typed meanwhile is kept', async () => {
    let answer;
    const b = browser((url, opts) => (opts ? new Promise((r) => { answer = r; }) : Promise.resolve(reads(url))));
    await b.open('A');
    b.type('First');
    const saving = b.click('wsQuestionsSave');
    nodeAssert.match(b.html(), /disabled>Saving/);
    b.type('First and more');
    answer({ ok: true }); await saving;
    same(b.box().value, 'First and more');
    nodeAssert.ok(!b.html().includes('disabled'));
  });
  await at('opening another site while saving leaves that site alone', async () => {
    for (const result of [{ ok: true }, { error: 'No' }]) {
      let answer; const urls = [];
      const b = browser((url, opts) => { urls.push(url); return opts ? new Promise((r) => { answer = r; }) : Promise.resolve(reads(url)); });
      await b.open('A');
      b.type('For A');
      const saving = b.click('wsQuestionsSave');
      await b.open('B');
      b.type('For B');
      answer(result); await saving;
      same([b.box().value, urls.map((u) => u.split('/sites/')[1])], ['For B', ['A/aeo', 'A/target-questions', 'B/aeo']]);
    }
  });
  await at('a slow answer about one site is not shown on another', async () => {
    const waiting = {};
    const b = browser((url) => new Promise((r) => { waiting[url.match(/sites\/(\w+)/)[1]] = r; }));
    const a = b.open('A'), other = b.open('B');
    waiting.B(score(saved.B)); await other;
    waiting.A(score(saved.A)); await a;
    same([b.box().value, b.api.wsAeo.siteId], ['Other site?', 'B']);
  });
  await at('a score that did not load is an error, not an empty panel', async () => {
    const b = browser(async () => []);
    await b.open('A');
    nodeAssert.ok(b.panel.innerHTML.includes('could not be loaded') && !b.box());
  });

  nodeAssert.match(readRepoFile('dashboard/app.html'), /web-studio\.js\?v=13/);
  finish();
})();
