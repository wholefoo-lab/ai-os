// tools/test-aeo-emit.js
// pageLdObject's optional page.schemaType ('Product' | 'Service' | 'LocalBusiness') branches, plus
// the no-schemaType default staying byte-identical to today. See docs/web-studio-redblue-gap.md 1b.
'use strict';
const assert = require('assert');
const aeoEmit = require('../lib/web-studio/aeo-emit');
const { t, finish } = require('./test-util').makeRunner();

console.log('aeo-emit');

function basePlan(extra = {}) {
  return {
    siteName: 'Demo',
    domain: 'x.com',
    pages: [{ path: '/', title: 'Home', sections: [] }],
    ...extra,
  };
}

// ---- default (no schemaType) ----

t('default page with a domain is a plain WebPage, byte-identical to today', () => {
  const plan = basePlan();
  const page = { path: '/about', title: 'About', description: 'About us' };
  assert.deepStrictEqual(aeoEmit.pageLdObject(plan, page), {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: 'About',
    url: 'https://x.com/about/',
    '@id': 'https://x.com/about/#webpage',
    description: 'About us',
  });
});

t('default page with no domain omits url/@id', () => {
  const plan = basePlan({ domain: undefined });
  const page = { path: '/about', title: 'About' };
  assert.deepStrictEqual(aeoEmit.pageLdObject(plan, page), {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: 'About',
  });
});

// ---- Product ----

t('Product: brand + sku + price + currency supplied, no availability key', () => {
  const plan = basePlan();
  const page = { path: '/p', title: 'Widget', schemaType: 'Product', schemaData: { brand: 'Acme', sku: 'W-1', price: 19.99, currency: 'USD' } };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.strictEqual(ld['@type'], 'Product');
  assert.deepStrictEqual(ld.brand, { '@type': 'Brand', name: 'Acme' });
  assert.strictEqual(ld.sku, 'W-1');
  assert.deepStrictEqual(ld.offers, { '@type': 'Offer', price: 19.99, priceCurrency: 'USD' });
  assert.ok(!('availability' in ld.offers));
});

t('Product: price 0 + currency still produces an offer (0 is a value)', () => {
  const plan = basePlan();
  const page = { path: '/p', title: 'Free thing', schemaType: 'Product', schemaData: { price: 0, currency: 'USD' } };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.ok(ld.offers, 'offers missing for price 0');
  assert.strictEqual(ld.offers.price, 0);
});

t('Product: price without currency produces no offers key', () => {
  const plan = basePlan();
  const page = { path: '/p', title: 'Widget', schemaType: 'Product', schemaData: { price: 10 } };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.ok(!('offers' in ld));
});

t('Product: currency without price produces no offers key', () => {
  const plan = basePlan();
  const page = { path: '/p', title: 'Widget', schemaType: 'Product', schemaData: { currency: 'USD' } };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.ok(!('offers' in ld));
});

t('Product: availability "OutOfStock" normalizes to the fully-qualified form', () => {
  const plan = basePlan();
  const page = { path: '/p', title: 'Widget', schemaType: 'Product', schemaData: { price: 5, currency: 'USD', availability: 'OutOfStock' } };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.strictEqual(ld.offers.availability, 'https://schema.org/OutOfStock');
});

t('Product: padded fully-qualified availability normalizes identically', () => {
  const plan = basePlan();
  const page = { path: '/p', title: 'Widget', schemaType: 'Product', schemaData: { price: 5, currency: 'USD', availability: '  https://schema.org/OutOfStock  ' } };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.strictEqual(ld.offers.availability, 'https://schema.org/OutOfStock');
});

t('Product: no schemaData at all gives a bare Product node', () => {
  const plan = basePlan();
  const page = { path: '/p', title: 'Widget', schemaType: 'Product' };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.ok(!('brand' in ld) && !('sku' in ld) && !('offers' in ld));
});

// ---- Service ----

t('Service: provider is an @id reference to the Organization, never redeclared', () => {
  const plan = basePlan();
  const orgId = aeoEmit.organizationId(plan);
  const page = { path: '/s', title: 'Plumbing', schemaType: 'Service', schemaData: { areaServed: ['Boston'] } };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.deepStrictEqual(ld.provider, { '@id': orgId });
  assert.ok(!('name' in ld.provider), 'provider was redeclared with a name instead of referenced by @id');
});

t('Service: no domain but a siteName falls back to an inline Organization', () => {
  const plan = basePlan({ domain: undefined });
  const page = { path: '/s', title: 'Plumbing', schemaType: 'Service' };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.deepStrictEqual(ld.provider, { '@type': 'Organization', name: 'Demo' });
});

t('Service: no domain and no siteName omits provider entirely', () => {
  const plan = basePlan({ domain: undefined, siteName: undefined });
  const page = { path: '/s', title: 'Plumbing', schemaType: 'Service' };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.ok(!('provider' in ld));
});

t('Service: areaServed filters out blank/null entries', () => {
  const plan = basePlan();
  const page = { path: '/s', title: 'Plumbing', schemaType: 'Service', schemaData: { areaServed: ['', 'Boston', null] } };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.deepStrictEqual(ld.areaServed, ['Boston']);
});

t('Service: areaServed entirely blank gives no areaServed key', () => {
  const plan = basePlan();
  const page = { path: '/s', title: 'Plumbing', schemaType: 'Service', schemaData: { areaServed: ['', null] } };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.ok(!('areaServed' in ld));
});

// ---- LocalBusiness ----

t('LocalBusiness: full schemaData, including latitude 0 still building geo', () => {
  const plan = basePlan();
  const page = {
    path: '/biz', title: 'Fallback Name', schemaType: 'LocalBusiness',
    schemaData: {
      name: 'My Shop',
      address: { streetAddress: '1 Main St', addressLocality: 'Boston', addressRegion: 'MA', postalCode: '02101', addressCountry: 'US' },
      phone: '+1-555-0100',
      latitude: 0,
      longitude: -71.06,
      openingHours: 'Mo-Fr 09:00-17:00',
    },
  };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.strictEqual(ld.name, 'My Shop');
  assert.deepStrictEqual(ld.address, { '@type': 'PostalAddress', streetAddress: '1 Main St', addressLocality: 'Boston', addressRegion: 'MA', postalCode: '02101', addressCountry: 'US' });
  assert.strictEqual(ld.telephone, '+1-555-0100');
  assert.deepStrictEqual(ld.geo, { '@type': 'GeoCoordinates', latitude: 0, longitude: -71.06 });
  assert.strictEqual(ld.openingHours, 'Mo-Fr 09:00-17:00');
  assert.deepStrictEqual(ld.parentOrganization, { '@id': aeoEmit.organizationId(plan) });
});

t('LocalBusiness: blank latitude (dynamic-page substitution shape) omits geo entirely', () => {
  const plan = basePlan();
  const page = { path: '/biz', title: 'Shop', schemaType: 'LocalBusiness', schemaData: { latitude: '', longitude: '40.1' } };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.ok(!('geo' in ld));
});

t('LocalBusiness: no data.name falls back to page.title', () => {
  const plan = basePlan();
  const page = { path: '/biz', title: 'Fallback Name', schemaType: 'LocalBusiness' };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.strictEqual(ld.name, 'Fallback Name');
});

t('LocalBusiness: no domain and no siteName omits parentOrganization entirely, not {@id: null}', () => {
  const plan = basePlan({ domain: undefined, siteName: undefined });
  const page = { path: '/biz', title: 'Shop', schemaType: 'LocalBusiness' };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.ok(!('parentOrganization' in ld));
});

t('LocalBusiness: partial address keeps only the supplied sub-key', () => {
  const plan = basePlan();
  const page = { path: '/biz', title: 'Shop', schemaType: 'LocalBusiness', schemaData: { address: { streetAddress: 'x' } } };
  const ld = aeoEmit.pageLdObject(plan, page);
  assert.deepStrictEqual(ld.address, { '@type': 'PostalAddress', streetAddress: 'x' });
});

// ---- only supplied facts, written cleanly (what the first version got wrong) ----

const ld = (schemaType, schemaData, page = {}) => aeoEmit.pageLdObject(basePlan(), { path: '/x', title: 'T', schemaType, schemaData, ...page });

t('availability: every usual way of writing a real value gives the same address', () => {
  for (const v of ['OutOfStock', 'outofstock', 'Out Of Stock', 'out-of-stock', 'https://schema.org/OutOfStock/', 'http://www.schema.org/OutOfStock', 'schema.org/OutOfStock']) {
    assert.strictEqual(ld('Product', { price: 5, currency: 'USD', availability: v }).offers.availability, 'https://schema.org/OutOfStock', v);
  }
});

t('availability: anything else is left out, and the offer stays', () => {
  for (const v of ['banana', 'https://schema.org/', 'constructor', '', {}, 1, null]) {
    assert.deepStrictEqual(ld('Product', { price: 5, currency: 'USD', availability: v }).offers, { '@type': 'Offer', price: 5, priceCurrency: 'USD' }, String(v));
  }
});

t('a typed node with no supplied name has no name, never "Page"', () => {
  for (const type of ['Product', 'Service', 'LocalBusiness']) {
    for (const title of ['', '  ', undefined]) assert.ok(!('name' in ld(type, { name: '' }, { title })), type);
    assert.strictEqual(ld(type, { name: ' Real ' }).name, 'Real');
    assert.strictEqual(ld(type, {}).name, 'T');
  }
  assert.strictEqual(aeoEmit.pageLdObject(basePlan(), { path: '/x' }).name, 'Page', 'the plain WebPage changed');
});

t('supplied text is trimmed, and a non-fact is not published', () => {
  const p = ld('Product', { brand: {}, sku: false, price: ' 19 ', currency: ' USD ' });
  assert.ok(!('brand' in p) && !('sku' in p));
  assert.deepStrictEqual(p.offers, { '@type': 'Offer', price: '19', priceCurrency: 'USD' });
  assert.deepStrictEqual(ld('Service', { areaServed: ' Boston ' }).areaServed, ['Boston']);
});

t('LocalBusiness: blank opening hours are dropped, and a plain-text address is kept', () => {
  assert.deepStrictEqual(ld('LocalBusiness', { openingHours: ['Mo-Fr 09:00-17:00', ''] }).openingHours, ['Mo-Fr 09:00-17:00']);
  assert.ok(!('openingHours' in ld('LocalBusiness', { openingHours: ['', ' '] })));
  assert.strictEqual(ld('LocalBusiness', { address: ' 1 Main St ' }).address, '1 Main St');
  assert.ok(!('address' in ld('LocalBusiness', { address: { streetAddress: ' ' } })));
  assert.ok(!('geo' in ld('LocalBusiness', { latitude: '  ', longitude: 1 })));
});

t('a dataset row with nothing filled in publishes nothing invented (through the real page expansion)', () => {
  const { expandDynamicPages } = require('../lib/web-studio/pipeline');
  const [page] = expandDynamicPages({ pages: [], dynamic: { pathPrefix: 'shops', items: [{ slug: 'boston' }],
    template: { title: '{{name}}', schemaType: 'LocalBusiness', schemaData: { name: '{{name}}', phone: '{{phone}}', latitude: '{{lat}}', longitude: '{{lng}}', openingHours: ['{{h}}'], address: { streetAddress: '{{street}}' } } } } }).pages;
  assert.deepStrictEqual(aeoEmit.pageLdObject(basePlan(), page), {
    '@context': 'https://schema.org', '@type': 'LocalBusiness', url: 'https://x.com/shops/boston/',
    '@id': 'https://x.com/shops/boston/#webpage', parentOrganization: { '@id': aeoEmit.organizationId(basePlan()) },
  });
});

// ---- reviewLdObjects (docs/web-studio-redblue-gap.md item 4e) ----
// Testimonial `verified` flag gates Review JSON-LD — the whole point is the gate, so most cases here
// prove the NEGATIVE: no Review without it.

t('verified:true + quote/name -> one Review node with reviewBody, author.name, itemReviewed', () => {
  const plan = basePlan();
  const page = { path: '/', sections: [{ type: 'testimonials', items: [{ quote: 'Great work', name: 'Ann Lee', verified: true }] }] };
  const out = aeoEmit.reviewLdObjects(plan, page);
  assert.strictEqual(out.length, 1);
  assert.deepStrictEqual(out[0], {
    '@context': 'https://schema.org', '@type': 'Review', reviewBody: 'Great work',
    author: { '@type': 'Person', name: 'Ann Lee' },
    itemReviewed: { '@id': aeoEmit.organizationId(plan) },
  });
});

t('verified absent, verified:false, and verified:"true" (string) all produce zero Review nodes', () => {
  for (const verified of [undefined, false, 'true']) {
    const page = { path: '/', sections: [{ type: 'testimonials', items: [{ quote: 'Great work', name: 'Ann Lee', verified }] }] };
    assert.deepStrictEqual(aeoEmit.reviewLdObjects(basePlan(), page), [], `verified=${JSON.stringify(verified)}`);
  }
});

t('a page with one verified and one unverified testimonial emits exactly one Review, for the verified one', () => {
  const page = { path: '/', sections: [{ type: 'testimonials', items: [
    { quote: 'Unverified quote', name: 'Bob', verified: false },
    { quote: 'Verified quote', name: 'Ann', verified: true },
  ] }] };
  const out = aeoEmit.reviewLdObjects(basePlan(), page);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].reviewBody, 'Verified quote');
});

t('rating: 4 -> reviewRating.ratingValue === 4; 0, 6, "five", and absent all omit reviewRating but keep the Review', () => {
  const mk = (rating) => aeoEmit.reviewLdObjects(basePlan(), { path: '/', sections: [{ type: 'testimonials', items: [{ quote: 'Q', name: 'N', verified: true, rating }] }] })[0];
  assert.strictEqual(mk(4).reviewRating.ratingValue, 4);
  assert.deepStrictEqual(mk(4).reviewRating, { '@type': 'Rating', ratingValue: 4, bestRating: 5, worstRating: 1 });
  for (const rating of [0, 6, 'five', undefined]) {
    const node = mk(rating);
    assert.ok(!('reviewRating' in node), `rating=${JSON.stringify(rating)}`);
    assert.strictEqual(node.reviewBody, 'Q');
  }
});

t('a verified item with no usable quote contributes nothing', () => {
  for (const quote of ['', '  ', null, undefined]) {
    const page = { path: '/', sections: [{ type: 'testimonials', items: [{ quote, name: 'Ann', verified: true }] }] };
    assert.deepStrictEqual(aeoEmit.reviewLdObjects(basePlan(), page), [], `quote=${JSON.stringify(quote)}`);
  }
});

t('a page with no testimonials section at all returns [], not a throw', () => {
  assert.deepStrictEqual(aeoEmit.reviewLdObjects(basePlan(), { path: '/', sections: [{ type: 'hero', heading: 'Hi' }] }), []);
  assert.deepStrictEqual(aeoEmit.reviewLdObjects(basePlan(), { path: '/' }), []);
  assert.deepStrictEqual(aeoEmit.reviewLdObjects(basePlan(), {}), []);
});

t('no name -> no author key; no domain/siteName -> no itemReviewed key', () => {
  const page = { path: '/', sections: [{ type: 'testimonials', items: [{ quote: 'Q', verified: true }] }] };
  const node = aeoEmit.reviewLdObjects(basePlan(), page)[0];
  assert.ok(!('author' in node));
  const bare = aeoEmit.reviewLdObjects({}, { path: '/', sections: [{ type: 'testimonials', items: [{ quote: 'Q', name: 'N', verified: true }] }] })[0];
  assert.ok(!('itemReviewed' in bare));
});

finish();
