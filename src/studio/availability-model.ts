// Keep the public snapshot limited to known product IDs and size IDs.
import catalog from '../../server/commerce/studio-catalog.json' with { type: 'json' };

export const availabilityPath = '/api/studio-print/availability';
export type StudioAvailability = Partial<Record<string, string[]>>;

export function parseAvailability(input: unknown): StudioAvailability {
  if (!input || typeof input !== 'object' || !('products' in input) ||
      !input.products || typeof input.products !== 'object') return {};
  const products = input.products as Record<string, unknown>;
  return Object.fromEntries(Object.keys(catalog.artworks).flatMap(id => {
    const sizes = products[id];
    return Array.isArray(sizes)
      ? [[id, Object.keys(catalog.prices).filter(size => sizes.includes(size))]]
      : [];
  }));
}

export function availabilityLabel(snapshot: StudioAvailability, artwork: string, size?: string) {
  const sizes = snapshot[artwork];
  return (size ? sizes?.includes(size) : sizes?.length) ? 'Available to order' : 'Check availability';
}

export function startingPriceLabel(snapshot: StudioAvailability, artwork: string) {
  const prices = Object.entries(catalog.prices);
  const available = prices.filter(([size]) => snapshot[artwork]?.includes(size));
  const cents = Math.min(...(available.length ? available : prices).map(([, amount]) => amount));
  return 'Starting at ' + new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', minimumFractionDigits: 0,
  }).format(cents / 100);
}

export function applyStudioOffers(graph: Record<string, unknown>[], snapshot: StudioAvailability) {
  return graph.map(node => {
    if (node['@type'] !== 'ProductGroup' || !Array.isArray(node.hasVariant)) return node;
    const product = typeof node.productGroupID === 'string' ? node.productGroupID : '';
    return { ...node, hasVariant: node.hasVariant.map(variant => {
      if (!snapshot[product]?.includes(variant.model)) return variant;
      const price = catalog.prices[variant.model as keyof typeof catalog.prices];
      if (!price) return variant;
      return { ...variant, offers: {
        '@type': 'Offer', price: (price / 100).toFixed(2), priceCurrency: 'USD',
        availability: 'https://schema.org/InStock', url: variant.url,
      } };
    }) };
  });
}
