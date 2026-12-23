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

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
// The named entities HTML writers use in links, and every numeric one: Astro writes "&" in an attribute as
// "&#38;", and other generators use hex. One pass, so "&amp;#38;" stays the literal text "&#38;".
const decodeEntities = (s) => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos));/gi, (m, dec, hex, name) => {
  if (name) return NAMED[name.toLowerCase()];
  const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
  return code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : m;
});

// "a/./b/../c/" -> "a/c/". The final slash is kept ("." and ".." end in a folder too): nginx serves "/about/" only
// from about/index.html, never from about.html. Written out because path.posix.normalize takes time quadratic in a long run of
// "../" (one 900 KB link held the server for 31 seconds), and because it leaves "./" as "./", not the root.
function normalizePath(p) {
  const out = [];
  for (const part of p.split('/')) {
    if (part === '.') continue;
    if (part === '..') out.pop(); // above the root stays at the root
    else out.push(part);
  }
  const joined = out.filter(Boolean).join('/'); // only now: to a browser "a//.." is "a/", then nginx merges slashes
  return joined && /(?:^|\/)\.{0,2}$/.test(p) ? joined + '/' : joined;
}

// The address part of an href as it is written: entities read, spaces and "?..."/"#..." gone, %XX still in place.
const linkAddress = (href) => decodeEntities(String(href || '')).trim().split(/[?#]/)[0];
const HTTP_HOST = /^https?:\/\/([^/]*)(.*)$/is;
const bareHost = (h) => String(h || '').split(':')[0].toLowerCase().replace(/^www\./, '');

// Resolve an href against the PAGE'S OWN FOLDER, the way a browser does: "about/index.html" is
// served at "/about/", so "team/" there means "/about/team" and "../" means the home page. Returns the
// resolved root-relative path ('' = the site root) or null for anything that is not an internal link: a
// protocol-relative "//host/..." link, any scheme other than http(s) (mailto:, tel:, javascript:, ...),
// an absolute http(s) link to a different host (or to any host when no `domain` is configured), and a
// same-page ""/"?x"/"#frag" link. Never touches fs: the result is only used as a lookup key.
//
// The order is the browser's. Entities first: they are how the attribute is WRITTEN, so the "#" in
// "it&#39;s.html" is not a fragment. %XX last, and only in the path: "%23" and "%3A" are part of a file
// name, never a fragment or a scheme.
function resolveLinkPath(pagePath, href, domain) {
  let raw = linkAddress(href);
  if (!raw || raw.startsWith('//')) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(raw);
  if (scheme) {
    const own = HTTP_HOST.exec(raw);
    if (!own || !domain || bareHost(own[1]) !== bareHost(domain)) return null;
    raw = own[2] || '/';
  }
  try { raw = decodeURIComponent(raw); } catch { /* a stray % is part of the path */ }
  if (raw.startsWith('/')) return normalizePath(raw);
  return normalizePath(path.posix.dirname(String(pagePath || '').replace(/\\/g, '/')) + '/' + raw);
}

// A "%" that does not start a %XX code. Browsers send it as it is and nginx refuses the whole address (400), so the
// link is broken even when a file of exactly that name exists. The page has to write "%25".
const hasStrayPercent = (href) => /%(?![0-9a-f]{2})/i.test(linkAddress(href));

// Every file name under root, reusing collectAssetSizes' (page-weight.js) already-tested walk purely for
// its key set. That walk skips dot folders, which is right here too: the hosting vhost refuses to serve
// them (site-vhost.sh, location ~ /\.), so a link into one is broken for visitors.
function collectFileNames(root) {
  return new Set(collectAssetSizes(root).keys());
}

// Every folder that holds a file, at any depth: "a/b/c.html" -> "a", "a/b".
function folderNames(names) {
  const out = new Set();
  for (const name of names) {
    for (let at = name.indexOf('/'); at > 0; at = name.indexOf('/', at + 1)) out.add(name.slice(0, at));
  }
  return out;
}

// The nginx-equivalent match order (deploy/hosting/site-vhost.sh: try_files $uri $uri/ $uri.html
// =404;): exact file, then the folder, then <path>.html. A folder stops the search: without an index.html in it
// the visitor gets an error, even if <path>.html exists. With a final slash only the folder is tried, so "/about/"
// is broken when the site has about.html alone. Only ever calls Set.has() — never fs, and never opens a file at a
// path taken from a link.
function matchBuiltFile(names, resolvedPath, folders = folderNames(names)) {
  if (!resolvedPath) return names.has('index.html') ? 'index.html' : null;
  if (resolvedPath.endsWith('/')) return names.has(resolvedPath + 'index.html') ? resolvedPath + 'index.html' : null;
  if (names.has(resolvedPath)) return resolvedPath;
  if (folders.has(resolvedPath)) return names.has(resolvedPath + '/index.html') ? resolvedPath + '/index.html' : null;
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
    const collected = new Set(pages.map((p) => p.path));
    if (!names.has('index.html') && !collected.has('index.html')) return { error: 'no home page found' };

    // wsCollectHtml (server.js) caps at 500 pages. If any HTML on disk was not collected, orphans would be
    // false positives, so they are not reported at all. It reads folders in name order, so on a large site the
    // home page itself can be the one left out: that is a site too large to check fully, not one without a home page.
    const tooLarge = [...names].some((n) => /\.html?$/i.test(n) && !collected.has(n));
    const folders = folderNames(names);

    // Broken links are read from EVERY page: an orphan page and 404.html are still served, so a dead link on
    // one is still a dead link. Only reachability is limited to what the home page leads to.
    const broken = new Map();  // target -> Set(fromPaths)
    const linksTo = new Map(); // page -> Set(pages it links to)
    // Without a domain (every imported site starts that way) nothing says which full addresses are the site's own, so
    // none can be checked. Which hosts they name is returned, so the report can say so instead of reading as clean.
    const unchecked = new Map(); // host -> number of links
    for (const page of pages) {
      const to = new Set();
      linksTo.set(page.path, to);
      for (const href of extractLinkHrefs(page.html)) {
        const resolved = resolveLinkPath(page.path, href, domain);
        if (resolved === null) {
          const host = domain ? '' : bareHost((HTTP_HOST.exec(linkAddress(href)) || [])[1]);
          if (host) unchecked.set(host, (unchecked.get(host) || 0) + 1);
          continue;
        }
        const match = hasStrayPercent(href) ? null : matchBuiltFile(names, resolved, folders);
        if (match) { to.add(match); continue; }
        const target = '/' + resolved;
        if (!broken.has(target)) broken.set(target, new Set());
        broken.get(target).add(page.path);
      }
    }

    const visited = new Set(['index.html']); // a Set can grow while it is being walked
    if (!tooLarge) for (const cur of visited) for (const next of linksTo.get(cur)) if (linksTo.has(next)) visited.add(next);

    const orphans = tooLarge
      ? []
      : pages.map((p) => p.path).filter((p) => p !== '404.html' && !visited.has(p)).sort();

    const brokenLinks = [...broken.entries()]
      .map(([target, froms]) => ({ target, from: [...froms].sort() }))
      .sort((a, b) => a.target.localeCompare(b.target));

    const uncheckedHosts = [...unchecked].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([host]) => host);

    return { homePage: 'index.html', tooLarge, uncheckedHosts, orphans, brokenLinks };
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
