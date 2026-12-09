import { StudioError } from './studio-config.mjs';
import { retailTaxFor, supplierCents } from './studio-finance.mjs';
import { contribution, promotionCode, promotionEnd } from './studio-promotion-margin.mjs';

const inquiry = 'A consolidated Standard quote is unavailable. Please contact us for a bulk quote.';
const sum = (lines, value) => lines.reduce((total, line) => total + value(line), 0);
const cents = value => Number.isSafeInteger(value) && value >= 0;

export async function cartOffer(quoteOrder, census, config, selected) {
  const address = { ...selected.recipient.address };
  if (!address.line2) delete address.line2;
  const unavailable = () => new StudioError(409, inquiry, 'CART_SUPPLIER_QUOTE');
  const { quote } = await quoteOrder({
    items: selected.cartLines.map(line => ({ catalogueVariantId: line.sku, quantity: line.quantity })),
    shippingAddress: address, shippingMethod: 'standard', currencyCode: 'USD',
  }).catch(() => { throw unavailable(); });
  const [items, shipping, tax, total] = ['items', 'shipping', 'tax', 'total'].map(part => supplierCents(quote?.[part]));
  const supplierLines = quote?.lineItems;
  const expected = new Map();
  for (const line of selected.cartLines) {
    expected.set(line.sku, (expected.get(line.sku) ?? 0) + line.quantity);
  }
  const production = sum(selected.cartLines, line => config.productionCostCents[line.size] * line.quantity);
  // Quote IDs describe shipment contents, not artwork identity. Prodigi may
  // combine or split identical SKUs. Reconcile quantity and price by SKU.
  const shipment = quote?.shipments?.[0];
  const ids = Array.isArray(supplierLines) ? supplierLines.map(line => line?.id) : [];
  const actual = new Map();
  const validLines = Array.isArray(supplierLines) && supplierLines.length > 0 && supplierLines.every(line => {
    if (typeof line?.catalogueVariantId !== 'string' || !Number.isSafeInteger(line.quantity) || line.quantity < 1) return false;
    const sku = line.catalogueVariantId.toUpperCase();
    const size = Object.keys(config.variants).find(key => config.variants[key] === sku);
    const unit = config.productionCostCents[size];
    if (!expected.has(sku) || !(unit > 0) || supplierCents(line.unitPrice) !== unit ||
        supplierCents(line.lineTotal) !== unit * line.quantity) return false;
    const quantity = (actual.get(sku) ?? 0) + line.quantity;
    actual.set(sku, quantity);
    return quantity <= expected.get(sku);
  });
  const taxReserve = Math.max(tax ?? 0, Math.ceil((production + shipping) * 0.10));
  const approvedSupplierCents = production + shipping + taxReserve;
  if (!validLines || [...expected].some(([sku, quantity]) => actual.get(sku) !== quantity) ||
      ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length ||
      !Array.isArray(quote?.shipments) || quote.shipments.length !== 1 || shipment?.fulfillmentLocation?.countryCode !== 'US' ||
      shipment.fulfillmentLocation.labCode !== 'prodigi_us' || !Array.isArray(shipment.itemIds) ||
      (shipment.cost !== undefined && supplierCents(shipment.cost) !== shipping) ||
      shipment.itemIds.length !== ids.length || ids.some(id => !shipment.itemIds.includes(id)) ||
      [items, shipping, tax, total].some(value => value === null) ||
      items !== production || shipping !== config.standardShippingCents || total !== items + shipping + tax ||
      tax > Math.ceil((production + shipping) * 0.10)) {
    throw unavailable();
  }
  return { ...selected, ...await retailTaxFor(census, config, address), shippingCents: shipping,
    approvedSupplierCents, supplierQuoteCents: total };
}

// Use a cumulative proportional split so the allocated cents always equal the invoice.
function allocator(total, weight) {
  let allocated = 0;
  let seen = 0;
  return part => {
    seen += part;
    const next = Number(BigInt(total) * BigInt(seen) / BigInt(weight));
    const share = next - allocated;
    allocated = next;
    return share;
  };
}

export function cartMargin(order, config, { actualFee = 0, payment, settledCosts } = {}) {
  const { basisPoints, fixedCents } = config.promotionFeeReserve ?? {};
  if (!Number.isInteger(basisPoints) || basisPoints <= 0 || basisPoints > 10000 || !cents(fixedCents) ||
      ![order.totalCents, order.shippingCents, order.approvedSupplierCents, actualFee].every(cents)) {
    throw new StudioError(409, 'Cart expenses could not be verified.', 'CART_COST');
  }
  const reserve = Math.ceil(order.totalCents * basisPoints / 10000) + fixedCents;
  const fees = settledCosts ? actualFee : Math.max(reserve, actualFee);
  const landed = settledCosts?.invoice ?? order.approvedSupplierCents;
  const production = order.cartLines.map((line, index) => settledCosts
    ? settledCosts.lines[index] : config.productionCostCents[line.size] * line.quantity);
  if (!cents(landed) || production.some(value => !cents(value) || value === 0) ||
      sum(production, value => value) > landed) throw new StudioError(409, 'Cart supplier costs could not be allocated.');
  const count = sum(order.cartLines, line => line.quantity);
  const freight = allocator(order.shippingCents, count);
  const supplierShared = allocator(landed - sum(production, value => value), count);
  const processing = allocator(fees, order.unitCents);
  const capture = Date.parse(payment?.card_details?.card_payment_timeline?.captured_at);
  return order.cartLines.map((line, index) => {
    const merchandise = line.unitCents * line.quantity;
    const result = contribution({ artwork: line.artwork, revenueCents: merchandise + freight(line.quantity),
      feeCents: processing(merchandise), landedCents: production[index] + supplierShared(line.quantity) }, 100000000);
    const exception = order.promotionCode === promotionCode && line.artwork === '75-leaves' && line.size === '9x12' &&
      (payment ? payment.status === 'COMPLETED' && Number.isFinite(capture) && capture < promotionEnd : Date.now() < promotionEnd);
    const minimumCents = order.promotionCode ? (exception ? 100 : 500) * line.quantity : 0;
    if (!result || (!settledCosts && result.remainingCents < minimumCents)) {
      throw new StudioError(409, 'This cart cannot be offered at the reviewed price. Adjust the cart or request a bulk quote.', 'CART_MARGIN');
    }
    return { artwork: line.artwork, size: line.size, quantity: line.quantity, minimumCents, ...result };
  });
}
