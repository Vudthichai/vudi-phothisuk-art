import catalog from './studio-catalog.json' with { type: 'json' };
import { createHash } from 'node:crypto';
import { studioArtworkTitles } from './studio-config.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const consentLifetime = 24 * 3600_000;
const validToken = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
const revokedKey = digestValue => 'ga-revoked-' + digestValue;

export async function revokePurchaseConsent(store, token) {
  if (!validToken(token)) return false;
  await store.setJSON(revokedKey(digest(token)), { revoked: true }, { onlyIfNew: true });
  return true;
}

export function purchaseConsent(input) {
  if (!validToken(input?.token) || typeof input.clientId !== 'string' ||
      !/^\d{1,15}\.\d{1,15}$/.test(input.clientId) ||
      !Number.isSafeInteger(input.sessionId) || input.sessionId <= 0) return null;
  return { tokenHash: digest(input.token), clientId: input.clientId, sessionId: input.sessionId,
    expires: Date.now() + consentLifetime };
}

export function purchasePayload(order) {
  const title = order.artwork === 'complete-studio-collection' ? 'Forest & Flowers — The Complete Studio Collection' : Object.hasOwn(studioArtworkTitles, order.artwork) && studioArtworkTitles[order.artwork];
  if (!title && !order.cartLines) throw new Error('Unknown artwork');
  return {
    client_id: order.analytics.clientId,
    consent: { ad_user_data: 'DENIED', ad_personalization: 'DENIED' },
    events: [{ name: 'purchase', params: {
      transaction_id: 'studio-' + digest(order.orderId),
      session_id: order.analytics.sessionId,
      engagement_time_msec: 1,
      currency: 'USD', value: order.unitCents * order.quantity / 100,
      shipping: order.shippingCents / 100, tax: order.taxCents / 100,
      ...(order.promotionCode && { coupon: order.promotionCode }),
      items: order.cartLines ? order.cartLines.map(line => ({
        item_id: line.artwork, item_name: studioArtworkTitles[line.artwork], item_variant: line.size,
        quantity: line.quantity, price: line.unitCents / 100,
        ...(order.promotionCode && { coupon: order.promotionCode,
          discount: (catalog.prices[line.size] - line.unitCents) / 100 }),
      })) : [{ item_id: order.artwork, item_name: title, item_variant: order.size,
        quantity: order.quantity, price: order.unitCents / 100,
        ...(order.promotionCode && { coupon: order.promotionCode, discount: order.discountCents / 100 }) }],
    } }],
  };
}

export async function deliverPurchase(store, order, apiSecret, fetcher = fetch) {
  const consent = order.analytics;
  if (!apiSecret || !consent || consent.expires <= Date.now()) return;
  const key = 'ga-purchase-' + digest(order.orderId);
  const isRevoked = () => store.get(revokedKey(consent.tokenHash), { consistency: 'strong' });
  try {
    if (await isRevoked()) return;
    const claim = await store.setJSON(key, { state: 'claimed' }, { onlyIfNew: true });
    if (!claim.modified || await isRevoked() || consent.expires <= Date.now()) return;

    const url = new URL('https://www.google-analytics.com/mp/collect');
    url.search = new URLSearchParams({ measurement_id: 'G-0S3J4CK8RP', api_secret: apiSecret }).toString();
    const response = await fetcher(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(purchasePayload(order)), signal: AbortSignal.timeout(1500), redirect: 'error',
    });
    await store.setJSON(key, { state: response.ok ? 'accepted' : 'failed' });
  } catch {
    // An unknown response may already have been accepted. Keep its claim and
    // never retry automatically. Provider URLs can contain the API secret.
  }
}
