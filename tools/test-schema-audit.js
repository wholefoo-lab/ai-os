// tools/test-schema-audit.js
// Structured-data problems surfaced in the AEO audit panel (docs/web-studio-redblue-gap.md item
// 1c-ii) — the dashboard-side half of auditGraph() (item 1c-i, tools/test-validate-graph.js). Runs
// the REAL wsRenderSchemaAudit extracted from dashboard/js/web-studio.js, the same pattern
// tools/test-link-audit.js uses for wsRenderLinkAudit, plus a wiring check against server.js.
'use strict';
const { assert, done, readRepoFile, serverSource } = require('./test-util');

console.log('schema-audit');

const js = readRepoFile('dashboard/js/web-studio.js');
const panelStart = js.indexOf('function wsUnreadPages('); // the sentence it shares with the questions panel
const panelSource = js.slice(panelStart, js.indexOf('\n}\n', js.indexOf('function wsRenderSchemaAudit(')) + 2);
const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const renderSchema = new Function('escapeHtml', panelSource + '; return wsRenderSchemaAudit;')(escapeHtml);
const markup = (pages, linkAudit) => { const host = {}; renderSchema(host, pages, linkAudit); return host.innerHTML; };
const CANNOT_CHECK = 'could not be fully checked';

const cleanLink = { orphans: [], brokenLinks: [] };
const page = (path, schemaProblems, schemaBlockCount) => ({ path, schemaProblems, schemaBlockCount });

// 1. clean: blocks present, no problems, fully read -> "No problems found"
const cleanPages = [page('index.html', [], 2), page('about/index.html', [], 0)];
const cleanMarkup = markup(cleanPages, cleanLink);
assert(/No problems found/.test(cleanMarkup), 'clean: shows "No problems found"');
assert(!cleanMarkup.includes(CANNOT_CHECK) && !/No structured data found/.test(cleanMarkup),
  'clean: does not also read as not-fully-checked or blockless');

// 2. problems: every problem shown beside its page
const problemPages = [page('index.html', ['Node without @type'], 1), page('about/index.html', [], 1)];
const problemsMarkup = markup(problemPages, cleanLink);
assert(problemsMarkup.includes('index.html') && problemsMarkup.includes('Node without @type'),
  'problems: the page and its problem both render');
assert(!/No problems found/.test(problemsMarkup), 'problems: does not also read as clean');

// 3. over the cap: 60 problems on one page -> 50 shown, then "...and 10 more"
const manyProblems = Array.from({ length: 60 }, (_, i) => `Problem number ${i}`);
const capMarkup = markup([page('index.html', manyProblems, 1)], cleanLink);
assert(capMarkup.includes('Problem number 49') && !capMarkup.includes('Problem number 50'),
  'cap: exactly the first 50 rows are shown');
assert(/\.\.\.and 10 more/.test(capMarkup), 'cap: the remainder is summarised');

// 4. a page without the list: schemaProblems missing/not an array on one page, others clean
const missingListMarkup = markup([page('index.html', [], 1), { path: 'about/index.html', schemaBlockCount: 1 }], cleanLink);
assert(missingListMarkup.includes(CANNOT_CHECK), 'a page missing its problem list reads as not fully checked');
assert(!/No problems found/.test(missingListMarkup), 'never reads as clean when a page could not be checked');

// 5. not all pages read: linkAudit.tooLarge, zero problems
const tooLargeMarkup = markup(cleanPages, { ...cleanLink, tooLarge: true });
assert(tooLargeMarkup.includes(CANNOT_CHECK), 'tooLarge with zero problems reads as not fully checked');

// 6. link audit missing or failed -- never reads as clean
for (const la of [undefined, null, { error: 'boom' }]) {
  const m = markup(cleanPages, la);
  assert(m.includes(CANNOT_CHECK), `a missing/failed linkAudit (${JSON.stringify(la)}) reads as not fully checked`);
  assert(!/No problems found/.test(m), `a missing/failed linkAudit (${JSON.stringify(la)}) never reads as clean`);
}

// 7. no blocks at all: every page checked, zero problems, zero blocks everywhere
const blocklessMarkup = markup([page('index.html', [], 0), page('about/index.html', [], 0)], cleanLink);
assert(/No structured data found/.test(blocklessMarkup), 'zero blocks anywhere: "No structured data found"');
assert(!/No problems found/.test(blocklessMarkup), 'blockless is distinct from clean-with-data');

// 8. HTML in a type name: escaped, never rendered raw (checkNode-shaped attacker-controlled @type)
const xssMarkup = markup([page('index.html',
  ['<script>alert(1)</script> is missing required property "<img onerror=1>"'], 1)], cleanLink);
assert(!xssMarkup.includes('<script>alert(1)</script>') && !xssMarkup.includes('<img onerror=1>'),
  'problem text is escaped, not rendered raw');
assert(xssMarkup.includes('&lt;script&gt;'), 'the escaped text is still present, just safe');

// 9. problems present AND not fully read together: the problem still shows (problems shown first)
const bothMarkup = markup([page('index.html', ['Structured data block is never closed'], 0)],
  { ...cleanLink, tooLarge: true });
assert(bothMarkup.includes('Structured data block is never closed'),
  'a reported problem is shown even when the site was not fully read');
assert(bothMarkup.includes(CANNOT_CHECK), 'and a partial list says it is partial');
const oneListMissing = markup([page('index.html', ['Node without @type'], 1), { path: 'about/index.html' }], cleanLink);
assert(oneListMissing.includes('Node without @type') && oneListMissing.includes(CANNOT_CHECK), 'problems plus a page with no list: both are shown');
assert(markup([page('index.html', ['Node without @type'], 1)], { error: 'boom' }).includes(CANNOT_CHECK), 'problems plus a failed link audit: both are shown');
assert(!problemsMarkup.includes(CANNOT_CHECK), 'a complete list does not claim to be partial');
assert(tooLargeMarkup.includes('No problems in what was checked') && markup([page('index.html', [], 0), null], cleanLink).includes('No structured data in what was checked'),
  'a partial check says what it found only in what was checked');
assert(!tooLargeMarkup.includes('Re-score') && missingListMarkup.includes('Re-score'), 're-scoring is suggested only where it can help');
for (const none of [undefined, null, {}, []]) {
  assert(markup(none, cleanLink).includes(CANNOT_CHECK), `no page list (${JSON.stringify(none)}) neither crashes nor reads as clean`);
}

// 10. wiring: the route forwards the two new fields, the dashboard wires the panel, version bumped
const src = serverSource();
assert(/schemaProblems: p\.schemaProblems, schemaBlockCount: p\.schemaBlockCount,/.test(src),
  'the /aeo route forwards schemaProblems/schemaBlockCount per page');
assert(js.includes('<div id="wsSchemaAudit"></div>')
  && js.includes("wsRenderSchemaAudit(document.getElementById('wsSchemaAudit'), d.pages, d.linkAudit);"),
  'wsRenderAeo wires wsRenderSchemaAudit into the Structured data section');
const appHtml = readRepoFile('dashboard/app.html');
assert(/web-studio\.js\?v=14/.test(appHtml), 'dashboard/app.html bumps the web-studio.js cache-bust');

done();
