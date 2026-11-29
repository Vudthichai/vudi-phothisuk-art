import { applyStudioOffers, availabilityLabel, availabilityPath, parseAvailability, startingPriceLabel } from '../../src/studio/availability-model.ts';

type EdgeContext = { next(): Promise<Response> };

export async function enrichStudioHtml(html: string, load: () => Promise<unknown>) {
  if (!html.includes('data-studio-availability=')) return null;
  const snapshot = parseAvailability(await load());
  const encode = (data: unknown) => JSON.stringify(data).replaceAll('<', '\\u003c');
  return html
    .replace(/(<span data-studio-availability="([a-z0-9-]+)(?::([a-z0-9]+))?">)Check availability<\/span>/g,
      (_, start, artwork, size) => start + availabilityLabel(snapshot, artwork, size) + '</span>')
    .replace(/(<span class="studio-price" data-studio-starting-price="([a-z0-9-]+)">)[^<]+<\/span>/g,
      (_, start, artwork) => start + startingPriceLabel(snapshot, artwork) + '</span>')
    .replace(/(<script id="page-schema" type="application\/ld\+json">)([^]*?)(<\/script>)/,
      (_, start, json, end) => {
        const data = JSON.parse(json);
        return start + encode({ ...data, '@graph': applyStudioOffers(data['@graph'], snapshot) }) + end;
      })
    .replace('</head>', `<script id="studio-availability" type="application/json">${encode({ products: snapshot })}</script></head>`);
}

export default async function studioDiscoverability(request: Request, context: EdgeContext) {
  const response = await context.next();
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== 'https://vudiphothisukart.com' ||
      response.status !== 200 || !response.headers.get('content-type')?.includes('text/html')) return response;
  try {
    const updated = await enrichStudioHtml(await response.clone().text(), async () => {
      const status = await fetch(new URL(availabilityPath, url), { signal: AbortSignal.timeout(3500), redirect: 'error' });
      return status.ok ? status.json() : {};
    });
    if (!updated) return response;
    const headers = new Headers(response.headers);
    for (const header of ['content-length', 'content-encoding', 'etag', 'last-modified', 'age', 'netlify-cdn-cache-control', 'cdn-cache-control']) {
      headers.delete(header);
    }
    headers.set('Cache-Control', 'no-store');
    return new Response(updated, { headers });
  } catch {
    // Static HTML carries neutral availability text and no in-stock offers.
    return response;
  }
}
