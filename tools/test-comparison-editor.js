// tools/test-comparison-editor.js
// The dashboard content editor's comparison-block wiring (docs/web-studio-redblue-gap.md item 4c):
// wsRenderContentForm always shows a comparison block's column/row/verdict/disclosure fields (even
// empty/missing/null), a disclosure hint when disclosure is blank, and the "Add comparison block"/
// block "Remove" buttons — built on the SAME block-level wsAddSectionBlock/wsRemoveSection helpers
// item 4d introduced (no new block-level plumbing). Same slice-the-real-source + new Function
// technique as tools/test-sources-editor.js, which this file is a direct template of.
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
    slice + '\nreturn { wsRenderContentForm, wsCollectContent, wsAddComparisonBlock, wsRemoveComparisonSection };'
  )(fakeDocument, escapeHtml, wsState);
  return { pane, wsState, api, focused, dyn: () => Object.fromEntries(Object.entries(dynEls).map(([id, el]) => [id, el.value])) };
}

// --- 1: the form always shows heading + column/row/verdict/disclosure fields + hint + block Remove
// + Add comparison block, even when every value is blank ---------------------------------------------
const emptyPlan = { pages: [{ path: '/', title: 'Home', sections: [{ type: 'comparison', heading: '', columns: ['', ''], rows: [{ feature: '', values: ['', ''] }], verdict: '', disclosure: '' }] }] };
const h1 = harness(emptyPlan);
h1.api.wsRenderContentForm(emptyPlan);
assert(h1.pane.innerHTML.includes('data-path="pages.0.sections.0.heading"'), 'the heading field is present even when blank');
assert(h1.pane.innerHTML.includes('data-path="pages.0.sections.0.columns.0"') && h1.pane.innerHTML.includes('data-path="pages.0.sections.0.columns.1"'), 'both column fields are present even when blank');
assert(h1.pane.innerHTML.includes('data-path="pages.0.sections.0.rows.0.feature"'), 'the row feature field is present even when blank');
assert(h1.pane.innerHTML.includes('data-path="pages.0.sections.0.rows.0.values.0"') && h1.pane.innerHTML.includes('data-path="pages.0.sections.0.rows.0.values.1"'), 'both row value fields are present even when blank');
assert(h1.pane.innerHTML.includes('data-path="pages.0.sections.0.verdict"'), 'the verdict field is present even when blank');
assert(h1.pane.innerHTML.includes('data-path="pages.0.sections.0.disclosure"'), 'the disclosure field is present even when blank');
assert(h1.pane.innerHTML.includes('Required &mdash; without this the block will not appear on the page.') || h1.pane.innerHTML.includes('Required — without this the block will not appear on the page.'), 'the disclosure hint is shown when disclosure is blank');
assert(h1.pane.innerHTML.includes('wsRemoveComparisonSection(0, 0)'), 'a block Remove button targets this block');
assert(h1.pane.innerHTML.includes('wsAddComparisonBlock(0)'), 'an Add comparison block button is offered for the page');

// The hint disappears once disclosure has real text
const withDisclosure = { pages: [{ path: '/', sections: [{ type: 'comparison', columns: ['A'], rows: [{ feature: 'X', values: ['1'] }], disclosure: 'We may earn a commission.' }] }] };
const h1b = harness(withDisclosure);
h1b.api.wsRenderContentForm(withDisclosure);
assert(!h1b.pane.innerHTML.includes('Required'), 'the disclosure hint is absent once disclosure has real text');

// --- 2: missing/null columns/rows keys, or a null entry inside rows — the form opens without throwing
for (const s of [
  { type: 'comparison', heading: 'H' },
  { type: 'comparison', heading: 'H', columns: null, rows: null },
  { type: 'comparison', heading: 'H', columns: 'not-an-array', rows: 'not-an-array' },
  { type: 'comparison', heading: 'H', rows: [null, { feature: 'Real', values: ['1'] }] },
]) {
  const h = harness({ pages: [{ path: '/', sections: [s] }] });
  h.api.wsRenderContentForm(h.wsState.plan);
  assert(h.pane.innerHTML.includes('wsAddComparisonBlock(0)'), `the form opens for ${JSON.stringify(s)} (no columns/rows keys, null, non-array, or a null row)`);
}
const hNullRow = harness({ pages: [{ path: '/', sections: [{ type: 'comparison', rows: [null, { feature: 'Real', values: ['1'] }] }] }] });
hNullRow.api.wsRenderContentForm(hNullRow.wsState.plan);
assert(hNullRow.pane.innerHTML.includes('data-path="pages.0.sections.0.rows.0.feature" value=""'), 'a null row renders an empty feature field rather than throwing');
assert(hNullRow.pane.innerHTML.includes('data-path="pages.0.sections.0.rows.1.feature" value="Real"'), 'the row after a null row still renders correctly');

// --- 3: wsAddComparisonBlock lands at the END of the page (not after hero, like sources), collects
// unsaved edits first, preserves "Dynamic pages" fields, focuses the new heading field, and touches
// only the targeted page -------------------------------------------------------------------------------
const typedDyn = { wsDynSource: '1', wsDynPrefix: 'areas', wsDynCsv: 'slug,city\nmesa,Mesa' };
const twoPages = { pages: [
  { path: '/', sections: [{ type: 'hero', heading: 'Hi' }, { type: 'features', heading: 'F', items: [{ title: 'Old', body: 'x' }] }] },
  { path: '/about', sections: [{ type: 'hero', heading: 'About hero' }] },
] };
const beforePage1 = JSON.stringify(twoPages.pages[1]);
const h2 = harness(twoPages, [{ path: 'pages.0.sections.1.items.0.title', value: 'Unsaved new title' }], typedDyn);
h2.api.wsAddComparisonBlock(0);
const p2 = h2.wsState.plan.pages[0];
assert(p2.sections.length === 3 && p2.sections[2].type === 'comparison', 'the new comparison block lands at the end of the page');
assert(JSON.stringify(p2.sections[2].columns) === JSON.stringify(['', '']) && p2.sections[2].rows.length === 1 && JSON.stringify(p2.sections[2].rows[0].values) === JSON.stringify(['', '']) && p2.sections[2].disclosure === '',
  'the seeded block has 2 blank columns, 1 blank row with 2 blank values, and a blank disclosure');
assert(p2.sections[1].items[0].title === 'Unsaved new title', 'the not-yet-saved features edit survived the add (wsCollectContent ran before the mutation)');
assert(JSON.stringify(h2.wsState.plan.pages[1]) === beforePage1, 'adding a block on page 0 leaves page 1 byte-identical');
assert(JSON.stringify(h2.dyn()) === JSON.stringify(typedDyn), 'Add keeps the unsaved "Dynamic pages" fields');
assert(h2.focused.join() === 'data-path="pages.0.sections.2.heading"', "Add moves focus to the new block's heading field");

// --- 4: wsRemoveComparisonSection removes exactly that section, preserves others + their unsaved
// edits + "Dynamic pages" fields, and is a no-op on a stale/non-comparison index -------------------------
const threeSections = { pages: [{ path: '/', sections: [
  { type: 'hero', heading: 'Hi' },
  { type: 'comparison', heading: 'Compare', columns: ['A', 'B'], rows: [{ feature: 'X', values: ['1', '2'] }], disclosure: 'D.' },
  { type: 'features', heading: 'F', items: [{ title: 'Old', body: 'x' }] },
] }] };
const h3 = harness(threeSections, [{ path: 'pages.0.sections.2.items.0.title', value: 'Edited title' }], typedDyn);
h3.api.wsRemoveComparisonSection(0, 1);
const p3 = h3.wsState.plan.pages[0];
assert(p3.sections.length === 2 && p3.sections[0].type === 'hero' && p3.sections[1].type === 'features', 'exactly the comparison section is removed, the others are preserved in order');
assert(p3.sections[1].items[0].title === 'Edited title', 'an unsaved edit on a surviving section is preserved');
assert(JSON.stringify(h3.dyn()) === JSON.stringify(typedDyn), 'Remove keeps the unsaved "Dynamic pages" fields');

const h4 = harness({ pages: [{ path: '/', sections: [{ type: 'hero', heading: 'Hi' }] }] });
h4.api.wsRemoveComparisonSection(0, 0);
assert(h4.wsState.plan.pages[0].sections.length === 1 && h4.wsState.plan.pages[0].sections[0].type === 'hero', 'removing an index that is not actually a comparison section is a no-op');
const h4b = harness({ pages: [{ path: '/', sections: [] }] });
h4b.api.wsRemoveComparisonSection(0, 5);
assert(h4b.wsState.plan.pages[0].sections.length === 0, 'removing a stale (out-of-range) index is a no-op');

// --- 5: neither function ever reaches for a save/network call -----------------------------------------
// wsSaveContent/fetchJSON are deliberately absent from the sliced scope — if either called one, this
// would throw ReferenceError instead of completing.
const h5 = harness({ pages: [{ path: '/', sections: [{ type: 'comparison', columns: ['A'], rows: [{ feature: 'X', values: ['1'] }], disclosure: 'D.' }] }] });
let threw = false;
try {
  h5.api.wsAddComparisonBlock(0);
  h5.api.wsRemoveComparisonSection(0, 0);
} catch { threw = true; }
assert(!threw, 'wsAddComparisonBlock/wsRemoveComparisonSection complete without reaching for a save or network call');

// --- 6: wiring — the buttons are really in the shipped file ---------------------------------------------
assert(js.includes('onclick="wsAddComparisonBlock('), 'the Add comparison block button is wired in the real file');
assert(js.includes('onclick="wsRemoveComparisonSection('), 'the block Remove button is wired in the real file');

// --- 7: cache-bust pin -------------------------------------------------------------------------------
const appHtml = readRepoFile('dashboard/app.html');
assert(/web-studio\.js\?v=14/.test(appHtml), 'dashboard/app.html bumps the web-studio.js cache-bust');

done();
