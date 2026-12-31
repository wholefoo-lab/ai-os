// Shape + render checks for lib/web-studio/templates.js's BUILTIN_TEMPLATES. Every entry must
// round-trip through the REAL deterministic renderer in lib/web-studio/pipeline.js unmodified —
// no reimplementation of renderSection/renderPage here.
const { BUILTIN_TEMPLATES } = require('../lib/web-studio/templates');
const { renderSection, renderPage } = require('../lib/web-studio/pipeline');

const { assert, done } = require('./test-util');

// Mirrors templates.js's own documented allowlist (templates.js:10-16): every section type the
// renderer implements MINUS `answer`/`sources`, which are reserved for human-authored content and
// must never appear in a template's plan.
const ALLOWED_TYPES = new Set(['hero', 'features', 'prose', 'cta', 'contact', 'testimonials', 'pricing', 'faq', 'stats', 'team', 'steps', 'booking']);

const NEW_IDS = ['builtin:knowledge-base', 'builtin:case-study', 'builtin:local-service'];

// RED-first control: renderSection's fallback for an unrecognized type is to silently render as
// `prose` (pipeline.js's renderSection: `SECTIONS[section.type] ? section.type : 'prose'`) rather
// than throwing. Establish what that fallback signature actually looks like so the real assertions
// below can tell "genuinely prose" apart from "silently fell back to prose".
const proseFallbackSignature = renderSection({ type: 'this-type-does-not-exist', heading: 'Control', body: 'x' });
const realProse = renderSection({ type: 'prose', heading: 'Control', body: 'x' });
assert(proseFallbackSignature === realProse, 'control: an unrecognized type renders identically to an explicit prose section with the same fields');

for (const tpl of BUILTIN_TEMPLATES) {
  assert(typeof tpl.id === 'string' && tpl.id.startsWith('builtin:'), `${tpl.id}: id starts with builtin:`);
  assert(typeof tpl.name === 'string' && tpl.name, `${tpl.id}: has a name`);
  assert(typeof tpl.category === 'string' && tpl.category, `${tpl.id}: has a category`);
  assert(typeof tpl.description === 'string' && tpl.description, `${tpl.id}: has a description`);
  assert(typeof tpl.plan === 'object' && tpl.plan, `${tpl.id}: has a plan object`);
  assert(typeof tpl.plan.siteName === 'string' && tpl.plan.siteName, `${tpl.id}: plan has a siteName`);
  assert(Array.isArray(tpl.plan.pages) && tpl.plan.pages.length > 0, `${tpl.id}: plan has at least one page`);

  for (const page of tpl.plan.pages) {
    assert(typeof page.path === 'string' && page.path, `${tpl.id}${page.path}: page has a path`);
    assert(typeof page.title === 'string' && page.title, `${tpl.id}${page.path}: page has a title`);
    assert(Array.isArray(page.sections) && page.sections.length > 0, `${tpl.id}${page.path}: page has at least one section`);

    for (const section of page.sections) {
      // Guard against the human-authored-only invariant (templates.js:10-16) regressing for ANY
      // template, old or new — a template-supplied Q&A or citation would read as fabricated content.
      assert(section.type !== 'answer' && section.type !== 'sources', `${tpl.id}${page.path}: section type is never answer/sources (got ${section.type})`);
      assert(ALLOWED_TYPES.has(section.type), `${tpl.id}${page.path}: section type "${section.type}" is one pipeline.js's SECTIONS already renders`);

      // The load-bearing guard against the silent-fallback trap: render the section for real, and
      // separately render the same fields forced to type 'prose'. For any section whose declared
      // type genuinely is NOT 'prose', the renderer must actually have dispatched on that type —
      // proven by the two outputs differing. A section that silently fell back would render
      // identically to its forced-prose twin.
      const rendered = renderSection(section, {});
      assert(rendered && rendered.includes('<section'), `${tpl.id}${page.path}: ${section.type} section renders non-empty markup`);
      if (section.type !== 'prose') {
        const forcedProse = renderSection({ ...section, type: 'prose' }, {});
        assert(rendered !== forcedProse, `${tpl.id}${page.path}: ${section.type} section's render differs from its forced-prose twin (did not silently fall back)`);
      }
    }
  }
}

// Full-page smoke: for each NEW template, every page round-trips through the real renderPage with
// exactly one <section> per declared section — proves the whole page, not just isolated sections.
for (const id of NEW_IDS) {
  const tpl = BUILTIN_TEMPLATES.find((t) => t.id === id);
  assert(tpl, `${id}: template exists in BUILTIN_TEMPLATES`);
  for (const page of tpl.plan.pages) {
    const out = renderPage(page, {}, tpl.plan);
    assert(typeof out === 'string' && out.length > 0, `${id}${page.path}: renderPage returns a non-empty string`);
    const sectionCount = (out.match(/<section/g) || []).length;
    assert(sectionCount === page.sections.length, `${id}${page.path}: renderPage emits one <section> per declared section (${sectionCount} vs ${page.sections.length})`);
  }
}

done();
