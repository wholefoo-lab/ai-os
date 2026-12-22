// lib/aeo/html-scan.js
// ============================================================
//  Single-pass scans over raw, UNTRUSTED HTML for the AEO scorer (lib/aeo/readability.js).
//
//  Each function returns exactly what the regular expression quoted above it returns, but in time
//  proportional to the page. The regular expressions themselves retry from every opening tag, so their
//  cost grows with the square of the page length or worse. Do not "simplify" these back.
//  tools/test-readability-scan.js compares the two on generated pages and pins the running time.
// ============================================================
'use strict';

// ASCII only, so every index in the result is the same index in the input. toLowerCase() is not
// length-preserving: 'İ'.toLowerCase() is two characters.
const lowerAscii = (s) => s.replace(/[A-Z]+/g, (m) => m.toLowerCase());

const NAME_DESC = /name=["']description["']/g;
const CONTENT = /content=["']/g;
const LD_TYPE = /[^]type=["']application\/ld\+json["']/;

// /<title[^>]*>([\s\S]*?)<\/title>/i, group 1 or ''
function titleText(html) {
  const lc = lowerAscii(html);
  const open = lc.indexOf('<title');
  if (open < 0) return '';
  const gt = lc.indexOf('>', open + 6);
  if (gt < 0) return '';
  const close = lc.indexOf('</title>', gt + 1);
  return close < 0 ? '' : html.slice(gt + 1, close);
}

// /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi, every group 1
function jsonLdBlocks(html) {
  const lc = lowerAscii(html);
  const out = [];
  for (let at = lc.indexOf('<script'); at >= 0;) {
    const gt = lc.indexOf('>', at + 7);
    if (gt < 0) break;
    let next = gt + 1;
    if (LD_TYPE.test(lc.slice(at + 7, gt))) {
      const close = lc.indexOf('</script>', gt + 1);
      if (close < 0) break;
      out.push(html.slice(gt + 1, close));
      next = close + 9;
    }
    at = lc.indexOf('<script', next);
  }
  return out;
}

// html.replace(/<TAG[\s\S]*?<\/TAG>/gi, ' ')
function stripElement(html, tag) {
  const lc = lowerAscii(html);
  const open = '<' + tag, close = '</' + tag + '>';
  let out = '', from = 0;
  for (;;) {
    const at = lc.indexOf(open, from);
    const end = at < 0 ? -1 : lc.indexOf(close, at + open.length);
    if (end < 0) return out + html.slice(from);
    out += html.slice(from, at) + ' ';
    from = end + close.length;
  }
}

// html.replace(/<[^>]+>/g, ' '). Past the last '>' nothing can match, and that tail is the slow part.
function stripTags(html) {
  const end = html.lastIndexOf('>') + 1;
  return html.slice(0, end).replace(/<[^>]+>/g, ' ') + html.slice(end);
}

// Each <meta tag's extent: [index just past "<meta", index of its '>' or the end of the page].
function* metaTags(lc) {
  for (let at = lc.indexOf('<meta'); at >= 0;) {
    const gt = lc.indexOf('>', at + 5);
    yield [at + 5, gt < 0 ? lc.length : gt];
    if (gt < 0) return;
    at = lc.indexOf('<meta', gt + 1);
  }
}

// Start indexes of every match of a global regex inside lc[from, to).
const starts = (re, lc, from, to) => [...lc.slice(from, to).matchAll(re)].map((m) => from + m.index);
const NAME_LEN = 'name="description"'.length, CONTENT_LEN = 'content="'.length;

// /<meta[^>]+name=["']description["'][^>]+content=(["'])([\s\S]*?)\1/i, group 2 or ''
// Greedy, so the LAST name=, then the last content= after it whose quote is closed somewhere.
function descriptionNameFirst(html, lc) {
  const last = { '"': lc.lastIndexOf('"'), "'": lc.lastIndexOf("'") };
  for (const [from, to] of metaTags(lc)) {
    const names = starts(NAME_DESC, lc, from + 1, to);
    if (!names.length) continue;
    const contents = starts(CONTENT, lc, from + 1, to);
    let untried = contents.length;
    for (let n = names.length - 1; n >= 0; n--) {
      const first = names[n] + NAME_LEN + 1;
      let lo = untried;
      while (lo > 0 && contents[lo - 1] >= first) lo--;
      for (let c = untried - 1; c >= lo; c--) {
        const value = contents[c] + CONTENT_LEN, quote = lc[value - 1];
        if (last[quote] >= value) return html.slice(value, lc.indexOf(quote, value));
      }
      untried = lo;
    }
  }
  return '';
}

// /<meta[^>]+content=(["'])([\s\S]*?)\1[^>]+name=["']description["']/i, group 2 or ''
// The value ends at the first same quote that is followed, before any '>', by name="description".
function descriptionContentFirst(html, lc) {
  // Where such a quote may stand: per '>'-free run, from its start up to its last name=.
  const spans = [];
  let runStart = 0, gt = lc.indexOf('>');
  for (const m of lc.matchAll(NAME_DESC)) {
    while (gt >= 0 && gt < m.index) { runStart = gt + 1; gt = lc.indexOf('>', runStart); }
    if (m.index - 2 < runStart) continue; // no room for a quote and one more character before it
    const prev = spans[spans.length - 1];
    if (prev && prev.start === runStart) prev.end = m.index - 2;
    else spans.push({ start: runStart, end: m.index - 2 });
  }
  if (!spans.length) return '';
  const last = { '"': -1, "'": -1 };
  for (const s of spans) {
    const run = lc.slice(s.start, s.end + 1);
    for (const q of ['"', "'"]) { const i = run.lastIndexOf(q); if (i >= 0) last[q] = s.start + i; }
  }
  for (const [from, to] of metaTags(lc)) {
    const contents = starts(CONTENT, lc, from + 1, to);
    for (let c = contents.length - 1; c >= 0; c--) {
      const value = contents[c] + CONTENT_LEN, quote = lc[value - 1];
      if (last[quote] < value) continue;
      let at = lc.indexOf(quote, value);
      for (const s of spans) {
        if (s.end < value) continue;
        if (at < s.start) at = lc.indexOf(quote, s.start);
        if (at <= s.end) return html.slice(value, at);
      }
    }
  }
  return '';
}

function metaDescription(html) {
  const lc = lowerAscii(html);
  return descriptionNameFirst(html, lc) || descriptionContentFirst(html, lc);
}

module.exports = { titleText, jsonLdBlocks, stripElement, stripTags, metaDescription };
