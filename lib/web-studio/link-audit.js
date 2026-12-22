// lib/web-studio/link-audit.js
// ============================================================
//  Build-time orphan-page and broken-internal-link audit (docs/web-studio-redblue-gap.md item 3,
//  credited to redblue's audit_site(): packages/growth/redblue/growth/audit.py:159-204). A pure
//  filesystem walk over the already-built dist/ output, not a live HTTP crawl — Web Studio already
//  has every page's HTML on disk after build.js runs.
//
//  Reports, never fixes: same rule aeo-audit.js already states for itself ("None of them invent
//  prose") — a missing nav entry or a dead href is a human/content decision.
//
//  Reachability starts ONLY from the home page ('index.html'). The plan's nav array is never seeded:
//  it is already rendered as links on the page, and seeding it would hide the exact defect this check
//  exists to catch — a page whose nav link is itself missing or broken.
// ============================================================
'use strict';

const path = require('path');
const { tagAttrs, collectAssetSizes } = require('./page-weight');
const { stripElement } = require('../aeo/html-scan');

// html.replace(/<!--[\s\S]*?-->/g, ' '), indexOf-based so an unterminated comment is one pass, not a
// rescan from every '<!--'. lib/web-studio/sanitize-html.js:140's backtracking-regex sibling is NOT
// reused here — it is quadratic against many unterminated comments, exactly what this guards against.
function stripComments(html) {
  let out = '', from = 0;
  for (;;) {
    const at = html.indexOf('<!--', from);
    if (at < 0) return out + html.slice(from);
    const end = html.indexOf('-->', at + 4);
    if (end < 0) return out + html.slice(from);
    out += html.slice(from, at) + ' ';
    from = end + 3;
  }
}

// Raw href strings from every <a> tag, in document order, duplicates included. Strips comments and
// <script>/<style> content first so a link mentioned in a comment or a code sample is never followed.
// Stops at the last '>' before scanning, same as extractAssetHrefs (page-weight.js) — past it, every
// unclosed "<a" would rescan the rest of the page (quadratic).
function extractLinkHrefs(html) {
  let str = stripComments(String(html || ''));
  str = stripElement(str, 'script');
  str = stripElement(str, 'style');
  const scan = str.slice(0, str.lastIndexOf('>') + 1);
  const out = [];
  for (const m of scan.matchAll(/<a\b[^>]*>/gi)) {
    const href = tagAttrs(m[0]).get('href');
    if (href !== undefined) out.push(href);
  }
  return out;
}

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decodeEntities = (s) => s.replace(/&amp;|&lt;|&gt;|&quot;|&#39;/g, (m) => ENTITIES[m]);

// Resolve an href against the PAGE'S OWN FOLDER, the way a browser does: "about/index.html" is
// served at "/about/", so "team/" there means "/about/team" and "../" means "/about" (one level up
// from "blog/post/index.html" means "/blog"). Returns the resolved root-relative path ('' = the site
// root) or null for anything that is not an internal link: a protocol-relative "//host/..." link,
// any scheme other than http(s) (mailto:, tel:, javascript:, data:, ...), an absolute http(s) link to
// a different host (or to any host when no `domain` is configured), and a same-page ""/"?x"/"#frag"
// link (already query/fragment-stripped, so it resolves to nothing). A climb above the root (e.g.
// "../../x" from a shallow page) floors at the root instead of producing a negative path. Never
// touches fs — the result is a plain string used only as a lookup key.
function resolveLinkPath(pagePath, href, domain) {
  let raw = String(href || '').split(/[?#]/)[0];
  raw = decodeEntities(raw).trim();
  if (!raw) return null;
  try { raw = decodeURIComponent(raw); } catch { /* a stray % is part of the path */ }
  if (/^\/\//.test(raw)) return null; // protocol-relative: a different host by definition
  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(raw);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') return null;
    const afterScheme = raw.slice(scheme.length + 1);
    if (!afterScheme.startsWith('//')) return null;
    const rest = afterScheme.slice(2);
    const slashAt = rest.indexOf('/');
    const hostPort = slashAt < 0 ? rest : rest.slice(0, slashAt);
    const pathPart = slashAt < 0 ? '' : rest.slice(slashAt);
    const host = hostPort.split(':')[0].toLowerCase().replace(/^www\./, '');
    const dom = String(domain || '').toLowerCase().replace(/^www\./, '');
    if (!dom || host !== dom) return null; // external, or no own domain configured
    raw = pathPart || '/';
  }
  if (!raw) return null;
  const resolved = raw.startsWith('/')
    ? raw.slice(1)
    : path.posix.join(path.posix.dirname(String(pagePath || '').replace(/\\/g, '/')), raw);
  let norm = path.posix.normalize(resolved);
  for (;;) {
    if (norm === '..') { norm = ''; break; }
    if (norm.startsWith('../')) { norm = norm.slice(3); continue; }
    break;
  }
  if (norm === '.') norm = '';
  return norm.replace(/\/$/, '');
}

// Every file name under root, reusing collectAssetSizes' (page-weight.js) already-tested recursive
// walk purely for its key set rather than writing a second directory walk.
function collectFileNames(root) {
  return new Set(collectAssetSizes(root).keys());
}

// The nginx-equivalent match order (deploy/hosting/site-vhost.sh: try_files $uri $uri/ $uri.html
// =404;): exact file, then <path>/index.html, then <path>.html. So "/about", "/about/", "/about.html"
// and "/about/index.html" all resolve when the matching file exists, whichever form was written. Only
// ever calls Set.has() — never fs, and never opens a file at a path taken from a link.
function matchBuiltFile(names, resolvedPath) {
  if (!resolvedPath) return names.has('index.html') ? 'index.html' : null;
  if (names.has(resolvedPath)) return resolvedPath;
  if (names.has(resolvedPath + '/index.html')) return resolvedPath + '/index.html';
  if (names.has(resolvedPath + '.html')) return resolvedPath + '.html';
  return null;
}

// The fs-facing entry point. Never throws — a failure returns { error } so the rest of the /aeo
// response still loads, same contract auditPageWeight (page-weight.js) already has.
function auditLinks(root, files, domain) {
  try {
    const names = collectFileNames(root);
    const pages = (Array.isArray(files) ? files : [])
      .filter((f) => f && typeof f.html === 'string' && /\.html?$/i.test(f.path || ''))
      .map((f) => ({ path: String(f.path).replace(/\\/g, '/'), html: f.html }));
    const byPath = new Map(pages.map((p) => [p.path, p]));
    if (!byPath.has('index.html')) return { error: 'no home page found' };

    // wsCollectHtml (server.js) caps at 500 pages. If more HTML exists on disk than was collected,
    // orphans would be false positives for every un-collected page, so they are not reported at all.
    let htmlOnDisk = 0;
    for (const name of names) if (/\.html?$/i.test(name)) htmlOnDisk++;
    const tooLarge = htmlOnDisk > pages.length;

    const visited = new Set(['index.html']);
    const broken = new Map(); // target -> Set(fromPaths)
    const queue = ['index.html'];
    while (queue.length) {
      const cur = queue.shift();
      const page = byPath.get(cur);
      if (!page) continue;
      for (const href of extractLinkHrefs(page.html)) {
        const resolved = resolveLinkPath(cur, href, domain);
        if (resolved === null) continue;
        const match = matchBuiltFile(names, resolved);
        if (!match) {
          const target = '/' + resolved;
          if (!broken.has(target)) broken.set(target, new Set());
          broken.get(target).add(cur);
          continue;
        }
        if (byPath.has(match) && !visited.has(match)) {
          visited.add(match);
          queue.push(match);
        }
      }
    }

    const orphans = tooLarge
      ? []
      : pages.map((p) => p.path).filter((p) => p !== '404.html' && !visited.has(p)).sort();

    const brokenLinks = [...broken.entries()]
      .map(([target, froms]) => ({ target, from: [...froms].sort() }))
      .sort((a, b) => a.target.localeCompare(b.target));

    return { homePage: 'index.html', tooLarge, orphans, brokenLinks };
  } catch {
    return { error: 'link audit failed' };
  }
}

module.exports = {
  extractLinkHrefs,
  resolveLinkPath,
  collectFileNames,
  matchBuiltFile,
  auditLinks,
};
