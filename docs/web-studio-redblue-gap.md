# Web Studio vs. redblue: a feature gap analysis

**Status: document only. No code in this change.** Every item below is a proposal for a
*separate, future* mission — one mission, one PR, per this project's norm. Nothing here is
committed to or scheduled.

## Scope and method

This compares `lib/web-studio/` — this platform's deterministic static Astro site generator — against
[redblue](https://github.com/wholefoo/redblue) (reference snapshot, commit `da75a27d4b8d29e39caeb5c3144ebf74eb1ac115`,
read at `packages/builder`, `packages/templates`, `packages/cms`, `packages/growth`, `packages/core`,
`docs/`, `examples/starter-site`, plus a skim of `packages/{cli,gate,observe,platform,video}` and
`admin/`, `action/`, `deploy/`, `evals/`). No code in redblue was copied; every entry below is a
redesign of a *concept*, cited back to its redblue source path, re-implemented in this repo's own
style (plan-object → deterministic renderer, zero-token where the existing module already is).

**The architecture mismatch, stated once:** redblue is a long-running FastAPI + Postgres/SQLite
application. Every "site" it builds is a live server process that renders pages per-request from
database rows, behind an authenticated admin app driving a draft → review → publish workflow. Web
Studio is the opposite: `scaffold.js` locks in "Astro + Tailwind, static output, zero-JS-by-default"
(`lib/web-studio/scaffold.js:7-9`), and `pipeline.js` renders markup **deterministically from a plan
object at build time**, specifically so a site is "buildable, accessible, every time" without an
agent or a server in the request path (`lib/web-studio/pipeline.js:6-8`). Most of redblue's surface
area — auth/sessions/OAuth/passkeys, CSRF/CSP middleware, Alembic migrations, a Postgres job queue,
its Red/Blue security gate, OpenTelemetry observability, cookieless analytics/A-B testing, and its
entire unrelated video-marketing vertical — exists *because* it has a server and a database. None of
that transfers. The entries below are the narrower slice that does: ideas about **content structure,
SEO/AEO technical output, and audit coverage** that redblue expresses as live routes over a database,
and that Web Studio could express instead as build-time, deterministic emitters — consistent with how
it already works.

Ranked by value × fit for a static-Astro-output generator, highest first.

## Work checklist

Take the highest unticked line, one line per PR, under about 300 changed lines including tests, and tick
it in the same PR. If a line turns out to be larger, split it here first. This order, not the section
numbering, is the working order.

- [x] **1a** — Stable `@id`s for the Organization/WebSite/WebPage nodes already emitted, referenced (not
  redeclared) by the Article/VideoObject nodes in `articles.js` (section 1)
- [x] **1b** — Per-page `schemaType` with Product, Service and LocalBusiness nodes (section 1)
- [x] **1c-i** — `validateGraph`-style structural checker for JSON-LD, as a pure, report-only
  function in `lib/web-studio/validate-graph.js` (section 1). Rules: a single-pass linear finder,
  separate from the scorer's `jsonLdBlocks()`, tolerant of unquoted/spaced/upper-case/charset-
  suffixed `type=` and comment-aware; an unclosed block is itself a reported problem; `@context`
  accepted as http/https schema.org with/without a trailing slash, bare/array/object, inherited
  into `@graph` only when a node has none of its own, with `@graph` unwrapped at any depth and a
  `@graph`+`@type` container also checked as a node; `@type` arrays checked entry-by-entry, full
  schema.org URIs normalized to a bare type name, blank/null entries dropped, own-key-only lookup;
  missing/null/blank(whitespace)/`[]`/no-usable-entries `@type` → "Node without @type"; `null`/
  `undefined`/non-objects → no nodes, no problems; `Organization` requires only `name`; `Article`/
  `BlogPosting`/`TechArticle` require `headline`+`publisher`, not `datePublished`; an explicit
  stack (no recursion) plus a visited-node cap so pathological nesting/width never crashes or
  hangs; the exported function never throws. Verified against the real output of `articleLd`,
  `faqLdObject`, `siteLdObjects` and `pageLdObject`, with and without a domain: zero problems.
- [x] **1c-ii** — Surface 1c-i's output: `schemaProblems`/block-count from `auditPage`
  (`lib/web-studio/aeo-audit.js`) into the page list of the `/aeo` route (`server.js`) and a new
  panel in `dashboard/js/web-studio.js`, beside the page-weight and link panels (no
  `summary.schemaWarnings`). Panel says "No problems found" only when every page was read (use
  `linkAudit.tooLarge`/missing/error as the "not fully read" signal — `/aeo` already computes it),
  every page's `schemaProblems` is an array, and at least one block exists anywhere on the site;
  otherwise it says the site could not be fully checked, a page could not be checked, or (zero
  blocks at all) "No structured data found" — never silently reading as clean. Each problem is
  shown beside the page it came from, text escaped, capped at 50 rows then "...and N more", tested
  the way `tools/test-link-audit.js` tests `wsRenderLinkAudit`. Bump `web-studio.js?v=8` → `?v=9`
  in `dashboard/app.html` and its pin in `tools/test-link-audit.js` (the last lines); register a new
  test file in `.fallowrc.json`. Existing assertions in `tools/test-aeo-audit.js` stay as they are;
  adding cases is fine. Also set by the operator:
  - Use `auditGraph()` as it is. Do not change `lib/aeo/html-scan.js` or `lib/aeo/readability.js`: the
    check never changes a score and never fails a build. `auditPage` never throws because of it.
  - Any reported problem is shown first. "No structured data found" needs zero blocks AND zero problems:
    after an unexpected failure the block count is 0 too.
  - A block that is not valid JSON, or is never closed, is shown as a problem, never as clean.
  - Panel tests: clean, problems, over the cap, a page without the list, not all pages read, link audit
    missing or failed, no blocks at all, and HTML in a type name.
  - Live and imported sites are audited too, not only our own output.
- [x] **3** — Orphan-page and broken-internal-link report over `dist/` (section 3)
- [x] **4a-i** — Answer block: `SECTIONS.answer` renderer (heading + body, escaped, renders nothing
  when both are blank) and `aeo-emit.js`'s `faqLdObject` extended (not duplicated) to fold an answer
  section's question/answer into the page's single `FAQPage` node, in page order alongside any `faq`
  items, only when heading+body both have content and the heading ends with "?" — never a second
  `QAPage` node (section 4)
- [x] **4a-ii** — Content editor support for answer blocks: `wsRenderContentForm` always shows the
  Heading/"Direct answer" fields (even empty) plus a hint for a fresh block; "Add answer block" (after
  the hero, else first) and "Remove" (answer blocks only) buttons, both collecting unsaved edits via
  `wsCollectContent()` before mutating and redrawing, never saving/building until the existing Save
  button is pressed (section 4)
- [ ] **4b** — HowTo block with matching JSON-LD (section 4)
- [x] **4c** — Comparison block: `SECTIONS.comparison` renderer (accessible `<table>` with `<th
  scope="col">`/`<th scope="row">`, optional verdict, renders nothing at all — not even the heading
  — when there are zero usable rows or `disclosure` is blank) and content-editor support ("Add
  comparison block"/"Remove" wired through the same block-level add/remove helpers as the answer
  and sources blocks) (section 4)
- [x] **4d** — Sources block: `SECTIONS.sources` renderer (numbered list, heading optional, renders
  nothing when zero usable rows), `aeo-emit.js`'s `sourceParts` shared helper (title/url cleaning,
  reused by the renderer, `citation` JSON-LD, and both text exports), `citation` added to the page's
  `WebPage` node only (never Product/Service/LocalBusiness), and content-editor support ("Add
  sources block"/"Add source"/"Remove" wired through the same block-level add/remove helpers as the
  answer block) (section 4)
- [ ] **4e** — Testimonial `verified` flag, default false; no Review schema without it (section 4)
- [x] **5** — Target-question coverage report (section 5)
- [x] **6** — Page-weight budget check (section 6)
- [ ] **7** — More starter templates, a few per PR (section 7)
- [ ] **8** — Related articles and link suggestions (section 8)
- [ ] **9** — Content-freshness flag (section 9)
- [ ] **2** — Share images. **Do not start until the operator has chosen how to produce a PNG or JPG**
  (section 2)

**The shared scorer is off-limits.** `lib/aeo/readability.js` also scores the public free audit. No line above
may change it: new checks go in `lib/web-studio/` and are reported beside the score, not added to it.

---

## 1. Per-page-type JSON-LD graph with entity consistency

- **redblue source:** `packages/templates/redblue/templates/jsonld.py` (346 lines) — builds one
  `@graph` per page (Organization, WebSite, Person, BreadcrumbList, plus per-page-type nodes for
  Article/Product/LocalBusiness/Service/JobPosting/Event/DefinedTerm/HowTo/QAPage/FAQPage), keeping
  `@id`s stable across pages so the same Organization/Person node is referenced everywhere rather than
  redeclared — redblue's own term for this is "entity consistency," and it's the thing AEO crawlers
  use to resolve who's who across a site. Includes `validate_graph()` (lines 332-345): a lightweight
  structural check for required properties per schema type, run in CI and the audit tool.
- **What it does:** turns "this page is a product page" into a complete, schema.org-valid JSON-LD
  node automatically, and makes sure every page's Organization/Person reference is the *same* object
  (by `@id`), not a fresh copy with a different shape.
- **Web Studio gap:** `lib/web-studio/aeo-emit.js` already emits Organization/WebSite/WebPage/
  ContactAction/FAQPage/CreativeWork JSON-LD (and
  `lib/web-studio/articles.js` emits Article and VideoObject) but has no Product/LocalBusiness/Service/JobPosting/Event/DefinedTerm/
  HowTo/QAPage node builders, and no `@id`-stability guarantee across a multi-page site — each page's
  emitter currently builds its own graph independently.
- **Fit:** excellent. This is pure, deterministic templating over data already present in the plan
  object (nav, pages, sections) — exactly the shape `aeo-emit.js` is already built around. No server,
  no LLM call, no new runtime dependency.
- **Value/fit:** **High / High**.
- **Size:** **M** — new node builders in `aeo-emit.js`, a stable `@id` scheme keyed off `siteId` +
  page path, and `validate_graph`-style structural checks in `lib/web-studio/` (not in
  `lib/aeo/readability.js`, which the public free audit shares).
- **`ai-os` files touched:** `lib/web-studio/aeo-emit.js`, `lib/web-studio/pipeline.js` (where JSON-LD
  is wired into `renderBase`/`renderPage`), `lib/web-studio/articles.js`, possibly `lib/web-studio/templates.js` (plan schema
  additions for page `schemaType`).
- **Must not touch:** `lib/web-studio/hosting.js`, the root hosting scripts it calls
  (`deploy/hosting/site-{vhost,cert,remove}.sh`, installed as `/usr/local/sbin/aios-site-*`), and the
  public free AEO audit path (`POST /api/seo/free-audit` in `server.js`, scored by
  `lib/aeo/readability.js` — per `.claude/rules/public-cost-endpoints.md` this endpoint must stay
  zero-token). This feature is build-time-only and has no reason to touch any of the three.

---

## 2. Deterministic, build-time OG share-image generation

> **On hold: needs an operator decision.** redblue's approach emits an SVG, and the major social platforms are
> not known to render SVG share images, so porting it as is would probably produce no preview. This needs a
> PNG or JPG (1200×630), and this repo has no image converter in `package.json`. The choice is a new
> dependency in the build, or an image the site owner supplies.

- **redblue source:** `packages/growth/redblue/growth/seo.py:186-201` — `og_image_svg()` generates a
  share image as an **SVG built from the page's own title/site name**, with no headless browser, no
  screenshot service, and no external API call.
- **What it does:** every page gets a social-preview image for free, generated from text already on
  the page, at the cost of a string template.
- **Web Studio gap:** `aeo-emit.js` emits `robots.txt`, `llms.txt`, `sitemap.xml`, and canonical URLs,
  but nothing in `lib/web-studio/` generates an `og:image`. The page head emits
  `og:title`, `og:description` and a `summary_large_image` Twitter card but no image tag at all, so social
  shares of generated sites have no declared preview image.
- **Fit:** good for the idea, not for redblue's file format. Generating once per page at build time suits a
  static generator, but the SVG has to be converted to PNG or JPG before it is useful.
- **Value/fit:** **High / Medium**.
- **Size:** **M** — a deterministic template function, a conversion step, absolute image URLs in the page
  head (they need the site's domain), and a write-to-`dist/` step.
- **`ai-os` files touched:** new `lib/web-studio/og-image.js` (or a function added to
  `aeo-emit.js`), wired into `lib/web-studio/pipeline.js`'s `renderPlanToWorkspace`.
- **Must not touch:** `lib/web-studio/hosting.js`, the root hosting scripts, and the free-audit path
  (same three as above) — no reason for an SVG template to touch any of them. Also: no headless
  browser / screenshot service dependency, to stay consistent with `build.js`'s "never executes site
  code on the application host" posture and avoid a new attack surface in the isolated build sandbox
  (`lib/web-studio/isolated-build.js`).

---

## 3. Site-wide orphan-page and broken-internal-link audit

- **redblue source:** `packages/growth/redblue/growth/audit.py:159-204` — `audit_site()` crawls the
  rendered site same-origin, follows one level of internal links, and flags **orphan pages** (nothing
  links to them) and **broken internal links**, on top of per-page checks (title/meta/heading
  order/canonical/lang/OG tags/image alt+dimensions/JSON-LD validity).
- **What it does:** catches a whole class of SEO defect that a per-page scorer structurally cannot see
  — a page that's individually perfect but unreachable from anywhere else on the site.
- **Web Studio gap:** `lib/web-studio/aeo-audit.js` scores pages individually (via the shared
  `lib/aeo/readability.js` 8-dimension scorer: heading structure, content clarity, FAQ format,
  structured data, entity signals, meta quality, list formatting, answer readiness — 15/15/15/15/
  10/10/10/10 points) but never looks at the link graph between pages. A site could score 100/100 on
  every page and still have an unreachable page or a dead internal link, and nothing in Web Studio
  today would catch it.
- **Fit:** excellent. Unlike redblue (which crawls a *live* app over HTTP), Web Studio already has
  every page's HTML sitting in `dist/` after `build.js` runs — this can be a pure filesystem walk +
  regex/DOM-free link extraction, no network calls, no live server, no LLM.
- **Value/fit:** **High / High**.
- **Size:** **M** — a link-graph pass over `dist/*.html` (extract `<a href>`s, build a reachability
  set from the nav + discovered links, diff against the known page list), added as a new check in
  `aeo-audit.js` or a sibling module.
- **`ai-os` files touched:** `lib/web-studio/aeo-audit.js` (new check + `proposeFixes` surface for the
  *reachable but unlinked* case — note this feature should **report**, not auto-insert links, to stay
  consistent with `aeo-audit.js`'s existing "never invent prose" rule), possibly a new
  `lib/web-studio/link-audit.js` if kept separate for testability.
- **Must not touch:** `lib/web-studio/hosting.js`, the root hosting scripts, and the free-audit path.
  Additionally: this check must stay a `dist/`-only filesystem walk — it must not be wired to fetch a
  *live* published domain (that would duplicate, and risk conflating with, the public free-audit's
  own live-URL fetch via `lib/aeo/readability.js`'s `scoreUrl`).

---

## 4. New deterministic content-block types for AEO: Answer, HowTo, Comparison(+disclosure), Sources

- **redblue source:** `packages/cms/redblue/cms/blocks.py` (373 lines) — 21 typed, Pydantic-validated
  block types, including an **Answer** block (explicitly for AEO answer-first content), HowTo,
  Comparison, Sources/citations, and a Testimonial block that only becomes `Review` schema once a
  `verified` flag is set. `packages/growth/redblue/growth/quality.py` additionally blocks publishing
  a Comparison page with no disclosure, and a "programmatic" page (location/directory) that's too
  short or a near-duplicate of a sibling (5-gram Jaccard shingling).
- **What it does:** gives an author a structured way to write the exact content types that AEO
  scoring rewards (a direct answer, a how-to sequence, a sourced comparison) without the platform
  ever generating the prose itself — the block type enforces *shape*, the human supplies *content*.
- **Web Studio gap:** this is the single biggest lever available, because it closes a gap
  `aeo-audit.js` *itself* names as deliberate: "None of them invent prose" — FAQ, structured-data, and
  answer-readiness are left as human recommendations specifically because auto-writing them "would be
  fabricating claims on a customer's live domain" (`lib/web-studio/aeo-audit.js`, header comment).
  Those three dimensions are worth 15 + 15 + 10 = 40 of the scorer's 100 points. Web Studio's current
  section vocabulary in `pipeline.js` (hero, features, prose, cta, testimonials, pricing, faq, stats,
  team, steps, contact, booking, articleList, newsletter, tagCloud, video, article — 17 fixed types)
  already includes `faq`, but has no Answer-first block, no HowTo, no Comparison-with-disclosure, and
  no Sources/citations block, and `testimonials` has no verified→Review-schema gate.
- **Fit:** excellent, and strictly better-aligned with Web Studio's own design philosophy than
  redblue's version: redblue still needs its CMS workflow (draft → review → publish) to gate these:
  Web Studio's plan → deterministic-render pipeline means a new block type is just a new case in the
  existing `SECTIONS` renderer map (`pipeline.js`), with the same "author fills structured fields,
  renderer emits markup + matching JSON-LD" pattern `faq`/`testimonials` already use.
- **Value/fit:** **High / High**.
- **Size:** **L** — new section types touch the plan schema (`templates.js`), the renderer
  (`pipeline.js`'s `SECTIONS` map and `astroSafe`-escaped output), the JSON-LD emitter (item 1 above,
  for HowTo/Review node types), and the AEO audit (`aeo-audit.js` should *detect* when these
  blocks are present and report it, without changing the shared scorer). Split into 4a–4e in the checklist.
- **`ai-os` files touched:** `lib/web-studio/pipeline.js`, `lib/web-studio/templates.js`,
  `lib/web-studio/aeo-emit.js`, `lib/web-studio/aeo-audit.js`.
- **Must not touch:** `lib/web-studio/hosting.js`, the root hosting scripts, and the free-audit path.
  Additionally, and this is the important one for this feature specifically: **the renderer must not
  start generating Answer/HowTo/Comparison/Sources prose itself** — that would silently reintroduce
  the exact fabrication risk `aeo-audit.js` was written to avoid. The block types give authors a
  structured place to write true claims; they must never become a content-generation shortcut. Any
  verified→Review-schema gate (redblue's `verified` flag) must default to unverified/no-Review-schema,
  the same conservative default `aeo-emit.js` already uses for other schema types ("No
  ReserveAction/OrderAction/BookAction — a static generator can't verify those are real").

---

## 5. Deterministic target-question coverage check (no fabrication)

- **redblue source:** `packages/growth/redblue/growth/questions.py` (102 lines) — compares a list of
  target questions (author-supplied, or imported from a Search Console CSV) against the site's actual
  `answer`/`faq` blocks and body text via token-overlap, scoring each question "well / poorly / missing
  answered."
- **What it does:** tells an author *which of the questions they said they wanted to rank for are
  actually answered on the page* — without ever writing the answer for them.
- **Built as:** one list per site, `site.targetQuestions` (at most 50 questions of 200 characters), saved
  by `PUT /api/web-studio/sites/:id/target-questions`. It is not in `site.plan`, because the content
  editor saves the whole plan and an AI rebuild replaces it. `question-coverage.js` compares each
  question with the `FAQPage`/`QAPage` answers and the text of the built pages. The bar is 75% of the
  question's words, where redblue uses 60% and 50%. The AEO panel shows "Likely answered", "Mentioned, no
  direct answer", "Not found" or "Too general to check". It compares words, not meaning.
- **Fit:** good. Pure text-comparison heuristic (token overlap), no network call, no LLM, operates on the
  built HTML the `/aeo` route already reads, so imported and live sites work too.
- **Value/fit:** **Medium-High / High**.
- **Size:** **M**.
- **`ai-os` files touched:** `lib/web-studio/target-questions.js`, `lib/web-studio/question-coverage.js`,
  `lib/web-studio/sanitize-html.js` (`htmlToText` reads a page in one pass), `server.js`,
  `dashboard/js/web-studio.js`, `dashboard/app.html`.
- **Must not touch:** `lib/web-studio/hosting.js`, the root hosting scripts, and the free-audit path.
  Also: must not auto-generate the missing answer — report-only, same constraint as item 4.

---

## 6. Build-time page-weight / Core Web Vitals budget check

- **redblue source:** `packages/templates/redblue/templates/registry.py:11-17` (`CWVBudget`
  dataclass: `lcp_ms`, `cls`, `inp_ms`, `max_html_kb`, `max_js_kb`, `max_css_kb`, one per page type)
  and `packages/growth/redblue/growth/audit.py` (checks page weight against the relevant budget).
- **What it does:** gives each page archetype (landing page vs. blog post vs. directory listing) its
  own size ceiling, and fails the audit if a built page exceeds it.
- **Web Studio gap:** Web Studio is already zero-JS-by-default and Astro-static, so its baseline page
  weight is small — but nothing currently *measures and enforces* that, so a future section type or a
  heavy embed (e.g. `video`) could silently regress page weight with no signal.
- **Fit:** good — a pure filesystem check against the already-built `dist/` output; no server, no LLM.
- **Value/fit:** **Medium / High**.
- **Size:** **S** — one check (file size of each built HTML/CSS/JS asset) added to `aeo-audit.js` or
  `build.js`'s post-build step, with a single flat budget to start (no need to port redblue's
  per-page-type granularity on day one).
- **`ai-os` files touched:** `lib/web-studio/aeo-audit.js` and/or `lib/web-studio/build.js`.
- **Must not touch:** `lib/web-studio/hosting.js`, the root hosting scripts, and the free-audit path.
  Also must not become a *real* Lighthouse/CWV measurement (that would need a headless browser inside
  the build sandbox) — keep it a static byte-size proxy, consistent with the zero-token, no-browser
  posture of the rest of the audit tooling.

---

## 7. Broader starter-template coverage, reusing existing section types

- **redblue source:** `packages/templates/redblue/templates/registry.py:33-182` — a 61-entry page-type
  catalog (home, blog_index/post, FAQ, knowledge_base, documentation, glossary_index/term, howto,
  comparison, alternatives, case_study, location, service_area, directory, changelog, roadmap, press,
  team, portfolio, and more), each pre-wired to a schema.org type and a CWV budget.
- **What it does:** gives a new site a running start across a much wider set of common SEO-oriented
  page archetypes than a generic "landing page."
- **Web Studio gap:** `lib/web-studio/templates.js` ships exactly 5 built-in starters
  (`builtin:saas-landing`, `builtin:business`, `builtin:portfolio`, `builtin:restaurant`,
  `builtin:event`). Archetypes redblue treats as first-class (knowledge base, glossary, comparison,
  case study, local/service-area business, changelog) have no Web Studio starter at all today.
- **Fit:** good, with a caveat: this is breadth, not a new capability — it's assembling *existing*
  section types (`hero`, `faq`, `articleList`, `pricing`, `steps`, etc.) into new starter plans, the
  same way the current 5 templates do. It becomes materially more valuable once item 4's new block
  types exist (a knowledge-base or glossary template is much more useful with an Answer/HowTo block
  available).
- **Value/fit:** **Medium / Medium-High** (sequence after item 4, not before).
- **Size:** **M** — N new JSON plan templates in `templates.js`, each following the existing
  `id: 'builtin:...'` convention; no renderer changes if no new section types are needed yet.
- **`ai-os` files touched:** `lib/web-studio/templates.js` only.
- **Must not touch:** `lib/web-studio/hosting.js`, the root hosting scripts, and the free-audit path —
  obviously unreachable from a plan-JSON change, but stated for consistency with every other entry.

---

## 8. Deterministic internal-linking / related-content suggestions

- **redblue source:** `packages/growth/redblue/growth/linking.py` (96 lines) — a small,
  zero-dependency TF-IDF cosine-similarity implementation powering (a) a "related articles" widget and
  (b) a "link suggestions" report: pages that mention another page's title in their body text but
  don't actually link to it.
- **What it does:** surfaces internal-linking opportunities an author would otherwise have to find by
  memory, and can power a "related articles" widget without a search index or external service.
- **Web Studio gap:** `articles.js` already generates an articles index, tag pages, and a tag cloud,
  but has no similarity-based "related articles" widget and no "you mention X but don't link to it"
  report — the sibling to item 3's link-graph audit (that one finds *broken/missing* links generally;
  this one finds *missed opportunities*).
- **Fit:** good — the plan object already holds every article's full text in memory (consistent with
  `articles.js`'s own "EVERYTHING HERE IS PURE" design), so TF-IDF over that in-memory set is cheap and
  needs no new infrastructure.
- **Value/fit:** **Medium / Medium-High**.
- **Size:** **M** — a pure function over the existing article collection, plus a new `articleList`-like
  render case to surface "related" picks at build time (not a runtime widget — Web Studio has no
  client-side JS to compute this live).
- **`ai-os` files touched:** `lib/web-studio/articles.js`, `lib/web-studio/pipeline.js` (new render
  case for a related-content block).
- **Must not touch:** `lib/web-studio/hosting.js`, the root hosting scripts, and the free-audit path.

---

## 9. Content-freshness heuristic flag

- **redblue source:** `packages/growth/redblue/growth/freshness.py` (59 lines) — flags pages not
  updated within a per-collection max age, pages whose body mentions a stale year via regex, and pages
  with leftover `TODO(editor)`-style placeholder markers.
- **What it does:** a cheap, deterministic staleness smell-test that needs nothing but entry text and
  timestamps.
- **Web Studio gap:** `articles.js` already tracks `publishedAt`/`datePublished` carefully (and never
  invents one — see `articles.js` lines 268-278, 407-409), but nothing surfaces "this article is now
  two years old" or "this page still says 2024" as an audit signal.
- **Fit:** good, smallest-effort item on this list.
- **Value/fit:** **Low-Medium / High**.
- **Size:** **S** — a date-age check plus a stale-year regex, added to `aeo-audit.js`.
- **`ai-os` files touched:** `lib/web-studio/aeo-audit.js`.
- **Must not touch:** `lib/web-studio/hosting.js`, the root hosting scripts, and the free-audit path.

---

## Out of scope (named, not silently dropped)

Everything below was read (in full for `core`/`cms`/`growth`/`builder`, by skim for the rest) and
excluded because it depends on a live app server, a database, redblue's own hosting/deploy model, or
is simply a different product. Listed so a future reader knows it was considered, not missed.

| redblue feature | Source | Why it's out of scope |
|---|---|---|
| Auth/sessions/OAuth/passkeys | `packages/core/{auth,passkeys}.py` | A static site has no server-side session state; this platform's own auth already covers the operator/client dashboard, which is a different surface than generated sites. |
| CSRF/CSP/security-headers middleware, rate limiter | `packages/core/security.py` | ASGI middleware for a live request/response cycle; a static Astro output has no requests to middleware. |
| Alembic migrations + Postgres/SQLite job queue | `packages/core/{db,jobs}.py` | Infrastructure for a stateful server process; Web Studio's plan-object-in-state-file model has no equivalent need. |
| Red/Blue security gate (SAST/DAST, loopback-only preview) | `packages/gate/*` | Built around scanning a FastAPI app's code and live OpenAPI endpoints; a static site has no backend code or server endpoints to scan. |
| OpenTelemetry observability, uptime checks, ops agent | `packages/observe/*` | Runtime observability of a live server; a static site has no server-side request path to observe. |
| Cookieless analytics, A/B testing, double-opt-in newsletter backend | `packages/growth/{analytics,experiments,newsletter}.py` | All need a live backend (beacon endpoint, variant assignment, SMTP) or a third-party service — orthogonal to static vs. dynamic, but not something this generator's own code should take on. |
| CMS draft → review → publish workflow, visual block editor, headless API | `packages/cms/{service,editor,api}.py` | Database-row working-copy/live-snapshot model with a server-side state machine; Web Studio's plan-object model and existing client-facing article editor already cover the "edit before publish" need differently. |
| Builder's autonomous git-branch code-editing agent | `packages/builder/redblue/builder/agent.py` | Assumes an editable server-app source tree to patch and a git/pytest environment — not a content/site-build concern. |
| Admin UI (FastAPI+HTMX dashboard) | `admin/*` | A different app surface (redblue's own operator dashboard); this platform already has its own dashboard. |
| `action/` (gate as a GitHub Action) | `action/*` | Packages `packages/gate`; excluded for the same reason as the gate itself. |
| Deploy targets (Docker Compose, systemd, Fly/Railway/Render) | `deploy/*` | All long-running-process hosting targets; this platform's own hosting model (`lib/web-studio/hosting.js` + the three root scripts) is deliberately narrower and is explicitly off-limits to this analysis regardless. |
| `packages/video` (trending-short-video pipeline, 14-platform social publishing) | `packages/video/*` | A completely separate product (video marketing automation), unrelated to web-page generation of any kind. |
| AI client wrapper (BYOK, per-agent spend limits, Batch API) | `packages/core/ai.py` | A genuinely reusable pattern, but it's core agent-infrastructure, not a Web Studio-specific gap — any adoption belongs in this platform's general agent-execution layer (see `.claude/rules/cost-routing.md`), not `lib/web-studio/`. |
| `packages/cli` (`redblue new/dev/worker/doctor/db`) | `packages/cli/*` | CLI ergonomics for a server+DB project; this platform's own CLI/ops surface is unrelated to Web Studio's site-generation code. |
| Evals (`evals/gate`, `evals/content`) | `evals/*` | Internal quality tooling for redblue's own agents, not a product feature. |

---

## A note on `hosting.js` and the free audit, stated once more plainly

Every entry above lists `lib/web-studio/hosting.js`, the root hosting scripts it calls
(`deploy/hosting/site-{vhost,cert,remove}.sh`, installed as `/usr/local/sbin/aios-site-{vhost,cert,
remove}`), and the public free AEO audit path (`POST /api/seo/free-audit` in `server.js`, scored by
the zero-token `lib/aeo/readability.js`) under "must not touch." None of the nine proposals above has
any legitimate reason to touch any of the three — they are build-time, content/audit-focused changes
to `lib/web-studio/`'s generation and audit code, not to its hosting/privilege-boundary code or to the
anonymous, billable, hard-capped endpoints governed by `.claude/rules/public-cost-endpoints.md`. The
repetition across every entry is deliberate: it is cheaper to repeat an invariant nine times than to
have a future implementer miss it once.
