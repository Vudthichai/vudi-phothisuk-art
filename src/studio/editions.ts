import { forestCollection } from '../forest/collection';
import regal from '../regal.json';
import type { ForestArtwork, ForestImage } from '../forest/types';
import { studioContributions, type ContributionIntention } from './contributions';
import catalog from '../../server/commerce/studio-catalog.json';
import printPhotographs from './print-photographs.json';

export type StudioSize = { id: string; width: number; height: number; label: string; priceCents: number };
export const studioSizes: readonly StudioSize[] = [
  { id: '9x12', width: 9, height: 12, label: '9 × 12 inches', priceCents: catalog.prices['9x12'] },
  { id: '12x16', width: 12, height: 16, label: '12 × 16 inches', priceCents: catalog.prices['12x16'] },
];

/** Presentation only. No provider products, checkout URLs, stock promises or payment hooks. */
export const studioEditionTerms = {
  label: 'Studio Print',
  paper: 'premium 240gsm lustre photographic paper',
  printSpecification: 'Unsigned, open-edition print.',
  framingDisclosure: 'Room view and framing are illustrative.',
  delivery: 'Made to order and delivered unframed, ready for a frame of your choosing.',
  shopLabel: 'Shop Studio Prints',
  priceCents: studioSizes[0].priceCents,
  currency: 'USD',
  status: 'Made to order',
  description: 'Unsigned, open-edition reproduction',
} as const;
type StudioPrintCollection = { title: string; path: string; artworks: readonly ForestArtwork[] };
const forestPrintCollection: StudioPrintCollection = {
  title: forestCollection.title, artworks: forestCollection.artworks, path: '/collections/forest-and-flowers/',
};

export type StudioEdition = {
  id: string;
  artworkId: string;
  collection: StudioPrintCollection;
  contribution?: ContributionIntention;
  originalPreview?: ForestImage;
};
export const studioEditions: readonly StudioEdition[] = [
  { id: 'studio-mother-nature', artworkId: 'mother-nature', collection: forestPrintCollection },
  { id: 'studio-ethereal-bloom', artworkId: 'ethereal-bloom', collection: forestPrintCollection },
  { id: 'studio-tiger-lily', artworkId: 'tiger-lily', collection: forestPrintCollection },
  { id: 'studio-75-leaves', artworkId: '75-leaves', collection: forestPrintCollection, contribution: studioContributions['75-leaves'] },
  { id: 'studio-a-forest-forgotten', artworkId: 'a-forest-forgotten', collection: forestPrintCollection, contribution: studioContributions['a-forest-forgotten'] },
];
const regalPrintCollection: StudioPrintCollection = {
  title: 'The Regal Collection', path: '/collections/regal-collection/', artworks: regal.artworks.map(artwork => ({
    ...artwork, copyStatus: 'published', images: [],
    availability: artwork.availability === 'sold' ? 'not-for-sale' : 'provisional', availabilityNote: '',
  })),
};
export const regalStudioEditions: readonly StudioEdition[] = ['sahara', 'navy', 'carnations'].map(slug => {
  const artwork = regal.artworks.find(art => art.slug === slug)!;
  return {
    id: `studio-regal-${slug}`, artworkId: slug, collection: regalPrintCollection,
    originalPreview: {
      id: `regal-${slug}-original-reference`, role: 'full', alt: artwork.image.alt,
      variants: artwork.image.srcSet.split(', ').map(entry => {
        const [src, descriptor] = entry.split(' ');
        const width = Number.parseInt(descriptor, 10);
        return { key: descriptor, src, width, height: width * artwork.image.height / artwork.image.width };
      }),
    },
  };
});
const bundleEditions = catalog.bundleArtworkIds.map(artworkId => {
  const edition = studioEditions.find(item => item.artworkId === artworkId);
  if (!edition) throw new Error(`Missing Studio bundle artwork: ${artworkId}`);
  return edition;
});
export const studioCollectionBundle = {
  id: 'complete-studio-collection',
  title: 'Forest & Flowers — The Complete Studio Collection',
  editionIds: bundleEditions.map(edition => edition.id),
  options: studioSizes.map(size => {
    const priceCents = catalog.bundlePrices[size.id as keyof typeof catalog.bundlePrices];
    const retailValueCents = size.priceCents * bundleEditions.length;
    const galleryWallImage: ForestImage = {
      id: `forest-collection-${size.id}-wall`, role: 'room',
      alt: `Five Forest & Flowers ${size.label} Studio Prints shown in frames above a walnut sideboard.`,
      variants: [{ width: 640, height: 360 }, { width: 1280, height: 720 }].map(({ width, height }) => ({
        key: String(width), src: `/studio-editions/bundles/${size.id}-brass-globe-${width}.webp`, width, height,
      })),
    };
    return {
      id: `forest-collection-${size.id}`, sizeId: size.id, sizeLabel: size.label, galleryWallImage,
      priceCents, retailValueCents, savingsCents: retailValueCents - priceCents,
      revenueAllocation: {
        basis: 'relative-standalone-retail' as const,
        denominatorCents: retailValueCents,
        lines: bundleEditions.map(edition => ({ editionId: edition.id, artworkId: edition.artworkId,
          quantity: 1, weightCents: size.priceCents, contribution: edition.contribution ?? null })),
      },
      profitCalculation: { status: 'blocked-pending-confirmed-expenses' as const,
        requiredInputs: ['productionCosts', 'paymentFees', 'fulfillmentExpenses'] as const },
    };
  }),
} as const;
export function studioArtwork(edition: StudioEdition) {
  const artwork = edition.collection.artworks.find(art => art.id === edition.artworkId || (edition.originalPreview && art.slug === edition.artworkId));
  if (!artwork) throw new Error(`Missing Studio Edition source artwork: ${edition.artworkId}`);
  return artwork;
}
export function studioEditionFor(artworkId: string) { return studioEditions.find(edition => edition.artworkId === artworkId) ?? regalStudioEditions.find(edition => edition.artworkId === artworkId); }
export function studioPrice(cents: number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: studioEditionTerms.currency, minimumFractionDigits: 0 }).format(cents / 100);
}

/** Artist-supplied print designs only; never fall back to original painting photos. */
export function studioPrintImage(edition: Pick<StudioEdition, 'artworkId'>): ForestImage {
  const photograph = printPhotographs[edition.artworkId as keyof typeof printPhotographs];
  if (!photograph) throw new Error(`Missing approved Studio print photograph: ${edition.artworkId}`);
  return { ...photograph, role: 'full' };
}

export const studioBase = '/studio-editions';
export const studioProductPath = (edition: StudioEdition) => `${studioBase}/${edition.artworkId}/`;

export const studioOriginalPath = (edition: StudioEdition) => edition.collection.path + studioArtwork(edition).slug + '/';
export const studioPrintShopLabel = (title: string) => `Shop ${title} ${studioEditionTerms.label}`;
