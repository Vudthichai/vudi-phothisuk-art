import { studioArtwork, studioEditionFor, studioSizes } from '../studio/editions';
import { landingCampaign } from './campaign';
import { metadata, findPage } from '../seo/catalog';
import { collections } from '../data';
import { forestCollection } from '../forest/collection';
import { measurementId, productionEligible, privacySignal } from './config';

type Parameters = Record<string, unknown>;
type Command = unknown[];
declare global {
  interface Window {
    dataLayer?: IArguments[];
    gtag?: (...args: unknown[]) => void;
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}
const disabledKey = `ga-disable-${measurementId}` as const;
let initialized = false;
let tagLoaded = false;
let allowed = false;
let lastPath: string | null = null;
let previousUrl = '';

/** Resolve only known catalog records. Never read mailto subjects, link text or user input. */
export function routeIdentity(path: string) {
  const page = findPage(path);
  if (!page) return null;
  const segments = page.path.split('/').filter(Boolean);
  const collection = collections.find(c => c.slug === segments[1]);
  const art = segments[0] === 'collections' && segments.length === 3 ?
    (collection?.slug === 'forest-and-flowers' ? forestCollection.artworks : collection?.artworks)?.find(a => a.slug === segments[2]) : undefined;
  return { page, collection, art };
}
function safeExternalReferrer() {
  try { const url = new URL(document.referrer); return url.origin === window.location.origin ? '' : url.origin + '/'; }
  catch { return ''; }
}
function command(...args: Command) { window.gtag?.(...args); }
function initialize(path: string) {
  const data = metadata(path);
  window.dataLayer ??= [];
  window.gtag = function () { window.dataLayer!.push(arguments); };
  // Basic consent mode: no tag, requests or event queue before explicit acceptance.
  command('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  command('set', 'ads_data_redaction', true);
  command('set', 'url_passthrough', false);
  // Explicitly override every campaign field, including unsupported term/id,
  // so invalid or omitted values cannot fall back to raw URL parameters.
  const campaign = { campaign_source: '', campaign_medium: '', campaign_name: '', campaign_content: '', campaign_id: '', campaign_term: '', ...landingCampaign() };
  command('set', { ...campaign, page_location: data.indexable ? data.url : 'https://vudiphothisukart.com/404/' });
  command('js', new Date());
  command('consent', 'update', { analytics_storage: 'granted' });
  // GA4's recognized campaign configuration overrides UTMs without sending a raw URL.
  command('config', measurementId, {
    ...campaign,
    send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false,
    page_location: data.indexable ? data.url : 'https://vudiphothisukart.com/',
    page_referrer: safeExternalReferrer(), page_title: data.indexable ? data.title : 'Page not found',
    cookie_flags: 'SameSite=Lax;Secure',
  });
  const script = document.createElement('script');
  script.id = 'vpa-google-tag'; script.async = true; script.referrerPolicy = 'origin';
  script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
  script.onload = () => { tagLoaded = true; };
  document.head.append(script);
  initialized = true;
}
export function setTrackingConsent(granted: boolean) {
  allowed = granted && productionEligible() && !privacySignal();
  if (!allowed) {
    withdrawPurchaseConsent();
    window[disabledKey] = true;
    if (initialized) {
      // Discard unsent manual events if consent is withdrawn while the tag is still loading.
      const queue = window.dataLayer;
      if (!tagLoaded && queue) for (let i = queue.length - 1; i >= 0; i--) if (queue[i][0] === 'event') queue.splice(i, 1);
      command('consent', 'update', { analytics_storage: 'denied' });
    }
    // Remove only this property's first-party GA cookies, including domain variants.
    for (const name of ['_ga', `_ga_${measurementId.slice(2).replaceAll('-', '_')}`]) {
      for (const domain of ['', window.location.hostname, '.' + window.location.hostname]) {
        document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax; Secure${domain ? '; Domain=' + domain : ''}`;
      }
    }
    lastPath = null;
    previousUrl = '';
  } else {
    window[disabledKey] = false;
    if (initialized) command('consent', 'update', { analytics_storage: 'granted' });
  }
}
function enabled() { return allowed && productionEligible() && !privacySignal(); }
function emit(name: string, params: Parameters) {
  try {
    if (enabled()) command('event', name, { ...params, send_to: measurementId });
  } catch { /* Analytics must never interrupt the interaction. */ }
}
export function trackRoute(path: string) {
  if (!enabled()) return;
  const identity = routeIdentity(path);
  // Unknown URLs may contain names/emails. Do not send their paths or titles.
  if (!identity) {
    lastPath = null; previousUrl = 'https://vudiphothisukart.com/404/';
    if (initialized) command('set', { page_location: 'https://vudiphothisukart.com/404/', page_title: 'Page not found', page_referrer: '' });
    return;
  }
  if (lastPath === identity.page.path) return;
  if (!initialized) initialize(identity.page.path);
  const data = metadata(identity.page.path);
  const referrer = previousUrl || safeExternalReferrer();
  command('set', { page_location: data.url, page_title: data.title, page_referrer: referrer });
  lastPath = identity.page.path;
  previousUrl = data.url;
  emit('page_view', { page_location: data.url, page_title: data.title, page_referrer: referrer });
  const segments = identity.page.path.split('/').filter(Boolean);
  const print = segments[0] === 'studio-editions' && segments.length === 2 ? studioEditionFor(segments[1]) : undefined;
  if (print) {
    const size = studioSizes[0];
    trackPrint('view_item', print.artworkId, studioArtwork(print).title, size.id, size.priceCents);
  }
  if (identity.art && identity.collection) emit('artwork_view', { artwork_id: identity.art.id, collection_id: identity.collection.slug });
  else if (identity.collection) emit('collection_view', { collection_id: identity.collection.slug });
  else if (identity.page.path === '/exhibitions/') emit('exhibition_interest', { exhibition_id: 'forest-and-flowers-2026-12-05', interest_action: 'view' });
}
export function trackInquiry(artworkPath: string, sourcePath: string) {
  const art = routeIdentity(artworkPath);
  const source = findPage(sourcePath);
  if (!source || !art?.art || !art.collection) return;
  emit('artwork_inquiry_click', { artwork_id: art.art.id, collection_id: art.collection.slug, source_page: source.path });
}

const purchaseTokenKey = 'vpa.analytics-purchase-token.v1';
const withdrawalKey = 'vpa.analytics-purchase-withdrawal.v1';

function withdrawPurchaseConsent() {
  if (!productionEligible()) return;
  try {
    const token = localStorage.getItem(purchaseTokenKey) ?? localStorage.getItem(withdrawalKey);
    if (!token) return;
    localStorage.setItem(withdrawalKey, token);
    localStorage.removeItem(purchaseTokenKey);
    void fetch('/api/studio-print/analytics-withdraw', {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
    }).then(response => {
      if (response.ok && localStorage.getItem(withdrawalKey) === token) localStorage.removeItem(withdrawalKey);
    }).catch(() => {});
  } catch { /* No purchase context is collected without storage. */ }
}

export async function checkoutAnalytics() {
  if (!enabled() || !tagLoaded) return;
  const read = (field: string) => new Promise<unknown>(resolve => command('get', measurementId, field, resolve));
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const [clientId, session] = await Promise.race([
      Promise.all([read('client_id'), read('session_id')]),
      new Promise<[]>(resolve => { timeout = setTimeout(() => resolve([]), 200); }),
    ]);
    const sessionId = typeof session === 'string' && /^\d+$/.test(session) ? Number(session) : session;
    if (!enabled() || typeof clientId !== 'string' || !/^\d{1,15}\.\d{1,15}$/.test(clientId) ||
        typeof sessionId !== 'number' || !Number.isSafeInteger(sessionId) || sessionId <= 0 ||
        localStorage.getItem(withdrawalKey)) return;
    const token = localStorage.getItem(purchaseTokenKey) ??
      Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(purchaseTokenKey, token);
    return { token, clientId, sessionId };
  } catch { return; }
  finally { clearTimeout(timeout); }
}

export function trackPrint(event: 'view_item' | 'select_print_size' | 'begin_checkout',
  artwork: string, title: string, size: string, cents: number, totals?: { shippingCents: number; taxCents: number; promotionCode?: string; discountCents?: number }) {
  emit(event, {
    currency: 'USD', value: cents / 100,
    ...(event === 'begin_checkout' && { transport_type: 'beacon' }),
    ...(totals && { shipping: totals.shippingCents / 100, tax: totals.taxCents / 100 }),
    ...(totals?.promotionCode && { coupon: totals.promotionCode }),
    items: [{ item_id: artwork, item_name: title, item_variant: size, quantity: 1, price: cents / 100,
      ...(totals?.promotionCode && { coupon: totals.promotionCode, discount: (totals.discountCents ?? 0) / 100 }) }],
  });
}

export function trackCertificate(event: 'coa_record_open' | 'ar_launch' | 'ar_camera_start' | 'ar_target_found', artwork: string) {
  if (forestCollection.artworks.some(entry => entry.id === artwork)) emit(event, { artwork_id: artwork });
}
