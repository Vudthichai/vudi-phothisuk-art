import { bundleMargin } from '../server/commerce/studio-bundles.mjs';
import { contribution } from '../server/commerce/studio-promotion-margin.mjs';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import test from 'node:test';
import launchPolicy from '../server/commerce/studio-policy.json' with { type: 'json' };
import catalog from '../server/commerce/studio-catalog.json' with { type: 'json' };
import { artworkMasters, artworkReference, maxArtworkBytes, signArtwork } from '../server/commerce/studio-artwork.mjs';
import { createHandler } from '../netlify/functions/studio-print.mjs';

import { createArtworkUploader } from './upload-studio-masters.mjs';

import { checkVariant } from '../server/commerce/studio-api.mjs';
import { studioConfig } from '../server/commerce/studio-config.mjs';
import { destinationSupplierQuote } from '../server/commerce/studio-finance.mjs';
const base = 'https://vudiphothisukart.com';
const preview = 'https://deploy-preview-199--vudi-phothisuk-art.netlify.app';
const env = {
  STUDIO_MODE: 'live',
  SQUARE_ACCESS_TOKEN: 'fixture', SQUARE_WEBHOOK_SIGNATURE_KEY: 'webhook-fixture',
  STUDIO_ADMIN_TOKEN: '1'.repeat(64), STUDIO_MASTER_KEY: '2'.repeat(64), PRODIGI_API_KEY: 'live_fixture',
};
const rate = { shippingCents: { '9x12': 799, '12x16': 799 },
  approvedSupplierCents: { '9x12': 2000, '12x16': 2000 }, taxBps: 700, taxShipping: true };
const policy = {
  square: { locationId: 'location', merchantId: 'merchant' },
  origins: { 'live-test': preview, live: base }, testRun: 'fixture-first',
  limits: { customerCents: 15000, supplierCents: 3500 }, destinations: { 'PA-15201': rate },
};

const prodigiVariants = {
  'GLOBAL-PAP-9X12': {
    sku: 'GLOBAL-PAP-9X12', name: 'Photographic Art Print 23x31cm / 9x12"',
    attributes: { paperType: 'lpp', substrateWeight: '240gsm' },
    dimensions: { width: { in: 9.02 }, height: { in: 12.01 } },
    printAreas: [{ name: 'default', required: true, widthMm: 229, heightMm: 305, recommendedDpi: 300 }],
    shipsTo: ['Worldwide'],
  },
  'GLOBAL-PAP-12X16': {
    sku: 'GLOBAL-PAP-12X16', name: 'Photographic Art Print, 240gsm, 30x40cm / 12x16"',
    attributes: { paperType: 'lpp', substrateWeight: '240gsm' },
    dimensions: { width: { in: 12 }, height: { in: 16 } },
    printAreas: [{ name: 'default', required: true, widthMm: 304.8, heightMm: 406.4, recommendedDpi: 300 }],
    shipsTo: ['Worldwide'],
  },
};

function fixture(overrides = {}, context = 'production', launchPolicy = policy) {
  const deployContext = context ? { deploy: { context } } : {};
  const origin = context === 'deploy-preview' ? preview : base;
  const endpoint = origin + '/api/studio-print/';
  const diagnostics = [];
  const providerDiagnostics = [];
  const records = new Map();
  const orders = new Map();
  const attempts = new Map();
  const payments = new Map();
  const drafts = new Map();
  const draftCalls = [];
  const purchases = [];
  let analyticsDown = false;
  let submits = 0;
  let failDraft = false;
  let served = 0;
  const image = new Uint8Array([255, 216, 255, 217]);
  const masters = new Map(Object.values(artworkMasters).map(master => [master.key, {
    metadata: { sha256: master.sha256, bytes: image.length },
  }]));
  const artworkStore = {
    async getMetadata(key) { return masters.get(key) ?? null; },
    async getWithMetadata(key, { type }) {
      assert.equal(type, 'stream');
      served++;
      const entry = masters.get(key);
      return entry && { ...entry, data: new Blob([image]).stream() };
    },
  };
  let invalidVariant = false;
  let quoteCurrency = 'USD';
  let quoteFailure = false;
  let catalogueUnauthorized = false;
  const store = {
    async list({ prefix }) {
      return { blobs: [...records.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })) };
    },
    async get(id) { return records.get(id)?.data ?? null; },
    async getWithMetadata(id) { return structuredClone(records.get(id) ?? null); },
    async setJSON(id, data, { onlyIfNew, onlyIfMatch } = {}) {
      const previous = records.get(id);
      if ((onlyIfNew && previous) || (onlyIfMatch && onlyIfMatch !== previous?.etag)) return { modified: false };
      const etag = randomUUID();
      records.set(id, { data: structuredClone(data), etag });
      return { modified: true, etag };
    },
  };
  function priceOrder(order) {
    const subtotal = order.line_items.reduce((sum, line) => sum + Number(line.quantity) * line.base_price_money.amount, 0);
    const shipping = order.service_charges?.[0]?.amount_money.amount ?? 0;
    const tax = Math.round((subtotal + (order.service_charges?.[0]?.taxable ? shipping : 0)) *
      Number(order.taxes?.[0]?.percentage ?? 0) / 100);
    return { ...order, total_tax_money: { currency: 'USD', amount: tax },
      total_money: { currency: 'USD', amount: subtotal + shipping + tax } };
  }
  let destinationShipping = 1285;
  let consolidateQuote = false;
  let splitShipment = false;
  let destinationOptions = [{ method: 'standard' }];
  let county = '42003';
  let badQuoteLineId = false;
  let rejectMuseum = false;
  const fetcher = async (address, init) => {
    const url = new URL(address);
    const body = init.body && JSON.parse(init.body);
    if (url.hostname === 'www.google-analytics.com') {
      assert.equal(url.pathname, '/mp/collect');
      purchases.push(body);
      if (analyticsDown) throw new Error('mock analytics timeout');
      return new Response(null, { status: 204 });
    }
    if (url.hostname === 'connect.squareup.com') {
      assert.equal(init.headers.Authorization, 'Bearer fixture');
      if (url.pathname === '/v2/online-checkout/payment-links') {
        if (attempts.has(body.idempotency_key)) return Response.json(attempts.get(body.idempotency_key));
        assert.equal(body.checkout_options.ask_for_shipping_address, false);
        const id = 'order-' + (orders.size + 1);
        const order = priceOrder({ ...body.order, id });
        orders.set(id, order);
        const result = { payment_link: { id: 'link-' + id, order_id: id, url: `https://square.link/u/${id}` } };
        attempts.set(body.idempotency_key, result);
        return Response.json(result);
      }
      if (url.pathname === '/v2/orders/calculate') return Response.json({ order: priceOrder(body.order) });
      if (url.pathname === '/v2/locations/location') {
        return Response.json({ location: { id: 'location', country: 'US', currency: 'USD', status: 'ACTIVE', merchant_id: 'merchant' } });
      }
      if (url.pathname === '/v2/merchants/merchant') return Response.json({ merchant: { id: 'merchant', status: 'ACTIVE', country: 'US', currency: 'USD', main_location_id: 'location' } });
      if (url.pathname.startsWith('/v2/orders/')) return Response.json({ order: orders.get(url.pathname.split('/').at(-1)) });
      if (url.pathname.startsWith('/v2/payments/')) return Response.json({ payment: payments.get(url.pathname.split('/').at(-1)) });
    }
    if (url.href === 'https://api.prodigi.com/v4.0/quotes') {
      assert.equal(init.headers['X-API-Key'], 'fixture');
      assert.equal(body.destinationCountryCode, 'US');
      assert.equal(body.currencyCode, 'USD');
      assert.equal(body.shippingMethod, 'Standard');
      if (quoteFailure) return new Response('sensitive upstream body fixture', { status: quoteFailure === true ? 503 : quoteFailure });
      const [{ sku, copies, assets }] = body.items;
      assert.deepEqual(assets, [{ printArea: 'default' }]);
      assert(Object.values(catalog.variants).includes(sku));
      const price = sku.endsWith('9X12') ? 450 : 650;
      return Response.json({ outcome: 'Created', quotes: [{
        shipmentMethod: 'Standard',
        costSummary: { items: { amount: (price * copies / 100).toFixed(2), currency: quoteCurrency },
          shipping: { amount: ((799 + (copies - 1) * 100) / 100).toFixed(2), currency: quoteCurrency } },
        items: [{ id: 'qit_fixture', sku, copies }],
        shipments: [{ items: ['qit_fixture'], fulfillmentLocation: { countryCode: 'US' } }],
      }] });
    }
    if (url.hostname === 'geocoding.geo.census.gov') {
      assert.equal(url.pathname, '/geocoder/geographies/address');
      const state = url.searchParams.get('state');
      const zip = url.searchParams.get('zip');
      const matchedCounty = { '15213': '42003', '19130': '42101', '19106': '42101', '17101': '42043' }[zip] ?? county;
      const match = state === 'PA' ? matchedCounty && !(rejectMuseum && zip === '19130') : zip === '90012';
      return Response.json({ result: { addressMatches: match ? [{
        addressComponents: { state, zip },
        geographies: { Counties: [{ GEOID: matchedCounty }] },
      }] : [] } });
    }
    if (url.href === 'https://api.prodigi.com/v5/quotes/order') {
      assert.equal(init.headers['X-API-Key'], 'live_fixture');
      assert.equal(body.shippingMethod, 'standard');
      assert.notEqual(body.shippingAddress.line2, '');
      if (quoteFailure) return new Response('sensitive upstream response fixture', { status: 503 });
      assert(['PA', 'CA'].includes(body.shippingAddress.stateOrCounty));
      const usd = cents => ({ amount: (cents / 100).toFixed(2), currency: 'USD' });
      const requested = consolidateQuote ? [...new Set(body.items.map(item => item.catalogueVariantId))].map(sku => ({
        catalogueVariantId: sku, quantity: body.items.filter(item => item.catalogueVariantId === sku)
          .reduce((total, item) => total + item.quantity, 0),
      })).reverse() : body.items;
      const lineItems = requested.map((item, index) => {
        const unit = item.catalogueVariantId.endsWith('9X12') ? 1300 : 1400;
        return { id: badQuoteLineId ? null : 'line-' + index, ...item, unitPrice: usd(unit), lineTotal: usd(unit * item.quantity) };
      });
      const production = lineItems.reduce((sum, item) => sum + Math.round(Number(item.lineTotal.amount) * 100), 0);
      return Response.json({ data: {
        lineItems, shipments: (splitShipment ? lineItems.map(item => [item]) : [lineItems]).map(group => ({
          itemIds: group.map(item => item.id), fulfillmentLocation: { countryCode: 'US', labCode: 'prodigi_us' },
        })),
        shippingOptions: destinationOptions,
        items: usd(production), shipping: usd(destinationShipping), tax: usd(180),
        total: usd(production + 180 + destinationShipping),
      } });
    }
    if (url.hostname === 'api.prodigi.com') {
      assert.equal(init.headers['X-API-Key'], 'live_fixture');
      if (url.pathname.startsWith('/v5/catalogue/variants/')) {
        if (catalogueUnauthorized) return new Response('sensitive upstream body fixture', { status: 401 });
        const sku = url.pathname.split('/').at(-1);
        const data = structuredClone(prodigiVariants[sku]);
        if (invalidVariant) data.attributes.paperType = 'matte';
        return Response.json({ data });
      }
      if (url.pathname === '/v5/orders') {
        draftCalls.push(body);
        if (failDraft) return new Response(null, { status: 503 });
        const key = init.headers['Idempotency-Key'];
        assert.equal(key.length, 64);
        if (!drafts.has(key)) drafts.set(key, {
          ...body, items: body.items.map((item, index) => ({
            ...item, id: 'item-' + (index + 1), status: 'pending',
            assets: item.assets.map(asset => ({ ...asset, status: 'NotYetDownloaded' })),
          })),
          id: `prodigi-${drafts.size + 1}`, status: 'draft', allowedActions: ['submit'],
          totals: { total: { amount: '12.34', currency: 'USD' } },
          shipments: [],
        });
        return Response.json({ data: drafts.get(key) }, { status: 202 });
      }
      const draft = [...drafts.values()].find(value => value.id === url.pathname.split('/')[3]?.split(':')[0]);
      assert(draft, url.pathname);
      if (url.pathname.endsWith(':submit')) submits++;
      assert.equal(init.method, 'GET', 'Dashboard preparation must not write to an existing supplier draft');
      return Response.json({ data: draft });
    }
    assert.fail('Unexpected provider address ' + url.origin + url.pathname);
  };
  const handler = createHandler({ env: { ...env, ...overrides }, launchPolicy, openStore: () => store, openArtworkStore: () => artworkStore, fetcher, reportProvider: message => providerDiagnostics.push(message), reportConfig: issues => diagnostics.push(...issues) });
  const request = (action, body, headers = {}, targetOrigin = origin) => handler(new Request(targetOrigin + '/api/studio-print/' + action, {
    method: 'POST', body, headers: { 'Content-Type': 'application/json', ...(['checkout', 'review'].includes(action) && { Origin: origin }), ...headers },
  }), deployContext);
  const post = (action, body, headers) => request(action, JSON.stringify(body), headers);
  async function purchase(input, headers) {
    const response = await post('review', input, headers);
    if (!response.ok) return response;
    const { reviewId } = await response.json();
    return post('checkout', { reviewId, invite: input.invite, analytics: input.analytics, shippingCents: 1, totalCents: 1, quantity: 1000 }, headers);
  }
  function pay(orderId, options = {}) {
    const id = 'payment-' + orderId;
    const money = orders.get(orderId).total_money;
    payments.set(id, { id, order_id: orderId, location_id: 'location', status: 'COMPLETED', amount_money: money, total_money: money, ...options });
    return id;
  }
  const notify = (id, signature, status = 'COMPLETED', createdAt = new Date().toISOString()) => {
    const event = { created_at: createdAt, type: 'payment.updated', merchant_id: 'merchant', data: { object: { payment: { id, status } } } };
    const valid = createHmac('sha256', env.SQUARE_WEBHOOK_SIGNATURE_KEY).update(endpoint + 'webhook').update(JSON.stringify(event)).digest('base64');
    return post('webhook', event, { 'x-square-hmacsha256-signature': signature ?? valid });
  };
  const admin = input => post('admin', input, { Authorization: 'Bearer ' + env.STUDIO_ADMIN_TOKEN });
  return {
    purchases, breakAnalytics: () => { analyticsDown = true; },
    records, orders, drafts, draftCalls, pay, notify, post, purchase, request, admin, submits: () => submits,
    masters, image, served: () => served, download: (url, method = 'GET') => handler(new Request(url, { method }), deployContext),
    status: () => handler(new Request(endpoint + 'status'), deployContext), diagnostics, providerDiagnostics,
    denyCatalogue: () => { catalogueUnauthorized = true; },
    setQuoteCurrency: value => { quoteCurrency = value; }, setQuoteFailure: value => { quoteFailure = value; },
    invalidateQuoteLineId: () => { badQuoteLineId = true; },
    rejectMuseumAddress: () => { rejectMuseum = true; },
    consolidateQuotes: () => { consolidateQuote = true; },
    splitShipments: value => { splitShipment = value; },
    setDestinationShipping: value => { destinationShipping = value; },
    setDestinationOptions: value => { destinationOptions = value; },
    setCounty: value => { county = value; },
    setFailDraft: value => { failDraft = value; }, setInvalidVariant: value => { invalidVariant = value; },
  };
}

function customer(overrides = {}) {
  return {
    attemptId: randomUUID(), artwork: 'mother-nature', size: '9x12', quantity: 1,
    name: 'Sandbox Buyer', email: 'sandbox-buyer@example.com', line1: '100 Test Street',
    city: 'Pittsburgh', state: 'PA', zip: '15201', country: 'US', ...overrides,
  };
}

test('both sizes and all five artwork mappings use authoritative pricing and original file URLs', async () => {
  const f = fixture();
  for (const artwork of Object.keys(catalog.artworks)) {
    for (const [size, price] of Object.entries(catalog.prices)) {
      const response = await f.purchase(customer({ artwork, size, priceCents: 1 }));
      assert.equal(response.status, 200, await response.clone().text());
      const { orderId } = await response.json();
      const p = f.pay(orderId);
      assert.equal((await f.notify(p)).status, 200);
      const { data } = f.records.get('order-' + orderId);
      assert.equal(data.unitCents, price);
      assert.equal(data.shippingCents, 799);
      assert.equal(data.taxCents, Math.round((price + 799) * 0.07));
      assert.equal(data.state, 'draft');
      assert(!JSON.stringify(data).includes('sandbox-buyer@example.com'));
      assert(!JSON.stringify(data).includes('sig='));
      assert.equal(typeof data.recipientBox, 'string');
      const draft = f.draftCalls.at(-1);
      assert.equal(draft.submit, false);
      assert.equal(draft.recipient.address.countryCode, 'US');
      const [item] = draft.items;
      assert.equal(item.sku, catalog.variants[size]);
      assert.equal(item.quantity, 1);
      assert.equal(item.sizing, 'fitPrintArea');
      const asset = item.assets[0];
      assert.equal(asset.printArea, 'default');
      const artworkURL = new URL(asset.url);
      assert.equal(artworkURL.origin + artworkURL.pathname, artworkReference(base, artwork));
      assert(artworkURL.searchParams.has('grant'));
    }
  }
  assert.equal(f.drafts.size, 10);
  assert.equal(f.submits(), 0);
});

test('v5 Standard quotes use selected top-level totals and shipments, not alternative options', async () => {
  const config = studioConfig(env, 'production', launchPolicy);
  const usd = amount => ({ amount, currency: 'USD' });

  for (const [size, production, total] of [['9x12', '13.00', '25.85'], ['12x16', '14.00', '26.85']]) {
    const sku = catalog.variants[size];
    const address = { line1: '4400 Forbes Avenue', townOrCity: 'Pittsburgh',
      stateOrCounty: 'PA', postalOrZipCode: '15213', countryCode: 'US' };
    const selected = { sku, size, quantity: 1, recipient: { address } };
    const standard = {
      items: usd(production), shipping: usd('12.85'), tax: usd('0.00'), total: usd(total),
      lineItems: [{ id: 'line-1', catalogueVariantId: sku, quantity: 1 }],
      shipments: [{ itemIds: ['line-1'], carrier: 'USPS', service: 'USPS Priority Mail',
        fulfillmentLocation: { countryCode: 'US', labCode: 'prodigi_us' } }],
    };
    const run = data => destinationSupplierQuote(async request => {
      assert.deepEqual(request, { items: [{ catalogueVariantId: sku, quantity: 1 }],
        shippingAddress: address, shippingMethod: 'standard', currencyCode: 'USD' });
      return { quote: data, upstreamStatus: 200 };
    }, config, selected);

    const alternatives = [{ method: 'budget', cost: usd('1.00') }, { method: 'express', cost: usd('90.00') }];
    for (const shippingOptions of [undefined, [], alternatives]) {
      const result = await run({ ...standard, shippingOptions });
      assert.equal(result.shippingCents, 1285);
      assert.equal(result.supplierQuoteCents, Math.round(Number(total) * 100));
    }
    await assert.rejects(run({ shippingOptions: alternatives }), { code: 'QUOTE_PRODUCT' });
    await assert.rejects(run({ ...standard, shipping: { amount: '12.85', currency: 'CAD' } }),
      { code: 'QUOTE_TOTALS' });
    await assert.rejects(run({ ...standard, shipments: [{ ...standard.shipments[0], itemIds: ['unrelated'] }] }),
      { code: 'QUOTE_SHIPMENT_ITEMS' });
    await assert.rejects(run({ ...standard, shipments: [{ ...standard.shipments[0],
      fulfillmentLocation: { countryCode: 'CA', labCode: 'other' } }] }), { status: 409 });
  }
});

test('production quotes verified Standard shipping and calculates Pennsylvania-only destination tax', async () => {
  const nationwide = { ...launchPolicy, square: policy.square, origins: policy.origins };
  const input = customer({ state: 'CA', city: 'Los Angeles', zip: '90012', size: '12x16' });
  const missing = fixture({}, 'production', { ...nationwide, retailCollectionStates: [] });
  assert.equal((await missing.status()).status, 503);
  const f = fixture({}, 'production', nationwide);
  for (const address of [{ state: 'HI', zip: '96801' }, { state: 'AK', zip: '99501' }, { zip: '96201' }]) {
    assert.equal((await f.post('review', { ...input, ...address })).status, 400);
  }
  f.setDestinationOptions([{ method: 'budget' }]);
  assert.equal((await f.post('review', input)).status, 200);

  const pa = customer({ zip: '15024', size: '12x16' });
  for (const [county, tax] of [['42003', 755], ['42101', 863], ['42001', 647]]) {
    f.setCounty(county);
    const review = await (await f.post('review', pa)).json();
    assert.equal(review.shippingCents, 1285);
    assert.equal(review.taxCents, tax);
  }
  f.setCounty(null);
  assert.equal((await f.post('review', pa)).status, 400);
  assert.equal((await f.post('review', { ...input, zip: '15024' })).status, 400);

  const review = await (await f.post('review', input)).json();
  assert.equal(review.shippingCents, 1285);
  assert.equal(review.taxCents, 0);
  assert.equal(review.totalCents, 10785);
  f.setDestinationShipping(1385);
  assert.equal((await f.post('checkout', { reviewId: review.reviewId })).status, 409);
  assert.equal(f.orders.size, 0);
  f.setDestinationShipping(1285);
  const link = await f.post('checkout', { reviewId: review.reviewId });
  assert.equal(link.status, 200);
  const { orderId } = await link.json();
  const paymentId = f.pay(orderId);
  assert.equal((await f.notify(paymentId)).status, 200);
  assert.equal((await f.notify(paymentId)).status, 200);
  assert.equal(f.drafts.size, 1);
  assert.equal(f.draftCalls[0].shippingMethod, 'standard');
  assert.equal(f.draftCalls[0].items[0].sku, 'GLOBAL-PAP-12X16');
  const record = f.records.get('order-' + orderId).data;
  assert.equal(record.supplierQuoteCents, 2865);
  assert.equal(record.approvedSupplierCents, 3100);
  const supplier = [...f.drafts.values()][0];
  supplier.status = 'in_production';
  supplier.totals = { tax: { amount: '1.88', currency: 'USD' },
    total: { amount: '28.73', currency: 'USD' } };
  const reconciliation = await (await f.admin({ action: 'refresh', orderId })).json();
  assert.equal(reconciliation.costs.total.amount, '28.73');
  assert.equal(f.records.get('order-' + orderId).data.supplierQuoteCents, 2865);
  assert.equal(f.drafts.size, 1);
  assert.equal(f.submits(), 0);
});

test('the two fixed bundle definitions bind five distinct private masters without enabling checkout', async () => {
  assert.equal(catalog.bundleArtworkIds.length, 5);
  assert.equal(new Set(catalog.bundleArtworkIds).size, 5);
  assert.deepEqual(catalog.bundlePrices, { '9x12': 18000, '12x16': 38000 });
  const f = fixture();
  for (const size of Object.keys(catalog.bundlePrices)) {
    const assets = catalog.bundleArtworkIds.map(id => artworkReference(base, id));
    assert.equal(new Set(assets).size, 5);
    assert(assets.every(url => url.startsWith(base + '/api/studio-print/artwork/')));
    assert.equal((await f.post('review', customer({
      artwork: 'studio-forest-and-flowers-collection', size,
    }))).status, 400);
  }
  assert.equal(f.orders.size, 0);
  assert.equal(f.drafts.size, 0);
});

test('invalid U.S. addresses and unconfigured variants fail before Square checkout', async () => {
  const f = fixture();
  for (const input of [
    { country: 'CA' }, { line1: '' }, { email: 'wrong' }, { zip: '123' },
    { zip: '00000' }, { state: 'CA' }, { artwork: 'collectors-edition' }, { quantity: 0 },
  ]) assert.equal((await f.purchase(customer(input))).status, 400);
  f.setInvalidVariant(true);
  assert.equal((await f.purchase(customer())).status, 503);
  assert.equal(f.orders.size, 0);
  assert.equal((await f.purchase(customer(), { Origin: 'https://other.example.test' })).status, 403);
});

test('unsigned events, unsuccessful payments and amount changes cannot create drafts', async () => {
  const f = fixture();
  const { orderId } = await (await f.purchase(customer())).json();
  assert.equal((await f.notify(f.pay(orderId), 'forged')).status, 401);
  assert.deepEqual(await (await f.notify(f.pay(orderId, { status: 'FAILED' }))).json(), { ignored: true });
  assert.deepEqual(await (await f.notify(f.pay(orderId), undefined, 'PENDING')).json(), { ignored: true });
  assert.equal((await f.notify(f.pay(orderId, { amount_money: { amount: 1, currency: 'USD' } }))).status, 502);
  assert.equal(f.drafts.size, 0);
});

test('duplicate webhooks and dashboard reconciliation preserve one draft', async () => {
  const f = fixture();
  const { reviewId } = await (await f.post('review', customer())).json();
  const checkout = { reviewId };
  const { orderId } = await (await f.post('checkout', checkout)).json();
  assert.equal((await (await f.post('checkout', checkout)).json()).orderId, orderId);
  const paymentId = f.pay(orderId);
  f.setFailDraft(true);
  assert.equal((await f.notify(paymentId)).status, 502);
  f.setFailDraft(false);
  const results = await Promise.all([f.notify(paymentId), f.notify(paymentId), f.admin({ action: 'retry-draft', paymentId })]);
  assert(results.every(response => response.ok));
  assert.equal(f.drafts.size, 1);
  assert.equal(f.submits(), 0);
  assert.equal((await f.post('admin', { action: 'approve', orderId })).status, 401);
  f.pay(orderId, { refunded_money: { amount: 1, currency: 'USD' } });
  assert.equal((await f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId })).status, 409);
  f.pay(orderId);
  assert.equal((await f.admin({ action: 'approve', orderId })).status, 400);
  assert.equal((await f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId })).status, 200);
  assert.equal(f.submits(), 0);
  const supplier = [...f.drafts.values()][0];
  supplier.status = 'shipped';
  supplier.shipments = [{ carrier: 'Fixture carrier', trackingNumber: '12345', trackingUrl: 'https://carrier.example.test/12345' }];
  const refreshed = await (await f.admin({ action: 'refresh', orderId })).json();
  assert.equal(refreshed.state, 'shipped');
  assert.equal(refreshed.approval, 'accepted');
  assert.equal(f.records.get('order-' + orderId).data.approval, 'accepted');
  assert.equal((await f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId })).status, 409);
  assert.equal(refreshed.costs.total.amount, '12.34');
  assert.equal(refreshed.tracking[0].trackingNumber, '12345');
});

test('missing credentials, a sandbox Prodigi key, and off mode all fail closed', async () => {
  for (const [overrides, status] of [
    [{ SQUARE_ACCESS_TOKEN: '' }, 503],
    [{ STUDIO_MASTER_KEY: '' }, 503],
    [{ PRODIGI_API_KEY: 'sandbox_never' }, 503],
    [{ STUDIO_MODE: 'off' }, 404],
    [{ STUDIO_MODE: 'unknown' }, 404],
  ]) assert.equal((await fixture(overrides).purchase(customer())).status, status);
});

async function draftOrder(f, address = {}) {
  const response = await f.purchase(customer(address));
  assert.equal(response.status, 200);
  const { orderId } = await response.json();
  const paymentId = f.pay(orderId);
  assert.equal((await f.notify(paymentId)).status, 200);
  return { orderId, paymentId, supplier: [...f.drafts.values()][0] };
}

test('rejects stale authenticated events, wrong currency, order mutations and unauthorized admin requests', async () => {
  const f = fixture();
  const { orderId } = await (await f.purchase(customer())).json();
  const paymentId = f.pay(orderId);
  const stale = new Date(Date.now() - 73 * 3600000).toISOString();
  assert.deepEqual(await (await f.notify(paymentId, undefined, 'COMPLETED', stale)).json(), { ignored: true });
  f.pay(orderId, { total_money: { amount: f.orders.get(orderId).total_money.amount, currency: 'CAD' } });
  assert.equal((await f.notify(paymentId)).status, 502);
  f.pay(orderId);
  f.orders.get(orderId).line_items[0].name = 'Collector’s Edition';
  assert.equal((await f.notify(paymentId)).status, 502);
  assert.equal(f.drafts.size, 0);
  const authorization = { Authorization: 'Bearer ' + env.STUDIO_ADMIN_TOKEN };
  assert.equal((await f.post('admin', { action: 'pause' }, { ...authorization, Origin: base })).status, 401);
  assert.equal((await f.request('admin', '{"action":"pause"}', authorization, 'https://wrong.example.test')).status, 404);
  assert.equal((await f.request('checkout', ' '.repeat(8200))).status, 413);
  assert.equal((await f.request('webhook', ' '.repeat(65537))).status, 413);
  assert.equal((await f.request('checkout', '{}', { 'Content-Type': 'application/jsonx' })).status, 415);
  assert.equal((await f.request('checkout', 'null')).status, 400);
});

test('quantity, missing or excessive supplier cost, modified draft and emergency pause block fulfillment', async () => {
  const f = fixture();
  assert.equal((await f.purchase(customer({ quantity: 3 }))).status, 400);
  const { orderId, supplier } = await draftOrder(f);
  const approve = () => f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId });
  delete supplier.items[0].sku;
  const missingSKU = await approve();
  assert.equal(missingSKU.status, 409);
  assert.equal((await missingSKU.json()).code, 'DRAFT_PRODUCT');
  supplier.items[0].sku = 'GLOBAL-PAP-9X12';
  supplier.totals.total.amount = '20.01';
  assert.equal((await approve()).status, 409);
  delete supplier.totals;
  supplier.costs = { total: { amount: '12.34', currency: 'USD' } };
  const missingTotals = await approve();
  assert.equal(missingTotals.status, 409);
  assert.equal((await missingTotals.json()).code, 'SUPPLIER_TOTAL_INVALID');
  for (const total of [{ amount: '12.34', currency: 'GBP' }, { amount: 12.34, currency: 'USD' },
    { amount: '12.345', currency: 'USD' }, { amount: '0.00', currency: 'USD' },
    { amount: '35.01', currency: 'USD' }]) {
    supplier.totals = { total };
    assert.equal((await approve()).status, 409);
  }
  delete supplier.costs;
  supplier.totals = { total: { amount: '20.00', currency: 'USD' } };
  supplier.recipient.address.countryCode = 'CA';
  assert.equal((await approve()).status, 409);
  supplier.recipient.address.countryCode = 'US';
  const file = supplier.items[0].assets[0].url;
  supplier.items[0].assets[0].url = 'https://files.example.com/other-print.jpg';
  assert.equal((await approve()).status, 409);
  supplier.items[0].assets[0].url = file;
  const unpaid = await (await f.purchase(customer())).json();
  assert.deepEqual(await (await f.admin({ action: 'pause' })).json(), { paused: true });
  assert.equal((await approve()).status, 503);
  assert.equal((await f.notify(f.pay(unpaid.orderId))).status, 503);
  assert.equal((await f.purchase(customer())).status, 503);
  assert.equal((await f.admin({ action: 'resume' })).status, 409);
  assert.equal(f.submits(), 0);
  assert.equal((await f.admin({ action: 'resume', confirm: 'resume-studio-print' })).status, 200);
  assert.equal((await approve()).status, 200);
});

test('private artwork is gated by the allowlist, signature, expiry, origin, and sandbox environment', async () => {
  const f = fixture();
  const config = studioConfig(env, 'production', policy);
  const reference = artworkReference(base, 'mother-nature');
  const signed = signArtwork(config, reference);
  for (const invalid of [
    reference,
    signed.replace('mother-nature', 'tiger-lily'),
    signed.replace(/.$/, tail => tail === 'a' ? 'b' : 'a'),
    signed + '&expires=100',
    signed.replace(base, 'https://other.example.test'),
    signArtwork(config, reference, Date.now() - 49 * 3600000),
  ]) assert.equal((await f.download(invalid)).status, 404);
  assert.equal((await f.download(signed, 'POST')).status, 404);
  assert.equal((await fixture({ STUDIO_MODE: 'off' }).download(signed)).status, 404);
  const head = await f.download(signed, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), String(f.image.length));
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  assert.equal(f.served(), 0);
  const response = await f.download(signed);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/jpeg');
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), f.image);
  assert.equal(f.served(), 1);
});

test('unverified or missing artwork fails before checkout', async () => {
  const f = fixture();
  const key = artworkMasters['mother-nature'].key;
  f.masters.get(key).metadata.bytes = maxArtworkBytes + 1;
  assert.equal((await f.purchase(customer())).status, 503);
  f.masters.delete(key);
  assert.equal((await f.purchase(customer())).status, 503);
  assert.equal(f.orders.size, 0);
  const { artwork: readiness } = await (await f.admin({ action: 'preflight' })).json();
  assert.equal(readiness.find(result => result.artwork === 'mother-nature').ready, false);
  assert.equal(readiness.filter(result => result.ready).length, 4);
  assert.equal((await fixture({ STUDIO_MODE: 'off' }).purchase(customer())).status, 404);
});

test('approval renews an expired artwork grant without changing the supplier item', async () => {
  const f = fixture();
  const { orderId, supplier } = await draftOrder(f);
  const item = structuredClone(supplier.items[0]);
  const url = item.assets[0].url;
  const token = new URL(url).searchParams.get('grant');
  const grant = f.records.get('artwork-grant-' + createHash('sha256').update(token).digest('hex')).data;
  const otherMaster = url.replace(artworkMasters['mother-nature'].key, artworkMasters['tiger-lily'].key);
  assert.equal((await f.download(otherMaster)).status, 404);
  grant.validUntil = Date.now() - 1000;
  assert.equal((await f.download(url, 'HEAD')).status, 404);
  grant.revoked = true;
  const blocked = await f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId });
  assert.equal(blocked.status, 409);
  assert.equal((await blocked.json()).code, 'ARTWORK_ACCESS');
  assert.equal(f.records.get('order-' + orderId).data.approval, undefined);
  delete grant.revoked;
  const deadline = grant.deadline;
  grant.deadline = Date.now() + 1000;
  assert.equal((await f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId })).status, 409);
  assert.equal(f.records.get('order-' + orderId).data.approval, undefined);
  grant.deadline = deadline;
  assert.equal((await f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId })).status, 200);
  assert.equal(f.submits(), 0);
  assert.deepEqual(supplier.items[0], item);
  assert.equal((await f.download(url, 'HEAD')).status, 200);
});

test('legacy artwork must be authentic and have sufficient time left before approval', async () => {
  const f = fixture();
  const { orderId, supplier } = await draftOrder(f);
  delete f.records.get('order-' + orderId).data.artworkGrant;
  const reference = artworkReference(base, 'mother-nature');
  const config = studioConfig(env, 'production', policy);
  const asset = supplier.items[0].assets[0];
  const signed = signArtwork(config, reference);
  for (const invalid of [
    signArtwork(config, reference, Date.now() - 25 * 3600000),
    signed.replace(/sig=./, 'sig=z'),
  ]) {
    asset.url = invalid;
    const result = await f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId });
    assert.equal(result.status, 409);
    assert.equal((await result.json()).code, 'ARTWORK_ACCESS');
    assert.equal(f.records.get('order-' + orderId).data.approval, undefined);
  }
  asset.url = signed;
  assert.equal((await f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId })).status, 200);
  assert.equal(f.submits(), 0);
  assert.equal(asset.url, signed);
});

test('dashboard preparation renews only the exact expired legacy link for the recovered test draft', async () => {
  const testPolicy = { ...policy, destinations: launchPolicy.destinations };
  const testEnv = { ...env, STUDIO_MODE: 'live-test' };
  const f = fixture(testEnv, 'deploy-preview', testPolicy);
  const { invite } = await (await f.admin({ action: 'test-invite' })).json();
  const { orderId, supplier } = await draftOrder(f, { zip: '15024', invite });
  const record = f.records.get('order-' + orderId).data;
  supplier.id = record.prodigiId = '75431017083608576';
  record.approval = 'rejected';
  delete record.artworkGrant;
  const config = studioConfig(testEnv, 'deploy-preview', testPolicy);
  const artwork = artworkReference(preview, 'mother-nature');
  const expired = signArtwork(config, artwork, Date.now() - 49 * 3600000);
  const other = signArtwork(config, artwork, Date.now() - 50 * 3600000);
  supplier.items[0].id = '75448401795763712';
  supplier.items[0].assets[0].url = expired;
  supplier.items.push({ id: '75431017103042048', status: 'ignored', quantity: 1 });
  supplier.totals = { total: { amount: '25.85', currency: 'USD' } };
  assert.equal((await f.download(expired)).status, 404);
  const reply = await f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId });
  assert.equal(reply.status, 200);
  const ready = await reply.json();
  assert.equal(ready.prodigiId, '75431017083608576');
  assert.equal(ready.supplierTotalCents, 2585);
  assert(ready.artworkValidUntil > Date.now());
  assert.equal((await f.download(expired, 'HEAD')).status, 200);
  assert.equal((await f.download(other)).status, 404);
  assert.equal(record.approval, 'rejected');
  assert.equal(f.submits(), 0);
  assert.equal(supplier.items[0].assets[0].url, expired);
});

test('review expires and live supplier checks block payment without a usable quote', async () => {
  const f = fixture();
  const response = await f.post('review', customer({ artwork: 'ethereal-bloom', size: '12x16' }));
  assert.equal(response.status, 200);
  const offer = await response.json();
  assert.equal(offer.printCents, 9500);
  assert.equal(offer.shippingCents, 799);
  assert.equal(offer.taxCents, 721);
  assert.equal(offer.totalCents, 11020);
  assert.equal(f.orders.size, 0);
  f.records.get('review-' + offer.reviewId).data.expires = Date.now() - 1;
  assert.equal((await f.post('checkout', { reviewId: offer.reviewId })).status, 409);
  assert.equal((await f.post('checkout', { reviewId: randomUUID() })).status, 409);
  f.setQuoteCurrency('GBP');
  assert.equal((await f.purchase(customer())).status, 503);
  f.setQuoteFailure(true);
  assert.equal((await f.purchase(customer())).status, 502);
  assert.equal(f.orders.size, 0);
});

test('Prodigi catalogue variants use structured paper stock and inclusive dimension bounds', () => {
  for (const [size, sku] of Object.entries(catalog.variants)) {
    const variant = prodigiVariants[sku];
    assert.doesNotThrow(() => checkVariant(variant, { size, sku }));
  }

  const selected = { size: '9x12', sku: 'GLOBAL-PAP-9X12' };
  const baseVariant = prodigiVariants[selected.sku];
  const failures = [
    variant => { variant.sku = 'GLOBAL-PAP-12X16'; },
    variant => { variant.attributes.paperType = 'matte'; },
    variant => { variant.attributes.substrateWeight = '200gsm'; },
    variant => { delete variant.attributes; },
    variant => { variant.dimensions.width.in = 9.0201; },
    variant => { variant.dimensions.width.in = '9.02'; },
    variant => { variant.printAreas[0].name = 'back'; },
    variant => { variant.printAreas[0].required = false; },
    variant => { variant.printAreas.push({ name: 'back', required: true }); },
    variant => { variant.shipsTo = ['GB']; },
  ];
  for (const change of failures) {
    const variant = structuredClone(baseVariant);
    variant.name = 'Lustre Photo Paper, 240gsm';
    change(variant);
    assert.throws(() => checkVariant(variant, selected), /Lustre print variant is unavailable/);
  }
});

test('the recovered pending item can be prepared without fulfilling the ignored line', async () => {
  const f = fixture({}, 'production', { ...policy, destinations: launchPolicy.destinations });
  const { orderId, supplier } = await draftOrder(f, { zip: '15024' });
  const replacement = {
    ...supplier.items[0], id: '75448401795763712', status: 'pending',
    assets: supplier.items[0].assets.map(asset => ({ ...asset, status: 'NotYetDownloaded' })),
  };
  supplier.items = [
    { id: '75431017103042048', status: 'ignored', quantity: 1,
      assets: [{ ...replacement.assets[0], status: 'NotYetDownloaded' }] },
    replacement,
  ];
  supplier.totals = {
    items: { amount: '13.00', currency: 'USD' },
    shipping: { amount: '12.85', currency: 'USD' },
    tax: { amount: '0.00', currency: 'USD' },
    total: { amount: '25.85', currency: 'USD' },
  };
  const record = f.records.get('order-' + orderId).data;
  record.approval = 'rejected';
  const result = await f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).supplierTotalCents, 2585);
  assert.equal(f.records.get('order-' + orderId).data.approval, 'rejected');
  const assertConflict = async code => {
    const conflict = await f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId });
    assert.equal(conflict.status, 409);
    assert.equal((await conflict.json()).code, code);
  };
  replacement.status = 'unexpected';
  await assertConflict('DRAFT_ITEM_STATUS');
  replacement.status = 'pending';
  replacement.assets[0].status = 'unexpected';
  await assertConflict('DRAFT_ASSET_STATUS');
  replacement.assets[0].status = 'NotYetDownloaded';
  supplier.items.push({ ...replacement, id: 'extra-item' });
  await assertConflict('DRAFT_PRODUCT');
  assert.equal(f.submits(), 0);
});

test('supplier item edits still require the artwork and quantity bound to the paid order', async () => {
  const f = fixture();
  const { orderId, supplier } = await draftOrder(f);
  const item = supplier.items[0];
  const originalItem = structuredClone(item);
  const originalTotals = structuredClone(supplier.totals);
  const prepare = () => f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId });

  // Model the supplier's GET snapshots after in-place edits. The application
  // may read these snapshots but must never mutate or submit the draft.
  const otherArtwork = artworkReference(base, 'tiger-lily');
  item.assets[0].url = signArtwork(studioConfig(env, 'production', policy), otherArtwork);
  const changedArtwork = await prepare();
  assert.equal(changedArtwork.status, 409);
  assert.equal((await changedArtwork.json()).code, 'DRAFT_ARTWORK');
  assert.deepEqual({ ...item, assets: originalItem.assets }, originalItem);
  assert.deepEqual(supplier.totals, originalTotals);

  item.assets = structuredClone(originalItem.assets);
  item.quantity = 2;
  supplier.totals.total.amount = '24.68';
  const changedQuantity = await prepare();
  assert.equal(changedQuantity.status, 409);
  assert.equal((await changedQuantity.json()).code, 'DRAFT_PRODUCT');
  assert.deepEqual({ ...item, quantity: originalItem.quantity }, originalItem);
  assert.equal(supplier.totals.total.amount, '24.68');

  item.quantity = originalItem.quantity;
  supplier.totals = originalTotals;
  const restored = await prepare();
  assert.equal(restored.status, 200);
  assert.equal((await restored.json()).supplierTotalCents, 1234);
  assert.deepEqual(supplier.items, [originalItem]);
  assert.equal(f.submits(), 0);
});

test('admin view and approval use the documented Prodigi v5 draft totals', async () => {
  const f = fixture({}, 'production', { ...policy, destinations: launchPolicy.destinations });
  const { orderId, supplier } = await draftOrder(f, { zip: '15024' });
  supplier.totals = {
    items: { amount: '13.00', currency: 'USD' },
    shipping: { amount: '12.85', currency: 'USD' },
    tax: { amount: '0.00', currency: 'USD' },
    total: { amount: '25.85', currency: 'USD' },
  };
  const view = await f.admin({ action: 'view', orderId });
  assert.equal(view.status, 200);
  assert.deepEqual((await view.json()).fulfillment.costs, supplier.totals);
  assert.equal(f.submits(), 0);
  assert.equal((await f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId })).status, 200);
  assert.equal((await f.admin({ action: 'prepare-dashboard', orderId })).status, 409);
  assert.equal(f.submits(), 0);
});

test('preflight validates both SKUs and private artwork; reviewed orders show tracking and contact', async () => {
  const f = fixture();
  const response = await f.admin({ action: 'preflight' });
  assert.equal(response.status, 200);
  const report = await response.json();
  assert.deepEqual(report.results.map(x => x.sku), Object.values(catalog.variants));
  assert.deepEqual(report.results[0].standardQuote.fulfillmentCountries, ['US']);
  assert.equal(report.artwork.filter(x => x.ready).length, 5);
  const { orderId } = await draftOrder(f);
  const { orders } = await (await f.admin({ action: 'list' })).json();
  assert.equal(orders[0].orderId, orderId);
  assert(!JSON.stringify(orders).includes('sandbox-buyer@example.com'));
  const view = await (await f.admin({ action: 'view', orderId })).json();
  assert.equal(view.paymentStatus, 'COMPLETED');
  assert.equal(view.fulfillment.state, 'draft');
  assert.equal(view.email, 'sandbox-buyer@example.com');
});

test('private test requires an invite and atomically limits checkout to one $45 print', async () => {
  const f = fixture({ STUDIO_MODE: 'live-test' }, 'deploy-preview');
  const { invite } = await (await f.admin({ action: 'test-invite' })).json();
  assert.equal(invite.length, 64);
  assert.equal((await f.post('review', customer())).status, 404);
  assert.equal((await f.post('review', customer({ invite, size: '12x16' }))).status, 400);
  const reviews = await Promise.all([1, 2].map(async () => (await f.post('review', customer({ invite }))).json()));
  const checked = await Promise.all(reviews.map(({ reviewId }) => f.post('checkout', { reviewId, invite })));
  assert.deepEqual(checked.map(response => response.status).sort(), [200, 409]);
  assert.equal(f.orders.size, 1);
  const { orderId } = await checked.find(response => response.ok).json();
  assert.equal((await f.notify(f.pay(orderId))).status, 200);
  assert.equal(f.drafts.size, 1);
  assert.equal(f.submits(), 0);
});

test('approved PA 15024 policy keeps the controlled offer within its caps', async () => {
  const previewPolicy = { ...launchPolicy, origins: { ...launchPolicy.origins, 'live-test': preview } };
  const off = fixture({ STUDIO_MODE: 'off' }, 'deploy-preview', previewPolicy);
  assert.deepEqual(await (await off.status()).json(), { mode: 'off', checkout: false });
  assert.equal((await off.admin({ action: 'test-invite' })).status, 404);

  const f = fixture({ STUDIO_MODE: 'live-test' }, 'deploy-preview', previewPolicy);
  const { invite } = await (await f.admin({ action: 'test-invite' })).json();
  const approvedAddress = { invite, zip: '15024' };
  const response = await f.post('review', customer(approvedAddress));
  assert.equal(response.status, 200);
  const { printCents, shippingCents, taxCents, totalCents } = await response.json();
  assert.deepEqual({ printCents, shippingCents, taxCents, totalCents },
    { printCents: 4500, shippingCents: 1285, taxCents: 405, totalCents: 6190 });

  for (const change of [{ zip: '15222' }, { size: '12x16' }, { artwork: 'tiger-lily' }, { quantity: 2 }]) {
    assert.equal((await f.post('review', customer({ ...approvedAddress, ...change }))).status, 400);
  }
  assert.equal(f.orders.size + f.drafts.size + f.submits(), 0);
});

test('controlled test caps supplier spend at $35 and customer charges at $65', () => {
  const testEnv = { ...env, STUDIO_MODE: 'live-test' };
  const config = studioConfig(testEnv, 'deploy-preview', {
    ...policy, limits: { supplierCents: 4000, customerCents: 15000 },
  });
  assert.equal(config.maxCostCents, 3500);
  assert.equal(config.maxCustomerCents, 6500);
  const lower = studioConfig(testEnv, 'deploy-preview', {
    ...policy, limits: { supplierCents: 3000, customerCents: 5500 },
  });
  assert.equal(lower.maxCostCents, 3000);
  assert.equal(lower.maxCustomerCents, 5500);
});

test('configured shipping, customer and supplier caps fail before any link is created', async () => {
  const costlyShipping = { ...policy, destinations: { 'PA-15201': { ...rate, shippingCents: { '9x12': 2000, '12x16': 2000 } } } };
  assert.equal((await fixture({ STUDIO_MODE: 'live-test' }, 'deploy-preview', costlyShipping)
    .post('review', customer({ invite: studioConfig({ ...env, STUDIO_MODE: 'live-test' }, 'deploy-preview', costlyShipping).testInvite }))).status, 409);
  const lowerEstimate = { ...policy, destinations: { 'PA-15201': { ...rate, approvedSupplierCents: { '9x12': 1200, '12x16': 1200 } } } };
  const f = fixture({}, 'production', lowerEstimate);
  assert.equal((await f.purchase(customer())).status, 409);
  assert.equal(f.orders.size, 0);
});

const uploadBytes = Buffer.from('private JPEG fixture');
const uploadMaster = {
  filename: 'test master.jpeg', key: 'test-master.jpeg',
  sha256: createHash('sha256').update(uploadBytes).digest('hex'),
};

function uploadFixture({ head = 404, writeAuthorization = 200, write = 201, read = 200, body = uploadBytes } = {}) {
  const operations = [];
  const localToken = 'local-test-token';
  const signedURL = 'https://storage.example.test/?signature=private-test-signature';
  const metadata = Buffer.from(JSON.stringify({ bytes: uploadBytes.length, sha256: uploadMaster.sha256 })).toString('base64');
  const run = createArtworkUploader({ siteID: randomUUID(), token: localToken, async fetcher(address, options) {
    const isApi = new URL(address).hostname === 'api.netlify.com';
    const method = options.method.toUpperCase();
    const headers = new Headers(options.headers);
    operations.push([isApi, method]);
    if (isApi) {
      assert.equal(headers.get('authorization'), 'Bearer ' + localToken);
      if (method === 'HEAD') return new Response(null, { status: head });
      if (method === 'PUT' && writeAuthorization !== 200) {
        return new Response('sensitive-provider-response ' + signedURL, { status: writeAuthorization });
      }
      return Response.json({ url: signedURL });
    }
    assert.equal(headers.has('authorization'), false);
    if (method === 'PUT') {
      assert.equal(headers.get('if-none-match'), '*');
      assert.deepEqual(Buffer.from(await options.body.arrayBuffer()), uploadBytes);
      return new Response(null, { status: write });
    }
    return new Response(body, { status: read, headers: { 'x-amz-meta-user': 'b64;' + metadata } });
  } });
  return { run: () => run(uploadMaster, uploadBytes), operations };
}

test('uploader reports the failing SDK operation and HTTP status without exposing provider or auth data', async () => {
  const deniedRead = uploadFixture({ head: 401 });
  await assert.rejects(deniedRead.run, /Check existing Blob metadata failed: .*Netlify API, HEAD, HTTP 401/);

  const deniedWrite = uploadFixture({ writeAuthorization: 403 });
  await assert.rejects(deniedWrite.run, error => {
    assert.match(error.message, /Conditional Blob upload failed: .*Netlify API transfer authorization, PUT, HTTP 403/);
    assert.doesNotMatch(error.message, /local-test-token|signature=|sensitive-provider-response|storage\.example/);
    return true;
  });

  const missing = uploadFixture({ read: 404 });
  await assert.rejects(missing.run, /Verify private Blob failed: .*Blob transfer, GET, HTTP 404/);

  const corrupted = uploadFixture({ body: Buffer.alloc(uploadBytes.length) });
  await assert.rejects(corrupted.run, /Verify private Blob bytes failed: .*Blob transfer, GET, HTTP 200/);
});

test('uploader verifies a conditional-write conflict before accepting it and never overwrites a Blob', async () => {
  const raced = uploadFixture({ write: 412 });
  assert.equal(await raced.run(), 'already present after conditional write, HTTP 412');
  assert.deepEqual(raced.operations, [[true, 'HEAD'], [true, 'PUT'], [false, 'PUT'], [true, 'GET'], [false, 'GET']]);

  const existing = uploadFixture({ head: 200 });
  assert.equal(await existing.run(), 'already present');
  assert.deepEqual(existing.operations, [[true, 'HEAD'], [true, 'GET'], [false, 'GET']]);
});


test('off mode and the platform deploy context keep checkout and webhook guarded', async () => {
  const off = fixture({ STUDIO_MODE: undefined, SQUARE_ACCESS_TOKEN: undefined });
  assert.deepEqual(await (await off.status()).json(), { mode: 'off', checkout: false });
  assert.equal((await off.purchase(customer())).status, 404);
  for (const context of [null, 'deploy-preview']) assert.equal((await fixture({}, context).status()).status, 404);
  assert.equal((await fixture({ STUDIO_MODE: 'live-test' }).status()).status, 404);
  const empty = fixture({}, 'production', { ...policy, destinations: {} });
  assert.deepEqual(await (await empty.status()).json(), { mode: 'live', checkout: false, maxQuantity: 1 });
});

test('private diagnostics contain variable names and never raw credential values', async () => {
  const f = fixture({ SQUARE_ACCESS_TOKEN: '', PRODIGI_API_KEY: 'bad-secret-fixture' });
  const response = await f.status();
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'Studio Print configuration is incomplete.' });
  assert.deepEqual(f.diagnostics, ['SQUARE_ACCESS_TOKEN: missing', 'PRODIGI_API_KEY: invalid']);
});


test('off-mode preview exposes only authenticated read-only preflight at the pinned host', async () => {
  const f = fixture({ STUDIO_MODE: 'off' }, 'deploy-preview', { ...policy, destinations: {} });
  assert.deepEqual(await (await f.status()).json(), { mode: 'off', checkout: false });
  assert.equal((await f.post('admin', { action: 'preflight' })).status, 401);
  for (const action of ['test-invite', 'approve', 'retry-draft', 'resume']) {
    assert.equal((await f.admin({ action })).status, 404);
  }
  assert.equal((await f.purchase(customer())).status, 404);
  assert.equal((await f.notify('payment-unknown')).status, 404);
  const response = await f.admin({ action: 'preflight' });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.results.length, 2);
  assert.equal(data.artwork.filter(item => item.ready).length, 5);
  assert.equal(f.orders.size + f.drafts.size + f.records.size + f.submits(), 0);
  const auth = { Authorization: 'Bearer ' + env.STUDIO_ADMIN_TOKEN };
  assert.equal((await f.request('admin', '{"action":"preflight"}', auth, base)).status, 404);
  assert.equal((await f.post('admin', { action: 'preflight' }, { ...auth, Origin: preview })).status, 401);
});


test('off-mode production preflight and signature diagnostics never process an event', async () => {
  const productionPolicy = { ...launchPolicy, square: policy.square, origins: policy.origins };
  const f = fixture({ STUDIO_MODE: 'off' }, 'production', productionPolicy);
  assert.deepEqual(await (await f.status()).json(), { mode: 'off', checkout: false });
  assert.equal((await f.post('admin', { action: 'preflight' })).status, 401);
  assert.equal((await f.admin({ action: 'prepare-dashboard' })).status, 404);
  assert.equal((await f.purchase(customer())).status, 404);
  const response = await f.admin({ action: 'preflight' });
  assert.equal(response.status, 200);
  const report = await response.json();
  assert.equal(report.ok, true);
  assert.equal(report.checks.filter(check => check.name.startsWith('artwork:')).length, 5);
  assert.equal(report.checks.filter(check => check.name.startsWith('prodigi-standard:')).length, 2);
  assert.deepEqual(report.checks.filter(check => check.name.startsWith('census-and-retail-tax:'))
    .map(check => check.taxBps), [700, 800, 600, 0]);
  assert.equal(f.served(), 5);
  f.setDestinationShipping(1385);
  const mismatch = await f.admin({ action: 'preflight' });
  assert.equal(mismatch.status, 503);
  assert((await mismatch.json()).checks.some(check => check.name === 'prodigi-standard:9x12' && !check.ok));

  const raw = JSON.stringify({ type: 'payment.updated', data: { object: { payment: { status: 'COMPLETED' } } } });
  assert.equal((await f.request('webhook', raw)).status, 401);
  const signed = createHmac('sha256', env.SQUARE_WEBHOOK_SIGNATURE_KEY)
    .update(base + '/api/studio-print/webhook').update(raw).digest('base64');
  const probe = await f.request('webhook', raw, { 'x-square-hmacsha256-signature': signed });
  assert.equal(probe.status, 409);
  assert.deepEqual(await probe.json(), { mode: 'off', signatureVerified: true, processed: false });
  assert.equal(f.orders.size + f.drafts.size + f.records.size + f.submits(), 0);
});

test('production readiness distinguishes an upstream 503, a rejected HTTP 200 quote and a Philadelphia no-match', async () => {
  const productionPolicy = { ...launchPolicy, square: policy.square, origins: policy.origins };
  const f = fixture({ STUDIO_MODE: 'off' }, 'production', productionPolicy);
  f.invalidateQuoteLineId();
  f.rejectMuseumAddress();
  const response = await f.admin({ action: 'preflight' });
  assert.equal(response.status, 503);
  const report = await response.json();
  assert.deepEqual(report.checks.find(check => check.name === 'prodigi-standard:9x12'), {
    name: 'prodigi-standard:9x12', ok: false, status: 503, code: 'QUOTE_LINE_ID', upstreamStatus: 200,
  });
  const philadelphia = report.checks.find(check => check.name === 'census-and-retail-tax:philadelphia');
  assert.equal(philadelphia.ok, true);
  assert.equal(philadelphia.taxBps, 800);
  assert.equal(philadelphia.originalSampleCode, 'CENSUS_NO_MATCH');
  f.setQuoteFailure(true);
  const upstream = await (await f.admin({ action: 'preflight' })).json();
  assert.deepEqual(upstream.checks.find(check => check.name === 'prodigi-standard:12x16'), {
    name: 'prodigi-standard:12x16', ok: false, status: 503, upstreamStatus: 503,
  });
  assert.equal(f.orders.size + f.drafts.size + f.records.size + f.submits(), 0);
});

test('private preflight logs distinguish Prodigi v5 catalogue 401 from v4 quote 401', async () => {
  for (const version of [4, 5]) {
    const f = fixture({ STUDIO_MODE: 'off' }, 'deploy-preview');
    if (version === 4) f.setQuoteFailure(401);
    else f.denyCatalogue();
    const response = await f.admin({ action: 'preflight' });
    assert.equal(response.status, 502);
    assert.doesNotMatch(await response.text(), /401|catalogue|sensitive|quote/);
    const expected = version === 4 ? ['Prodigi v4 POST /v4.0/quotes: HTTP 401']
      : Object.values(catalog.variants).map(sku => `Prodigi v5 GET /v5/catalogue/variants/${sku}: HTTP 401`);
    assert.deepEqual([...new Set(f.providerDiagnostics)].sort(), expected.sort());
    assert.equal(f.orders.size + f.drafts.size + f.submits(), 0);
  }
});

const analyticsConsent = { token: 'ab'.repeat(16), clientId: '12345.67890', sessionId: 12345 };

test('only verified paid orders emit a minimal GA4 purchase, once across concurrent webhooks', async () => {
  const f = fixture({ GA4_MEASUREMENT_PROTOCOL_SECRET: 'mock-secret' });
  const { orderId } = await (await f.purchase(customer({ analytics: analyticsConsent }))).json();
  const id = f.pay(orderId, { status: 'FAILED' });
  assert.equal((await f.notify(id)).status, 200);
  assert.equal(f.purchases.length, 0);
  f.pay(orderId);
  const outcomes = await Promise.all([f.notify(id), f.notify(id)]);
  assert(outcomes.every(result => result.ok));
  assert.equal(f.drafts.size, 1);
  assert.equal(f.purchases.length, 1);
  const payload = f.purchases[0];
  assert.equal(payload.client_id, '12345.67890');
  const event = payload.events[0];
  assert.equal(event.name, 'purchase');
  assert.match(event.params.transaction_id, /^studio-[a-f0-9]{64}$/);
  assert.deepEqual(event.params.items, [{ item_id: 'mother-nature', item_name: 'Mother Nature',
    item_variant: '9x12', quantity: 1, price: 45 }]);
  assert.equal(event.params.value, 45);
  assert.equal(event.params.shipping, 7.99);
  assert.equal(event.params.tax, 3.71);
  assert.equal(event.params.currency, 'USD');
  assert.doesNotMatch(JSON.stringify(payload), /sandbox-buyer|Test Street|order-1|mock-secret/);
});

test('missing or withdrawn consent produces no Google purchase and does not block drafts', async () => {
  const f = fixture({ GA4_MEASUREMENT_PROTOCOL_SECRET: 'mock-secret' });
  const withdraw = await f.post('analytics-withdraw', { token: analyticsConsent.token }, { Origin: base });
  assert.equal(withdraw.status, 200);
  for (const analytics of [undefined, analyticsConsent, { ...analyticsConsent, clientId: 'personal@example.com' }]) {
    const { orderId } = await (await f.purchase(customer({ analytics }))).json();
    assert.equal((await f.notify(f.pay(orderId))).status, 200);
  }
  assert.equal(f.drafts.size, 3);
  assert.equal(f.purchases.length, 0);
});

test('Google failures cannot block fulfillment and supplier failures do not hide verified purchases', async () => {
  const f = fixture({ GA4_MEASUREMENT_PROTOCOL_SECRET: 'mock-secret' });
  f.breakAnalytics();
  const { orderId } = await (await f.purchase(customer({ analytics: analyticsConsent }))).json();
  const id = f.pay(orderId);
  assert.equal((await f.notify(id)).status, 200);
  assert.equal((await f.notify(id)).status, 200);
  assert.equal(f.drafts.size, 1);
  assert.equal(f.purchases.length, 1);

  const g = fixture({ GA4_MEASUREMENT_PROTOCOL_SECRET: 'mock-secret' });
  g.setFailDraft(true);
  const second = await (await g.purchase(customer({ analytics: analyticsConsent }))).json();
  assert.equal((await g.notify(g.pay(second.orderId))).status, 502);
  assert.equal(g.drafts.size, 0);
  assert.equal(g.purchases.length, 1);
});

const forestCampaignPolicy = { ...launchPolicy, square: policy.square, origins: policy.origins };
const forestCampaignEnd = Date.parse('2027-01-01T05:00:00Z');

test('FOREST40 prices all five artworks and both sizes, verifies payment and preserves draft contents', async t => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-15T12:00:00Z'));
  const f = fixture({ GA4_MEASUREMENT_PROTOCOL_SECRET: 'mock-secret' }, 'production', forestCampaignPolicy);
  const notify = id => f.notify(id, undefined, 'COMPLETED', new Date(Date.now()).toISOString());
  f.setCounty('42101');
  const retained = {
    'mother-nature': [748, 3492], 'ethereal-bloom': [748, 3492], 'tiger-lily': [748, 3492],
    '75-leaves': [187, 873], 'a-forest-forgotten': [598, 2793],
  };
  for (const artwork of Object.keys(catalog.artworks)) {
    for (const [size, originalPrintCents, printCents, discountCents, taxCents] of [
      ['9x12', 4500, 2700, 1800, 319], ['12x16', 9500, 5700, 3800, 559],
    ]) {
      const input = customer({ artwork, size, promotionCode: ' forest40 ' });
      const reviewed = await f.post('review', input);
      assert.equal(reviewed.status, 200, await reviewed.clone().text());
      const review = await reviewed.json();
      const totalCents = printCents + 1285 + taxCents;
      assert.equal(review.promotionCode, 'FOREST40');
      assert.deepEqual([review.originalPrintCents, review.printCents, review.discountCents, review.shippingCents,
        review.taxCents, review.totalCents], [originalPrintCents, printCents, discountCents, 1285, taxCents, totalCents]);
      const checkoutInput = { reviewId: review.reviewId, analytics: analyticsConsent, promotionCode: 'ignored' };
      const link = await f.post('checkout', checkoutInput);
      assert.equal(link.status, 200, await link.clone().text());
      const { orderId } = await link.json();
      assert.equal((await (await f.post('checkout', checkoutInput)).json()).orderId, orderId);
      assert.equal(f.orders.get(orderId).line_items[0].base_price_money.amount, printCents);
      const record = f.records.get('order-' + orderId).data;
      assert.equal(record.promotionCode, 'FOREST40');
      assert.equal(record.discountCents, discountCents);
      assert.equal(record.promotionMargin.minimumCents, artwork === '75-leaves' && size === '9x12' ? 100 : 500);
      assert.equal(record.promotionMargin.remainingCents, retained[artwork][size === '9x12' ? 0 : 1]);
      assert.equal(record.promotionMargin.revenueCents, printCents + 1285);
      const wrong = { amount: 1, currency: 'USD' };
      assert.equal((await notify(f.pay(orderId, { amount_money: wrong, total_money: wrong }))).status, 502);
      assert.equal(f.records.get('order-' + orderId).data.prodigiId, undefined);
      await f.admin({ action: 'promotion-disable' });
      const payment = f.pay(orderId);
      assert.equal((await notify(payment)).status, 200);
      assert.equal((await notify(payment)).status, 200);
      const draft = [...f.drafts.values()].find(order => order.merchantReference === orderId);
      assert.equal(draft.items[0].sku, catalog.variants[size]);
      assert.equal(draft.items[0].quantity, 1);
      assert(draft.items[0].assets[0].url.includes(artwork));
      assert.equal(f.submits(), 0);
      const analytics = f.purchases.at(-1).events[0].params;
      assert.deepEqual([analytics.value, analytics.coupon, analytics.items[0].discount],
        [printCents / 100, 'FOREST40', discountCents / 100]);
      await f.admin({ action: 'promotion-enable' });
    }
  }
  assert.equal(f.drafts.size, 10);
  assert.equal(f.purchases.length, 10);
});

test('FOREST40 rejects invalid, stacked, disabled and expired codes before creating a link', async t => {
  let current = forestCampaignEnd - 60_000;
  t.mock.method(Date, 'now', () => current);
  const f = fixture({}, 'production', forestCampaignPolicy);
  const input = customer({ promotionCode: 'FOREST40' });
  for (const promotionCode of ['wrong', 'FOREST40,FOREST40', ['FOREST40']]) {
    assert.equal((await f.post('review', { ...input, promotionCode })).status, 400);
  }
  assert.equal((await f.post('review', { ...input, artwork: 'dragon-lily' })).status, 400);
  assert.equal((await f.post('admin', { action: 'promotion-disable' })).status, 401);
  const review = await (await f.post('review', input)).json();
  assert.equal(review.expires, forestCampaignEnd);
  assert.equal((await (await f.admin({ action: 'promotion-disable' })).json()).enabled, false);
  assert.equal((await f.post('review', input)).status, 400);
  assert.equal((await f.post('checkout', { reviewId: review.reviewId })).status, 409);
  const regular = await f.post('review', { ...input, promotionCode: '' });
  assert.equal((await regular.json()).printCents, 4500);
  assert.equal((await (await f.admin({ action: 'promotion-enable' })).json()).enabled, true);
  current = forestCampaignEnd;
  assert.equal((await f.post('review', input)).status, 400);
  assert.equal((await f.post('checkout', { reviewId: review.reviewId })).status, 409);
  assert.equal((await (await f.admin({ action: 'promotion-enable' })).json()).enabled, false);
  assert.equal(f.orders.size, 0);
});

test('donations round up in cents and use positive realized contribution after fees and landed costs', () => {
  const inputs = { revenueCents: 3985, feeCents: 237, landedCents: 3000 };
  assert.equal(contribution({ artwork: 'a-forest-forgotten', ...inputs }).donationCents, 150);
  assert.equal(contribution({ artwork: '75-leaves', ...inputs }).donationCents, 561);
  assert.equal(contribution({ artwork: '75-leaves', ...inputs, landedCents: 4000 }).donationCents, 0);
  assert.equal(contribution({ artwork: 'unmapped', ...inputs }), null);
  assert.equal(contribution({ artwork: '75-leaves', ...inputs, feeCents: 2.5 }), null);
});

test('missing or stressed fee reserve blocks the discount without creating a regular-price link', async t => {
  t.mock.method(Date, 'now', () => forestCampaignEnd - 60_000);
  for (const promotionFeeReserve of [undefined, { basisPoints: 950, fixedCents: 30 }]) {
    const f = fixture({}, 'production', { ...forestCampaignPolicy, promotionFeeReserve });
    const order = customer({ artwork: 'a-forest-forgotten', promotionCode: 'FOREST40' });
    const rejected = await f.post('review', order);
    assert.equal(rejected.status, 409);
    assert.match((await rejected.json()).error, /selection is unchanged/i);
    assert.equal(f.orders.size, 0);
    assert.equal((await f.purchase({ ...order, promotionCode: '' })).status, 200);
  }
});

test('promotion dashboard preparation rechecks supplier costs, actual fees and the saved floor based on capture time', async t => {
  let clock = forestCampaignEnd - 60_000;
  t.mock.method(Date, 'now', () => clock);
  const f = fixture({}, 'production', forestCampaignPolicy);
  const { orderId } = await (await f.purchase(customer({ artwork: '75-leaves', promotionCode: 'FOREST40' }))).json();
  const paymentDetails = captured => ({
    card_details: { card_payment_timeline: { captured_at: new Date(captured).toISOString() } },
    created_at: new Date(forestCampaignEnd - 90_000).toISOString(),
    updated_at: new Date(forestCampaignEnd + 60_000).toISOString(),
  });
  const paymentId = f.pay(orderId, paymentDetails(clock));
  assert.equal((await f.notify(paymentId, undefined, 'COMPLETED', new Date(clock).toISOString())).status, 200);
  clock = forestCampaignEnd + 60_000;
  const supplier = [...f.drafts.values()][0];
  const record = f.records.get('order-' + orderId).data;
  const usd = amount => ({ currency: 'USD', amount });
  const prepare = () => f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId });
  supplier.totals = { total: usd('25.85') };
  assert.equal((await (await prepare()).json()).code, 'PROMOTION_COST_UNVERIFIED');
  supplier.totals = { items: usd('13.00'), shipping: usd('12.85'), tax: usd('4.16'), total: usd('30.01') };
  assert.equal((await (await prepare()).json()).code, 'SUPPLIER_ORDER_LIMIT');
  supplier.totals = { items: usd('13.00'), shipping: usd('12.85'), tax: usd('1.81'), total: usd('27.66') };
  f.setDestinationShipping(1500);
  assert.equal((await prepare()).status, 409);
  f.setDestinationShipping(1285);
  const originalMargin = record.promotionMargin;
  delete record.promotionMargin;
  assert.equal((await (await prepare()).json()).code, 'PROMOTION_COST_UNVERIFIED');
  record.promotionMargin = originalMargin;
  const timely = await prepare();
  assert.equal(timely.status, 200);
  assert.equal((await timely.json()).promotionMargin.minimumCents, 100);

  f.pay(orderId, { ...paymentDetails(forestCampaignEnd - 1), processing_fee: [{ amount_money: { currency: 'USD', amount: 350 } }] });
  const higherFee = await prepare();
  assert.equal(higherFee.status, 200);
  assert.equal((await higherFee.json()).promotionMargin.feeCents, 350);

  f.pay(orderId, { ...paymentDetails(forestCampaignEnd - 1), processing_fee: [{ amount_money: { currency: 'USD', amount: 650 } }] });
  assert.equal((await (await prepare()).json()).code, 'PROMOTION_MARGIN_HOLD');

  for (const capture of [undefined, forestCampaignEnd, forestCampaignEnd + 1000]) {
    f.pay(orderId, capture === undefined ? { created_at: paymentDetails(clock).created_at } : paymentDetails(capture));
    assert.equal((await (await prepare()).json()).code, 'PROMOTION_MARGIN_HOLD');
  }
  f.pay(orderId, paymentDetails(forestCampaignEnd - 1));
  assert.equal(f.submits(), 0);

  const reconcile = () => f.admin({ action: 'reconcile-promotion', confirm: 'reconcile-settled-promotion', orderId,
    settledSquareFeeCents: 155, finalSupplierInvoiceCents: 2766 });
  assert.equal((await reconcile()).status, 409);
  supplier.status = 'shipped';
  const result = await reconcile();
  assert.equal(result.status, 200);
  const { promotionReconciliation } = await result.json();
  assert.equal(promotionReconciliation.beforeDonationCents, 1064);
  assert.equal(promotionReconciliation.donationCents, 798);
  assert.equal(f.records.get('order-' + orderId).data.promotionReconciliation.remainingCents, 266);
  assert.equal(f.submits(), 0);
});

test('a new fee allowance is enforced before checkout even after a successful review', async t => {
  t.mock.method(Date, 'now', () => forestCampaignEnd - 60_000);
  const terms = structuredClone(forestCampaignPolicy);
  const f = fixture({}, 'production', terms);
  const input = customer({ artwork: 'a-forest-forgotten', promotionCode: 'FOREST40' });
  const review = await f.post('review', input);
  assert.equal(review.status, 200);
  terms.promotionFeeReserve.basisPoints = 950;
  const { reviewId } = await review.json();
  const result = await f.post('checkout', { reviewId });
  assert.equal(result.status, 409);
  assert.equal((await result.json()).code, 'PROMOTION_MARGIN_FLOOR');
  assert.equal(f.orders.size, 0);
});

test('a Square link issued before FOREST40 expires cannot carry the $1 floor on a late capture', async t => {
  let clock = forestCampaignEnd - 60_000;
  t.mock.method(Date, 'now', () => clock);
  const f = fixture({}, 'production', forestCampaignPolicy);
  const input = customer({ artwork: '75-leaves', promotionCode: 'FOREST40' });
  const link = await f.purchase(input);
  assert.equal(link.status, 200);
  const { orderId } = await link.json();
  assert.equal(f.records.get('order-' + orderId).data.promotionMargin.minimumCents, 100);

  clock = forestCampaignEnd + 1000;
  const paymentId = f.pay(orderId, {
    created_at: new Date(forestCampaignEnd - 1000).toISOString(),
    card_details: { card_payment_timeline: { captured_at: new Date(clock).toISOString() } },
  });
  assert.equal((await f.notify(paymentId, undefined, 'COMPLETED', new Date(clock).toISOString())).status, 200);
  const supplier = [...f.drafts.values()][0];
  const usd = amount => ({ currency: 'USD', amount });
  supplier.totals = { items: usd('13.00'), shipping: usd('12.85'), tax: usd('1.81'), total: usd('27.66') };
  const outcome = await f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId });
  assert.equal(outcome.status, 409);
  assert.equal((await outcome.json()).code, 'PROMOTION_MARGIN_HOLD');
  assert.equal((await f.post('review', input)).status, 400);
  assert.equal(f.orders.size, 1);
  assert.equal(f.submits(), 0);
});

test('bundle gate is independent of individual checkout and refuses promotions and invalid selections', async () => {
  const bundle = customer({ artwork: 'complete-studio-collection' });
  const off = fixture({}, 'production', forestCampaignPolicy);
  assert.equal((await off.post('review', bundle)).status, 503);
  const f = fixture({ STUDIO_BUNDLES_ENABLED: 'true' }, 'production', forestCampaignPolicy);
  assert.equal((await (await f.status()).json()).bundles, true);
  assert.equal((await f.post('review', { ...bundle, promotionCode: 'FOREST40' })).status, 400);
  for (const change of [{ quantity: 2 }, { size: '9x13' }]) {
    assert((await f.post('review', { ...bundle, ...change })).status >= 400);
  }
  f.invalidateQuoteLineId();
  assert.equal((await f.post('review', bundle)).status, 409);
  await f.admin({ action: 'bundle-disable' });
  assert.equal((await f.post('review', bundle)).status, 503);
  assert.equal((await (await f.status()).json()).checkout, true);
  assert.equal(f.orders.size, 0);
});

for (const [size, merchandise, production, landed, sku, feeAtFloor, maxTaxCharge, projectedRetained] of [
  ['9x12', 18000, '65.00', 9000, 'GLOBAL-PAP-9X12', 9667, 20829, 7495],
  ['12x16', 38000, '70.00', 9500, 'GLOBAL-PAP-12X16', 29167, 42429, 22451],
]) {
  test('verified bundle ' + size + ' binds five files once and holds on cost or funding discrepancies', async () => {
    const f = fixture({ STUDIO_BUNDLES_ENABLED: 'true' }, 'production', forestCampaignPolicy);
    const result = await f.purchase(customer({ artwork: 'complete-studio-collection', size, zip: '15213' }));
    assert.equal(result.status, 200, await result.clone().text());
    const { orderId } = await result.json();
    const paymentId = f.pay(orderId, { processing_fee: [{ amount_money: { amount: 500, currency: 'USD' } }] });
    assert.equal((await f.notify(paymentId)).status, 200);
    assert.equal((await f.notify(paymentId)).status, 200);
    assert.equal(f.drafts.size, 1);
    assert.equal(f.draftCalls.length, 1);
    const record = f.records.get('order-' + orderId).data;
    assert.equal(record.unitCents, merchandise);
    assert.equal(record.shippingCents, 1285);
    assert.equal(record.taxCents, Math.round(merchandise * .07) + Math.round(1285 * .07));
    const draft = [...f.drafts.values()][0];
    assert.equal(draft.submit, false);
    assert.equal(draft.items.length, 5);
    const urls = draft.items.map(item => {
      assert.equal(item.sku, sku);
      assert.equal(item.quantity, 1);
      assert.equal(item.assets.length, 1);
      return item.assets[0].url;
    });
    assert.equal(new Set(urls).size, 5);
    for (const url of urls) assert.equal((await f.download(url)).status, 200);
    assert.equal(record.bundleMargin.lines.reduce((sum, line) => sum + line.revenueCents, 0), merchandise + 1285);
    assert.equal(record.bundleMargin.lines.reduce((sum, line) => sum + line.landedCents, 0), landed);
    assert.equal(record.bundleMargin.lines.filter(line => line.donationCents > 0).length, 2);
    const prepare = fields => f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', orderId, ...fields });
    const funds = { confirmFunds: 'verified-available-funds', availableFundsCents: landed };
    const usd = amount => ({ currency: 'USD', amount });
    draft.totals = { items: usd(production), shipping: usd('12.85'), tax: usd('1.80'), total: usd((Number(production) + 14.65).toFixed(2)) };
    assert.equal((await (await prepare()).json()).code, 'BUNDLE_FUNDS_UNVERIFIED');
    const prepared = await prepare(funds);
    assert.equal(prepared.status, 200, await prepared.clone().text());
    const originalTotal = draft.totals.total;
    draft.totals.total = usd('100.00');
    assert.equal((await (await prepare(funds)).json()).code, 'SUPPLIER_CAP');
    draft.totals.total = originalTotal;
    const projection = bundleMargin({ ...record, totalCents: maxTaxCharge });
    assert.equal(projection.retainedCents, projectedRetained);
    assert.equal(projection.lines.reduce((sum, line) => sum + line.landedCents, 0), landed);
    f.pay(orderId, { processing_fee: [{ amount_money: { amount: feeAtFloor, currency: 'USD' } }] });
    const atFloor = await prepare(funds);
    assert.equal(atFloor.status, 200, await atFloor.clone().text());
    assert.equal((await atFloor.json()).bundleMargin.retainedCents, 500);
    f.pay(orderId, { processing_fee: [{ amount_money: { amount: feeAtFloor + 1, currency: 'USD' } }] });
    assert.equal((await (await prepare(funds)).json()).code, 'BUNDLE_FINANCIAL_HOLD');
    draft.status = 'shipped';
    const reconciled = await f.admin({
      action: 'reconcile-bundle', confirm: 'reconcile-settled-bundle', orderId,
      settledSquareFeeCents: 589, finalSupplierInvoiceCents: Math.round((Number(production) + 14.65) * 100),
      actualArtworkCosts: record.bundleItemCosts,
    });
    assert.equal(reconciled.status, 200, await reconciled.clone().text());
    const { bundleReconciliation } = await reconciled.json();
    assert.equal(bundleReconciliation.lines.reduce((sum, line) => sum + line.feeCents, 0), 589);
    assert.equal(bundleReconciliation.lines.reduce((sum, line) => sum + line.landedCents, 0), Math.round((Number(production) + 14.65) * 100));
    assert.equal(f.submits(), 0);
  });
}

test('a bundle payment amount mismatch cannot create a supplier draft', async () => {
  const f = fixture({ STUDIO_BUNDLES_ENABLED: 'true' }, 'production', forestCampaignPolicy);
  const link = await f.purchase(customer({ artwork: 'complete-studio-collection' }));
  assert.equal(link.status, 200);
  const { orderId } = await link.json();
  const paid = f.pay(orderId, { amount_money: { amount: 4500, currency: 'USD' } });
  assert.equal((await f.notify(paid)).status, 502);
  assert.equal(f.draftCalls.length, 0);
});

test('cart validates one mixed checkout, discount, payment, duplicate events and draft costs', async t => {
  const timestamp = forestCampaignEnd - 60_000;
  t.mock.method(Date, 'now', () => timestamp);
  const input = customer({ zip: '15213', promotionCode: 'FOREST40', cart: [
    { artwork: '75-leaves', size: '9x12', quantity: 2 },
    { artwork: '75-leaves', size: '12x16', quantity: 1 },
    { artwork: 'a-forest-forgotten', size: '12x16', quantity: 1 },
  ] });
  const off = fixture({}, 'production', forestCampaignPolicy);
  assert.equal((await off.post('review', input)).status, 503);
  const f = fixture({ STUDIO_CART_ENABLED: 'true' }, 'production', forestCampaignPolicy);
  assert.equal((await (await f.status()).json()).cart, true);
  f.consolidateQuotes();
  f.splitShipments(true);
  assert.equal((await f.post('review', input)).status, 409);
  f.splitShipments(false);
  f.setDestinationShipping(1500);
  assert.equal((await f.post('review', input)).status, 409);
  f.setDestinationShipping(1285);
  const checked = await f.post('review', input);
  assert.equal(checked.status, 200, await checked.clone().text());
  const review = await checked.json();
  assert.equal(review.printCents, 16800);
  assert.equal(review.discountCents, 11200);
  assert.equal(review.shippingCents, 1285);
  assert.equal(review.taxCents, 1266);
  assert.equal(review.lines.length, 3);
  const checkout = await f.post('checkout', { reviewId: review.reviewId });
  assert.equal(checkout.status, 200, await checkout.clone().text());
  const { orderId } = await checkout.json();
  const processing_fee = [{ amount_money: { amount: 700, currency: 'USD' } }];
  const paid = f.pay(orderId, { processing_fee, card_details: { card_payment_timeline: { captured_at: new Date(timestamp).toISOString() } } });
  const eventTime = new Date(timestamp).toISOString();
  const order = f.orders.get(orderId);
  order.line_items[0].quantity = '9';
  assert.equal((await f.notify(paid, undefined, 'COMPLETED', eventTime)).status, 502);
  order.line_items[0].quantity = '1';
  assert.equal((await f.notify(paid, undefined, 'COMPLETED', eventTime)).status, 200);
  assert.equal((await f.notify(paid, undefined, 'COMPLETED', eventTime)).status, 200);
  assert.equal(f.draftCalls.length, 1);
  const draft = [...f.drafts.values()][0];
  assert.equal(draft.items.length, 3);
  assert.equal(draft.submit, false);
  const largePrints = draft.items.filter(item => item.sku === 'GLOBAL-PAP-12X16');
  assert.equal(largePrints.length, 2);
  assert.notEqual(largePrints[0].assets[0].url, largePrints[1].assets[0].url);
  assert.equal((await f.download(largePrints[0].assets[0].url)).status, 200);
  assert.equal(draft.items.reduce((sum, row) => sum + row.quantity, 0), 4);
  const usd = amount => ({ currency: 'USD', amount });
  draft.totals = { items: usd('54.00'), shipping: usd('12.85'), tax: usd('1.80'), total: usd('68.65') };
  const prepare = () => f.admin({ action: 'prepare-dashboard', confirm: 'prepare-dashboard-fulfillment', confirmFunds: 'verified-available-funds', availableFundsCents: 10000, orderId });
  const originalArtwork = largePrints[1].assets[0].url;
  largePrints[1].assets[0].url = largePrints[0].assets[0].url;
  assert.equal((await prepare()).status, 409);
  largePrints[1].assets[0].url = originalArtwork;
  const result = await prepare();
  assert.equal(result.status, 200, await result.clone().text());
  const { cartMargin } = await result.json();
  assert.equal(cartMargin.find(line => line.artwork === '75-leaves' && line.size === '9x12').minimumCents, 200);
  assert.equal(cartMargin.find(line => line.artwork === 'a-forest-forgotten').donationPercent, 20);
  assert.equal(cartMargin.find(line => line.artwork === 'a-forest-forgotten').minimumCents, 500);
  assert.equal(cartMargin.find(line => line.artwork === '75-leaves' && line.size === '12x16').minimumCents, 500);
  f.pay(orderId, { processing_fee, card_details: { card_payment_timeline: {
    captured_at: new Date(forestCampaignEnd).toISOString(),
  } } });
  assert.equal((await (await prepare()).json()).code, 'CART_MARGIN');
  draft.totals.total = usd('90.00');
  assert.equal((await prepare()).status, 409);
  assert.equal(f.submits(), 0);
});

test('a regular larger cart exceeds legacy limits without bypassing shipping or promotion checks', async t => {
  t.mock.method(Date, 'now', () => forestCampaignEnd + 1);
  const input = customer({ zip: '15213', cart: [
    { artwork: 'mother-nature', size: '9x12', quantity: 5 },
    { artwork: 'ethereal-bloom', size: '12x16', quantity: 2 },
  ] });
  const f = fixture({ STUDIO_CART_ENABLED: 'true' }, 'production', forestCampaignPolicy);
  assert.equal((await f.post('review', { ...input, promotionCode: 'FOREST40' })).status, 400);
  assert.equal((await f.post('review', { ...input, cart: [{ artwork: 'complete-studio-collection', size: '9x12', quantity: 1 }] })).status, 400);
  const bulk = await f.post('review', { ...input, cart: [{ artwork: 'mother-nature', size: '9x12', quantity: 11 }] });
  assert.equal((await bulk.json()).code, 'CART_BULK_INQUIRY');
  assert.equal((await f.post('review', { ...input, cart: [{ artwork: 'mother-nature', size: '9x12', quantity: 10 }] })).status, 200);
  const reviewed = await f.post('review', input);
  assert.equal(reviewed.status, 200, await reviewed.clone().text());
  const { reviewId, printCents, shippingCents } = await reviewed.json();
  assert.equal(printCents, 41500);
  assert.equal(shippingCents, 1285);
  f.setDestinationShipping(1300);
  assert.equal((await f.post('checkout', { reviewId })).status, 409);
  assert.equal(f.orders.size, 0);
  f.setDestinationShipping(1285);
  assert.equal((await f.post('checkout', { reviewId })).status, 200);
});

test('Regal diagnostics exercise six variants with checkout closed and write no orders', async () => {
  const f = fixture({}, 'production', forestCampaignPolicy);
  assert.equal((await f.post('admin', { action: 'preflight-regal' })).status, 401);
  const result = await f.admin({ action: 'preflight-regal' });
  assert.equal(result.status, 200, await result.clone().text());
  const { checks } = await result.json();
  assert.equal(checks.length, 6);
  for (const [artwork, title] of Object.entries(catalog.regalArtworks)) {
    for (const [size, sku] of Object.entries(catalog.variants)) {
      const probe = checks.find(check => check.name === `regal:${artwork}:${size}`);
      assert(probe.ok, title);
      assert.equal(probe.sku, sku);
      assert.equal(probe.printCents, catalog.prices[size]);
      assert.equal(probe.shippingCents, 1285);
      assert.equal((await f.post('review', customer({ artwork, size }))).status, 503);
    }
  }
  assert.equal(f.orders.size + f.records.size + f.drafts.size, 0);
  f.masters.delete(artworkMasters.navy.key);
  const failed = await f.admin({ action: 'preflight-regal' });
  assert.equal(failed.status, 503);
  assert.equal((await failed.json()).checks.filter(check => !check.ok).length, 2);
});

test('Regal blocks FOREST40, then binds regular-price Square payments to verified draft artwork', async () => {
  const f = fixture({ STUDIO_REGAL_ENABLED: 'true', STUDIO_CART_ENABLED: 'true' }, 'production', forestCampaignPolicy);
  assert.equal((await (await f.status()).json()).regal, true);
  assert.equal((await f.post('review', customer({ artwork: 'navy', promotionCode: 'FOREST40' }))).status, 400);
  assert.equal((await f.post('review', customer({
    promotionCode: 'FOREST40',
    cart: [{ artwork: 'navy', size: '9x12', quantity: 1 }, { artwork: 'mother-nature', size: '12x16', quantity: 1 }],
  }))).status, 400);
  for (const [artwork] of Object.entries(catalog.regalArtworks)) {
    for (const [size, sku] of Object.entries(catalog.variants)) {
      const link = await f.purchase(customer({ artwork, size }));
      assert.equal(link.status, 200, await link.clone().text());
      const { orderId } = await link.json();
      assert.equal(f.orders.get(orderId).line_items[0].base_price_money.amount, catalog.prices[size]);
      const payment = f.pay(orderId);
      const result = await f.notify(payment);
      assert.equal(result.status, 200, await result.clone().text());
      assert.equal((await f.notify(payment)).status, 200);
      const draft = [...f.drafts.values()].find(item => item.merchantReference === orderId);
      assert.equal(draft.items[0].sku, sku);
      assert.equal(new URL(draft.items[0].assets[0].url).pathname.split('/').at(-1), artworkMasters[artwork].key);
      assert.equal(draft.submit, false);
    }
  }
  assert.equal(f.drafts.size, 6);
  assert.equal(f.submits(), 0);
});
