// tools/test-content-editor.js
// The dashboard content editor's answer-block add/remove wiring (docs/web-studio-redblue-gap.md
// item 4a-ii): wsRenderContentForm always shows an answer block's heading/body (even empty), the
// "Add answer block"/"Remove" buttons, and wsAddAnswerBlock/wsRemoveAnswerSection — both of which
// must first call wsCollectContent() (so unsaved edits elsewhere on the page survive), mutate only
// the targeted page, and redraw without ever saving/hitting the network.
//
// Same "slice the real source + new Function" technique as tools/test-page-weight.js /
// tools/test-link-audit.js / tools/test-schema-audit.js, extended with a hand-built `document`
// stub (getElementById/querySelectorAll) since these functions — unlike those panels — read/write
// the DOM directly rather than taking a host element as a parameter. No DOM library is added; every
// other dashboard-panel suite in this repo stubs the DOM the same minimal way.
'use strict';
const { assert, done, readRepoFile } = require('./test-util');
require('./test-util').requireFinish();

const js = readRepoFile('dashboard/js/web-studio.js');
const start = js.indexOf('function wsCField(');
const end = js.indexOf('\nasync function wsSaveContent', start);
if (start < 0 || end < 0) throw new Error('could not locate the wsCField..wsRemoveAnswerSection block to slice');
const slice = js.slice(start, end);

const escapeHtml = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// unsaved: [{path, value}] — the data-path elements wsCollectContent() would currently find in the
// DOM, standing in for text typed but not yet saved.
function harness(plan, unsaved) {
  const pane = { innerHTML: '' };
  const elements = (unsaved || []).map(({ path, value }) => ({
    getAttribute: (name) => (name === 'data-path' ? path : null),
    value,
  }));
  const fakeDocument = {
    getElementById: (id) => (id === 'wsContentPane' ? pane : null),
    querySelectorAll: () => elements,
  };
  const wsState = { plan };
  const api = new Function('document', 'escapeHtml', 'wsState',
    slice + '\nreturn { wsRenderContentForm, wsCollectContent, wsAddAnswerBlock, wsRemoveAnswerSection };'
  )(fakeDocument, escapeHtml, wsState);
  return { pane, wsState, api };
}

// --- 1: the form always shows heading + body + hint + Remove for an answer block, even empty -------
const emptyPlan = { pages: [{ path: '/', title: 'Home', sections: [{ type: 'answer', heading: '', body: '' }] }] };
const h1 = harness(emptyPlan);
h1.api.wsRenderContentForm(emptyPlan);
assert(h1.pane.innerHTML.includes('Direct answer'), 'renders the "Direct answer" body field for an answer section');
assert(h1.pane.innerHTML.includes('data-path="pages.0.sections.0.heading"'), 'the heading field is present even when blank');
assert(h1.pane.innerHTML.includes('data-path="pages.0.sections.0.body"'), 'the body field is present even when blank');
assert(h1.pane.innerHTML.includes('Write the question people ask, ending with ?'), 'an empty answer block shows the hint text');
assert(h1.pane.innerHTML.includes('wsRemoveAnswerSection(0, 0)'), 'a Remove button targets this block');
assert(h1.pane.innerHTML.includes('wsAddAnswerBlock(0)'), 'an Add answer block button is offered for the page');

const filledPlan = { pages: [{ path: '/', title: 'Home', sections: [{ type: 'answer', heading: 'Ship <script>?', body: 'Yes, <b>we do</b>.' }] }] };
const h2 = harness(filledPlan);
h2.api.wsRenderContentForm(filledPlan);
assert(h2.pane.innerHTML.includes('Ship &lt;script&gt;?'), 'a filled heading carries its (escaped) text');
assert(h2.pane.innerHTML.includes('Yes, &lt;b&gt;we do&lt;/b&gt;.'), 'a filled body carries its (escaped) text');
assert(!h2.pane.innerHTML.includes('Write the question people ask'), 'a filled block shows no hint text');

// --- 2: Add collects unsaved edits FIRST, then inserts right after the hero -------------------------
const twoSections = { pages: [{ path: '/', title: 'Home', sections: [
  { type: 'hero', heading: 'Hi' },
  { type: 'features', heading: 'Features', items: [{ title: 'Old title', body: 'x' }] },
] }] };
const h3 = harness(twoSections, [{ path: 'pages.0.sections.1.items.0.title', value: 'Unsaved new title' }]);
h3.api.wsAddAnswerBlock(0);
const p3 = h3.wsState.plan;
assert(p3.pages[0].sections[1].type === 'answer' && p3.pages[0].sections[1].heading === '' && p3.pages[0].sections[1].body === '',
  'a new answer block lands right after the hero, starting empty');
assert(p3.pages[0].sections[2].type === 'features' && p3.pages[0].sections[2].items[0].title === 'Unsaved new title',
  'the not-yet-saved features edit survived the add (wsCollectContent ran before the mutation)');

// --- 3: no hero -> new block lands at index 0 --------------------------------------------------------
const noHero = { pages: [{ path: '/', sections: [{ type: 'features', heading: 'F' }] }] };
const h4 = harness(noHero);
h4.api.wsAddAnswerBlock(0);
assert(h4.wsState.plan.pages[0].sections[0].type === 'answer', 'with no hero section, the new block is inserted first');

// --- 4: touches only the chosen page -----------------------------------------------------------------
const twoPages = { pages: [
  { path: '/', sections: [{ type: 'hero', heading: 'Home hero' }] },
  { path: '/about', sections: [{ type: 'hero', heading: 'About hero' }] },
] };
const beforePage0 = JSON.stringify(twoPages.pages[0]);
const h5 = harness(twoPages);
h5.api.wsAddAnswerBlock(1);
assert(JSON.stringify(h5.wsState.plan.pages[0]) === beforePage0, 'adding a block on page 1 leaves page 0 byte-identical');
assert(h5.wsState.plan.pages[1].sections[1].type === 'answer', 'the targeted page got the new block');

// --- 5: Remove deletes exactly that section, preserves others + their unsaved edits, is a no-op on a
// stale/non-answer index --------------------------------------------------------------------------
const threeSections = { pages: [{ path: '/', sections: [
  { type: 'hero', heading: 'Hi' },
  { type: 'answer', heading: 'Q?', body: 'A.' },
  { type: 'features', heading: 'F', items: [{ title: 'Old', body: 'x' }] },
] }] };
const h6 = harness(threeSections, [{ path: 'pages.0.sections.2.items.0.title', value: 'Edited title' }]);
h6.api.wsRemoveAnswerSection(0, 1);
const p6 = h6.wsState.plan.pages[0];
assert(p6.sections.length === 2, 'exactly the answer section is removed');
assert(p6.sections[0].type === 'hero' && p6.sections[1].type === 'features', 'the other sections are preserved, in order');
assert(p6.sections[1].items[0].title === 'Edited title', 'an unsaved edit on a surviving section is preserved (wsCollectContent ran before the mutation)');

const notAnswer = { pages: [{ path: '/', sections: [{ type: 'hero', heading: 'Hi' }] }] };
const h7 = harness(notAnswer);
h7.api.wsRemoveAnswerSection(0, 0);
assert(h7.wsState.plan.pages[0].sections.length === 1 && h7.wsState.plan.pages[0].sections[0].type === 'hero',
  'removing an index that is not actually an answer section is a no-op (defensive against stale indices)');

// --- 6: neither function ever reaches for a save/network call ---------------------------------------
// wsSaveContent/fetchJSON are deliberately absent from the sliced scope — if either function called
// one, this would throw ReferenceError instead of completing.
const h8 = harness({ pages: [{ path: '/', sections: [{ type: 'hero', heading: 'Hi' }] }] });
let threw = false;
try { h8.api.wsAddAnswerBlock(0); h8.api.wsRemoveAnswerSection(0, 0); } catch { threw = true; }
assert(!threw, 'wsAddAnswerBlock/wsRemoveAnswerSection complete without reaching for a save or network call');

// --- 7: wiring — the buttons are really in the shipped file -----------------------------------------
assert(js.includes('onclick="wsAddAnswerBlock('), 'the Add answer block button is wired in the real file');
assert(js.includes('onclick="wsRemoveAnswerSection('), 'the Remove button is wired in the real file');

// --- 8: cache-bust pin --------------------------------------------------------------------------------
const appHtml = readRepoFile('dashboard/app.html');
assert(/web-studio\.js\?v=10/.test(appHtml), 'dashboard/app.html bumps the web-studio.js cache-bust');

done();
