import catalog from './studio-catalog.json' with { type: 'json' };
import rates from '../../src/studio/donation-rates.json' with { type: 'json' };
import { StudioError, validId } from './studio-config.mjs';
import { supplierCents, retailTaxFor } from './studio-finance.mjs';

export const bundleId = 'complete-studio-collection';
export const bundleTitle = 'Forest & Flowers — The Complete Studio Collection';
export const bundleArtworks = Object.freeze([...catalog.bundleArtworkIds]);

const rules = {
  '9x12': { landed: 9000, customer: 21000 },
  '12x16': { landed: 9500, customer: 42500 },
};
const shipping = 1285;
const minimumRetainedCents = 500;
const validCents = value => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000;
const unavailable = message => new StudioError(409, message, 'BUNDLE_FINANCIAL_HOLD');

export function spendingLimits(order, config) {
  if (order.artwork === 'studio-cart') return { customer: Number.MAX_SAFE_INTEGER, landed: order.approvedSupplierCents };
  if (order.artwork !== bundleId) return { customer: config.maxCustomerCents, landed: config.maxCostCents };
  return rules[order.size] ?? { customer: 0, landed: 0 };
}

export async function bundleQuote(quoteOrder, config, selected) {
  const { line2, ...address } = selected.recipient.address;
  const { quote } = await quoteOrder({
    items: bundleArtworks.map(() => ({ catalogueVariantId: selected.sku, quantity: 1 })),
    shippingAddress: line2 ? { ...address, line2 } : address,
    shippingMethod: 'standard', currencyCode: 'USD',
  });
  const lines = quote?.lineItems;
  const shipment = quote?.shipments?.[0];
  const [items, freight, tax, total] = ['items', 'shipping', 'tax', 'total'].map(k => supplierCents(quote?.[k]));
  const unit = config.productionCostCents?.[selected.size];
  const limit = spendingLimits(selected, config).landed;
  if (!Array.isArray(lines) || lines.length !== bundleArtworks.length || !validCents(unit) || unit === 0 ||
      lines.some(line => !validId(line?.id) || typeof line.catalogueVariantId !== 'string' || line.catalogueVariantId.toUpperCase() !== selected.sku ||
        line.quantity !== 1 || supplierCents(line.unitPrice) !== unit || supplierCents(line.lineTotal) !== unit) ||
      new Set(lines.map(line => line.id)).size !== lines.length ||
      quote.shipments?.length !== 1 || shipment?.fulfillmentLocation?.countryCode !== 'US' ||
      shipment.fulfillmentLocation.labCode !== 'prodigi_us' || !Array.isArray(shipment.itemIds) ||
      shipment.itemIds.length !== lines.length || lines.some(line => !shipment.itemIds.includes(line.id)) ||
      items !== unit * lines.length || freight !== shipping || tax === null ||
      total !== items + freight + tax || total > limit) {
    throw unavailable('A verified five-print Standard shipment is unavailable for this bundle.');
  }
  return { shippingCents: shipping, approvedSupplierCents: limit, supplierQuoteCents: total,
    bundleItemCosts: Object.fromEntries(bundleArtworks.map(artwork => [artwork, unit])) };
}

export async function bundleOffer(quoteOrder, census, config, selected) {
  const tax = await retailTaxFor(census, config, selected.recipient.address);
  return { ...selected, ...tax, ...await bundleQuote(quoteOrder, config, selected) };
}

// Equal standalone prices imply equal weights. Allocate any remainder in catalog order.
function share(total, index) {
  return Math.floor(total / bundleArtworks.length) + Number(index < total % bundleArtworks.length);
}

export function bundleAllocation({ merchandise, freight, fees, landed, itemCosts }) {
  if (![merchandise, freight, fees, landed].every(validCents) ||
      !itemCosts || Object.keys(itemCosts).length !== bundleArtworks.length ||
      bundleArtworks.some(id => !validCents(itemCosts[id]) || itemCosts[id] === 0 ||
        !Object.hasOwn(rates, id) || !Number.isInteger(rates[id]) || rates[id] < 0 || rates[id] > 100)) {
    throw unavailable('The bundle cost or donation inputs could not be verified.');
  }
  const shared = landed - bundleArtworks.reduce((sum, id) => sum + itemCosts[id], 0);
  if (shared < 0) throw unavailable('The bundle item costs exceed the landed cost.');
  const lines = bundleArtworks.map((artwork, index) => {
    const revenueCents = share(merchandise, index) + share(freight, index);
    const feeCents = share(fees, index);
    const landedCents = itemCosts[artwork] + share(shared, index);
    const profit = revenueCents - feeCents - landedCents;
    const donationCents = Math.floor((Math.max(0, profit) * rates[artwork] + 99) / 100);
    return { artwork, revenueCents, feeCents, landedCents, donationCents, retainedCents: profit - donationCents };
  });
  return { lines, retainedCents: lines.reduce((sum, line) => sum + line.retainedCents, 0) };
}

export function bundleMargin(order, actualFee = 0, currentItems = order.bundleItemCosts) {
  const rule = rules[order.size];
  if (!rule || order.approvedSupplierCents !== rule.landed || order.shippingCents !== shipping ||
      !validCents(order.totalCents) || order.totalCents > rule.customer || !validCents(actualFee)) {
    throw unavailable('The bundle exceeds its approved spending limits.');
  }
  const reservedFee = Math.floor((order.totalCents * 480 + 9999) / 10000) + 30;
  const result = bundleAllocation({ merchandise: catalog.bundlePrices[order.size], freight: shipping,
    fees: Math.max(reservedFee, actualFee), landed: rule.landed, itemCosts: currentItems });
  if (result.retainedCents < minimumRetainedCents) throw unavailable('The bundle cannot meet its approved contribution minimum.');
  return result;
}
