// tools/test-jsonld-ids.js
// Stable @ids for the Organization/WebSite/WebPage JSON-LD nodes, and the Article/VideoObject
// nodes in articles.js referencing them by @id instead of redeclaring fresh copies. See
// docs/web-studio-redblue-gap.md item 1a.
'use strict';
const assert = require('assert');
const A = require('../lib/web-studio/articles');
const aeoEmit = require('../lib/web-studio/aeo-emit');
const { t, finish } = require('./test-util').makeRunner();
const NOW = '2026-09-18T00:00:00.000Z';

console.log('jsonld-ids');

const entry = (a) => A.normalizeArticle(a, { now: NOW });
const YT = 'dQw4w9WgXcQ';

function basePlan(extra = {}) {
  return {
    siteName: 'Demo',
    domain: 'x.com',
    pages: [
      { path: '/', title: 'Home', sections: [] },
      { path: '/about', title: 'About', sections: [] },
    ],
    articles: [
      entry({ title: 'One' }),
      entry({ title: 'Talk', kind: 'video', youtubeId: YT }),
    ],
    ...extra,
  };
}

t('Organization @id is identical across pages', () => {
  const plan = basePlan();
  const orgId = aeoEmit.organizationId(plan);
  assert.ok(orgId, 'organizationId returned nothing for a plan with a domain');
  const [org1] = aeoEmit.siteLdObjects(plan);
  const [org2] = aeoEmit.siteLdObjects(plan);
  assert.strictEqual(org1['@id'], orgId);
  assert.strictEqual(org2['@id'], orgId);
  assert.strictEqual(org1['@id'], org2['@id'], 'Organization @id drifted between pages of the same plan');
});

t('Article publisher is an @id reference to the site Organization, not a redeclared object', () => {
  const plan = basePlan();
  const orgId = aeoEmit.organizationId(plan);
  const page = A.expandArticlePages(plan).pages.find((p) => p.path === '/article/one');
  const ld = page.extraLd[0];
  assert.deepStrictEqual(ld.publisher, { '@id': orgId });
  assert.ok(!('name' in ld.publisher), 'publisher was redeclared with a name instead of referenced by @id');
});

t('VideoObject publisher is an @id reference to the site Organization, not a redeclared object', () => {
  const plan = basePlan();
  const orgId = aeoEmit.organizationId(plan);
  const page = A.expandArticlePages(plan).pages.find((p) => p.path === '/video/talk');
  const ld = page.extraLd[0];
  assert.deepStrictEqual(ld.publisher, { '@id': orgId });
  assert.ok(!('name' in ld.publisher), 'publisher was redeclared with a name instead of referenced by @id');
});

t("Article mainEntityOfPage resolves to the article's own real WebPage @id", () => {
  const plan = basePlan();
  const page = A.expandArticlePages(plan).pages.find((p) => p.path === '/article/one');
  const wpId = aeoEmit.pageLdObject(plan, page)['@id'];
  assert.ok(wpId, 'pageLdObject produced no @id');
  assert.strictEqual(page.extraLd[0].mainEntityOfPage['@id'], wpId);
});

t('with no plan.domain, publisher stays the old inline Organization object and there is no mainEntityOfPage', () => {
  const plan = basePlan({ domain: undefined });
  const page = A.expandArticlePages(plan).pages.find((p) => p.path === '/article/one');
  const ld = page.extraLd[0];
  assert.deepStrictEqual(ld.publisher, { '@type': 'Organization', name: 'Demo' });
  assert.ok(!('mainEntityOfPage' in ld), 'mainEntityOfPage referenced a page with no real URL');
  assert.ok(!('url' in ld), 'url emitted with no domain');
});

t('the video entry URL (and therefore its JSON-LD url) carries the trailing slash', () => {
  const plan = basePlan();
  const page = A.expandArticlePages(plan).pages.find((p) => p.path === '/video/talk');
  assert.strictEqual(page.extraLd[0].url, 'https://x.com/video/talk/');
});

finish();
