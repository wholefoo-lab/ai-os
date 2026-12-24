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

// Case-insensitive, tolerant match of a <script ...> opening tag's attributes for a JSON-LD type:
// quoted/unquoted, spaces around '=', any case, with or without a ';charset=...' suffix.
const LD_TYPE_ATTR = /(?:^|[\s;])type\s*=\s*(?:["']\s*application\/ld\+json(?:\s*;[^"']*)?["']|application\/ld\+json(?:;\S*)?(?=[\s>]|$))/i;

// Every <script ...>...</script> block whose type matches the tolerant form above, comment-aware,
// single pass, no backtracking across the whole document. Returns [{ text, closed }] — `closed:
// false` holds whatever followed the opening tag to end of input; the caller reports it as a problem
// and scanning stops (same discipline as html-scan.js's jsonLdBlocks: `break`, never a rescan).
function findLdBlocks(html) {
  const s = String(html || '');
  const lc = s.replace(/[A-Z]+/g, (m) => m.toLowerCase()); // ASCII-only, length-preserving
  const out = [];
  let at = 0;
  while (at < lc.length) {
    const cstart = lc.indexOf('<!--', at);
    const sstart = lc.indexOf('<script', at);
    if (cstart >= 0 && (sstart < 0 || cstart < sstart)) {
      const cend = lc.indexOf('-->', cstart + 4);
      if (cend < 0) break; // an unterminated comment hides everything after it, same as link-audit.js
      at = cend + 3;
      continue;
    }
    if (sstart < 0) break;
    const gt = lc.indexOf('>', sstart + 7);
    if (gt < 0) break;
    const attrs = lc.slice(sstart + 7, gt);
    if (LD_TYPE_ATTR.test(attrs)) {
      const close = lc.indexOf('</script>', gt + 1);
      if (close < 0) { out.push({ text: s.slice(gt + 1), closed: false }); break; }
      out.push({ text: s.slice(gt + 1, close), closed: true });
      at = close + 9;
      continue;
    }
    at = gt + 1;
  }
  return out;
}

const SCHEMA_ORG_RE = /^https?:\/\/schema\.org\/?$/i;
const SCHEMA_ORG_TYPE_RE = /^https?:\/\/schema\.org\/(.+)$/i;

// A string | array | object @context value accepted as schema.org: bare string, any array entry, or
// any own value of an object (@vocab etc.).
function isSchemaOrgContext(ctx) {
  if (typeof ctx === 'string') return SCHEMA_ORG_RE.test(ctx.trim());
  if (Array.isArray(ctx)) return ctx.some(isSchemaOrgContext);
  if (ctx && typeof ctx === 'object') return Object.values(ctx).some(isSchemaOrgContext);
  return false;
}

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

function checkNode(node, context, problems) {
  if (!isSchemaOrgContext(context)) problems.push('Missing @context https://schema.org');
  const types = typeNames(node['@type']);
  if (!types.length) { problems.push('Node without @type'); return; }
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
  const stack = [{ value: rootValue, context: undefined }];
  let visited = 0;
  while (stack.length) {
    const { value, context } = stack.pop();
    if (value === null || typeof value !== 'object') continue;
    if (Array.isArray(value)) {
      for (const item of value) stack.push({ value: item, context });
      continue;
    }
    if (++visited > MAX_VISITED) {
      problems.push('Too much structured data to check — stopped early');
      return;
    }
    const effectiveContext = Object.prototype.hasOwnProperty.call(value, '@context') ? value['@context'] : context;
    const graph = value['@graph'];
    const hasGraph = Object.prototype.hasOwnProperty.call(value, '@graph');
    const hasOwnType = Object.prototype.hasOwnProperty.call(value, '@type');
    if (hasGraph && !(Array.isArray(graph) || (graph && typeof graph === 'object'))) {
      problems.push('@graph is not an array or object');
    }
    // A pure @graph wrapper (no @type of its own) is not itself checked as a node — same as
    // redblue's outer {"@context":..., "@graph":[...]} document. A container with BOTH @graph and
    // its own @type (or any node with no @graph at all) is checked as a node.
    if (!hasGraph || hasOwnType) checkNode(value, effectiveContext, problems);
    if (hasGraph && Array.isArray(graph)) {
      for (const item of graph) stack.push({ value: item, context: effectiveContext });
    } else if (hasGraph && graph && typeof graph === 'object') {
      stack.push({ value: graph, context: effectiveContext });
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
      walk(doc, problems);
    }
    return { problems, blockCount: blocks.length };
  } catch {
    return { problems: ['Structured data check failed unexpectedly'], blockCount: 0 };
  }
}

module.exports = { findLdBlocks, typeNames, isSchemaOrgContext, REQUIRED_PROPS, auditGraph };
