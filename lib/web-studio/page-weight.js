// lib/web-studio/page-weight.js
// ============================================================
//  Build-time page-weight budget check (docs/web-studio-redblue-gap.md item 6, credited to
//  redblue's CWVBudget dataclass: packages/templates/redblue/templates/registry.py:11-17, and the
//  page-weight check in packages/growth/redblue/growth/audit.py). A single flat ceiling to start —
//  no per-page-type budget table yet, matching that doc entry's own scope note.
//
//  Reports, never fails: this is a report-only signal alongside the AEO audit, never merged into
//  lib/aeo/readability.js's score (docs/web-studio-redblue-gap.md:58-60). Only CSS/JS linked from
//  the page count toward the total; images and fonts are not counted.
// ============================================================
'use strict';

const fs = require('fs');
const path = require('path');

const PAGE_WEIGHT_BUDGET_BYTES = 150 * 1024; // 153600 bytes, combined HTML + linked CSS/JS

// Raw href/src strings from <link rel="stylesheet" ...> and <script src="..."> tags, in document
// order. Attribute order independent (rel can come before or after href, and vice versa).
function extractAssetHrefs(html) {
  const out = [];
  const str = String(html || '');
  for (const m of str.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/rel\s*=\s*["'][^"']*stylesheet[^"']*["']/i.test(tag)) continue;
    const href = tag.match(/href\s*=\s*["']([^"']*)["']/i);
    if (href) out.push(href[1]);
  }
  for (const m of str.matchAll(/<script\b[^>]*>/gi)) {
    const src = m[0].match(/src\s*=\s*["']([^"']*)["']/i);
    if (src) out.push(src[1]);
  }
  return out;
}

// Resolve an href against the PAGE'S OWN FOLDER (site-root for a leading "/"), not the site root —
// so "../css/x.css" from "about/index.html" means "css/x.css". Returns null for anything external
// (http(s)/protocol-relative/data/mailto/tel) that this check does not measure. The result is a
// plain posix path string used ONLY as a lookup key into the asset-size map built by
// collectAssetSizes — never passed to fs — so a link that normalizes outside the walked root (e.g.
// "../../outside.css") simply fails to match anything and contributes 0 bytes.
function resolveAssetPath(pagePath, href) {
  const raw = String(href || '').split(/[?#]/)[0].trim();
  if (!raw) return null;
  if (/^([a-z][a-z0-9+.-]*:)?\/\//i.test(raw) || /^(data|mailto|tel):/i.test(raw)) return null;
  const resolved = raw.startsWith('/')
    ? raw.slice(1)
    : path.posix.join(path.posix.dirname(String(pagePath || '').replace(/\\/g, '/')), raw);
  return path.posix.normalize(resolved);
}

// Pure: score one already-read page against an asset-size map. assetSizes is a Map (not a plain
// object) so a hostile href like "__proto__" can never touch the prototype chain.
function scorePageWeight(pagePath, html, assetSizes, budgetBytes = PAGE_WEIGHT_BUDGET_BYTES) {
  const htmlBytes = Buffer.byteLength(String(html || ''), 'utf8');
  const sizes = assetSizes instanceof Map ? assetSizes : new Map();
  const seen = new Set();
  let assetBytes = 0;
  for (const href of extractAssetHrefs(html)) {
    const key = resolveAssetPath(pagePath, href);
    if (key === null || seen.has(key)) continue;
    seen.add(key);
    const size = sizes.get(key);
    if (typeof size === 'number') assetBytes += size;
  }
  const totalBytes = htmlBytes + assetBytes;
  return { path: pagePath, htmlBytes, assetBytes, totalBytes, budgetBytes, overBudget: totalBytes > budgetBytes };
}

// The one directory walk: every regular file under root -> its byte size, keyed by its root-relative
// posix path. Skips symlinks and dotfile/node_modules entries, mirroring wsCollectHtml's convention
// (server.js). Never throws — a failed walk (missing root, unreadable entry) degrades to an empty/
// partial map rather than breaking the caller, since this is a report-only check.
function collectAssetSizes(root) {
  const out = new Map();
  if (!root || !fs.existsSync(root)) return out;
  (function walk(dir) {
    let names;
    try { names = fs.readdirSync(dir); } catch { return; }
    for (const name of names) {
      if (name.startsWith('.') || name === 'node_modules') continue;
      const full = path.join(dir, name);
      let st;
      try { st = fs.lstatSync(full); } catch { continue; }
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) { walk(full); continue; }
      if (!st.isFile()) continue;
      out.set(path.relative(root, full).replace(/\\/g, '/'), st.size);
    }
  })(root);
  return out;
}

// The fs-facing entry point: walk root for asset sizes, then score every already-read HTML file.
// Wrapped so a failure here can never break the /aeo response that calls it alongside the AEO audit.
function auditPageWeight(root, files, budgetBytes = PAGE_WEIGHT_BUDGET_BYTES) {
  try {
    const assetSizes = collectAssetSizes(root);
    const pages = (Array.isArray(files) ? files : [])
      .filter((f) => f && typeof f.html === 'string' && /\.html?$/i.test(f.path || ''))
      .map((f) => scorePageWeight(f.path, f.html, assetSizes, budgetBytes));
    return { budgetBytes, pages };
  } catch {
    return { budgetBytes, pages: [], error: 'page-weight check failed' };
  }
}

module.exports = {
  PAGE_WEIGHT_BUDGET_BYTES,
  extractAssetHrefs,
  resolveAssetPath,
  scorePageWeight,
  collectAssetSizes,
  auditPageWeight,
};
