import { deliverPurchase, revokePurchaseConsent } from '../../server/commerce/studio-analytics.mjs';
import { createHash } from 'node:crypto';
import policy from '../../server/commerce/studio-policy.json' with { type: 'json' };
import { getStore } from '@netlify/blobs';
import { equal, studioConfig, StudioConfigError, StudioError } from '../../server/commerce/studio-config.mjs';
import { artworkStoreName, downloadArtwork } from '../../server/commerce/studio-artwork.mjs';
import { assertSquareWebhookSignature, productionPreflight, providers, studioPreflight, studioService } from '../../server/commerce/studio-api.mjs';

function reply(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

async function readBody(request, limit) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new StudioError(415, 'Expected a JSON request.');
  }
  if (Number(request.headers.get('content-length')) > limit) throw new StudioError(413, 'Request too large.');
  const reader = request.body?.getReader();
  if (!reader) throw new StudioError(400, 'Invalid request.');
  const chunks = [];
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      void reader.cancel().catch(() => {});
      throw new StudioError(413, 'Request too large.');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, length);
}

function json(raw) {
  try {
    const input = JSON.parse(raw);
    if (!input || Array.isArray(input) || typeof input !== 'object') throw new Error();
    return input;
  } catch {
    throw new StudioError(400, 'Invalid request.');
  }
}

function authorizedAdmin(request, token) {
  return typeof token === 'string' && /^[a-f0-9]{64}$/i.test(token) &&
    !request.headers.has('origin') && equal(`Bearer ${token}`, request.headers.get('authorization') ?? '');
}

export function createHandler({ env = process.env, launchPolicy = policy, openStore = config => getStore('studio-orders-v1-' + createHash('sha256').update(JSON.stringify([config.merchantId, config.locationId, config.mode])).digest('hex').slice(0, 24)), openArtworkStore = () => getStore(artworkStoreName), fetcher = fetch, reportProvider, reportConfig = issues => console.warn('[studio-print configuration]', issues.join('; ')) } = {}) {
  return async (request, context) => {
    const url = new URL(request.url);
    const action = url.pathname.split('/').at(-1);
    const statusCheck = request.method === 'GET' && url.pathname === '/api/studio-print/status';
    let preflightCheck = false;
    let approvalRequest = false;
    let analyticsTask;
    let adminInput;
    try {
      const off = env.STUDIO_MODE === undefined || env.STUDIO_MODE === 'off';
      if (statusCheck && off) return reply({ mode: 'off', checkout: false });
      const deployContext = context?.deploy?.context;
      const production = deployContext === 'production' && url.origin === launchPolicy.origins.live;
      const preview = deployContext === 'deploy-preview' && url.origin === launchPolicy.origins['live-test'];
      if (production && action === 'analytics-withdraw' && request.method === 'POST') {
        if (request.headers.get('origin') !== url.origin) return reply({ error: 'Not found.' }, 404);
        const config = studioConfig({ ...env, STUDIO_MODE: 'off' }, deployContext, launchPolicy, { preflight: true });
        const store = openStore({ ...config, mode: 'live' });
        const { token } = json(await readBody(request, 512));
        return await revokePurchaseConsent(store, token) ? reply({ ok: true }) : reply({ error: 'Invalid request.' }, 400);
      }
      if (off && request.method === 'POST' && production && url.pathname === '/api/studio-print/webhook') {
        if (!/^\S+$/.test(env.SQUARE_WEBHOOK_SIGNATURE_KEY ?? '')) {
          throw new StudioError(503, 'Production webhook signing key is unavailable.');
        }
        const raw = await readBody(request, 65536);
        assertSquareWebhookSignature(url.origin + url.pathname, env.SQUARE_WEBHOOK_SIGNATURE_KEY, raw,
          request.headers.get('x-square-hmacsha256-signature'));
        // Off mode deliberately stops before parsing the event or opening any store.
        // Leave delivery retryable while checkout is disabled.
        return reply({ mode: 'off', signatureVerified: true, processed: false }, 409);
      }
      if (request.method === 'POST' && url.pathname === '/api/studio-print/admin' && (production || (off && preview))) {
        if (!authorizedAdmin(request, env.STUDIO_ADMIN_TOKEN)) return reply({ error: 'Unauthorized.' }, 401);
        adminInput = json(await readBody(request, 8192));
        const regal = production && adminInput.action === 'preflight-regal';
        if (regal || (off && adminInput.action === 'preflight')) {
          preflightCheck = true;
          const config = studioConfig(env, deployContext, launchPolicy, { preflight: off });
          const report = await (production ? productionPreflight : studioPreflight)(
            config, providers(config, fetcher, reportProvider), openArtworkStore(), { regal });
          return reply(report, production && !report.ok ? 503 : 200);
        }
        if (off) return reply({ error: 'Studio Print checkout is unavailable.' }, 404);
      }
      const config = studioConfig(env, context?.deploy?.context, launchPolicy);
      if (url.origin !== config.origin) {
        if (statusCheck) reportConfig(['studio-policy.json: checkout origin differs from request']);
        return reply({ error: 'Not found.' }, 404);
      }
      const artworkStore = openArtworkStore();
      if (url.pathname.startsWith('/api/studio-print/artwork/')) {
        return await downloadArtwork(request, config, artworkStore, openStore(config));
      }
      if (action === 'status' && request.method === 'GET') {
        const service = studioService(config, openStore(config), providers(config, fetcher, reportProvider), artworkStore);
        const checkout = await service.enabled();
        return reply({ mode: config.mode, checkout, maxQuantity: config.maxQuantity, ...(checkout && config.cartEnabled && { cart: true }),
          ...(checkout && config.regalEnabled && { regal: true }),
          ...(checkout && await service.bundlesEnabled() && { bundles: true }) });
      }
      if (request.method !== 'POST' || !['review', 'checkout', 'webhook', 'admin'].includes(action)) {
        return reply({ error: 'Not found.' }, 404);
      }
      if (action === 'admin' && !authorizedAdmin(request, config.adminToken)) {
        return reply({ error: 'Unauthorized.' }, 401);
      }
      if ((action === 'checkout' || action === 'review') && request.headers.get('origin') !== url.origin) {
        return reply({ error: 'Open checkout from the Studio Print page.' }, 403);
      }
      config.purchaseAnalytics = production && Boolean(env.GA4_MEASUREMENT_PROTOCOL_SECRET);
      const store = openStore(config);
      const service = studioService(config, store, providers(config, fetcher, reportProvider), artworkStore, record => {
        if (production && env.GA4_MEASUREMENT_PROTOCOL_SECRET) {
          analyticsTask = () => deliverPurchase(store, record, env.GA4_MEASUREMENT_PROTOCOL_SECRET, fetcher);
        }
      });
      const raw = adminInput === undefined ? await readBody(request, action === 'webhook' ? 65536 : 8192) : undefined;
      if (action === 'webhook') return reply(await service.webhook(raw, request.headers.get('x-square-hmacsha256-signature')));
      const input = adminInput ?? json(raw);
      approvalRequest = action === 'admin' && input?.action === 'prepare-dashboard';
      return reply(await service[action](input));
    } catch (error) {
      if ((statusCheck || preflightCheck) && error instanceof StudioConfigError) reportConfig(error.issues);
      if (error instanceof StudioError) {
        const code = error.code ?? (approvalRequest ? 'APPROVAL_UNAVAILABLE' : undefined);
        const stage = error.stage ?? (approvalRequest ? 'order-lookup' : undefined);
        if (approvalRequest) console.warn('[studio-print approval]', stage, code);
        return reply({ error: error.message, code, stage }, error.status);
      }
      // The providers adapter only reports HTTP status and safe request IDs.
      // Avoid logging raw exceptions, authenticated URLs, or webhook bodies.
      const safeError = /^(?:Square|Prodigi) (?:transport failure|API returned HTTP \d{3}(?: \(request [\w-]+\))?)$/.test(error?.message)
        ? error.message : 'Order data, response, or storage verification failed';
      console.error('[studio-print]', ['review', 'checkout', 'webhook', 'admin'].includes(action) ? action : 'request', safeError);
      return reply(approvalRequest
        ? { error: 'Approval could not be verified. Reconcile before another attempt.',
          code: 'APPROVAL_RECONCILIATION', stage: 'unknown' }
        : { error: 'The Studio Print order could not be processed. Please retry or check the function logs.' }, 502);
    } finally {
      if (analyticsTask) {
        const delivery = analyticsTask().catch(() => {});
        if (typeof context?.waitUntil === 'function') {
          try { context.waitUntil(delivery); } catch { /* Analytics cannot alter the response. */ }
        } else {
          let timer;
          await Promise.race([delivery, new Promise(resolve => { timer = setTimeout(resolve, 2000); })]);
          clearTimeout(timer);
        }
      }
    }
  };
}
export default createHandler();

export const config = {
  rateLimit: { windowLimit: 40, windowSize: 60, aggregateBy: ['ip', 'domain'] },
  path: ['/api/studio-print/analytics-withdraw', '/api/studio-print/status', '/api/studio-print/review', '/api/studio-print/checkout', '/api/studio-print/webhook', '/api/studio-print/admin', '/api/studio-print/artwork/:file'],
};
