import catalog from './studio-catalog.json' with { type: 'json' };
import { cartMargin, cartOffer } from './studio-cart.mjs';
import { bundleAllocation, bundleId, bundleMargin, bundleOffer, bundleQuote, spendingLimits } from './studio-bundles.mjs';
import { contribution, promotionCode, promotionEnd, promotionMargin } from './studio-promotion-margin.mjs';
import { purchaseConsent } from './studio-analytics.mjs';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { decryptRecipient, encryptRecipient, equal, fileIdentity, fulfillmentDetails, selection, selectionFileIdentity, studioArtworkTitles, StudioError, validId } from './studio-config.mjs';

import { prepareArtworkAccess, artworkReadable, artworkReady, createArtworkGrant, draftArtworkURL } from './studio-artwork.mjs';
import { destinationOffer, destinationSupplierQuote, retailTaxFor, shippingQuote, supplierCents } from './studio-finance.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const money = amount => ({ amount, currency: 'USD' });
const isMoney = (value, amount) => value?.currency === 'USD' && value.amount === amount;
const usdAmount = value => value?.currency === 'USD' && Number.isSafeInteger(value.amount) && value.amount >= 0;
const now = () => new Date().toISOString();

class ProviderError extends Error {
  constructor(provider, status, reference) {
    super(`${provider} API returned HTTP ${status}${reference}`);
    this.status = status;
  }
}

export function providers(config, fetcher = fetch, reportProvider = message => console.warn('[studio-print provider]', message)) {
  function reportProdigiFailure(base, path, method, outcome) {
    if (base.endsWith('/v4.0') && path === '/quotes') {
      reportProvider(`Prodigi v4 POST /v4.0/quotes: ${outcome}`);
    } else if (base.endsWith('/v5')) {
      const sku = Object.values(config.variants).find(value => path === '/catalogue/variants/' + encodeURIComponent(value));
      if (method === 'GET' && sku) {
        reportProvider(`Prodigi v5 GET /v5/catalogue/variants/${sku}: ${outcome}`);
      }
    }
  }

  async function call(provider, base, headers, path, body, extra, method = body === undefined ? 'GET' : 'POST', includeStatus = false) {
    let result;
    try {
      result = await fetcher(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers, ...extra },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(7000),
        redirect: 'error',
      });
    } catch {
      if (provider === 'Prodigi') reportProdigiFailure(base, path, method, 'transport failure');
      throw new Error(`${provider} transport failure`);
    }
    if (!result.ok) {
      if (provider === 'Prodigi') reportProdigiFailure(base, path, method, `HTTP ${result.status}`);
      const correlation = result.headers.get('x-correlation-id') ?? result.headers.get('x-request-id');
      const reference = validId(correlation) ? ` (request ${correlation})` : '';
      throw new ProviderError(provider, result.status, reference);
    }
    const payload = await result.json();
    return includeStatus ? { payload, upstreamStatus: result.status } : payload;
  }
  return {
    square: (path, body) => call('Square', 'https://connect.squareup.com/v2', {
      Authorization: `Bearer ${config.squareToken}`, 'Square-Version': '2026-11-18',
    }, path, body),
    quote: (body) => call('Prodigi', 'https://api.prodigi.com/v4.0', {
      'X-API-Key': config.prodigiKey.slice('live_'.length),
    }, '/quotes', body),
    census: query => call('Address verification', 'https://geocoding.geo.census.gov', {},
      '/geocoder/geographies/address?' + query),
    quoteOrder: async body => {
      const { payload, upstreamStatus } = await call('Prodigi', 'https://api.prodigi.com/v5', {
        'X-API-Key': config.prodigiKey,
      }, '/quotes/order', body, {}, 'POST', true);
      return { quote: payload?.data, upstreamStatus };
    },
    prodigi: async (path, body, extra, method) => (await call('Prodigi', 'https://api.prodigi.com/v5', {
      'X-API-Key': config.prodigiKey,
    }, path, body, extra, method)).data,
  };
}

export function checkVariant(variant, selected) {
  const [width, height] = selected.size.split('x').map(Number);
  const sides = [variant?.dimensions?.width?.in, variant?.dimensions?.height?.in].sort((a, b) => a - b);
  const requiredAreas = Array.isArray(variant?.printAreas)
    ? variant.printAreas.filter(area => area?.required === true) : [];
  const dimensionTolerance = 0.02;
  // Compare against inclusive bounds so subtraction doesn't inflate a boundary difference.
  const matchesDimension = (actual, expected) => Number.isFinite(actual) &&
    actual >= expected - dimensionTolerance && actual <= expected + dimensionTolerance;
  if (typeof variant?.sku !== 'string' || variant.sku.toUpperCase() !== selected.sku ||
      variant.attributes?.paperType !== 'lpp' || variant.attributes?.substrateWeight !== '240gsm' ||
      !matchesDimension(sides[0], width) || !matchesDimension(sides[1], height) ||
      requiredAreas.length !== 1 || requiredAreas[0].name !== 'default' ||
      !Array.isArray(variant.shipsTo) || !variant.shipsTo.some(country => ['US', 'Worldwide'].includes(country))) {
    throw new StudioError(503, 'The requested Lustre print variant is unavailable.');
  }
}

function checkOrder(order, record, locationId) {
  if (record.cartLines) {
    const expected = new Map(record.cartLines.map(line => [cartLineUid(line), line]));
    if (!Array.isArray(order?.line_items) || order.line_items.length !== expected.size ||
        new Set(order.line_items.map(line => line.uid)).size !== expected.size ||
        order.line_items.some(line => {
          const saved = expected.get(line.uid);
          return !saved || line.name !== saved.name || line.quantity !== String(saved.quantity) ||
            !isMoney(line.base_price_money, saved.unitCents) || line.applied_discounts?.length;
        })) throw new Error('Square cart items do not match the verified order');
    // Validate common merchant, shipping, tax and total fields with the same verifier.
    checkOrder({ ...order, line_items: [{ uid: 'studio-print', name: record.lineName, quantity: '1', base_price_money: money(record.unitCents) }] },
      { ...record, cartLines: undefined }, locationId);
    return;
  }
  const line = order?.line_items?.[0];
  const charge = order?.service_charges?.[0];
  if (!order || order.id !== record.orderId || order.location_id !== locationId || order.reference_id !== record.attemptId ||
      order.line_items?.length !== 1 || line.uid !== (record.artwork === bundleId ? 'studio-bundle' : 'studio-print') || line.name !== record.lineName ||
      line.quantity !== String(record.quantity) || !isMoney(line.base_price_money, record.unitCents) ||
      (record.shippingCents
        ? order.service_charges?.length !== 1 || charge.uid !== 'studio-shipping' || !isMoney(charge.amount_money, record.shippingCents)
        : order.service_charges?.length) ||
      !isMoney(order.total_tax_money, record.taxCents) || !isMoney(order.total_money, record.totalCents) ||
      (order.total_discount_money && !isMoney(order.total_discount_money, 0)) ||
      (order.total_tip_money && !isMoney(order.total_tip_money, 0)) || order.returns?.length) {
    throw new Error('Square order does not match Studio checkout');
  }
}

function checkoutURL(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password ||
      url.hostname !== 'square.link' || url.port || !/^\/u\/[a-z\d_-]+$/i.test(url.pathname)) {
    throw new Error('Unexpected Square checkout URL');
  }
  return url.href;
}

function fulfillmentSnapshot(order) {
  return {
    state: order.status,
    costs: order.totals ?? null,
    tracking: (order.shipments ?? []).map(shipment => ({
      carrier: shipment.carrier, trackingNumber: shipment.trackingNumber, trackingUrl: shipment.trackingUrl,
    })),
  };
}

const pauseKey = 'control-fulfillment';
const bundleGate = 'control-bundle-checkout';
const promotionKey = 'control-promotion-forest40';
const submissionStates = new Set([
  'pending_submission', 'submitted', 'in_production', 'partially_shipped', 'shipped', 'completed', 'paused', 'on_hold',
]);
const settled = record => Date.now() - Date.parse(record.approvalAttemptAt) >= 120000;
const adminActions = new Set([
  'promotion-disable', 'promotion-enable', 'reconcile-promotion',
  'bundle-disable', 'bundle-enable', 'reconcile-bundle', 'reconcile-cart',
  'retry-draft', 'refresh', 'prepare-dashboard', 'pause', 'resume', 'view', 'list', 'preflight', 'test-invite',
]);
const reviewValidMs = 10 * 60 * 1000;
const reviewKey = id => 'review-' + id;
const orderKey = id => 'order-' + id;
const reviewIdValid = value => typeof value === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(value);

const approvalConflict = (code, message, stage = 'draft-validation') =>
  new StudioError(409, message, code, stage);

const draftItemStatuses = new Set(['pending', 'ok', 'not_yet_downloaded']);
const draftAssetStatuses = new Set(['NotYetDownloaded', 'not_yet_downloaded', 'in_progress', 'complete']);

function matchDraft(order, record, details) {
  const items = Array.isArray(order.items) ? order.items : [];
  const ignored = items.filter(item => item?.status === 'ignored');
  const candidates = items.filter(item => item?.status !== 'ignored');
  const actual = candidates[0];
  const asset = actual?.assets?.[0];
  const expected = details.recipient;
  const recipient = order.recipient;
  if (order.status !== 'draft' || !order.allowedActions?.includes('submit') || order.shippingMethod !== 'standard') {
    throw approvalConflict('DRAFT_STATE_OR_SHIPPING', 'Prodigi draft state or shipping method is invalid.');
  }
  if (candidates.length !== 1 || !validId(actual?.id) ||
      typeof (actual.sku ?? actual.catalogueVariantId) !== 'string' ||
      (actual.sku ?? actual.catalogueVariantId).toUpperCase() !== record.sku ||
      actual.quantity !== record.quantity || actual.sizing !== 'fitPrintArea') {
    throw approvalConflict('DRAFT_PRODUCT', 'Prodigi draft product differs from the verified order.');
  }
  if (!draftItemStatuses.has(actual.status)) {
    throw approvalConflict('DRAFT_ITEM_STATUS', 'Prodigi draft item status is not recognized as ready for approval.');
  }
  if (actual.assets?.length !== 1 || asset?.printArea !== 'default' || typeof asset.url !== 'string') {
    throw approvalConflict('DRAFT_ARTWORK', 'Prodigi draft artwork differs from the verified order.');
  }
  if (!draftAssetStatuses.has(asset.status)) {
    throw approvalConflict('DRAFT_ASSET_STATUS', 'Prodigi draft artwork status is not recognized as ready for approval.');
  }
  let identity;
  try { identity = fileIdentity(asset.url); } catch {
    throw approvalConflict('DRAFT_ARTWORK', 'Prodigi draft artwork differs from the verified order.');
  }
  if (identity !== record.fileIdentity) {
    throw approvalConflict('DRAFT_ARTWORK', 'Prodigi draft artwork differs from the verified order.');
  }
  if (recipient?.name !== expected.name || recipient.email !== expected.email ||
      Object.entries(expected.address).some(([key, value]) => (recipient.address?.[key] ?? '') !== value)) {
    throw approvalConflict('DRAFT_RECIPIENT', 'Prodigi draft shipping information differs from the verified order.');
  }
  // Prodigi support #392619 confirmed retained ignored lines are not fulfilled or billed.
  if (new Set(items.map(item => item?.id)).size !== items.length ||
      ignored.some(item => !validId(item.id) || item.sku != null || item.catalogueVariantId != null ||
        item.unitPrice != null || item.lineTotal != null)) {
    throw approvalConflict('DRAFT_IGNORED_ITEMS_UNEXPECTED', 'Ignored Prodigi lines contain unexpected product or pricing data.');
  }
  return asset.url;
}

function checkBudget(order, config) {
  const amount = supplierCents(order.totals?.total);
  if (amount === null || amount <= 0) {
    throw approvalConflict('SUPPLIER_TOTAL_INVALID', 'A positive, verified USD supplier total is required.');
  }
  if (amount > config.maxCostCents) {
    throw approvalConflict('SUPPLIER_CAP', 'The supplier total exceeds the configured spending limit.');
  }
  return amount;
}

// Keep the off-mode route independent of the order store and all write paths.
export async function studioPreflight(config, { square, prodigi, quote: requestQuote }, artworkStore) {
  const [location, merchant, results, artwork] = await Promise.all([
    square('/locations/' + config.locationId), square('/merchants/' + config.merchantId),
    Promise.all(Object.entries(config.variants).map(async ([size, sku]) => {
      const selected = { size, sku, quantity: 1 };
      const variant = await prodigi('/catalogue/variants/' + encodeURIComponent(sku));
      checkVariant(variant, selected);
      return { size, sku, name: variant.name, dimensions: variant.dimensions, printAreas: variant.printAreas,
        shipsTo: variant.shipsTo, standardQuote: await shippingQuote(requestQuote, selected) };
    })),
    Promise.all(Object.keys(catalog.artworks).map(async id => ({ artwork: id, ready: await artworkReady(artworkStore, id) }))),
  ]);
  checkSquareIdentity(config, location, merchant);
  return { results, artwork };
}

function checkSquareIdentity(config, location, merchant) {
  if (location.location?.id !== config.locationId || location.location.country !== 'US' ||
      location.location.currency !== 'USD' || location.location.status !== 'ACTIVE' ||
      location.location.merchant_id !== config.merchantId || merchant.merchant?.id !== config.merchantId ||
      merchant.merchant.status !== 'ACTIVE' || merchant.merchant.country !== 'US' ||
      merchant.merchant.currency !== 'USD' || merchant.merchant.main_location_id !== config.locationId) {
    throw new StudioError(409, 'Square merchant or location failed validation.');
  }
}

export function assertSquareWebhookSignature(webhookUrl, webhookKey, raw, signature) {
  const expected = createHmac('sha256', webhookKey).update(webhookUrl).update(raw).digest('base64');
  if (!equal(expected, signature ?? '')) throw new StudioError(401, 'Invalid webhook signature.');
}

const diagnosticAddresses = [
  ['allegheny', '4400 Forbes Avenue', 'Pittsburgh', 'PA', '15213', 700],
  ['philadelphia', '2600 Benjamin Franklin Parkway', 'Philadelphia', 'PA', '19130', 800],
  ['pennsylvania-state', '1 North Second Street', 'Harrisburg', 'PA', '17101', 600],
  ['out-of-state', '111 S Grand Avenue', 'Los Angeles', 'CA', '90012', 0],
];

export async function productionPreflight(config, { square, prodigi, quoteOrder, census }, artworkStore, { regal = false } = {}) {
  if (!config.destinationQuotes) throw new StudioError(503, 'Production destination pricing is unavailable.');
  const check = async (name, probe) => {
    try { return { name, ok: true, ...await probe() }; }
    catch (error) {
      const status = error instanceof StudioError || error instanceof ProviderError ? error.status : undefined;
      const upstreamStatus = error instanceof ProviderError ? error.status : error.upstreamStatus;
      return { name, ok: false, ...(status && { status }),
        ...(error.code && { code: error.code }), ...(upstreamStatus && { upstreamStatus }),
        ...(error.originalSampleCode && { originalSampleCode: error.originalSampleCode }) };
    }
  };
  const sample = (size, [, line1, city, state, zip], artwork = 'mother-nature') => selection({
    artwork, size, quantity: 1, attemptId: randomUUID(),
    name: 'Diagnostic', email: 'diagnostic@example.com', line1, city, state, zip, country: 'US',
  }, config);
  if (regal) {
    const checks = await Promise.all(Object.keys(catalog.regalArtworks).flatMap(artwork =>
      Object.keys(config.variants).map(size => check(`regal:${artwork}:${size}`, async () => {
        const selected = sample(size, diagnosticAddresses[0], artwork);
        if (!await artworkReadable(artworkStore, artwork)) throw new StudioError(503, 'Artwork unavailable.');
        checkVariant(await prodigi('/catalogue/variants/' + encodeURIComponent(selected.sku)), selected);
        const priced = await destinationOffer(quoteOrder, census, config, selected);
        const { order } = await square('/orders/calculate', { order: squareOrderFor(config, priced) });
        const taxable = priced.unitCents + (priced.taxShipping ? priced.shippingCents : 0);
        const tax = order?.total_tax_money;
        if (!usdAmount(tax) || Math.abs(tax.amount - Math.round(taxable * priced.taxBps / 10000)) > (priced.taxShipping ? 1 : 0) ||
            !isMoney(order.total_money, priced.unitCents + priced.shippingCents + tax.amount)) {
          throw new StudioError(409, 'Square calculation failed verification.');
        }
        return { sku: selected.sku, printCents: priced.unitCents, shippingCents: priced.shippingCents, taxCents: tax.amount };
      }))));
    return { ok: checks.every(result => result.ok), checks };
  }
  const checks = await Promise.all([
    check('square-identity', async () => {
      const [location, merchant] = await Promise.all([
        square('/locations/' + config.locationId), square('/merchants/' + config.merchantId),
      ]);
      checkSquareIdentity(config, location, merchant);
    }),
    ...Object.keys(catalog.artworks).map(artwork => check('artwork:' + artwork, async () => {
      if (!await artworkReadable(artworkStore, artwork)) throw new StudioError(503, 'Artwork unavailable.');
    })),
    ...Object.entries(config.variants).flatMap(([size, sku]) => [
      check('prodigi-catalogue:' + size, async () => {
        checkVariant(await prodigi('/catalogue/variants/' + encodeURIComponent(sku)), { sku, size });
      }),
      check('prodigi-standard:' + size, async () => {
        const result = await destinationSupplierQuote(quoteOrder, config, sample(size, diagnosticAddresses[0]));
        return { shippingCents: result.shippingCents, supplierQuoteCents: result.supplierQuoteCents,
          upstreamStatus: result.upstreamStatus };
      }),
    ]),
    ...diagnosticAddresses.map((address, index) =>
      check('census-and-retail-tax:' + address[0], async () => {
        const taxBps = address[5];
        const size = index % 2 === 0 ? '9x12' : '12x16';
        const print = sample(size, address);
        let tax;
        let originalSampleCode;
        try {
          tax = await retailTaxFor(census, config, print.recipient.address);
        } catch (error) {
          if (address[0] !== 'philadelphia' || !(error instanceof StudioError) || error.status !== 400) throw error;
          originalSampleCode = error.code;
          const alternate = sample(size, ['philadelphia', '520 Chestnut Street', 'Philadelphia', 'PA', '19106']);
          try {
            tax = await retailTaxFor(census, config, alternate.recipient.address);
          } catch (alternateError) {
            alternateError.originalSampleCode = originalSampleCode;
            throw alternateError;
          }
        }
        const selected = { ...print, ...tax, shippingCents: config.standardShippingCents };
        if (selected.taxBps !== taxBps || selected.taxShipping !== (taxBps > 0)) {
          throw new StudioError(409, 'Unexpected retail tax jurisdiction.');
        }
        const base = selected.unitCents + (selected.taxShipping ? selected.shippingCents : 0);
        const expected = Math.round(base * taxBps / 10000);
        const { order } = await square('/orders/calculate', { order: squareOrderFor(config, selected) });
        if (!usdAmount(order?.total_tax_money) ||
            Math.abs(order.total_tax_money.amount - expected) > (selected.taxShipping ? 1 : 0) ||
            !isMoney(order.total_money, selected.unitCents + selected.shippingCents + order.total_tax_money.amount)) {
          throw new StudioError(409, 'Square calculation failed verification.');
        }
        return { size, shippingCents: selected.shippingCents, taxBps, taxCents: order.total_tax_money.amount,
          ...(originalSampleCode && { originalSampleCode }) };
      })),
  ]);
  return { mode: 'off', checkout: false, ok: checks.every(check => check.ok), checks };
}

function cartLineUid(line) { return 'studio-' + line.artwork + '-' + line.size; }

function squareLineName(selected) {
  const kind = selected.artwork === bundleId ? 'Five Studio Prints' : 'Studio Print';
  return `${selected.title} · ${kind} · ${selected.size.replace('x', ' × ')} in`;
}

function squareOrderFor(config, selected) {
  const { attemptId, quantity, unitCents, taxShipping, taxBps } = selected;
  const lineName = squareLineName(selected);
  const { shippingCents } = selected;
  return {
    location_id: config.locationId, reference_id: attemptId,
    line_items: selected.cartLines
      ? selected.cartLines.map(line => ({ uid: cartLineUid(line), name: line.name, quantity: String(line.quantity), base_price_money: money(line.unitCents) }))
      : [{ uid: selected.artwork === bundleId ? 'studio-bundle' : 'studio-print', name: lineName, quantity: String(quantity), base_price_money: money(unitCents) }],
    ...(shippingCents > 0 && { service_charges: [{
      uid: 'studio-shipping', name: 'U.S. shipping', amount_money: money(shippingCents),
      calculation_phase: 'SUBTOTAL_PHASE', taxable: taxShipping,
    }] }),
    ...(taxBps > 0 && { taxes: [{
      name: 'Sales tax', percentage: String(taxBps / 100), scope: 'ORDER', type: 'ADDITIVE',
    }] }),
  };
}

export function studioService(config, store, { square, prodigi, quote: requestQuote, quoteOrder, census }, artworkStore, onVerifiedPurchase = () => {}) {
  async function enabled() {
    if (!config.destinationQuotes && !Object.keys(config.destinations).length) return false;
    const gate = await store.getWithMetadata(pauseKey, { type: 'json', consistency: 'strong' });
    return !gate || gate.data?.paused === false;
  }

  async function requireEnabled() {
    if (!await enabled()) throw new StudioError(503, 'Studio Print checkout or fulfillment is paused.');
  }

  async function bundlesEnabled() {
    if (config.mode !== 'live' || !config.destinationQuotes || !config.bundlesEnabled) return false;
    const gate = await store.getWithMetadata(bundleGate, { type: 'json', consistency: 'strong' });
    return !gate || gate.data?.disabled === false;
  }

  async function requireBundleAccess(order) {
    if (order.artwork === bundleId && !await bundlesEnabled()) {
      throw new StudioError(503, 'Complete Studio Collection checkout is unavailable.');
    }
  }

  function requireSelectedArtwork(selected, dashboard = false) {
    if (selected.cartLines) return Promise.all([...new Set(selected.cartLines.map(line => line.artwork))]
      .map(artwork => requireArtwork(artwork, dashboard)));
    return selected.bundleFiles
      ? Promise.all(selected.bundleFiles.map(({ artwork }) => requireArtwork(artwork, dashboard)))
      : requireArtwork(selected.artwork, dashboard);
  }

  function addressOffer(selected) {
    if (selected.cartLines) return cartOffer(quoteOrder, census, config, selected);
    return selected.artwork === bundleId
      ? bundleOffer(quoteOrder, census, config, selected)
      : destinationOffer(quoteOrder, census, config, selected);
  }

  function authorizeTest(input) {
    if (config.mode === 'live-test' &&
        (typeof input.invite !== 'string' || input.invite.length !== 64 || !equal(input.invite, config.testInvite))) {
      throw new StudioError(404, 'Studio Print checkout is unavailable.');
    }
  }

  async function claimTest(attemptId) {
    if (config.mode !== 'live-test') return;
    const key = 'live-test-' + config.testRun;
    const saved = await store.setJSON(key, { attemptId }, { onlyIfNew: true });
    if (!saved.modified && (await store.getWithMetadata(key, { type: 'json', consistency: 'strong' }))?.data.attemptId !== attemptId) {
      throw new StudioError(409, 'The one-order test has already been claimed.');
    }
  }

  async function requireArtwork(artwork, dashboard = false) {
    if (!await artworkReady(artworkStore, artwork)) {
      if (dashboard) throw new StudioError(503, 'The private artwork master is unavailable.', 'ARTWORK_UNAVAILABLE', 'artwork-access');
      throw new StudioError(503, 'The verified Studio Print master is unavailable.');
    }
  }

  async function variantFor(selected) {
    if (selected.cartLines) return Promise.all([...new Map(selected.cartLines.map(line => [line.sku, line])).values()].map(variantFor));
    const variant = await prodigi('/catalogue/variants/' + encodeURIComponent(selected.sku));
    checkVariant(variant, selected);
    return variant;
  }

  function containsRegal(selected) {
    return Object.hasOwn(catalog.regalArtworks, selected.artwork) ||
      selected.cartLines?.some(line => Object.hasOwn(catalog.regalArtworks, line.artwork));
  }

  function requireRegalAccess(selected) {
    if (containsRegal(selected) && !config.regalEnabled) {
      throw new StudioError(503, 'The Regal Collection checkout is unavailable.');
    }
  }

  async function applyPromotion(selected, code, status = 400) {
    if (containsRegal(selected) && !(code === undefined || (typeof code === 'string' && !code.trim()))) {
      throw new StudioError(status, 'This promotional code is not valid for orders containing Regal Studio Prints.');
    }
    if (selected.cartLines) {
      if (selected.artwork === 'studio-cart' && !config.cartEnabled) throw new StudioError(503, 'Cart checkout is unavailable.');
      const priced = await applyPromotion({ ...selected, cartLines: undefined }, code, status);
      return { ...priced, cartLines: selected.cartLines.map(line => {
        const original = line.unitCents;
        const name = squareLineName({ ...line, title: studioArtworkTitles[line.artwork] });
        return { ...line, name, unitCents: priced.promotionCode ? original * 3 / 5 : original };
      }) };
    }
    if (code === undefined || (typeof code === 'string' && code.trim() === '')) return selected;
    if (typeof code !== 'string' || !/^forest40$/i.test(code.trim()) || config.mode !== 'live' || selected.artwork === bundleId) {
      throw new StudioError(status, 'This promotional code is not valid for this order.');
    }
    const control = await store.getWithMetadata(promotionKey, { type: 'json', consistency: 'strong' });
    if (control?.data?.disabled === true || Date.now() >= promotionEnd) {
      throw new StudioError(status, 'This promotional code is no longer available.');
    }
    const discountCents = Math.round(selected.unitCents * 40 / 100);
    return { ...selected, promotionCode, discountCents, unitCents: selected.unitCents - discountCents };
  }

  function checkOffer(selected) {
    if (config.mode === 'live-test' &&
        (selected.artwork !== 'mother-nature' || selected.size !== '9x12' || selected.unitCents !== 4500)) {
      throw new StudioError(400, 'The private test is limited to one $45 Mother Nature print.');
    }
    const { shippingCents, approvedSupplierCents, taxShipping, taxBps } = selected;
    const printCents = selected.unitCents * selected.quantity;
    const taxCents = Math.round((printCents + (taxShipping ? shippingCents : 0)) * taxBps / 10000);
    const totalCents = printCents + shippingCents + taxCents;
    const limits = spendingLimits(selected, config);
    if (totalCents > limits.customer || approvedSupplierCents > limits.landed) {
      throw new StudioError(409, 'The order exceeds the approved spending limit.');
    }
    const discountCents = selected.discountCents ?? 0;
    return { printCents, originalPrintCents: printCents + discountCents, discountCents,
      ...(selected.promotionCode && { promotionCode: selected.promotionCode }),
      shippingCents, taxCents, totalCents };
  }

  function requirePromotionAllowance(selected) {
    if (selected.promotionCode && (!config.destinationQuotes ||
        !Number.isSafeInteger(selected.supplierQuoteCents) || selected.supplierQuoteCents <= 0 ||
        selected.supplierQuoteCents > selected.approvedSupplierCents)) {
      throw new StudioError(409, 'This discount is unavailable. Your selection is unchanged. Remove the code to review the regular price.', 'PROMOTION_MARGIN_INPUT');
    }
  }

  async function review(input) {
    authorizeTest(input);
    await requireEnabled();
    const id = randomUUID();
    let selected = selection({ ...input, attemptId: id }, config);
    if (selected.cartLines && selected.cartLines.reduce((count, line) => count + line.quantity, 0) > catalog.consumerCartMaxPrints) {
      throw new StudioError(409, `For more than ${catalog.consumerCartMaxPrints} prints, please request a bulk quote.`, 'CART_BULK_INQUIRY');
    }
    requireRegalAccess(selected);
    await requireBundleAccess(selected);
    selected = await applyPromotion(selected, input.promotionCode);
    await requireSelectedArtwork(selected);
    await variantFor(selected);
    if (config.destinationQuotes) selected = await addressOffer(selected);
    requirePromotionAllowance(selected);
    const estimate = checkOffer(selected);
    // Square may round tax on the print and shipping separately.
    const { order } = await square('/orders/calculate', { order: squareOrderFor(config, selected) });
    const tax = order?.total_tax_money;
    const tolerance = (selected.cartLines ? (selected.taxBps > 0 ? selected.cartLines.length : 0) : (selected.taxShipping && estimate.shippingCents > 0 ? 1 : 0));
    if (!usdAmount(tax) || Math.abs(tax.amount - estimate.taxCents) > tolerance ||
        !isMoney(order.total_money, estimate.printCents + estimate.shippingCents + tax.amount)) {
      throw new Error('Unexpected Square tax calculation');
    }
    const offer = { ...estimate, taxCents: tax.amount, totalCents: order.total_money.amount };
    if (offer.totalCents > spendingLimits(selected, config).customer) {
      throw new StudioError(409, 'The order exceeds the approved spending limit.');
    }
    if (selected.cartLines) cartMargin({ ...selected, ...offer }, config);
    else if (selected.promotionCode) promotionMargin({ ...selected, ...offer }, config);
    if (selected.bundleFiles) bundleMargin({ ...selected, ...offer });
    const expires = Math.min(Date.now() + reviewValidMs, selected.promotionCode ? promotionEnd : Infinity);
    const saved = await store.setJSON(reviewKey(id), {
      version: 2, orderId: id, artwork: selected.artwork, size: selected.size, quantity: selected.quantity,
      attemptId: id, sku: selected.sku, fileIdentity: selectionFileIdentity(selected), unitCents: selected.unitCents,
      taxBps: selected.taxBps, taxShipping: selected.taxShipping, approvedSupplierCents: selected.approvedSupplierCents,
      supplierQuoteCents: selected.supplierQuoteCents,
      ...(selected.cartLines && { cart: selected.cartLines.map(({ artwork, size, quantity }) => ({ artwork, size, quantity })) }),
      ...offer, expires, recipientBox: encryptRecipient(selected.recipient, id, config.dataKey),
    }, { onlyIfNew: true });
    if (!saved.modified) throw new Error('Order review could not be saved');
    return { reviewId: id, ...offer, expires,
      ...(selected.cartLines && { lines: selected.cartLines.map(({ artwork, size, quantity, unitCents }) =>
        ({ artwork, size, quantity, unitCents })) }) };
  }

  async function checkout(input) {
    authorizeTest(input);
    await requireEnabled();
    if (!reviewIdValid(input.reviewId)) throw new StudioError(400, 'Review shipping and tax before checkout.');
    const entry = await store.getWithMetadata(reviewKey(input.reviewId), { type: 'json', consistency: 'strong' });
    const savedReview = entry?.data;
    if (!savedReview || !Number.isSafeInteger(savedReview.expires) || savedReview.expires <= Date.now()) {
      throw new StudioError(409, 'The order review has expired. Review shipping and tax again.');
    }
    const original = fulfillmentDetails(savedReview, config);
    requireRegalAccess(original);
    await requireBundleAccess(original);
    let selected = await applyPromotion(original, savedReview.promotionCode, 409);
    if (config.destinationQuotes) selected = await addressOffer(selected);
    requirePromotionAllowance(selected);
    const offer = checkOffer(selected);
    await requireSelectedArtwork(selected);
    const { artwork, size, quantity, unitCents, taxBps, taxShipping, recipient, attemptId, sku } = selected;
    const { shippingCents } = offer;
    if (savedReview.orderId !== input.reviewId || savedReview.attemptId !== input.reviewId ||
        unitCents !== savedReview.unitCents || offer.discountCents !== (savedReview.discountCents ?? 0) ||
        offer.promotionCode !== savedReview.promotionCode ||
        offer.originalPrintCents !== (savedReview.originalPrintCents ?? savedReview.printCents) || taxBps !== savedReview.taxBps || taxShipping !== savedReview.taxShipping ||
        selected.approvedSupplierCents !== savedReview.approvedSupplierCents ||
        selected.supplierQuoteCents !== savedReview.supplierQuoteCents ||
        savedReview.printCents !== offer.printCents || savedReview.shippingCents !== offer.shippingCents ||
        !Number.isSafeInteger(savedReview.taxCents) || savedReview.taxCents < 0 ||
        Math.abs(savedReview.taxCents - offer.taxCents) > (selected.cartLines ? (taxBps > 0 ? selected.cartLines.length : 0) : (taxShipping && shippingCents > 0 ? 1 : 0)) ||
        savedReview.totalCents !== offer.printCents + offer.shippingCents + savedReview.taxCents ||
        savedReview.totalCents > spendingLimits(selected, config).customer) {
      throw new StudioError(409, 'Pricing, shipping, or tax rules changed. Review the order again.');
    }
    const lineName = squareLineName(selected);
    await requireEnabled();
    if (savedReview.expires <= Date.now()) throw new StudioError(409, 'The order review has expired.');
    await variantFor(selected);
    if (!config.destinationQuotes) {
      const supplierEstimate = await shippingQuote(requestQuote, selected);
      if (supplierEstimate.productionCents + supplierEstimate.shippingCents > config.maxCostCents ||
          supplierEstimate.productionCents + supplierEstimate.shippingCents > selected.approvedSupplierCents) {
        throw new StudioError(409, 'Current supplier costs exceed the approved amount.');
      }
    }
    await requireEnabled();
    if (savedReview.expires <= Date.now()) throw new StudioError(409, 'The order review has expired.');
    await claimTest(attemptId);
    // Recheck the server-side campaign immediately before issuing the payment link.
    let margin;
    if (savedReview.promotionCode) {
      await applyPromotion(original, savedReview.promotionCode, 409);
      if (!selected.cartLines) margin = promotionMargin({ ...selected, ...offer, totalCents: savedReview.totalCents }, config);
    }
    let savedBundleMargin;
    if (selected.bundleFiles) {
      await requireBundleAccess(selected);
      savedBundleMargin = bundleMargin({ ...selected, ...offer, totalCents: savedReview.totalCents });
    }
    const confirmedCartMargin = selected.cartLines && cartMargin({ ...selected, ...offer, totalCents: savedReview.totalCents }, config);
    const { payment_link: link } = await square('/online-checkout/payment-links', {
      idempotency_key: attemptId,
      order: squareOrderFor(config, selected),
      checkout_options: { allow_tipping: false, ask_for_shipping_address: false, ...(selected.cartLines || offer.promotionCode || selected.bundleFiles || containsRegal(selected) ? { enable_coupon: false, enable_loyalty: false } : {}) },
      pre_populated_data: { buyer_email: recipient.email },
    });
    if (!validId(link?.order_id) || !validId(link.id)) throw new Error('Missing Square order ID');
    const url = checkoutURL(link.url);
    const { order } = await square('/orders/' + link.order_id);
    const tax = order?.total_tax_money;
    if (!usdAmount(tax) || tax.amount !== savedReview.taxCents) {
      throw new Error('Unexpected Square tax calculation');
    }
    const record = {
      orderId: link.order_id, paymentLinkId: link.id, attemptId, artwork, size, quantity, unitCents, shippingCents,
      taxCents: tax.amount, totalCents: savedReview.totalCents, approvedSupplierCents: selected.approvedSupplierCents,
      supplierQuoteCents: selected.supplierQuoteCents,
      lineName, version: 2, recipientBox: encryptRecipient(recipient, link.order_id, config.dataKey),
      sku, fileIdentity: selectionFileIdentity(selected),
      ...(selected.cartLines && { cart: savedReview.cart,
        cartLines: selected.cartLines.map(({ file, ...line }) => line), cartMargin: confirmedCartMargin }),
      ...(savedBundleMargin && { bundleMargin: savedBundleMargin, bundleItemCosts: selected.bundleItemCosts }),
      ...(offer.promotionCode && {
        promotionCode: offer.promotionCode, discountCents: offer.discountCents,
        originalPrintCents: offer.originalPrintCents, promotionMargin: margin,
      }),
      ...(config.purchaseAnalytics && input.analytics && { analytics: purchaseConsent(input.analytics) }), state: 'awaiting_payment', createdAt: now(),
    };
    checkOrder(order, record, config.locationId);
    const created = await store.setJSON(orderKey(record.orderId), record, { onlyIfNew: true });
    if (!created.modified) {
      const { data } = await load(record.orderId);
      const previous = fulfillmentDetails(data, config);
      if (data.attemptId !== attemptId || hash(previous.recipient) !== hash(recipient) ||
          data.artwork !== artwork || data.size !== size || data.quantity !== quantity ||
          data.fileIdentity !== record.fileIdentity || data.totalCents !== record.totalCents || data.promotionCode !== record.promotionCode ||
          data.discountCents !== record.discountCents || data.paymentId || data.state !== 'awaiting_payment') {
        throw new StudioError(409, 'This checkout attempt is no longer available.');
      }
    }
    return { url, orderId: record.orderId };
  }

  async function load(id) {
    const result = await store.getWithMetadata(orderKey(id), { type: 'json', consistency: 'strong' });
    if (!result) throw new StudioError(404, 'Studio Print order not found.');
    return result;
  }

  async function verifiedPayment(id, record) {
    const { payment } = await square('/payments/' + id);
    if (payment?.id !== id || payment.location_id !== config.locationId ||
        payment.status !== 'COMPLETED' ||
        (payment.refunded_money && !isMoney(payment.refunded_money, 0)) ||
        (payment.tip_money && !isMoney(payment.tip_money, 0)) ||
        payment.refund_ids?.length) return;
    if (record && (payment.order_id !== record.orderId || !isMoney(payment.amount_money, record.totalCents) ||
        !isMoney(payment.total_money, record.totalCents))) throw new Error('Square payment amount or order mismatch');
    return payment;
  }

  async function draft(id, reportPurchase = false) {
    if (!validId(id)) throw new StudioError(400, 'Invalid Square payment ID.');
    const payment = await verifiedPayment(id);
    if (!payment || !validId(payment.order_id)) return { ignored: true };
    const entry = await store.getWithMetadata(orderKey(payment.order_id), { type: 'json', consistency: 'strong' });
    if (!entry) return { ignored: true };
    let { data: record, etag } = entry;
    if (record.orderId !== payment.order_id || !isMoney(payment.amount_money, record.totalCents) ||
        !isMoney(payment.total_money, record.totalCents) || (record.paymentId && record.paymentId !== id)) {
      throw new Error('Square payment mismatch');
    }
    const analyticsEligible = reportPurchase && config.purchaseAnalytics && record.analytics?.expires > Date.now();
    const verifyOrder = async () => {
      const { order } = await square('/orders/' + record.orderId);
      checkOrder(order, record, config.locationId);
    };
    if (analyticsEligible) {
      await verifyOrder();
      onVerifiedPurchase(record);
    }
    if (record.prodigiId) return { state: record.state };
    const limits = spendingLimits(record, config);
    if (record.totalCents > limits.customer || record.approvedSupplierCents > limits.landed) {
      throw new StudioError(409, 'The order exceeds the current spending limits.');
    }
    const details = fulfillmentDetails(record, config);
    await requireSelectedArtwork(details);
    if (!analyticsEligible) await verifyOrder();
    await requireEnabled();

    if (!record.paymentId) {
      record = { ...record, paymentId: id, artworkGrant: true };
      const claim = await store.setJSON(orderKey(record.orderId), record, { onlyIfMatch: etag });
      if (!claim.modified) {
        const latest = await load(record.orderId);
        if (latest.data.paymentId !== id) throw new StudioError(409, 'Order payment changed.');
        if (latest.data.prodigiId) return { state: latest.data.state };
        ({ data: record, etag } = latest);
      } else {
        etag = claim.etag;
      }
    }
    await requireEnabled();
    if (!record.artworkGrant) {
      throw new StudioError(409, 'The earlier draft attempt requires reconciliation.');
    }
    const files = details.cartLines ?? details.bundleFiles ?? [{ file: details.file }];
    const urls = files.map(({ file }) => draftArtworkURL(config, file, record.orderId));
    const grants = await Promise.all([...new Set(urls)].map(url => createArtworkGrant(store, url)));
    if (grants.some(granted => !granted)) {
      throw new StudioError(409, 'The earlier draft artwork access requires reconciliation.');
    }
    const result = await prodigi('/orders', {
      submit: false, merchantReference: record.orderId, shippingMethod: 'standard',
      recipient: details.recipient,
      items: urls.map((url, index) => ({
        sku: details.cartLines?.[index].sku ?? record.sku, quantity: details.cartLines?.[index].quantity ?? record.quantity, sizing: 'fitPrintArea',
        assets: [{ printArea: 'default', url }],
      })),
    }, { 'Idempotency-Key': hash(['studio-print-launch-v1', record.orderId]) });
    if (!validId(result?.id) || result.status !== 'draft') throw new Error('Prodigi did not return a draft');
    const saved = await store.setJSON(orderKey(record.orderId), {
      ...record, prodigiId: result.id, ...fulfillmentSnapshot(result), updatedAt: now(),
    }, { onlyIfMatch: etag });
    if (!saved.modified && (await load(record.orderId)).data.prodigiId !== result.id) {
      throw new Error('Prodigi draft could not be reconciled');
    }
    return { state: 'draft' };
  }

  async function webhook(raw, signature) {
    assertSquareWebhookSignature(config.webhookUrl, config.webhookKey, raw, signature);
    let event;
    try {
      event = JSON.parse(raw);
    } catch {
      throw new StudioError(400, 'Invalid webhook event.');
    }
    const age = Date.now() - Date.parse(event?.created_at);
    if (!Number.isFinite(age) || age < -5 * 60000 || age > 72 * 3600000) return { ignored: true };
    if (event.merchant_id !== config.merchantId || !['payment.created', 'payment.updated'].includes(event.type) ||
      event.data?.object?.payment?.status !== 'COMPLETED') return { ignored: true };
    return draft(event.data.object.payment.id, true);
  }

  async function admin(input) {
    if (!adminActions.has(input.action)) throw new StudioError(400, 'Unknown admin action.');
    if (input.action === 'bundle-disable' || input.action === 'bundle-enable') {
      if (input.action === 'bundle-enable' && (!config.bundlesEnabled || input.confirm !== 'resume-bundle-checkout')) {
        throw new StudioError(409, 'Bundle checkout activation has not been approved.');
      }
      const saved = await store.setJSON(bundleGate, { disabled: input.action === 'bundle-disable', updatedAt: now() });
      if (!saved.modified) throw new StudioError(503, 'The bundle checkout setting could not be saved.');
      return { bundles: await bundlesEnabled() };
    }
    if (input.action === 'promotion-disable' || input.action === 'promotion-enable') {
      if (config.mode !== 'live') throw new StudioError(409, 'Promotions require live checkout.');
      const disabled = input.action === 'promotion-disable';
      const saved = await store.setJSON(promotionKey, { disabled, updatedAt: now() });
      if (!saved.modified) throw new StudioError(503, 'The promotional code setting could not be saved.');
      return { promotionCode, enabled: !disabled && Date.now() < promotionEnd };
    }
    if (input.action === 'pause' || input.action === 'resume') {
      const paused = input.action === 'pause';
      if (!paused && input.confirm !== 'resume-studio-print') throw new StudioError(409, 'Explicit resume confirmation is required.');
      await store.setJSON(pauseKey, { paused, updatedAt: now() });
      return { paused };
    }
    if (input.action === 'test-invite') {
      if (config.mode !== 'live-test') throw new StudioError(404, 'Private test mode is unavailable.');
      return { invite: config.testInvite };
    }
    if (input.action === 'list') {
      const { blobs } = await store.list({ prefix: 'order-' });
      const entries = await Promise.all(blobs.map(async ({ key }) => {
        const snapshot = await store.getWithMetadata(key, { type: 'json', consistency: 'strong' });
        const record = snapshot?.data;
        return record && {
          orderId: record.orderId, paymentLinkId: record.paymentLinkId, artwork: record.artwork, size: record.size,
          state: record.state, approval: record.approval ?? null, createdAt: record.createdAt,
          ...(record.promotionCode && { promotionCode: record.promotionCode, discountCents: record.discountCents }),
        };
      }));
      return { orders: entries.filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
    }
    if (input.action === 'preflight') {
      return studioPreflight(config, { square, prodigi, quote: requestQuote }, artworkStore);
    }
    if (input.action === 'retry-draft') return draft(input.paymentId);
    if (!validId(input.orderId)) throw new StudioError(400, 'Invalid Square order ID.');
    const { data: record, etag } = await load(input.orderId);
    if (input.action === 'view') {
      const [squareOrder, paid, supplier] = await Promise.all([
        square('/orders/' + record.orderId),
        validId(record.paymentId) ? square('/payments/' + record.paymentId) : {},
        validId(record.prodigiId) ? prodigi('/orders/' + record.prodigiId) : null,
      ]);
      checkOrder(squareOrder.order, record, config.locationId);
      if (supplier && (supplier.id !== record.prodigiId || supplier.merchantReference !== record.orderId)) {
        throw new Error('Prodigi order mismatch');
      }
      const payment = paid.payment;
      if (payment && (payment.id !== record.paymentId || payment.order_id !== record.orderId ||
          payment.location_id !== config.locationId || !isMoney(payment.total_money, record.totalCents))) {
        throw new Error('Square payment mismatch');
      }
      return {
        orderId: record.orderId, prodigiId: record.prodigiId ?? null, paymentLinkId: record.paymentLinkId, artwork: record.artwork, size: record.size, quantity: record.quantity,
        paymentStatus: payment?.status ?? 'awaiting_payment', refundedCents: payment?.refunded_money?.amount ?? 0,
        approval: record.approval ?? null, fulfillment: supplier ? fulfillmentSnapshot(supplier) : null,
        amounts: { totalCents: record.totalCents, shippingCents: record.shippingCents, taxCents: record.taxCents },
        ...(record.promotionCode && { promotionMargin: record.promotionMargin ?? null,
          promotionReconciliation: record.promotionReconciliation ?? null }),
        email: decryptRecipient(record, config).email,
      };
    }
    if (!record.prodigiId) {
      throw approvalConflict('DRAFT_NOT_LINKED', 'No Prodigi draft is linked to this order.', 'order-lookup');
    }
    if (record.orderId !== input.orderId || !validId(record.prodigiId)) throw new Error('Invalid order record');
    const apiPath = '/orders/' + record.prodigiId;
    const order = await prodigi(apiPath);
    if (order?.id !== record.prodigiId || order.merchantReference !== record.orderId) {
      throw approvalConflict('DRAFT_IDENTITY', 'Prodigi draft identity differs from the verified order.', 'order-lookup');
    }
    const snapshot = fulfillmentSnapshot(order);
    if (input.action === 'reconcile-promotion') {
      if (record.promotionCode !== promotionCode || input.confirm !== 'reconcile-settled-promotion' ||
          !['shipped', 'completed'].includes(snapshot.state)) {
        throw approvalConflict('PROMOTION_RECONCILIATION_UNAVAILABLE', 'Reconciliation requires a shipped promotional order and confirmed settlement costs.');
      }
      if (!validId(record.paymentId) || !await verifiedPayment(record.paymentId, record)) {
        throw approvalConflict('PAYMENT_INELIGIBLE', 'Reconcile refunds or disputes separately before recording a donation.');
      }
      const { order: squareOrder } = await square('/orders/' + record.orderId);
      checkOrder(squareOrder, record, config.locationId);
      const result = contribution({ artwork: record.artwork,
        revenueCents: record.totalCents - record.taxCents,
        feeCents: input.settledSquareFeeCents, landedCents: input.finalSupplierInvoiceCents });
      if (!result) throw new StudioError(400, 'Enter the settled Square fee and final tax-inclusive supplier invoice in USD cents.');
      const promotionReconciliation = { ...result, recordedAt: now() };
      const saved = await store.setJSON(orderKey(record.orderId), {
        ...record, promotionReconciliation, updatedAt: now(),
      }, { onlyIfMatch: etag });
      if (!saved.modified) throw approvalConflict('RECONCILIATION_CONFLICT', 'Order changed; review the settlement details again.');
      return { orderId: record.orderId, promotionReconciliation };
    }
    if (input.action === 'reconcile-cart') {
      const fees = input.settledSquareFeeCents;
      const invoice = input.finalSupplierInvoiceCents;
      const lines = input.actualLineCosts;
      if (!record.cartLines || input.confirm !== 'reconcile-settled-cart' ||
          !['shipped', 'completed'].includes(snapshot.state) ||
          !validId(record.paymentId) || !await verifiedPayment(record.paymentId, record) ||
          ![fees, invoice].every(value => Number.isSafeInteger(value) && value >= 0) ||
          !Array.isArray(lines) || lines.length !== record.cartLines.length) {
        throw approvalConflict('CART_RECONCILIATION', 'Verify settlement and supply the final cart expense breakdown.');
      }
      const { order: squareOrder } = await square('/orders/' + record.orderId);
      checkOrder(squareOrder, record, config.locationId);
      const cartReconciliation = cartMargin(record, config, { actualFee: fees, settledCosts: { invoice, lines } });
      const saved = await store.setJSON(orderKey(record.orderId), { ...record, cartReconciliation, updatedAt: now() }, { onlyIfMatch: etag });
      if (!saved.modified) throw approvalConflict('RECONCILIATION_CONFLICT', 'Order changed during reconciliation.');
      return { orderId: record.orderId, cartReconciliation };
    }
    if (input.action === 'reconcile-bundle') {
      if (record.artwork !== bundleId || input.confirm !== 'reconcile-settled-bundle' ||
          !['shipped', 'completed'].includes(snapshot.state) ||
          !validId(record.paymentId) || !await verifiedPayment(record.paymentId, record)) {
        throw approvalConflict('BUNDLE_RECONCILIATION_UNAVAILABLE', 'Reconciliation requires a shipped, paid bundle and confirmed settlements.');
      }
      const { order: squareOrder } = await square('/orders/' + record.orderId);
      checkOrder(squareOrder, record, config.locationId);
      const result = bundleAllocation({ merchandise: record.unitCents, freight: record.shippingCents,
        fees: input.settledSquareFeeCents, landed: input.finalSupplierInvoiceCents, itemCosts: input.actualArtworkCosts });
      const bundleReconciliation = { ...result, recordedAt: now() };
      const saved = await store.setJSON(orderKey(record.orderId), { ...record, bundleReconciliation }, { onlyIfMatch: etag });
      if (!saved.modified) throw approvalConflict('RECONCILIATION_CONFLICT', 'Order changed; review settlement again.');
      return { orderId: record.orderId, bundleReconciliation };
    }
    if (input.action === 'refresh') {
      const submitted = submissionStates.has(snapshot.state);
      if (record.approval === 'pending' && (!submitted || !settled(record))) {
        return { orderId: record.orderId, prodigiId: record.prodigiId, ...snapshot, approval: 'pending' };
      }
      const approval = submitted ? 'accepted' : record.approval ?? null;
      const saved = await store.setJSON(orderKey(record.orderId), {
        ...record, ...snapshot, approval, updatedAt: now(),
        ...(submitted && { approvalCompletedAt: record.approvalCompletedAt ?? now() }),
      }, { onlyIfMatch: etag });
      if (!saved.modified) {
        throw approvalConflict('RECONCILIATION_CONFLICT', 'Order changed during reconciliation.', 'order-lookup');
      }
      return { orderId: record.orderId, prodigiId: record.prodigiId, ...snapshot, approval };
    }

    if (record.approvalCompletedAt || record.approval === 'pending' || record.approval === 'accepted') {
      throw approvalConflict('APPROVAL_ALREADY_STARTED', 'Reconcile the existing supplier status before proceeding.', 'approval-lock');
    }
    if (input.confirm !== 'prepare-dashboard-fulfillment') {
      throw approvalConflict('DASHBOARD_CONFIRMATION_REQUIRED', 'Confirm preparation for dashboard fulfillment.', 'order-validation');
    }

    const details = fulfillmentDetails(record, config);
    const bundleFiles = details.bundleFiles;
    let artworkURL;
    let bundleURLs;
    const limits = spendingLimits(record, config);
    if (details.cartLines) {
      const items = order.items;
      if (!Array.isArray(items) || items.length !== details.cartLines.length ||
          new Set(items.map(item => item?.id)).size !== items.length) {
        throw approvalConflict('CART_CONTENTS', 'Supplier draft does not match the cart.');
      }
      bundleURLs = details.cartLines.map(line => {
        const stable = draftArtworkURL(config, line.file, record.orderId);
        const item = items.find(entry => entry?.assets?.[0]?.url === stable &&
          (entry.sku ?? entry.catalogueVariantId)?.toUpperCase() === line.sku);
        return matchDraft({ ...order, items: item ? [item] : [] },
          { ...record, sku: line.sku, quantity: line.quantity, fileIdentity: fileIdentity(line.file) }, details);
      });
    } else if (bundleFiles) {
      const items = order.items;
      if (!Array.isArray(items) || items.length !== bundleFiles.length ||
          new Set(items.map(item => item?.id)).size !== items.length ||
          !record.bundleMargin || record.unitCents !== details.unitCents || record.quantity !== 1) {
        throw approvalConflict('BUNDLE_CONTENTS', 'The paid bundle and supplier draft cannot be reconciled.');
      }
      bundleURLs = bundleFiles.map(({ file }) => {
        const stable = draftArtworkURL(config, file, record.orderId);
        const item = items.find(entry => entry?.assets?.[0]?.url === stable);
        return matchDraft({ ...order, items: item ? [item] : [] },
          { ...record, fileIdentity: fileIdentity(file) }, details);
      });
    } else {
      artworkURL = matchDraft(order, record, details);
    }
    const supplierTotalCents = checkBudget(order, { maxCostCents: limits.landed });
    if (supplierTotalCents > record.approvedSupplierCents || record.totalCents > limits.customer) {
      throw approvalConflict('SUPPLIER_ORDER_LIMIT', 'The order exceeds an approved spending limit.');
    }
    await requireSelectedArtwork(details, true);
    const payment = validId(record.paymentId) && await verifiedPayment(record.paymentId, record);
    if (!payment) {
      throw approvalConflict('PAYMENT_INELIGIBLE', 'Square payment is no longer eligible.', 'payment-validation');
    }
    const { order: squareOrder } = await square('/orders/' + record.orderId);
    checkOrder(squareOrder, record, config.locationId);
    await requireEnabled();
    if (details.cartLines) {
      const parts = ['items', 'shipping', 'tax'].map(part => supplierCents(order.totals?.[part]));
      const current = await cartOffer(quoteOrder, census, config, details);
      const expectedProduction = details.cartLines.reduce((sum, line) => sum + config.productionCostCents[line.size] * line.quantity, 0);
      if (parts.some(value => value === null) || parts.reduce((sum, value) => sum + value, 0) !== supplierTotalCents ||
          parts[0] !== expectedProduction || parts[1] !== record.shippingCents ||
          Math.max(supplierTotalCents, current.supplierQuoteCents) > Math.min(record.approvedSupplierCents, current.approvedSupplierCents)) {
        throw approvalConflict('CART_SUPPLIER_COST', 'Current cart supplier cost cannot be verified within the allowance.');
      }
      const fees = payment.processing_fee;
      if (!Array.isArray(fees) || !fees.length || fees.some(fee => !usdAmount(fee?.amount_money))) {
        throw approvalConflict('CART_FEE_UNVERIFIED', 'Verify the Square processing fee before fulfillment.');
      }
      if (input.confirmFunds !== 'verified-available-funds' || !Number.isSafeInteger(input.availableFundsCents) ||
          input.availableFundsCents < record.approvedSupplierCents) {
        throw approvalConflict('CART_FUNDS_UNVERIFIED', 'Verify cleared supplier payment funds before manual fulfillment.');
      }
      const margin = cartMargin(record, config, { actualFee: fees.reduce((sum, fee) => sum + fee.amount_money.amount, 0), payment });
      if (!record.artworkGrant) throw approvalConflict('ARTWORK_ACCESS', 'Cart artwork authorization is missing.');
      const validity = await Promise.all([...new Set(bundleURLs)].map(url => prepareArtworkAccess(config, store, url, url)));
      if (validity.some(value => !value)) throw approvalConflict('ARTWORK_ACCESS', 'Cart artwork access could not be verified.');
      return { orderId: record.orderId, prodigiId: record.prodigiId, state: 'draft', fulfillmentMode: 'dashboard',
        supplierTotalCents, artworkValidUntil: Math.min(...validity), cartMargin: margin };
    }
    let revalidatedMargin;
    if (record.promotionCode) {
      const parts = ['items', 'shipping', 'tax'].map(part => supplierCents(order.totals?.[part]));
      if (parts.some(amount => amount === null) || parts[0] === 0 ||
          parts.reduce((sum, amount) => sum + amount, 0) !== supplierTotalCents ||
          !record.promotionMargin || !Number.isSafeInteger(record.promotionMargin.feeCents)) {
        throw approvalConflict('PROMOTION_COST_UNVERIFIED', 'Hold fulfillment until the promotional margin and supplier cost breakdown can be verified.');
      }
      let current;
      try {
        current = await destinationSupplierQuote(quoteOrder, config, details);
      } catch {
        throw approvalConflict('PROMOTION_QUOTE_HOLD', 'Hold fulfillment: a current supplier quote could not be verified within the approved terms.');
      }
      if (Math.max(supplierTotalCents, current.supplierQuoteCents) >
          Math.min(record.approvedSupplierCents, current.approvedSupplierCents)) {
        throw approvalConflict('PROMOTION_SUPPLIER_LIMIT', 'Hold fulfillment: supplier costs exceed the approved landed allowance.');
      }
      const processingFees = payment.processing_fee ?? [];
      if (!Array.isArray(processingFees) || processingFees.some(fee => !usdAmount(fee?.amount_money))) {
        throw approvalConflict('PROMOTION_FEE_UNVERIFIED', 'Hold fulfillment until the Square processing fee can be verified.');
      }
      const actualFeeCents = processingFees.reduce((sum, fee) => sum + fee.amount_money.amount, 0);
      try {
        revalidatedMargin = promotionMargin({ ...record, printCents: record.unitCents * record.quantity,
          approvedSupplierCents: Math.max(record.approvedSupplierCents, current.approvedSupplierCents) }, config, { actualFeeCents, payment });
      } catch {
        throw approvalConflict('PROMOTION_MARGIN_HOLD', 'Hold fulfillment: projected promotional contribution is below the approved minimum or cannot be verified.');
      }
    }
    if (bundleFiles) {
      const totals = ['items', 'shipping', 'tax'].map(part => supplierCents(order.totals?.[part]));
      if (totals.some(value => value === null) ||
          totals.reduce((sum, part) => sum + part, 0) !== supplierTotalCents) {
        throw approvalConflict('BUNDLE_COST_UNVERIFIED', 'Hold fulfillment until the bundle cost breakdown can be verified.');
      }
      const current = await bundleQuote(quoteOrder, config, details);
      if (totals[0] !== Object.values(current.bundleItemCosts).reduce((sum, value) => sum + value, 0) ||
          totals[1] !== current.shippingCents || current.supplierQuoteCents > record.approvedSupplierCents) {
        throw approvalConflict('BUNDLE_COST_UNVERIFIED', 'Hold fulfillment until the draft agrees with current supplier terms.');
      }
      const fees = payment.processing_fee ?? [];
      if (!Array.isArray(fees) || !fees.length || fees.some(fee => !usdAmount(fee?.amount_money))) {
        throw approvalConflict('BUNDLE_FEE_UNVERIFIED', 'Hold fulfillment until processing fees can be verified.');
      }
      const margin = bundleMargin(record, fees.reduce((sum, fee) => sum + fee.amount_money.amount, 0), current.bundleItemCosts);
      if (input.confirmFunds !== 'verified-available-funds' || !Number.isSafeInteger(input.availableFundsCents) ||
          input.availableFundsCents < record.approvedSupplierCents) {
        throw approvalConflict('BUNDLE_FUNDS_UNVERIFIED', 'Verify cleared supplier payment funds before manual fulfillment.');
      }
      if (!record.artworkGrant) throw approvalConflict('ARTWORK_ACCESS', 'Bundle artwork authorization is missing.');
      const validity = await Promise.all(bundleURLs.map(url => prepareArtworkAccess(config, store, url, url)));
      if (validity.some(value => !value)) throw approvalConflict('ARTWORK_ACCESS', 'Bundle artwork access could not be verified.');
      return { orderId: record.orderId, prodigiId: record.prodigiId, state: 'draft', fulfillmentMode: 'dashboard',
        supplierTotalCents, artworkValidUntil: Math.min(...validity), bundleMargin: margin };
    }
    const stableURL = record.artworkGrant ? draftArtworkURL(config, details.file, record.orderId) : null;
    // One existing preview draft predates renewable links. Reauthorize only its
    // exact, authentic legacy URL and keep the grant within its original-age limit.
    const recoverLegacy = config.mode === 'live-test' && record.prodigiId === '75431017083608576' &&
      order.items.some(item => item.id === '75448401795763712' && item.status !== 'ignored');
    if (recoverLegacy && supplierTotalCents !== 2585) {
      throw approvalConflict('TEST_SUPPLIER_TOTAL', 'The controlled draft no longer totals $25.85 USD.');
    }
    const artworkValidUntil = await prepareArtworkAccess(config, store, artworkURL, stableURL, recoverLegacy);
    if (!artworkValidUntil) {
      throw approvalConflict('ARTWORK_ACCESS', 'The draft artwork link cannot provide sufficient authorized access.', 'artwork-access');
    }
    return { orderId: record.orderId, prodigiId: record.prodigiId, state: 'draft',
      fulfillmentMode: 'dashboard', supplierTotalCents, artworkValidUntil,
      ...(revalidatedMargin && { promotionMargin: revalidatedMargin }) };
  }

  return { review, checkout, webhook, admin, enabled, bundlesEnabled };
}
