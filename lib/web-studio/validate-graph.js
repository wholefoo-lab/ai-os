// lib/web-studio/validate-graph.js
// ============================================================
//  validateGraph-style structural check for JSON-LD (docs/web-studio-redblue-gap.md item 1c-i,
//  credited to redblue's validate_graph(): packages/templates/redblue/templates/jsonld.py:316-345).
//  A pure, report-only function over already-read HTML strings — the sibling of link-audit.js, not
//  of aeo-audit.js. Covers more than this platform's own generated output: it reads whichever
//  JSON-LD is already on disk (a live or imported site can carry arbitrary, pre-existing, possibly
//  malformed JSON-LD this repo never wrote), so it checks all of it, not only our own emitters'.
//
//  Its own finder, separate from the AEO scorer's lib/aeo/html-scan.js:jsonLdBlocks() — that one is
//  exact-quoted-type-only and is shared with lib/aeo/readability.js's score, so it is never touched
//  here. This finder is deliberately more tolerant (unquoted/spaced/upper-case/charset-suffixed
//  type=), because a block the scorer's regex misses should still be checked for this report.
//
//  This repo's own emitters (aeo-emit.js, articles.js) never write a top-level @graph — each one is
//  its own bare per-type node, embedded as its own <script> tag by pipeline.js. So a bare node (no
//  @graph key) is checked as a node in its own right, while @graph is still unwrapped wherever a
//  block (ours or a third party's) happens to carry one.
//
//  Report-only: nothing here feeds lib/aeo/readability.js's score or can fail build.js.
// ============================================================
'use strict';

// Every search below is a global or sticky regex moved forward by lastIndex, so each character is passed a fixed
// number of times. Do not go back to two indexOf() calls per step: on a page without the second text, each of them
// reads to the end of the page every time, and 1 MB of "<script>" took 47 seconds.
const OPENING = /<!--|<script(?=[\s/>])/gi;
const SCRIPT_END = /<\/script(?=[\s/>])/gi;
const ATTRIBUTE = /[\s/]+|=?[^\s/>=]+(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>][^\s>]*)))?|=/y;

// Reads one opening tag's attributes from `at`, so a ">" or a "type=" inside a quoted value is not mistaken for the
// real one. Returns the type (lower case, without any "; charset=..." part) and where the tag ends, or null.
function readTag(html, at) {
  let type = null;
  ATTRIBUTE.lastIndex = at;
  for (let m; (m = ATTRIBUTE.exec(html)); at = ATTRIBUTE.lastIndex) {
    if (type === null && /^type(?![^\s=])/i.test(m[0])) type = (m[1] ?? m[2] ?? m[3] ?? '').split(';')[0].trim().toLowerCase();
  }
  return html[at] === '>' ? { type, end: at + 1 } : null;
}

// Every JSON-LD <script> block, the way a browser sees the page: nothing inside a comment, and nothing inside another
// script. Returns [{ text, closed }]. `closed: false` holds whatever followed the opening tag to the end of the page;
// the caller reports it.
function findLdBlocks(html) {
  const s = String(html || '');
  const out = [];
  OPENING.lastIndex = 0;
  for (let m; (m = OPENING.exec(s));) {
    if (m[0] === '<!--') {
      const end = s.indexOf('-->', m.index + 2); // + 2: "<!-->" is a whole comment
      if (end < 0) break; // an unterminated comment hides everything after it, same as link-audit.js
      OPENING.lastIndex = end + 3;
      continue;
    }
    const tag = readTag(s, OPENING.lastIndex);
    if (!tag) break;
    const isLd = tag.type === 'application/ld+json';
    SCRIPT_END.lastIndex = tag.end;
    const close = SCRIPT_END.exec(s);
    if (isLd) out.push({ text: s.slice(tag.end, close ? close.index : undefined), closed: !!close });
    if (!close) break; // the rest of the page is inside this script
    OPENING.lastIndex = SCRIPT_END.lastIndex;
  }
  return out;
}

const SCHEMA_ORG_RE = /^https?:\/\/schema\.org\/?$/i;
const SCHEMA_ORG_TYPE_RE = /^https?:\/\/schema\.org\/(.+)$/i;

// A string | array | object @context value accepted as schema.org: bare string, any array entry, or
// any own value of an object (@vocab etc.). Looks no deeper than that, so a deeply nested one cannot
// overflow the stack.
const isSchemaOrgUrl = (v) => typeof v === 'string' && SCHEMA_ORG_RE.test(v.trim());
const namesSchemaOrg = (v) => isSchemaOrgUrl(v) || (!!v && typeof v === 'object' && Object.values(v).some(isSchemaOrgUrl));
const isSchemaOrgContext = (ctx) => (Array.isArray(ctx) ? ctx.some(namesSchemaOrg) : namesSchemaOrg(ctx));

// null/undefined -> []. A bare string -> [string]. An array -> non-blank string entries, trimmed,
// with a full schema.org URI stripped down to its bare type name. Junk entries (non-string, blank)
// are dropped, never crashed on.
function typeNames(rawType) {
  if (rawType == null) return [];
  const list = Array.isArray(rawType) ? rawType : [rawType];
  const out = [];
  for (const entry of list) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const uri = SCHEMA_ORG_TYPE_RE.exec(trimmed);
    out.push(uri ? uri[1] : trimmed);
  }
  return out;
}

// Object.create(null): a type literally named "constructor" or "toString" can never resolve to an
// inherited Object.prototype member. Ported list (redblue jsonld.py:316-329) with two documented
// deviations: Organization needs only `name` (a site with no domain has no `url`, by this platform's
// own design — aeo-emit.js:55-59); Article/BlogPosting/TechArticle need only headline+publisher, not
// datePublished (articles.js:410-412 leaves it out ON PURPOSE when there is no real date).
const REQUIRED_PROPS = Object.create(null);
Object.assign(REQUIRED_PROPS, {
  Article: ['headline', 'publisher'],
  BlogPosting: ['headline', 'publisher'],
  TechArticle: ['headline', 'publisher'],
  Product: ['name'],
  JobPosting: ['title', 'description', 'datePosted', 'hiringOrganization'],
  Event: ['name', 'startDate', 'location'],
  LocalBusiness: ['name', 'address'],
  FAQPage: ['mainEntity'],
  HowTo: ['name', 'step'],
  QAPage: ['mainEntity'],
  BreadcrumbList: ['itemListElement'],
  Organization: ['name'],
});
const requiredPropsFor = (t) => (Object.prototype.hasOwnProperty.call(REQUIRED_PROPS, t) ? REQUIRED_PROPS[t] : []);

// "", null, undefined, [], and whitespace-only text all count as missing.
function isMissing(v) {
  return v == null || v === '' || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
}

// A node with no usable type gets that one problem and no other (the operator's rule for {}).
function checkNode(node, contextOk, problems) {
  const types = typeNames(node['@type']);
  if (!types.length) { problems.push('Node without @type'); return; }
  if (!contextOk) problems.push('Missing @context https://schema.org');
  for (const t of types) {
    for (const prop of requiredPropsFor(t)) {
      if (isMissing(node[prop])) problems.push(`${t} is missing required property "${prop}"`);
    }
  }
}

const MAX_VISITED = 20000;

// Explicit-stack walk (never recursive — the operator's own adversarial example, 50,000 nested
// arrays, passes JSON.parse but would overflow a recursive walk). A cap on the number of OBJECT
// nodes visited bounds pathologically wide input, reporting a problem rather than silently
// truncating — counted only on object nodes (not arrays, not primitives), so a long but narrow
// chain of nested arrays (the depth adversarial case) is bounded by time alone, same as any other
// linear array walk, and never falsely reads as "too much data."
function walk(rootValue, problems) {
  const stack = [{ value: rootValue, contextOk: false }];
  // Last one first, so problems come out in page order.
  const pushAll = (list, contextOk) => { for (let i = list.length - 1; i >= 0; i--) stack.push({ value: list[i], contextOk }); };
  let visited = 0;
  while (stack.length) {
    const { value, contextOk } = stack.pop();
    if (value === null || typeof value !== 'object') continue;
    if (Array.isArray(value)) {
      pushAll(value, contextOk);
      continue;
    }
    if (++visited > MAX_VISITED) {
      problems.push('Too much structured data to check — stopped early');
      return;
    }
    // Judged once, where it is declared: judging it again for every node that inherits it is quadratic.
    const effectiveOk = Object.prototype.hasOwnProperty.call(value, '@context') ? isSchemaOrgContext(value['@context']) : contextOk;
    const graph = value['@graph'];
    const hasGraph = Object.prototype.hasOwnProperty.call(value, '@graph');
    const hasOwnType = Object.prototype.hasOwnProperty.call(value, '@type');
    if (hasGraph && !(Array.isArray(graph) || (graph && typeof graph === 'object'))) {
      problems.push('@graph is not an array or object');
    }
    // A pure @graph wrapper (no @type of its own) is not itself checked as a node — same as
    // redblue's outer {"@context":..., "@graph":[...]} document. A container with BOTH @graph and
    // its own @type (or any node with no @graph at all) is checked as a node.
    if (!hasGraph || hasOwnType) checkNode(value, effectiveOk, problems);
    if (hasGraph && Array.isArray(graph)) {
      pushAll(graph, effectiveOk);
    } else if (hasGraph && graph && typeof graph === 'object') {
      stack.push({ value: graph, contextOk: effectiveOk });
    }
  }
}

// The fs-facing entry point: never throws, under any input — malformed JSON, non-objects, and the
// depth/width adversarial cases above all become reported problems, never a thrown exception.
function auditGraph(html) {
  try {
    const blocks = findLdBlocks(html);
    const problems = [];
    for (const block of blocks) {
      if (!block.closed) { problems.push('Structured data block is never closed'); continue; }
      let doc;
      try { doc = JSON.parse(block.text); }
      catch { problems.push('Structured data block is not valid JSON'); continue; }
      // One block that fails must not hide what the others reported, or how many there are.
      try { walk(doc, problems); }
      catch { problems.push('Structured data check failed unexpectedly'); }
    }
    return { problems, blockCount: blocks.length };
  } catch {
    return { problems: ['Structured data check failed unexpectedly'], blockCount: 0 };
  }
}

module.exports = { findLdBlocks, typeNames, isSchemaOrgContext, REQUIRED_PROPS, auditGraph };
