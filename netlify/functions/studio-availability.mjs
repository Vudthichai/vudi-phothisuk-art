import { getStore } from '@netlify/blobs';
import catalog from '../../server/commerce/studio-catalog.json' with { type: 'json' };
import policy from '../../server/commerce/studio-policy.json' with { type: 'json' };
import { checkVariant, providers, studioService } from '../../server/commerce/studio-api.mjs';
import { artworkReady, artworkStoreName } from '../../server/commerce/studio-artwork.mjs';
import { studioConfig } from '../../server/commerce/studio-config.mjs';
import { openStudioStore } from '../../server/commerce/studio-storage.mjs';

const reply = (products = {}, status = 200) => Response.json({ products }, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});

export function createAvailabilityHandler({ env = process.env, launchPolicy = policy,
  openStore = openStudioStore, openArtworkStore = () => getStore(artworkStoreName), fetcher = fetch } = {}) {
  return async (request, context) => {
    if (request.method !== 'GET') return reply({}, 405);
    const deployContext = context?.deploy?.context;
    if (deployContext !== 'production' || new URL(request.url).origin !== launchPolicy.origins.live ||
        env.STUDIO_MODE !== 'live') return reply();

    try {
      const config = studioConfig(env, deployContext, launchPolicy);
      const api = providers(config, fetcher);
      const artworkStore = openArtworkStore();
      const service = studioService(config, openStore(config), api, artworkStore);
      if (!await service.enabled()) return reply();

      const [sizes, ready] = await Promise.all([
        Promise.all(Object.entries(config.variants).map(async ([size, sku]) => {
          try {
            checkVariant(await api.prodigi('/catalogue/variants/' + encodeURIComponent(sku)), { size, sku });
            return size;
          } catch { return null; }
        })),
        Promise.all(Object.keys(catalog.artworks).map(async artwork => {
          try { return await artworkReady(artworkStore, artwork) ? artwork : null; }
          catch { return null; }
        })),
      ]);
      return reply(Object.fromEntries(ready.filter(Boolean).map(artwork => [artwork, sizes.filter(Boolean)])));
    } catch {
      return reply({}, 503);
    }
  };
}

export default createAvailabilityHandler();
export const config = {
  path: '/api/studio-print/availability',
  rateLimit: { windowLimit: 100, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
