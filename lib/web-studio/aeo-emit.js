// lib/web-studio/aeo-emit.js
// ============================================================
//  Deterministic, ZERO-token answer-engine emitters for generated sites. AI OS sells AEO but
//  its own generated sites previously emitted no structured data — losing ~15 pts on AI OS's
//  OWN readability scorer (lib/aeo/readability.js structured_data dimension). This supplies the
//  JSON-LD entities (Organization + WebSite site-wide, WebPage per page = 3 @types → full 15),
//  canonical URLs, a curated llms.txt, an AI-crawler-allowing robots.txt, and a sitemap — all
//  built deterministically from the existing plan object. Astro copies public/ verbatim → dist/.
//
//  JSON-LD is returned as OBJECTS (not HTML), so the pipeline can embed them as Astro frontmatter
//  consts and render with `set:html` — the only safe way (raw {…} in a .astro template is parsed
//  as a JS expression).
// ============================================================

const { generateRobotsAllowlist } = require('../aeo/crawlers');

function siteUrl(domain) {
  if (!domain) return '';
  return 'https://' + String(domain).replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}
// Page URLs carry a TRAILING SLASH, because that is what the site actually serves. Astro is pinned
// to `build: { format: 'directory' }` (scaffold.js), so /about is emitted as dist/about/index.html
// and nginx 301s /about -> /about/. Emitting the slashless form meant the canonical tag pointed at a
// URL that REDIRECTED to the page carrying it — so it was not self-referencing — and every sitemap
// entry was a redirect hop, which search engines report as "Page with redirect" and discount. That
// is the opposite of what an AEO product should ship. Found on two LIVE sites after publishing, by
// following redirects; a status check that did not follow them showed 301 and looked survivable.
// This is the single chokepoint: canonical, page JSON-LD url, llms.txt links, the OKF resource and
// the sitemap all route through here. tools/test-canonical-slash.js pins it.
function pageUrl(domain, p) {
  const u = siteUrl(domain);
  if (!u) return '';
  const raw = String(p == null ? '' : p);
  if (!raw || raw === '/') return u + '/';
  const clean = '/' + raw.replace(/^\/+/, '').replace(/\/+$/, '');
  // A final segment containing a dot is served as a FILE, not a directory — never slash those.
  const last = clean.slice(clean.lastIndexOf('/') + 1);
  return u + clean + (last.includes('.') ? '' : '/');
}
const xesc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The stable @id for the plan's site-wide Organization node, so other entities (Article/VideoObject
// publisher) can REFERENCE it instead of redeclaring it. Null when there's no domain — no real URL
// to anchor the fragment to. Convention ported from redblue's organization()/website()
// (packages/templates/redblue/templates/jsonld.py:22-40): `${base_url}/#fragment`.
function organizationId(plan) {
  const url = siteUrl(plan.domain);
  return url ? url + '/#organization' : null;
}

// Site-wide Organization + WebSite entities (same on every page). When the plan carries a
// provenance stamp (generated sites only), also emit a schema.org CreativeWork AI-generation
// DISCLOSURE — machine-readable transparency (EU AI Act Art. 50). NOTE this JSON-LD is unsigned
// and freely editable: it is disclosure, NOT tamper-evidence (the signed sidecar supplies integrity).
function siteLdObjects(plan) {
  const url = siteUrl(plan.domain);
  const org = { '@context': 'https://schema.org', '@type': 'Organization', name: plan.siteName || 'Site' };
  const ws = { '@context': 'https://schema.org', '@type': 'WebSite', name: plan.siteName || 'Site' };
  if (url) { org.url = url; ws.url = url; org['@id'] = organizationId(plan); ws['@id'] = url + '/#website'; }
  const out = [org, ws];
  if (plan.provenance && plan.provenance.generatedAt) {
    out.push({
      '@context': 'https://schema.org', '@type': 'CreativeWork',
      creator: { '@type': 'SoftwareApplication', name: 'AI OS Web Studio', applicationCategory: 'WebApplication' },
      dateCreated: plan.provenance.generatedAt,
      creditText: 'Content generated with generative AI by AI OS Web Studio',
    });
  }
  return out;
}

// Build the UNSIGNED provenance sidecar payload (C2PA-vocabulary-aligned, deterministic, zero-token).
// The caller (pipeline) fills content_binding.hash with sha256 of the FINAL built index.html, then
// signs the whole object with Ed25519 (lib/provenance.sign). Public form — no model identities.
function provenanceSidecar(plan, provenance) {
  const p = provenance || {};
  const ingredients = [];
  if (p.briefHash) ingredients.push({ title: 'creative brief', relationship: 'inputTo', alg: 'sha256', hash: p.briefHash });
  if (p.designClonedFrom) ingredients.push({ title: 'design reference', relationship: 'inputTo', source: p.designClonedFrom });
  return {
    schema: 'ai-os-provenance-credential/1',
    spec_alignment: 'c2pa-vocabulary',
    disclaimer: 'Domain-bound, Ed25519-signed JSON provenance credential reusing C2PA/IPTC vocabulary. NOT an embedded C2PA manifest; verifiable by the AI OS verifier, not by generic Content Credentials tools. Trust rests on key-to-domain binding, not a CA trust list.',
    claim_generator_info: [{ name: 'AI OS Web Studio', version: '1.0' }],
    assertions: [
      { label: 'c2pa.actions.v2', data: { actions: [{
        action: 'c2pa.created',
        softwareAgent: 'AI OS Web Studio',
        digitalSourceType: 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia',
        when: p.generatedAt || null,
      }] } },
      { label: 'cawg.training-mining', data: { entries: {
        'cawg.ai_training': 'notAllowed', 'cawg.ai_generative_training': 'notAllowed', 'cawg.data_mining': 'notAllowed',
      } } },
    ],
    content_binding: { alg: 'sha256', target: 'index.html', hash: p.contentHash || null },
    ingredients,
  };
}

// The supplied fact, trimmed, or undefined when there is none. Only text and finite numbers are facts: 0 is one,
// a blank string, false or an object is not. Dynamic pages
// (pipeline.js expandDynamicPages) substitute a missing {{var}} with '', not null/undefined —
// this is what keeps that case from reading as "supplied".
function fact(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  return (typeof v === 'string' && v.trim()) || undefined;
}

// schema.org's ItemAvailability values. Anything else ("ask us") is left out: glued onto the address it would be a
// link to nothing. "In Stock", "out-of-stock" and the full address, with or without a final slash, are all accepted.
const AVAILABILITY = new Map(['BackOrder', 'Discontinued', 'InStock', 'InStoreOnly', 'LimitedAvailability', 'MadeToOrder',
  'OnlineOnly', 'OutOfStock', 'PreOrder', 'PreSale', 'Reserved', 'SoldOut'].map((n) => [n.toLowerCase(), n]));
function availabilityUrl(v) {
  const word = String(fact(v) || '').replace(/^(?:https?:\/\/)?(?:www\.)?schema\.org\//i, '').replace(/\/$/, '');
  const name = AVAILABILITY.get(word.replace(/[\s_-]+/g, '').toLowerCase());
  return name && 'https://schema.org/' + name;
}

// provider/parentOrganization: reference the site Organization @id, never redeclare it. Same
// three-way rule already used for Article/VideoObject publisher (articles.js).
function orgRefOrFallback(plan) {
  const orgId = organizationId(plan);
  if (orgId) return { '@id': orgId };
  if (plan && plan.siteName) return { '@type': 'Organization', name: plan.siteName };
  return null;
}

// Per-page WebPage entity — or, when page.schemaType opts in, a Product/Service/LocalBusiness
// node built from page.schemaData. Ported concept (not code) from redblue's page_graph
// (packages/templates/redblue/templates/jsonld.py:182-237), with no fabricated defaults: redblue
// defaults currency to USD and availability to InStock; this never does (operator decision).
function pageLdObject(plan, page) {
  const url = pageUrl(plan.domain, page.path);
  const wp = { '@context': 'https://schema.org', '@type': 'WebPage', name: page.title || 'Page' };
  if (url) { wp.url = url; wp['@id'] = url + '#webpage'; }
  if (page.description) wp.description = page.description;
  const st = page.schemaType;
  const data = (page.schemaData && typeof page.schemaData === 'object') ? page.schemaData : {};
  const put = (node, key, v) => { if (v !== undefined) node[key] = v; };
  // A typed node names a real thing, so it never takes the "Page" fallback above: no name supplied, no name.
  const typed = st === 'Product' || st === 'Service' || st === 'LocalBusiness';
  if (typed) {
    delete wp.name;
    put(wp, 'name', fact(data.name) ?? fact(page.title));
  }

  if (st === 'Product') {
    wp['@type'] = 'Product';
    const brand = fact(data.brand), price = fact(data.price), currency = fact(data.currency);
    if (brand !== undefined) wp.brand = { '@type': 'Brand', name: brand };
    put(wp, 'sku', fact(data.sku));
    if (price !== undefined && currency !== undefined) {
      wp.offers = { '@type': 'Offer', price, priceCurrency: currency };
      put(wp.offers, 'availability', availabilityUrl(data.availability));
    }
  } else if (st === 'Service') {
    wp['@type'] = 'Service';
    const provider = orgRefOrFallback(plan);
    if (provider) wp.provider = provider;
    const areas = [].concat(data.areaServed).map(fact).filter((a) => a !== undefined);
    if (areas.length) wp.areaServed = areas;
  } else if (st === 'LocalBusiness') {
    wp['@type'] = 'LocalBusiness';
    const addrSrc = (data.address && typeof data.address === 'object') ? data.address : {};
    const addr = {};
    for (const k of ['streetAddress', 'addressLocality', 'addressRegion', 'postalCode', 'addressCountry']) {
      put(addr, k, fact(addrSrc[k]));
    }
    // schema.org also allows the address as plain text, so one written that way is kept.
    if (Object.keys(addr).length) wp.address = { '@type': 'PostalAddress', ...addr };
    else put(wp, 'address', fact(data.address));
    put(wp, 'telephone', fact(data.phone));
    const latitude = fact(data.latitude), longitude = fact(data.longitude);
    if (latitude !== undefined && longitude !== undefined) wp.geo = { '@type': 'GeoCoordinates', latitude, longitude };
    if (Array.isArray(data.openingHours)) {
      const hours = data.openingHours.map(fact).filter((h) => h !== undefined);
      if (hours.length) wp.openingHours = hours;
    } else put(wp, 'openingHours', fact(data.openingHours));
    const parent = orgRefOrFallback(plan);
    if (parent) wp.parentOrganization = parent;
  }

  // citation: schema.org has no such property on Product/Service/LocalBusiness — only the plain
  // WebPage branch gets it. Built from the page's sources section(s), valid-url rows only.
  if (!typed) {
    const citation = citationLdList(page);
    if (citation.length) wp.citation = citation;
  }

  return wp;
}

function canonicalUrl(plan, page) { return pageUrl(plan.domain, page.path); }

// Real schema.org Action vocabulary only — NOT a claim of WebMCP-spec compliance, which is a
// separate, evolving browser standard this does not implement.
// Conservative by design: only emits an Action when the page's plan.sections prove the site
// genuinely has that capability. Currently that's just a contact form/email → ContactAction.
// No ReserveAction/OrderAction/BookAction — a static generator can't verify those are real.
function actionLdObjects(plan, page) {
  const out = [];
  const sections = (page && page.sections) || [];
  const contact = sections.find((s) => s && s.type === 'contact');
  if (contact && typeof contact.email === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact.email)) {
    out.push({
      '@context': 'https://schema.org',
      '@type': 'ContactAction',
      target: 'mailto:' + contact.email,
      name: 'Contact ' + (plan.siteName || 'us'),
    });
  }
  return out;
}

// An answer section's heading and body as trimmed text ('' when there is none). The visible card
// (SECTIONS.answer in pipeline.js) and faqLdObject both read them here, so they cannot disagree about
// what the section says.
function answerParts(s) {
  const text = (v) => String(fact(v) ?? '');
  return { heading: text(s.heading), body: text(s.body) };
}

// The http(s)-only subset of safeHref's grammar (pipeline.js): anything this accepts, safeHref also
// accepts and never falls back to "#" for. aeo-emit.js cannot require pipeline.js (pipeline.js
// already requires aeo-emit.js the other way), so this is its own narrower check rather than a shared one.
// URL.canParse refuses an address with no site in it, such as "https://" on its own.
function isHttpUrl(v) {
  return typeof v === 'string' && /^https?:\/\//i.test(v) && !/[\s"'<>]/.test(v) && URL.canParse(v);
}

// A sources section's heading and cleaned items. Ported concept (not code) from redblue's
// Sources/Source blocks (packages/cms/redblue/cms/blocks.py:240-250). A row needs a title
// (fact() — text or a finite number) and/or a valid http(s) url; a row with neither is dropped.
// The visible list (SECTIONS.sources in pipeline.js) and the citation JSON-LD both read this, so
// they cannot disagree about which rows are real.
function sourceParts(s) {
  const heading = String(fact(s && s.heading) ?? '');
  const items = [];
  for (const raw of (Array.isArray(s && s.items) ? s.items : [])) {
    if (!raw || typeof raw !== 'object') continue;
    const title = fact(raw.title);
    const rawUrl = fact(raw.url);
    const url = rawUrl !== undefined && isHttpUrl(String(rawUrl)) ? String(rawUrl) : undefined;
    if (title === undefined && url === undefined) continue;
    items.push({ title, url });
  }
  return { heading, items };
}

// One source as markdown. A bracket in the title or address would otherwise end the link early.
function sourceMarkdown({ title, url }) {
  const text = String(title ?? url).replace(/[\\[\]]/g, '\\$&');
  return url === undefined ? text : `[${text}](${url.replace(/\(/g, '%28').replace(/\)/g, '%29')})`;
}

// schema.org citation entries for the page's WebPage node — every valid-url row, across every
// sources section on the page, in page order. Never a name when no title was given.
function citationLdList(page) {
  const out = [];
  for (const s of ((page && page.sections) || [])) {
    if (!s || s.type !== 'sources') continue;
    for (const it of sourceParts(s).items) {
      if (it.url === undefined) continue;
      out.push({ '@type': 'CreativeWork', ...(it.title !== undefined ? { name: String(it.title) } : {}), url: it.url });
    }
  }
  return out;
}

// schema.org FAQPage from the page's faq section(s) AND its answer section(s) (SECTIONS.answer in
// pipeline.js), walked in a single page-order pass so the two interleave exactly as they appear on
// the page — the same q/a pairs the visible markup renders, so the structured data can never drift
// from the page content. An answer section only contributes when its heading is a genuine question
// (ends with "?") — Google disallows a site-authored QAPage node entirely, so this folds answer
// sections into the page's one FAQPage instead of emitting a second node. Null when there is
// nothing to report (never emit an empty FAQPage).
function faqLdObject(page) {
  const qa = [];
  for (const s of ((page && page.sections) || [])) {
    if (!s) continue;
    if (s.type === 'faq' && Array.isArray(s.items)) {
      for (const it of s.items) {
        if (it && it.q && it.a) qa.push({ '@type': 'Question', name: String(it.q), acceptedAnswer: { '@type': 'Answer', text: String(it.a) } });
      }
    } else if (s.type === 'answer') {
      const { heading, body } = answerParts(s);
      if (body && heading.endsWith('?')) {
        qa.push({ '@type': 'Question', name: heading, acceptedAnswer: { '@type': 'Answer', text: body } });
      }
    }
  }
  if (!qa.length) return null;
  return { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: qa };
}

// schema.org Review nodes from the page's testimonials section(s) — ONE PER ITEM, and only for an
// item explicitly marked `verified === true` (strict equality: `undefined`, `false`, `"true"`, `1`,
// etc. are all unverified). Ported concept (not code) from redblue's Testimonial block
// (packages/cms/redblue/cms/blocks.py, cited in docs/web-studio-redblue-gap.md item 4e): "a
// Testimonial block that only becomes Review schema once a verified flag is set." The gate is the
// whole point of this feature — an unverified testimonial must never produce a Review node, the same
// conservative default actionLdObjects already uses ("no ReserveAction/OrderAction/BookAction — a
// static generator can't verify those are real").
function reviewLdObjects(plan, page) {
  const out = [];
  for (const s of ((page && page.sections) || [])) {
    if (!s || s.type !== 'testimonials' || !Array.isArray(s.items)) continue;
    for (const it of s.items) {
      if (!it || it.verified !== true) continue;
      const quote = fact(it.quote);
      if (quote === undefined) continue;
      const node = { '@context': 'https://schema.org', '@type': 'Review', reviewBody: String(quote) };
      const name = fact(it.name);
      if (name !== undefined) node.author = { '@type': 'Person', name: String(name) };
      const itemReviewed = orgRefOrFallback(plan);
      if (itemReviewed) node.itemReviewed = itemReviewed;
      const n = Number(it.rating);
      if (Number.isInteger(n) && n >= 1 && n <= 5) {
        node.reviewRating = { '@type': 'Rating', ratingValue: n, bestRating: 5, worstRating: 1 };
      }
      out.push(node);
    }
  }
  return out;
}

// /llms.txt — a curated content map answer engines can read to navigate the site.
function llmsTxt(plan) {
  const lines = [`# ${plan.siteName || 'Site'}`, ''];
  const home = (plan.pages || []).find((p) => p.path === '/') || (plan.pages || [])[0];
  if (home && home.description) lines.push(`> ${home.description}`, '');
  lines.push('## Pages', '');
  for (const p of (plan.pages || [])) {
    const link = pageUrl(plan.domain, p.path) || p.path;
    lines.push(`- [${p.title || p.path}](${link})${p.description ? ': ' + p.description : ''}`);
  }
  lines.push('', '## Knowledge', '', `- [Agent-ready knowledge bundle](${(siteUrl(plan.domain) || '') + '/knowledge/index.md'}): Open Knowledge Format (OKF) bundle describing this site — machine-readable concepts for AI agents.`);
  return lines.join('\n') + '\n';
}

// /knowledge/ — an Open Knowledge Format (OKF v0.1) bundle: the agent-ready description of the
// site. Deterministic and zero-token, built from the plan like every other emitter here. Concepts:
// index.md (the Website), one concept per page, and — when the plan carries provenance — a
// provenance concept pointing at the signed sidecar. Returns [{relPath, fm, body}] for lib/okf.
function okfBundle(plan, meta = {}) {
  const now = new Date().toISOString();
  const site = siteUrl(plan.domain);
  const pageRel = (p) => 'pages' + (p === '/' || !p ? '/home' : '/' + String(p).replace(/^\/+/, '').replace(/\//g, '-')) + '.md';
  const files = [];

  const pageLines = (plan.pages || []).map((p) => `- [${p.title || p.path}](/${pageRel(p.path)})${p.description ? ' — ' + p.description : ''}`);
  files.push({
    relPath: 'index.md',
    fm: { type: 'Website', title: plan.siteName || 'Site', description: ((plan.pages || [])[0] || {}).description || '', resource: site || undefined, tags: ['website', 'okf'], timestamp: now },
    body: `# ${plan.siteName || 'Site'}\n\nThis is an Open Knowledge Format (OKF) bundle describing this website for AI agents.\n\n## Pages\n\n${pageLines.join('\n')}\n${plan.provenance ? '\n## Provenance\n\n- [Content provenance](/provenance.md) — how this site was generated and how to verify it.\n' : ''}`,
  });

  for (const p of (plan.pages || [])) {
    const m = (meta && meta[p.path]) || {};
    const sectionLines = [];
    for (const s of (Array.isArray(p.sections) ? p.sections : [])) {
      if (s.type === 'sources') {
        // Same rule as the page: no usable rows, no heading either.
        const { heading, items } = sourceParts(s);
        if (!items.length) continue;
        if (heading) sectionLines.push(`## ${heading}`, '');
        sectionLines.push(...items.map((it) => `- ${sourceMarkdown(it)}`), '');
        continue;
      }
      if (s.heading) sectionLines.push(`## ${s.heading}`, '');
      if (s.subheading) sectionLines.push(s.subheading, '');
      if (s.body) sectionLines.push(String(s.body), '');
      if (Array.isArray(s.items)) {
        for (const it of s.items) {
          if (it.q && it.a) sectionLines.push(`- **${it.q}** ${it.a}`);                                             // faq
          else if (it.quote) sectionLines.push(`- "${it.quote}" — ${[it.name, it.role].filter(Boolean).join(', ')}`); // testimonials
          else if (it.price) sectionLines.push(`- **${it.name || ''}**: ${it.price}${it.period ? ' ' + it.period : ''}${Array.isArray(it.features) && it.features.length ? ' — ' + it.features.join(', ') : ''}`); // pricing
          else if (it.value && it.label) sectionLines.push(`- **${it.value}** ${it.label}`);                          // stats
          else if (it.bio || it.role) sectionLines.push(`- **${it.name || it.title || ''}**${it.role ? ` (${it.role})` : ''}${it.bio ? ': ' + it.bio : ''}`); // team
          else sectionLines.push(`- **${it.title || it.name || ''}**${it.body ? ': ' + it.body : ''}`);               // features/steps
        }
        sectionLines.push('');
      }
      if (s.email) sectionLines.push(`Contact: ${s.email}`, '');
    }
    files.push({
      relPath: pageRel(p.path),
      fm: { type: 'Web Page', title: m.title || p.title || p.path, description: m.description || p.description || '', resource: pageUrl(plan.domain, p.path) || undefined, timestamp: now },
      body: sectionLines.join('\n') || `# ${p.title || p.path}`,
    });
  }

  if (plan.provenance && plan.provenance.generatedAt) {
    files.push({
      relPath: 'provenance.md',
      fm: { type: 'Provenance', title: 'Content provenance', description: 'AI-generation disclosure and integrity credential for this site.', resource: site ? site + '/.well-known/aios-provenance.json' : undefined, timestamp: now },
      body: `# Content provenance\n\nThis site was generated by AI OS Web Studio on ${plan.provenance.generatedAt}. An Ed25519-signed provenance sidecar binding the homepage content hash is served at \`/.well-known/aios-provenance.json\`. The JSON-LD disclosure on each page is informational; the signed sidecar is the integrity artifact.`,
    });
  }
  return files;
}

// /robots.txt — allow everyone + explicitly allow the AI crawlers (so answer engines can cite).
function robotsTxt(plan) {
  const url = siteUrl(plan.domain);
  let out = 'User-agent: *\nAllow: /\n\n' + generateRobotsAllowlist();
  if (url) out += `\nSitemap: ${url}/sitemap.xml\n`;
  return out;
}

// /sitemap.xml — only when a domain is known (loc requires absolute URLs).
function sitemapXml(plan) {
  const url = siteUrl(plan.domain);
  if (!url) return '';
  const urls = (plan.pages || []).map((p) => `  <url><loc>${xesc(pageUrl(plan.domain, p.path))}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

module.exports = { siteLdObjects, pageLdObject, canonicalUrl, organizationId, llmsTxt, robotsTxt, sitemapXml, xesc, provenanceSidecar, actionLdObjects, faqLdObject, reviewLdObjects, answerParts, sourceParts, okfBundle };
