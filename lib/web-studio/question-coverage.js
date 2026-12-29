// lib/web-studio/question-coverage.js
// ============================================================
//  Which of the owner's target questions does the built site answer? (docs/web-studio-redblue-gap.md
//  item 5; idea credited to redblue's coverage(): packages/growth/redblue/growth/questions.py.)
//
//  It compares WORDS, not meaning, and only reports: it never writes an answer, changes a score or
//  makes a request. The bar is 75% where redblue uses 60% and 50%, because a wrong "answered" costs
//  the owner more than a wrong "missing".
// ============================================================
'use strict';

const { findLdBlocks, typeNames } = require('./validate-graph');
const { htmlToText } = require('./sanitize-html');

const BAR = 0.75;
const MAX_NODES = 20000; // per page, the same ceiling validate-graph.js uses

const COMMON = new Set(('a an and are as at be but by can did do does for from has have how i in is it its me my not of on or our '
  + 'that the their they this to us was we were what when where which who why will with you your').split(' '));

// Named letters htmlToText() leaves alone, e.g. "caf&eacute;" on an imported site.
const MARKS = { acute: '\u0301', grave: '\u0300', circ: '\u0302', uml: '\u0308', tilde: '\u0303', cedil: '\u0327', ring: '\u030a', caron: '\u030c' };
const NAMED = { rsquo: "'", lsquo: "'", apos: "'", szlig: 'ß', aelig: 'æ', oslash: 'ø', oelig: 'œ' };
const codePoint = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ');
function decode(text) {
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z])(acute|grave|circ|uml|tilde|cedil|ring|caron)|([a-z]{2,10}));/gi,
    (m, hex, dec, letter, mark, name) => {
      if (hex) return codePoint(parseInt(hex, 16));
      if (dec) return codePoint(Number(dec));
      if (letter) return letter + MARKS[mark.toLowerCase()];
      return NAMED[name.toLowerCase()] || ' ';
    });
}
const plain = (value) => decode(htmlToText(value)).normalize('NFKC');

// The words that carry meaning. Short words and numbers stay ("AI", "24"). A contraction counts as
// the word before it, so "What's your return policy?" matches "What is your return policy?".
function wordsOf(text) {
  const s = text.toLowerCase().replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/can't/g, 'can').replace(/won't/g, 'will').replace(/n't(?![\p{L}\p{N}])/gu, '')
    .replace(/'(?:s|re|ve|ll|d|m)(?![\p{L}\p{N}])/gu, '');
  return new Set((s.match(/[\p{L}\p{N}\p{M}]+/gu) || []).filter((w) => !COMMON.has(w)));
}

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const listOf = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);

// Every object in a block, arrays and @graph opened, in page order. Never recursive: nesting depth is
// the page author's choice, not ours.
function collectNodes(root, nodes) {
  const stack = [root];
  while (stack.length && nodes.length < MAX_NODES) {
    const v = stack.pop();
    if (Array.isArray(v)) { for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]); continue; }
    if (!isObject(v)) continue;
    nodes.push(v);
    if (v['@graph'] && typeof v['@graph'] === 'object') stack.push(v['@graph']);
  }
}

// [{ question, words }] from the page's FAQPage/QAPage structured data. WordPress plugins often list
// only {"@id"} in mainEntity and keep each Question elsewhere in the graph, so those are looked up.
function answersOn(html) {
  const nodes = [];
  for (const block of findLdBlocks(html)) {
    if (!block.closed) continue;
    try { collectNodes(JSON.parse(block.text), nodes); } catch { /* bad JSON: the structured data check reports it */ }
  }
  const byId = new Map();
  for (const n of nodes) if (typeof n['@id'] === 'string' && !byId.has(n['@id'])) byId.set(n['@id'], n);
  const follow = (v, key) => (isObject(v) && v[key] == null && byId.get(v['@id'])) || v;

  // The words of an answer, or null when it has no text. Remembered, because many questions can point
  // at one long answer.
  const known = new Map();
  const answerWords = (raw) => {
    if (typeof raw !== 'string') return null;
    if (!known.has(raw)) { const text = plain(raw); known.set(raw, /[\p{L}\p{N}]/u.test(text) ? wordsOf(text) : null); }
    return known.get(raw);
  };

  const out = [];
  const seen = new Set(); // one Question can be listed many times
  for (const page of nodes) {
    if (!typeNames(page['@type']).some((t) => t === 'FAQPage' || t === 'QAPage')) continue;
    const entries = [];
    collectNodes(page.mainEntity, entries);
    for (const entry of entries) {
      const q = follow(entry, 'acceptedAnswer');
      if (seen.has(q)) continue;
      seen.add(q);
      const name = [q.name, q.text].find((v) => typeof v === 'string' && v.trim());
      const words = listOf(q.acceptedAnswer).map((a) => follow(a, 'text')).map((a) => answerWords(isObject(a) ? a.text : a)).find(Boolean);
      if (name && words) out.push({ question: plain(name), words });
    }
  }
  return out;
}

// Never throws. { rows: [{ question, status, page, matchedQuestion? }] }, with `error: true` when the
// check itself failed, so that no rows can never be read as "nothing to report".
function questionCoverage(questions, files) {
  try {
    const rows = listOf(questions).filter((q) => typeof q === 'string' && q.trim())
      .map((question) => ({ question: question.trim(), words: wordsOf(plain(question)), answered: null, mentioned: null }));
    if (!rows.length) return { rows: [] }; // no page is read

    // A strictly better match only, so the first page wins a tie.
    const score = (key, has, page, matchedQuestion) => {
      for (const r of rows) {
        let hits = 0;
        for (const w of r.words) if (has(w)) hits++;
        const share = r.words.size ? hits / r.words.size : 0;
        if (share >= BAR && (!r[key] || share > r[key].share)) r[key] = { share, page, matchedQuestion };
      }
    };
    for (const f of Array.isArray(files) ? files : []) {
      if (!f || typeof f.html !== 'string' || typeof f.path !== 'string') continue;
      for (const a of answersOn(f.html)) {
        const asked = wordsOf(a.question);
        score('answered', (w) => asked.has(w) || a.words.has(w), f.path, a.question);
      }
      const body = wordsOf(plain(f.html));
      score('mentioned', (w) => body.has(w), f.path);
    }

    return {
      rows: rows.map(({ question, words, answered, mentioned }) => {
        if (!words.size) return { question, status: 'tooGeneral', page: '' };
        if (answered) return { question, status: 'answered', page: answered.page, matchedQuestion: answered.matchedQuestion.slice(0, 300) };
        if (mentioned) return { question, status: 'mentioned', page: mentioned.page };
        return { question, status: 'missing', page: '' };
      }),
    };
  } catch {
    return { rows: [], error: true };
  }
}

module.exports = { questionCoverage };
