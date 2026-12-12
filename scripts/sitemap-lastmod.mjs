// Editorial dates from substantive changes in main's history. When publishing
// a content change, update only the routes whose content actually changed.
const recent = '2026-12-09';
const seoFoundation = '2026-11-14'; // 819ad6e: page metadata and structured data
const forest = '/collections/forest-and-flowers/';
const oceans = '/collections/oceans/';
const regal = '/collections/regal-collection/';
const studio = '/studio-editions/';
const coa = '/coa/forest-and-flowers/';
const prints = ['mother-nature', 'ethereal-bloom', 'tiger-lily', '75-leaves', 'a-forest-forgotten'];
const additionalOriginals = ['blooming-desire', 'dragon-lily', 'gilded-bloom', 'moss-and-mushrooms', 'wild-tiger-lilies'];
const dated = (base, slugs, date) => slugs.map(slug => [base + slug + '/', date]);

const dates = new Map([
  ['/', recent], // adfc3da: homepage editorial and playlist
  ['/collections/', seoFoundation],
  ['/about/', '2026-11-18'], // 03d1d4e: consolidated artist and contact page
  ['/exhibitions/', seoFoundation],
  ['/available-art/', recent], // b75fc96: shared collection photography
  [forest, recent], // 6f4f0c2: collection navigation
  [oceans, '2026-11-18'], // 87d1381: The Oceans pricing
  [regal, '2026-11-17'], // 7992fc0: artwork prices
  [oceans + 'the-oceans/', '2026-11-18'],
  ...['mermaid-tail', 'arctic-waves', 'water-s-edge', 'arctic-ocean'].map(slug => [oceans + slug + '/', '2026-11-17']),
  [regal + 'sahara/', '2026-11-17'],
  ...dated(oceans, ['summer-swells', 'manta', 'dark-scales', 'beach-day', 'golden-sand-beach', 'sunset-waves'], seoFoundation),
  ...dated(regal, ['carnations', 'navy', 'verdant', 'ciaran'], seoFoundation),
  [forest + 'dragon-lily/', '2026-11-29'], // a5c5e90: original price
  [forest + 'moss-and-mushrooms/', '2026-12-04'], // 107cf9d: confirmed dimensions
  ...['blooming-desire', 'gilded-bloom', 'wild-tiger-lilies'].map(slug => [forest + slug + '/', '2026-11-17']), // d5c3ed3: approved prices
  ...dated(forest, prints, recent), // e379d15: print offers on artwork pages
  [studio, '2026-12-11'],
  ...dated(studio, ['sahara', 'navy', 'carnations'], '2026-12-11'),
  ...dated(studio, prints, recent), // e379d15: product presentation
  ...dated(coa, [...prints, ...additionalOriginals].map(slug => slug + '/original'), recent),
  ...dated(coa, prints.map(slug => slug + '/collectors-edition'), recent), // 6f4f0c2: certificate share metadata
]);

export function sitemapLastModified(path) {
  const date = dates.get(path);
  if (date && (path === '/' || /^\/collections\/[^/]+\/[^/]+\/$/.test(path) ||
      (path.startsWith(coa) && path.endsWith('/original/')) || path === studio + '75-leaves/' || path === studio + 'a-forest-forgotten/')) {
    return '2026-12-11'; // Artwork attribution, dimensions, and giving descriptions.
  }
  return date;
}
