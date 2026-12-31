// tools/test-sources-editor.js
// The dashboard content editor's sources-block wiring (docs/web-studio-redblue-gap.md item 4d):
// wsRenderContentForm always shows a sources block's heading/row fields (even empty/missing/null),
// the hint text, "Add sources block"/"Add source"/per-row "Remove"/block "Remove" buttons, and the
// four new functions backing them — all of which must first call wsCollectContent() (so unsaved
// edits elsewhere on the page survive), mutate only the targeted page/section/row, and redraw
// without ever saving or hitting the network. Same slice-the-real-source + new Function technique as
// tools/test-content-editor.js (which covers the sibling `answer` block and the shared block-level
// add/remove helpers these functions now reuse).
'use strict';
const { assert, done, readRepoFile } = require('./test-util');
require('./test-util').requireFinish();

const js = readRepoFile('dashboard/js/web-studio.js');
const start = js.indexOf('function wsCField(');
const end = js.indexOf('\nasync function wsSaveContent', start);
if (start < 0 || end < 0) throw new Error('could not locate the wsCField..wsSaveContent block to slice');
const slice = js.slice(start, end);

const escapeHtml = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// unsaved: [{path, value}] — the data-path elements wsCollectContent() would currently find in the
// DOM, standing in for text typed but not yet saved.
// dyn: what is typed in the "Dynamic pages" inputs. A redraw replaces them with empty ones, as
// setting innerHTML does in the browser.
function harness(plan, unsaved, dyn) {
  let dynEls = {};
  const setDyn = (values) => { dynEls = Object.fromEntries(['wsDynSource', 'wsDynPrefix', 'wsDynCsv'].map((id) => [id, { value: values[id] || '' }])); };
  const pane = { html: '', get innerHTML() { return this.html; }, set innerHTML(v) { this.html = v; setDyn({}); } };
  setDyn(dyn || {});
  const focused = [];
  const elements = (unsaved || []).map(({ path, value }) => ({
    getAttribute: (name) => (name === 'data-path' ? path : null),
    value,
  }));
  const fakeDocument = {
    getElementById: (id) => (id === 'wsContentPane' ? pane : dynEls[id] || null),
    querySelector: (sel) => {
      const attr = (sel.match(/^#wsContentPane \[(data-path="[^"]+")\]$/) || [])[1];
      return attr && pane.innerHTML.includes(attr) ? { focus: () => focused.push(attr) } : null;
    },
    querySelectorAll: () => elements,
  };
  const wsState = { plan };
  const api = new Function('document', 'escapeHtml', 'wsState',
    slice + '\nreturn { wsRenderContentForm, wsCollectContent, wsAddSourcesBlock, wsRemoveSourcesSection, wsAddSourceItem, wsRemoveSourceItem };'
  )(fakeDocument, escapeHtml, wsState);
  return { pane, wsState, api, focused, dyn: () => Object.fromEntries(Object.entries(dynEls).map(([id, el]) => [id, el.value])) };
}

// --- 1: the form always shows heading + row title/url + hint + per-row Remove + Add source + block
// Remove for a sources block, even when every value is blank ---------------------------------------
const emptyPlan = { pages: [{ path: '/', title: 'Home', sections: [{ type: 'sources', heading: '', items: [{ title: '', url: '' }] }] }] };
const h1 = harness(emptyPlan);
h1.api.wsRenderContentForm(emptyPlan);
assert(h1.pane.innerHTML.includes('data-path="pages.0.sections.0.heading"'), 'the heading field is present even when blank');
assert(h1.pane.innerHTML.includes('data-path="pages.0.sections.0.items.0.title"'), 'the row title field is present even when blank');
assert(h1.pane.innerHTML.includes('data-path="pages.0.sections.0.items.0.url"'), 'the row url field is present even when blank');
assert(h1.pane.innerHTML.includes('List only sources this page really used. Start each address with https://'), 'the hint is shown');
assert(h1.pane.innerHTML.includes('wsRemoveSourceItem(0, 0, 0)'), 'a per-row Remove button targets this row');
assert(h1.pane.innerHTML.includes('wsAddSourceItem(0, 0)'), 'an Add source button is offered for this block');
assert(h1.pane.innerHTML.includes('>Remove source 1<') && h1.pane.innerHTML.includes('>Remove sources block<'), 'the two Remove buttons say what they remove');
assert(h1.pane.innerHTML.includes('wsRemoveSourcesSection(0, 0)'), 'a block Remove button targets this block');
assert(h1.pane.innerHTML.includes('wsAddSourcesBlock(0)'), 'an Add sources block button is offered for the page');

// --- 2: missing items key, and a null entry inside items — the form opens without throwing --------
for (const s of [{ type: 'sources', heading: 'H' }, { type: 'sources', heading: 'H', items: null }, { type: 'sources', heading: 'H', items: [null, { title: 'Real' }] }]) {
  const h = harness({ pages: [{ path: '/', sections: [s] }] });
  h.api.wsRenderContentForm(h.wsState.plan);
  assert(h.pane.innerHTML.includes('wsAddSourceItem(0, 0)'), `the form opens for ${JSON.stringify(s)} (no items key, null items, or a null row)`);
}
const hNullRow = harness({ pages: [{ path: '/', sections: [{ type: 'sources', items: [null, { title: 'Real' }] }] }] });
hNullRow.api.wsRenderContentForm(hNullRow.wsState.plan);
assert(hNullRow.pane.innerHTML.includes('data-path="pages.0.sections.0.items.0.title" value=""'), 'a null row renders an empty title field rather than throwing');
assert(hNullRow.pane.innerHTML.includes('data-path="pages.0.sections.0.items.1.title" value="Real"'), 'the row after a null row still renders correctly');

// --- 3: wsAddSourcesBlock lands at the END of the page (not after hero, unlike the answer block),
// collects unsaved edits first, preserves "Dynamic pages" fields, focuses the new heading field, and
// touches only the targeted page --------------------------------------------------------------------
const typedDyn = { wsDynSource: '1', wsDynPrefix: 'areas', wsDynCsv: 'slug,city\nmesa,Mesa' };
const twoPages = { pages: [
  { path: '/', sections: [{ type: 'hero', heading: 'Hi' }, { type: 'features', heading: 'F', items: [{ title: 'Old', body: 'x' }] }] },
  { path: '/about', sections: [{ type: 'hero', heading: 'About hero' }] },
] };
const beforePage1 = JSON.stringify(twoPages.pages[1]);
const h2 = harness(twoPages, [{ path: 'pages.0.sections.1.items.0.title', value: 'Unsaved new title' }], typedDyn);
h2.api.wsAddSourcesBlock(0);
const p2 = h2.wsState.plan.pages[0];
assert(p2.sections.length === 3 && p2.sections[2].type === 'sources' && p2.sections[2].items[0].title === '' && p2.sections[2].items[0].url === '',
  'the new sources block lands at the end of the page with one empty row');
assert(p2.sections[1].items[0].title === 'Unsaved new title', 'the not-yet-saved features edit survived the add (wsCollectContent ran before the mutation)');
assert(JSON.stringify(h2.wsState.plan.pages[1]) === beforePage1, 'adding a block on page 0 leaves page 1 byte-identical');
assert(JSON.stringify(h2.dyn()) === JSON.stringify(typedDyn), 'Add keeps the unsaved "Dynamic pages" fields');
assert(h2.focused.join() === 'data-path="pages.0.sections.2.heading"', "Add moves focus to the new block's heading field");

// --- 4: wsRemoveSourcesSection removes exactly that section, preserves others + their unsaved edits
// + "Dynamic pages" fields, and is a no-op on a stale/non-sources index -------------------------------
const threeSections = { pages: [{ path: '/', sections: [
  { type: 'hero', heading: 'Hi' },
  { type: 'sources', heading: 'Sources', items: [{ title: 'A', url: 'https://example.com' }] },
  { type: 'features', heading: 'F', items: [{ title: 'Old', body: 'x' }] },
] }] };
const h3 = harness(threeSections, [{ path: 'pages.0.sections.2.items.0.title', value: 'Edited title' }], typedDyn);
h3.api.wsRemoveSourcesSection(0, 1);
const p3 = h3.wsState.plan.pages[0];
assert(p3.sections.length === 2 && p3.sections[0].type === 'hero' && p3.sections[1].type === 'features', 'exactly the sources section is removed, the others are preserved in order');
assert(p3.sections[1].items[0].title === 'Edited title', 'an unsaved edit on a surviving section is preserved');
assert(JSON.stringify(h3.dyn()) === JSON.stringify(typedDyn), 'Remove keeps the unsaved "Dynamic pages" fields');

const h4 = harness({ pages: [{ path: '/', sections: [{ type: 'hero', heading: 'Hi' }] }] });
h4.api.wsRemoveSourcesSection(0, 0);
assert(h4.wsState.plan.pages[0].sections.length === 1 && h4.wsState.plan.pages[0].sections[0].type === 'hero', 'removing an index that is not actually a sources section is a no-op');
const h4b = harness({ pages: [{ path: '/', sections: [] }] });
h4b.api.wsRemoveSourcesSection(0, 5);
assert(h4b.wsState.plan.pages[0].sections.length === 0, 'removing a stale (out-of-range) index is a no-op');

// --- 5: wsAddSourceItem appends an empty row and preserves unsaved typing; wsRemoveSourceItem
// deletes exactly the targeted row and preserves the others; both are a no-op on a stale page/
// section index or (remove) a stale row index, and no-op when the section is not actually 'sources' -
const srcPage = { pages: [{ path: '/', sections: [{ type: 'sources', items: [{ title: 'First', url: 'https://a.example' }, { title: 'Second', url: 'https://b.example' }] }] }] };
const h5 = harness(srcPage, [{ path: 'pages.0.sections.0.items.0.title', value: 'First (unsaved)' }]);
h5.api.wsAddSourceItem(0, 0);
const items5 = h5.wsState.plan.pages[0].sections[0].items;
assert(items5.length === 3 && items5[2].title === '' && items5[2].url === '', 'Add source appends an empty row');
assert(h5.focused.join() === 'data-path="pages.0.sections.0.items.2.title"', 'and moves to it');
for (const items of [undefined, null, 'x', {}]) {
  const h = harness({ pages: [{ path: '/', sections: [{ type: 'sources', items }] }] });
  h.api.wsRenderContentForm(h.wsState.plan);
  h.api.wsAddSourceItem(0, 0);
  assert(h.wsState.plan.pages[0].sections[0].items.length === 1, `Add source works when items is ${JSON.stringify(items)}`);
}
assert(items5[0].title === 'First (unsaved)', 'Add source preserves unsaved typing elsewhere in the block');

const h6 = harness(srcPage, [{ path: 'pages.0.sections.0.items.1.title', value: 'Second (unsaved)' }]);
h6.api.wsRemoveSourceItem(0, 0, 0);
const items6 = h6.wsState.plan.pages[0].sections[0].items;
assert(items6.length === 1 && items6[0].title === 'Second (unsaved)', 'Remove deletes exactly the targeted row and preserves the other, including its unsaved edit');

const h7 = harness(srcPage);
h7.api.wsAddSourceItem(9, 0); // stale page index
h7.api.wsAddSourceItem(0, 9); // stale section index
h7.api.wsRemoveSourceItem(0, 0, 9); // stale row index
h7.api.wsAddSourceItem(0, 0); // for comparison: this one should have applied
assert(h7.wsState.plan.pages[0].sections[0].items.length === 3, 'stale page/section/row indices are all no-ops; only the valid call applied');

const notSources = { pages: [{ path: '/', sections: [{ type: 'hero', heading: 'Hi', items: [{ title: 'x' }] }] }] };
const h8 = harness(notSources);
h8.api.wsAddSourceItem(0, 0);
h8.api.wsRemoveSourceItem(0, 0, 0);
assert(JSON.stringify(h8.wsState.plan.pages[0].sections[0]) === JSON.stringify(notSources.pages[0].sections[0]), 'add/remove on a section that is not actually type "sources" is a no-op');

// --- 6: none of the four functions ever reaches for a save/network call -----------------------------
// wsSaveContent/fetchJSON are deliberately absent from the sliced scope — if any of them called one,
// this would throw ReferenceError instead of completing.
const h9 = harness({ pages: [{ path: '/', sections: [{ type: 'sources', items: [{ title: 'A' }] }] }] });
let threw = false;
try {
  h9.api.wsAddSourcesBlock(0);
  h9.api.wsAddSourceItem(0, 0);
  h9.api.wsRemoveSourceItem(0, 0, 0);
  h9.api.wsRemoveSourcesSection(0, 0);
} catch { threw = true; }
assert(!threw, 'wsAddSourcesBlock/wsAddSourceItem/wsRemoveSourceItem/wsRemoveSourcesSection complete without reaching for a save or network call');

// --- 7: wiring — the buttons are really in the shipped file -----------------------------------------
assert(js.includes('onclick="wsAddSourcesBlock('), 'the Add sources block button is wired in the real file');
assert(js.includes('onclick="wsRemoveSourcesSection('), 'the block Remove button is wired in the real file');
assert(js.includes('onclick="wsAddSourceItem('), 'the Add source button is wired in the real file');
assert(js.includes('onclick="wsRemoveSourceItem('), 'the per-row Remove button is wired in the real file');

// --- 8: cache-bust pin --------------------------------------------------------------------------------
const appHtml = readRepoFile('dashboard/app.html');
assert(/web-studio\.js\?v=14/.test(appHtml), 'dashboard/app.html bumps the web-studio.js cache-bust');

done();
