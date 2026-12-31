// tools/test-testimonial-editor.js
// The dashboard content editor's testimonial `verified`/`rating` fields (docs/web-studio-redblue-
// gap.md item 4e): wsRenderContentForm shows a "Verified" checkbox and a "Rating (1-5)" number input
// for every testimonials item, wired through data-path/wsCollectContent like every other field — and
// wsCollectContent must read `.checked`, not `.value`, for a checkbox element. Same slice-the-real-
// source + new Function + hand-built `document` stub technique as tools/test-content-editor.js /
// tools/test-sources-editor.js.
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

// elements: the [data-path] elements wsCollectContent() would currently find in the DOM, standing in
// for unsaved typing/checking. Each may carry a `type` ('checkbox' triggers the `.checked` branch).
function harness(plan, elements) {
  const pane = { html: '', get innerHTML() { return this.html; }, set innerHTML(v) { this.html = v; } };
  const fakeDocument = {
    getElementById: (id) => (id === 'wsContentPane' ? pane : null),
    querySelectorAll: () => (elements || []).map((el) => ({
      getAttribute: (name) => (name === 'data-path' ? el.path : null),
      type: el.type,
      value: el.value,
      checked: el.checked,
    })),
  };
  const wsState = { plan };
  const api = new Function('document', 'escapeHtml', 'wsState',
    slice + '\nreturn { wsRenderContentForm, wsCollectContent };'
  )(fakeDocument, escapeHtml, wsState);
  return { pane, wsState, api };
}

// --- 1: an unverified (verified absent) testimonial renders an UNCHECKED checkbox + a rating input
const planUnverified = { pages: [{ path: '/', title: 'Home', sections: [{ type: 'testimonials', items: [{ quote: 'Great stuff', name: 'Ann', role: 'CEO' }] }] }] };
const h1 = harness(planUnverified);
h1.api.wsRenderContentForm(planUnverified);
assert(h1.pane.innerHTML.includes('data-path="pages.0.sections.0.items.0.verified"'), 'a verified checkbox with the right data-path is rendered');
assert(h1.pane.innerHTML.includes('data-path="pages.0.sections.0.items.0.rating"'), 'a rating input with the right data-path is rendered');
const verifiedFieldMatch1 = h1.pane.innerHTML.match(/<input type="checkbox" data-path="pages\.0\.sections\.0\.items\.0\.verified"[^>]*\/>/);
assert(verifiedFieldMatch1 && !verifiedFieldMatch1[0].includes('checked'), 'verified absent -> the checkbox markup has no "checked"');

// --- 2: verified:true renders a CHECKED checkbox
const planVerified = { pages: [{ path: '/', title: 'Home', sections: [{ type: 'testimonials', items: [{ quote: 'Great stuff', name: 'Ann', role: 'CEO', verified: true, rating: 5 }] }] }] };
const h2 = harness(planVerified);
h2.api.wsRenderContentForm(planVerified);
const verifiedFieldMatch2 = h2.pane.innerHTML.match(/<input type="checkbox" data-path="pages\.0\.sections\.0\.items\.0\.verified"[^>]*\/>/);
assert(verifiedFieldMatch2 && verifiedFieldMatch2[0].includes('checked'), 'verified:true -> the checkbox markup includes "checked"');
assert(h2.pane.innerHTML.includes('data-path="pages.0.sections.0.items.0.rating" value="5"'), 'a supplied rating is reflected in the rating input value');

// verified:"true" (string, not boolean) must NOT render as checked — the strict gate mirrors in the editor too.
const planStringTrue = { pages: [{ path: '/', sections: [{ type: 'testimonials', items: [{ quote: 'Q', name: 'N', verified: 'true' }] }] }] };
const h2b = harness(planStringTrue);
h2b.api.wsRenderContentForm(planStringTrue);
const verifiedFieldMatch2b = h2b.pane.innerHTML.match(/<input type="checkbox" data-path="pages\.0\.sections\.0\.items\.0\.verified"[^>]*\/>/);
assert(verifiedFieldMatch2b && !verifiedFieldMatch2b[0].includes('checked'), 'verified:"true" (string) is not rendered as checked, matching the strict === true gate');

// --- 3: wsCollectContent reads a checked checkbox's `.checked`, not `.value` — the regression guard.
// Before the fix, a checked checkbox with no `.value` attribute would collect as undefined/''.
const planForCollect = { pages: [{ path: '/', sections: [{ type: 'testimonials', items: [{ quote: 'Q', name: 'N' }] }] }] };
const h3 = harness(planForCollect, [
  { path: 'pages.0.sections.0.items.0.verified', type: 'checkbox', checked: true },
  { path: 'pages.0.sections.0.items.0.rating', type: 'number', value: '4' },
]);
const collected = h3.api.wsCollectContent();
assert(collected.pages[0].sections[0].items[0].verified === true, 'wsCollectContent reads a checked checkbox as boolean true, not its (absent) .value');
assert(collected.pages[0].sections[0].items[0].rating === '4', 'wsCollectContent still reads a non-checkbox field by .value');

// An unchecked checkbox collects as false, not undefined/''.
const h4 = harness(planForCollect, [{ path: 'pages.0.sections.0.items.0.verified', type: 'checkbox', checked: false }]);
assert(h4.api.wsCollectContent().pages[0].sections[0].items[0].verified === false, 'wsCollectContent reads an unchecked checkbox as boolean false');

// --- 4: no change to a non-checkbox field's existing behavior (text field still reads .value)
const h5 = harness(planForCollect, [{ path: 'pages.0.sections.0.items.0.quote', type: 'text', value: 'Edited quote' }]);
assert(h5.api.wsCollectContent().pages[0].sections[0].items[0].quote === 'Edited quote', 'a plain text field is unaffected by the checkbox-aware branch');

done();
