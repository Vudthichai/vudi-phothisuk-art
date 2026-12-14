import { contributionStatement, contributionSummary, studioContributions } from '../studio/contributions';
import { studioGallery, studioPrimaryImage } from '../studio/gallery';
import { collections, informationPages } from '../data';
import { forestCollection } from '../forest/collection';
import { primaryForestImage } from '../forest/types';
import { regalStudioEditions, studioCollectionBundle, studioEditions, studioArtwork, studioProductPath, studioOriginalPath, studioBase, studioEditionTerms, studioPrice, studioPrintImage, studioSizes } from '../studio/editions';
import previews from '../../scripts/sharing-previews.json';
import { certificateRecords } from '../coa/records';

export const site = 'https://vudiphothisukart.com';
export const canonicalPath = (path: string) => path === '/' ? '/' : path.replace(/\/+$/, '') + '/';
export const absolute = (path: string) => new URL(path, site).href;
const artist = { '@type': 'Person', '@id': `${site}/#artist`, name: 'Vudi Phothisuk', url: `${site}/about/`, homeLocation: { '@type': 'Place', name: 'Pittsburgh, Pennsylvania' } };
const artistRef = { '@id': artist['@id'] };
type Node = Record<string, unknown>;
export type SeoPage = {
  path: string; title: string; description: string; images: { src: string; alt: string }[];
  graph: Node[]; legacy?: string; sharingPreviewPath?: string;
};
const title = (name: string) => `${name} | Vudi Phothisuk Art`;
const page = (path: string, name: string, description: string, extra: Partial<SeoPage> = {}): SeoPage => ({ path: canonicalPath(path), title: title(name), description, images: [], graph: [], ...extra });
const forestImage = (art: (typeof forestCollection.artworks)[number]) => {
  const image = primaryForestImage(art);
  return { src: image.variants.at(-1)!.src, alt: image.alt };
};
const allPrintEditions = [...studioEditions, ...regalStudioEditions];
const printImages = allPrintEditions.map(edition => {
  const image = studioPrintImage(edition);
  return { src: image.variants.at(-1)!.src, alt: image.alt };
});
const forestPrintImages = printImages.slice(0, studioEditions.length);
const regalPrintImages = printImages.slice(studioEditions.length);
const bundleImages = studioCollectionBundle.options.map(({ galleryWallImage }) => ({
  src: galleryWallImage.variants.at(-1)!.src, alt: galleryWallImage.alt,
}));
const motherNature = forestCollection.artworks.find(art => art.id === 'mother-nature')!;
const availableImages = [
  ...forestCollection.artworks.filter(art => art.availability !== 'not-for-sale').map(forestImage),
  ...collections.flatMap(collection => collection.artworks.filter(art => art.availability === 'available').map(art => art.image)),
  ...printImages,
  bundleImages[0],
];
export const pages: SeoPage[] = [
  page('/', 'Home', 'Make some art today. Explore dimensional mixed-media paintings and the stories behind the work of Vudi Phothisuk.', { images: [forestImage(motherNature), { src: '/artworks/forest/mother-nature-home-intro-img-7873-1800.webp', alt: 'Detail of Mother Nature by Vudi Phothisuk' }] }),
  page('/collections', 'Collections', 'Explore the collections of Vudi Phothisuk Art.'),
  page('/available-art', informationPages['available-art'].title, 'Explore original paintings and shop individual made-to-order Studio Prints by Vudi Phothisuk.', { images: availableImages }),
  page('/about', 'About', 'Meet Vudi Phothisuk, explore his sculptural mixed-media process, and get in touch about artwork, commissions, or exhibitions.', { legacy:'/contact' }),
  page('/exhibitions', 'Forest & Flowers — Exhibitions', informationPages.exhibitions.description, { graph: [{
    '@type': 'ExhibitionEvent', '@id': `${site}/exhibitions/#event`, name: 'Forest & Flowers',
    url: `${site}/exhibitions/`, description: informationPages.exhibitions.description,
    startDate: '2026-12-05T16:00:00-05:00', endDate: '2026-12-05T19:00:00-05:00',
    location: { '@type': 'Place', name: 'Field Day', address: { '@type': 'PostalAddress', streetAddress: '3706 Butler Street', addressLocality: 'Pittsburgh', addressRegion: 'PA', postalCode: '15201', addressCountry: 'US' } },
    about: artistRef,
  }] }),
];
export const incompleteArtwork: string[] = [];
for (const collection of collections) {
  const base = `/collections/${collection.slug}`;
  const forest = collection.slug === 'forest-and-flowers';
  const works = forest ? forestCollection.artworks.map(art => {
    const image = primaryForestImage(art);
    return { slug: art.slug, title: art.title, description: art.description, dimensions: art.dimensions, medium: art.medium,
      giving: studioContributions[art.id], image: { src: image.variants[image.variants.length - 1].src, alt: image.alt }, sourceUrl: undefined,
      provisional: art.copyStatus === 'provisional', availabilityUnconfirmed: art.availability === 'provisional' };
  }) : collection.artworks.map(art => ({ ...art, giving: undefined, provisional: false, availabilityUnconfirmed: false }));
  const items: Node[] = [];
  for (const art of works) {
    const path = canonicalPath(`${base}/${art.slug}`);
    const url = absolute(path);
    if (!art.dimensions || !art.medium || art.provisional || art.availabilityUnconfirmed) {
      incompleteArtwork.push(`${art.title}: ${[!art.dimensions && 'dimensions missing', !art.medium && 'medium missing', art.provisional && 'copy provisional', art.availabilityUnconfirmed && 'availability unconfirmed'].filter(Boolean).join(', ')}`);
    }
    const giving = art.giving?.appliesTo.includes('original') ? contributionStatement(art.giving, true) : '';
    const description = [art.provisional ? undefined : art.description?.join('\n\n'), giving].filter(Boolean).join(' ');
    const artwork: Node = { '@type': 'VisualArtwork', '@id': url + '#artwork', name: art.title, url, creator: artistRef,
      image: absolute(art.image.src), ...(description ? { description } : {}),
      ...(art.medium ? { artMedium: art.medium } : {}), ...(art.dimensions ? { size: art.dimensions } : {}) };
    items.push({ '@type': 'ListItem', position: items.length + 1, item: { '@id': artwork['@id'], '@type': 'VisualArtwork', name: art.title, url, image: artwork.image } });
    pages.push(page(path, `${art.title} | ${collection.name}`, [art.dimensions ? `${art.title} by Vudi Phothisuk, ${art.dimensions}` : undefined, art.description?.[0] ?? art.title, giving].filter(Boolean).join(' '), {
      images: [art.image], graph: [artwork], legacy: art.sourceUrl ? new URL(art.sourceUrl).pathname : undefined,
    }));
  }
  pages.push(page(base, collection.name, forest ? 'Explore Vudi Phothisuk’s Forest & Flowers originals and shop individual made-to-order Studio Prints online.' : collection.slug === 'regal-collection' ? 'Explore The Regal Collection originals and Studio Prints of Sahara, Navy, and Carnations by Vudi Phothisuk.' : collection.summary, { images: [...works.map(art => art.image), ...(forest ? [...forestPrintImages, bundleImages[0]] : collection.slug === 'regal-collection' ? regalPrintImages : [])], graph: [{
    '@type': 'CollectionPage', '@id': absolute(canonicalPath(base)) + '#webpage', url: absolute(canonicalPath(base)), name: collection.name,
    mainEntity: { '@type': 'ItemList', itemListElement: items },
  }] }));
}
const printItems: Node[] = [];
for (const edition of allPrintEditions) {
  const art = studioArtwork(edition);
  const photo = studioPrimaryImage(edition);
  const image = { src: photo.variants.at(-1)!.src, alt: photo.alt };
  const path = studioProductPath(edition);
  const url = absolute(path);
  const description = `${art.title}, an unsigned, open-edition Studio Print by Vudi Phothisuk. ${studioSizes.map(size => `${size.label} at ${studioPrice(size.priceCents)}`).join(' or ')}. Made to order.${edition.pendingPrintPreview ? ' From The Regal Collection.' : ''}${edition.contribution ? ` ${contributionSummary(edition.contribution)}` : ''}`;
  const groupId = url + '#print';
  const brand = { '@type': 'Brand', name: 'Vudi Phothisuk Art' };
  const source = { '@id': absolute(studioOriginalPath(edition)) + '#artwork' };
  pages.push(page(path, `${art.title} — Studio Print`, description, {
    ...(edition.pendingPrintPreview && { sharingPreviewPath: studioOriginalPath(edition).slice(0, -1) }),
    images: [image, ...studioGallery(edition).map(view => ({ src: view.image.variants.at(-1)!.src, alt: view.image.alt }))], graph: [{
      '@type': 'ProductGroup', '@id': groupId, productGroupID: edition.artworkId,
      name: art.title + ' — Studio Print', url, description, image: absolute(image.src), brand,
      category: studioEditionTerms.description,
      isRelatedTo: source, variesBy: ['https://schema.org/size'],
      hasVariant: studioSizes.map(size => ({
        '@type': 'Product', '@id': url + '#print-' + size.id,
        name: `${art.title} — Studio Print, ${size.label}`, url, description, brand,
        image: absolute(image.src), sku: `${edition.id}-${size.id}`, size: size.label,
        width: { '@type': 'QuantitativeValue', value: size.width, unitCode: 'INH' },
        height: { '@type': 'QuantitativeValue', value: size.height, unitCode: 'INH' },
        isVariantOf: { '@id': groupId }, isRelatedTo: source,
        // Offer the published price without asserting that live checkout is open.
        offers: { '@type': 'Offer', url, price: (size.priceCents / 100).toFixed(2), priceCurrency: 'USD', description: studioEditionTerms.status + '.', ...(edition.pendingPrintPreview && { '@id': url + '#offer-' + size.id }) },
      })),
    }],
  }));
  printItems.push({'@type':'ListItem',position:printItems.length+1,name:art.title,url});
}
const studioUrl = absolute(studioBase + '/');
const bundleDescription = 'Five unsigned, open-edition, unframed Studio Prints by Vudi Phothisuk. Each collection contains one of each Forest & Flowers Studio Print in the selected size.';
pages.push(page(studioBase, 'Studio Editions — Forest & Flowers and The Regal Collection', 'Explore Studio Prints by Vudi Phothisuk from Forest & Flowers and The Regal Collection, including the complete Forest & Flowers set.', {
  images: [...printImages, ...bundleImages],
  graph: [
    { '@type': 'CollectionPage', '@id': studioUrl + '#webpage', url: studioUrl, name: 'Studio Editions', mainEntity: { '@type': 'ItemList', itemListElement: printItems } },
    { '@type': 'ProductGroup', '@id': studioUrl + '#studio-bundle-title', url: studioUrl + '#studio-bundle-title',
      name: studioCollectionBundle.title, description: bundleDescription, brand: { '@type': 'Brand', name: 'Vudi Phothisuk Art' },
      image: studioCollectionBundle.options.map(option => absolute(option.galleryWallImage.variants.at(-1)!.src)), productGroupID: studioCollectionBundle.id, variesBy: 'https://schema.org/size',
      hasVariant: studioCollectionBundle.options.map(option => ({
        '@type': 'Product', '@id': studioUrl + '#' + option.id, url: studioUrl + '#' + option.id,
        name: studioCollectionBundle.title + ' — ' + option.sizeLabel, description: bundleDescription,
        image: absolute(option.galleryWallImage.variants.at(-1)!.src), size: option.sizeLabel, sku: option.id,
        offers: { '@type': 'Offer', url: studioUrl + '#' + option.id, price: (option.priceCents / 100).toFixed(2), priceCurrency: 'USD' },
      })),
    },
  ],
}));
for (const record of certificateRecords) {
  const art = forestCollection.artworks.find(art => art.id === record.artworkId)!;
  const image = primaryForestImage(art);
  const designation = record.designation === 'original' ? 'Original · 1 of 1' : 'Collector’s Edition · Limited Edition of 20';
  const dimensions = record.designation === 'original' ? ` Dimensions: ${record.dimensions}` : '';
  const description = `Digital reference record for ${art.title} by Vudi Phothisuk, Forest & Flowers — 2026. ${designation}.${dimensions} Certificate reference: ${record.reference}.`;
  pages.push(page(record.path, `${art.title} — ${designation} — Digital Certificate`, description, {
      images: [{ src: image.variants.at(-1)!.src, alt: image.alt }],
      sharingPreviewPath: `/collections/forest-and-flowers/${art.slug}`,
      graph: [{ '@type': 'CreativeWork', '@id': absolute(record.path) + '#certificate', url: absolute(record.path), name: `${art.title} — digital certificate reference`, ...(dimensions ? { description } : {}), creator: artistRef, identifier: record.reference, isBasedOn: { '@id': absolute(`/collections/forest-and-flowers/${art.slug}/`) + '#artwork' } }],
    }));
}
const collectionPages = pages.filter(p => /^\/collections\/[^/]+\/$/.test(p.path));
pages.find(p => p.path === '/collections/')!.graph.push({ '@type': 'CollectionPage', '@id': `${site}/collections/#webpage`, url: `${site}/collections/`, name: 'Collections', mainEntity: { '@type': 'ItemList', itemListElement: collectionPages.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.title.split(' | ')[0], url: absolute(p.path) })) } });
export const findPage = (path: string) => pages.find(p => p.path === canonicalPath(path));
export function metadata(path: string) {
  const found = findPage(canonicalPath(path) === '/contact/' ? '/about/' : path);
  const current = found ?? page(path, 'Page not found', 'This page could not be found in the Vudi Phothisuk Art portfolio.');
  const key = current.sharingPreviewPath ?? (current.path === '/' ? '/' : current.path.slice(0, -1));
  const preview = (previews as Record<string, { image: string; alt: string }>)[key];
  // Sharing images remain curated; narrative and factual metadata come from the catalog.
  const social = preview ? { image: absolute('/sharing/' + preview.image), alt: preview.alt } : undefined;
  const crumbs: Node[] = [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${site}/` }];
  if (current.path !== '/') {
    const parts = current.path.split('/').filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      const p = findPage('/' + parts.slice(0, i + 1).join('/'));
      if (p) crumbs.push({ '@type': 'ListItem', position: crumbs.length + 1, name: p.title.split(' | ')[0], item: absolute(p.path) });
    }
  }
  const url = absolute(current.path);
  const graph = found ? [artist, ...current.graph,
    ...(!current.graph.some(n => n['@type'] === 'CollectionPage') ? [{ '@type': current.path === '/about/' ? 'AboutPage' : 'WebPage', '@id': url + '#webpage', url, name: current.title, description: current.description,
      ...(current.graph.find(n => n['@type'] === 'VisualArtwork' || n['@type'] === 'ExhibitionEvent' || n['@type'] === 'ProductGroup') ? { mainEntity: { '@id': current.graph[0]['@id'] } } : { about: artistRef }) }] : []),
    ...(current.path !== '/' ? [{ '@type': 'BreadcrumbList', '@id': url + '#breadcrumbs', itemListElement: crumbs }] : [])] : [];
  return { ...current, url, social, indexable: Boolean(found), jsonLd: { '@context': 'https://schema.org', '@graph': graph } };
}
