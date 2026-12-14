import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { pages, metadata, incompleteArtwork } from '../.prerender/entry-server.js';
const site = 'https://vudiphothisukart.com';
const dom = html => new JSDOM(html).window.document;
const documentFor = async page => dom(await readFile(`dist${page.path === '/' ? '' : page.path.slice(0, -1)}/index.html`, 'utf8'));

test('every catalog route ships meaningful HTML, unique standard metadata, social tags and valid linked schema', async () => {
  assert.equal(pages.filter(page => !page.path.startsWith('/studio-editions/') && !page.path.startsWith('/coa/')).length, 34);
  assert.equal(pages.filter(page => page.path.startsWith('/studio-editions/')).length, 9);
  assert(!pages.some(page => page.path.startsWith('/dev/')));
  assert(!pages.some(page => page.path === '/contact/'));
  assert.equal(metadata('/contact/').path, '/about/');
  const titles = new Set();
  const descriptions = new Set();
  for (const page of pages) {
    const doc = await documentFor(page);
    const meta = metadata(page.path);
    assert.equal(doc.title, page.title);
    assert(!titles.has(doc.title), `duplicate title: ${doc.title}`); titles.add(doc.title);
    assert.equal(doc.querySelector('meta[name="description"]').content, page.description);
    assert(!descriptions.has(page.description), `duplicate description: ${page.path}`); descriptions.add(page.description);
    assert.equal(doc.querySelectorAll('link[rel="canonical"]').length, 1);
    assert.equal(doc.querySelector('link[rel="canonical"]').href, site + page.path);
    assert(meta.social, `missing sharing metadata: ${page.path}`);
    assert.equal(doc.querySelector('meta[property="og:url"]').content, site + page.path);
    assert.equal(doc.querySelector('meta[property="og:image"]').content, meta.social.image);
    assert.equal(doc.querySelector('meta[name="twitter:card"]').content, 'summary_large_image');
    if (page.path.startsWith('/coa/')) assert.equal(meta.social.image, metadata(page.sharingPreviewPath).social.image);
    assert(doc.querySelector('#root main h1'), `missing heading: ${page.path}`);
    assert(doc.querySelector('#root main').textContent.length > 80, `empty page: ${page.path}`);
    const graph = JSON.parse(doc.querySelector('#page-schema').textContent)['@graph'];
    assert(graph.some(node => node['@type'] === 'Person'));
    const artwork = graph.find(node => node['@type'] === 'VisualArtwork');
    if (artwork) {
      assert(doc.querySelector('main').textContent.includes(artwork.name));
      assert(doc.querySelectorAll('main img[alt]').length > 0);
      assert.equal(artwork.creator['@id'], `${site}/#artist`);
      assert(!('offers' in artwork));
    }
    for (const image of doc.querySelectorAll('img[src]')) if (image.getAttribute('src').startsWith('/')) await access('dist' + image.getAttribute('src'));
    await access('dist' + new URL(meta.social.image).pathname);
  }
});

test('public page links point directly to canonical routes', async () => {
  const known = new Set(pages.map(page => site + page.path));
  const edges = new Map();
  for (const page of pages) {
    const origin = site + page.path;
    const doc = await documentFor(page);
    assert(!doc.querySelector('meta[name="robots"][content*="noindex"]'), origin);
    const internal = new Set();
    for (const link of doc.querySelectorAll('a[href]')) {
      const href = new URL(link.getAttribute('href'), origin);
      if (href.hostname !== new URL(site).hostname && href.hostname !== 'www.vudiphothisukart.com') continue;
      const target = href.origin + href.pathname;
      assert(known.has(target), `${origin} links to noncanonical or unknown URL ${href.href}`);
      internal.add(target);
    }
    edges.set(origin, internal);
  }
  const reachable = new Set();
  const visit = url => {
    if (reachable.has(url)) return;
    reachable.add(url);
    for (const target of edges.get(url)) visit(target);
  };
  visit(site + '/');
  // Certificates are also discovered through their printed QR codes and sitemap.
  for (const url of known) if (!url.startsWith(site + '/coa/')) assert(reachable.has(url), url);
});

test('XML sitemap covers exactly the canonical routes and public artwork images', async () => {
  const xml = await readFile('dist/sitemap.xml', 'utf8');
  const doc = new JSDOM(xml, { contentType: 'application/xml' }).window.document;
  assert.equal(doc.documentElement.namespaceURI, 'http://www.sitemaps.org/schemas/sitemap/0.9');
  assert.deepEqual([...doc.querySelectorAll('url > loc')].map(n => n.textContent).sort(), pages.map(p => site + p.path).sort());
  for (const page of pages.filter(p => p.images.length)) {
    const url = [...doc.querySelectorAll('url')].find(n => n.firstElementChild.textContent === site + page.path);
    assert.equal(url.getElementsByTagNameNS('http://www.google.com/schemas/sitemap-image/1.1', 'image').length, new Set(page.images.map(i => i.src)).size);
  }
  const modifications = [...doc.querySelectorAll('url')].map(url => {
    const values = url.querySelectorAll('lastmod');
    assert.equal(values.length, 1, url.firstElementChild.textContent);
    const date = values[0].textContent;
    assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(new Date(date).toISOString().slice(0, 10), date);
    return date;
  });
  assert(new Set(modifications).size > 1);
  assert(!xml.includes('404.html'));
});

test('image sitemap agrees with rendered images, schema and public asset bytes', async () => {
  const xml = new JSDOM(await readFile('dist/sitemap.xml', 'utf8'), { contentType: 'application/xml' }).window.document;
  const imageNamespace = 'http://www.google.com/schemas/sitemap-image/1.1';
  const expected = new Map([
    ['/', 2],
    ['/available-art/', 23],
    ['/studio-editions/', 10],
    ['/collections/forest-and-flowers/', 16],
  ]);
  for (const entry of xml.querySelectorAll('url')) {
    const url = entry.querySelector('loc').textContent;
    const path = new URL(url).pathname;
    const doc = await documentFor({ path });
    const graph = JSON.parse(doc.querySelector('#page-schema').textContent)['@graph'];
    const rendered = new Set([...doc.querySelectorAll('main img[src]')].map(img => new URL(img.getAttribute('src'), url).href));
    const variants = graph.flatMap(node => node.hasVariant ?? []);
    const schemaImages = new Set([...graph, ...variants].flatMap(node => node.image ?? []));
    const images = [...entry.getElementsByTagNameNS(imageNamespace, 'loc')].map(node => node.textContent);
    if (expected.has(path)) assert.equal(images.length, expected.get(path), path);
    if (path === '/') assert(images.includes(new URL(doc.querySelector('.mother-nature-detail').getAttribute('src'), url).href));
    if (path === '/available-art/') {
      for (const img of doc.querySelectorAll('.available-image img')) assert(images.includes(new URL(img.getAttribute('src'), url).href));
    }
    for (const image of schemaImages) {
      assert(images.includes(image), `${path} schema image absent from sitemap: ${image}`);
    }
    for (const image of images) {
      assert.equal(new URL(image).origin, site);
      assert(rendered.has(image) || schemaImages.has(image), `${path} has an undiscoverable image ${image}`);
      const bytes = await readFile('dist' + new URL(image).pathname);
      assert.equal(bytes.subarray(0, 4).toString(), 'RIFF', image);
      assert.equal(bytes.subarray(8, 12).toString(), 'WEBP', image);
    }
  }
  const signature = await readFile('dist/brand/vudi-signature.png');
  assert.deepEqual([...signature.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
});

test('original attribution, dimensions and public prices match independent source records', async () => {
  for (const [collection, file] of [
    ['forest-and-flowers', 'public/forest-preview/collection.json'],
    ['oceans', 'src/oceans.json'],
    ['regal-collection', 'src/regal.json'],
  ]) {
    const { artworks } = JSON.parse(await readFile(file, 'utf8'));
    for (const art of artworks) {
      const path = `/collections/${collection}/${art.slug}/`;
      const doc = await documentFor({ path });
      const graph = JSON.parse(doc.querySelector('#page-schema').textContent)['@graph'];
      const artwork = graph.find(node => node['@type'] === 'VisualArtwork');
      const artist = graph.find(node => node['@id'] === artwork.creator['@id']);
      assert.equal(artist.name, 'Vudi Phothisuk', path);
      assert.equal(doc.querySelector('h1').textContent, art.title, path);
      assert.equal(artwork.name, art.title, path);
      assert.equal(artwork.size, art.dimensions, path);
      assert(doc.querySelector('main').textContent.includes(art.dimensions), path);
      const hero = [...doc.querySelectorAll('main img[alt]')].find(img => new URL(img.getAttribute('src'), site).href === artwork.image && img.alt);
      assert(hero?.closest('figure')?.querySelector('figcaption')?.textContent.includes(`${art.title} by Vudi Phothisuk`), path);
      const price = doc.querySelector('.original-retail-price, .forest-original-price')?.textContent;
      const expected = art.priceUsd === undefined || !['available', 'provisional'].includes(art.availability) ? undefined : '$' + art.priceUsd.toLocaleString('en-US');
      assert.equal(price, expected, path);
    }
  }
});

test('giving terms match rendered copy, structured descriptions and social metadata', async () => {
  const rates = JSON.parse(await readFile('src/studio/donation-rates.json', 'utf8'));
  for (const [path, rate, beneficiary] of [
    ['/collections/forest-and-flowers/a-forest-forgotten/', rates['a-forest-forgotten'], 'Junglekeepers'],
    ['/studio-editions/a-forest-forgotten/', rates['a-forest-forgotten'], 'Junglekeepers'],
    ['/studio-editions/75-leaves/', rates['75-leaves'], 'a veterans foundation'],
  ]) {
    const doc = await documentFor({ path });
    const graph = JSON.parse(doc.querySelector('#page-schema').textContent)['@graph'];
    for (const copy of [doc.querySelector('main').textContent, doc.querySelector('meta[name=description]').content,
      doc.querySelector('meta[property="og:description"]').content,
      graph.find(node => ['VisualArtwork', 'ProductGroup'].includes(node['@type'])).description]) {
      assert(copy.includes(`${rate}% of profits`) && copy.includes(beneficiary), path);
    }
  }
  const original = await documentFor({ path: '/collections/forest-and-flowers/75-leaves/' });
  assert.doesNotMatch(original.querySelector('meta[name=description]').content, /75% of profits/);
});

test('crawler policy distinguishes search from training without blocking live artwork images', async () => {
  const robots = await readFile('dist/robots.txt', 'utf8');
  const groups = robots.split(/\n\s*\n/);
  for (const bot of ['OAI-SearchBot', 'Googlebot', 'bingbot', 'PerplexityBot', 'Claude-SearchBot']) assert(groups.find(g => g.includes(`User-agent: ${bot}\n`)).includes('Allow: /'));
  for (const bot of ['GPTBot', 'Google-Extended', 'ClaudeBot']) assert(groups.find(g => g.includes(`User-agent: ${bot}\n`)).match(/^Disallow: \/$/m));
  assert(robots.includes(`Sitemap: ${site}/sitemap.xml`));
  assert(!/^Disallow: \/forest-preview\/\s*$/m.test(robots));
});

test('legacy redirects use recorded source URLs and unknown routes have a noindex 404 document', async () => {
  const redirects = await readFile('dist/_redirects', 'utf8');
  for (const page of pages.filter(p => p.legacy)) assert(redirects.includes(`${page.legacy} ${page.path} 301!`));
  for (const path of ['/home', '/home/']) assert(redirects.includes(`${path} / 301!\n`));
  for (const path of ['/inquire', '/inquire/']) assert(redirects.includes(`${path} /about/#artist-contact 301!\n`));
  assert(!/^\/cart\/?\s/m.test(redirects));
  assert((await documentFor({ path: '/about/' })).getElementById('artist-contact'));
  assert(redirects.endsWith('/* /404.html 404\n'));
  assert(!redirects.includes('/index.html 200'));
  const doc = dom(await readFile('dist/404.html', 'utf8'));
  assert.equal(doc.querySelector('meta[name="robots"]').content, 'noindex');
  assert.equal(doc.querySelector('link[rel="canonical"]'), null);
  assert(doc.querySelector('h1').textContent.includes('Page not found'));
});

test('exhibition dates/venue are accurate and incomplete catalog fields are omitted, not invented', () => {
  const event = metadata('/exhibitions/').graph.find(n => n['@type'] === 'ExhibitionEvent');
  assert.equal(event.startDate, '2026-12-05T16:00:00-05:00');
  assert.equal(event.endDate, '2026-12-05T19:00:00-05:00');
  assert.equal(event.location.address.streetAddress, '3706 Butler Street');
  const dragon = metadata('/collections/forest-and-flowers/dragon-lily/').graph[0];
  assert.equal(dragon.size, '18 × 24 in.');
  assert.equal(dragon.artMedium, 'Mixed-media acrylic with organic plaster on canvas');
  assert.match(dragon.description, /^Two sculpted pink lilies emerge/);
  assert(incompleteArtwork.includes('Dragon Lily: availability unconfirmed'));
});

test('public build identity contains only safe release facts and matches compiled eligibility', async () => {
  const { buildInfo } = await import('../.prerender/entry-server.js');
  const info = JSON.parse(await readFile('dist/build-info.json', 'utf8'));
  assert.deepEqual(info, buildInfo);
  assert.deepEqual(Object.keys(info).sort(), ['analytics_build_enabled', 'branch', 'commit', 'context']);
  assert(info.commit === null || /^[a-f0-9]{40}$/.test(info.commit));
  if (info.analytics_build_enabled) { assert.equal(info.context, 'production'); assert.equal(info.branch, 'main'); }
  if (info.context === 'deploy-preview' || info.branch !== 'main') assert.equal(info.analytics_build_enabled, false);
});

test('Studio Print pages publish accurate size offers without unverified availability', async () => {
  const productPages = pages.filter(page => /^\/studio-editions\/[^/]+\/$/.test(page.path));
  assert.equal(productPages.length, 8);
  for (const page of productPages) {
    const doc = await documentFor(page);
    const url = site + page.path;
    const copy = doc.querySelector('.studio-product').textContent;
    const regal = /\/(sahara|navy|carnations)\/$/.test(page.path);
    if (regal) {
      assert.doesNotMatch(copy, /Online ordering is currently unavailable/);
      assert.match(copy, /Clean Print View/);
      assert.equal(doc.querySelector('.studio-product-actions .studio-primary-action'), null);
    }
    for (const phrase of ['Vudi Phothisuk', 'Unsigned, open-edition', 'Made to order',
      '9 × 12 inches — $45', '12 × 16 inches — $95']) {
      assert(copy.includes(phrase), `Missing ${phrase} on ${page.path}`);
    }
    assert.doesNotMatch(copy, /Coming Soon|Available to order/);
    assert.doesNotMatch(doc.querySelector('meta[name=description]').content, /Coming Soon|Available to order/);
    assert.equal(doc.querySelector('.studio-checkout'), null);

    const graph = JSON.parse(doc.querySelector('#page-schema').textContent)['@graph'];
    const group = graph.find(node => node['@type'] === 'ProductGroup');
    assert.equal(group.url, url);
    assert.equal(group.category, 'Unsigned, open-edition reproduction');
    assert(group.description.includes('Vudi Phothisuk'));
    assert.equal(group.hasVariant.length, 2);
    for (const [index, [width, height, price]] of [[9, 12, '45.00'], [12, 16, '95.00']].entries()) {
      const variant = group.hasVariant[index];
      assert.equal(variant['@type'], 'Product');
      assert.equal(variant.url, url);
      assert.equal(variant.width.value, width);
      assert.equal(variant.height.value, height);
      assert.equal(variant.width.unitCode, 'INH');
      assert.equal(variant.height.unitCode, 'INH');
      assert.deepEqual(variant.isVariantOf, { '@id': group['@id'] });
      assert.deepEqual(variant.offers, { '@type': 'Offer', url, price, priceCurrency: 'USD', description: 'Made to order.', ...(regal && { '@id': url + '#offer-' + width + 'x' + height }) });
      assert.equal(doc.querySelector('#regal-offer-availability'), null);
      assert(new URL(variant.image).pathname.startsWith(regal ? '/studio-editions/regal/' : '/studio-editions/'));
    }
  }
});

test('initial collection pages separate individual shopping links from collection bundles', async () => {
  for (const path of ['/studio-editions/', '/available-art/', '/collections/forest-and-flowers/']) {
    const doc = await documentFor({ path });
    const section = doc.querySelector('.studio-editions');
    assert.doesNotMatch(section.textContent, /Choose a print and size to check current ordering availability|Individual Studio Prints are offered online/);
    const links = [...section.querySelectorAll('.studio-shop-link')];
    assert.equal(links.length, 5);
    for (const link of links) {
      assert.match(link.textContent, /^Shop .+ Studio Print$/);
      assert(pages.some(page => page.path === new URL(link.href, site).pathname));
      assert.doesNotMatch(link.closest('article').textContent, /coming soon/i);
    }
    assert.doesNotMatch(section.querySelector('.studio-bundle').textContent, /coming soon/i);
  }
});

test('Studio print and bundle offers agree with the commerce price catalog', async () => {
  const catalog = JSON.parse(await readFile('server/commerce/studio-catalog.json', 'utf8'));
  for (const path of ['/studio-editions/', ...pages.filter(p => /^\/studio-editions\/[^/]+\/$/.test(p.path)).map(p => p.path)]) {
    const doc = await documentFor({ path });
    const graph = JSON.parse(doc.querySelector('#page-schema').textContent)['@graph'];
    const group = graph.find(node => node['@type'] === 'ProductGroup');
    const bundle = path === '/studio-editions/';
    const choices = bundle ? doc.querySelector('.studio-bundle-sizes') : doc.querySelector('.studio-size-options');
    const display = choices ?? doc.querySelector('.studio-product-copy');
    for (const variant of group.hasVariant) {
      assert(display.textContent.includes(variant.size), path);
      const size = variant.sku.match(/(\d+x\d+)$/)?.[1];
      if (!variant.offers) {
        assert(display.textContent.includes('$' + catalog.prices[size] / 100), path);
        continue;
      }
      assert.equal(variant.offers.price, ((bundle ? catalog.bundlePrices : catalog.prices)[size] / 100).toFixed(2), path);
      assert.equal(variant.offers.priceCurrency, 'USD', path);
    }
    const defaultPrice = doc.querySelector(bundle ? '.studio-bundle .studio-price' : '.studio-product-price').textContent;
    assert.equal(defaultPrice, '$' + Number(group.hasVariant[0].offers?.price ?? catalog.prices['9x12'] / 100), path);
  }
});

test('confirmed Forest & Flowers sizes reach original pages, certificates, and share metadata', async () => {
  const dimensions = '30 × 40 in.';
  for (const [slug, price] of [['ethereal-bloom', '$7,000'], ['moss-and-mushrooms', '$5,000']]) {
    for (const prefix of ['/collections/forest-and-flowers/', '/coa/forest-and-flowers/']) {
      const isCertificate = prefix.startsWith('/coa/');
      const path = prefix + slug + (isCertificate ? '/original/' : '/');
      const doc = await documentFor({ path });
      assert(doc.querySelector('main').textContent.includes(dimensions), path);
      const graph = JSON.parse(doc.querySelector('#page-schema').textContent)['@graph'];
      const node = graph.find(n => n['@type'] === (isCertificate ? 'CreativeWork' : 'VisualArtwork'));
      assert(isCertificate ? node.description.includes(dimensions) : node.size === dimensions, path);
      for (const selector of ['meta[name="description"]', 'meta[property="og:description"]', 'meta[name="twitter:description"]']) {
        assert(doc.querySelector(selector).content.includes(dimensions), `${path} ${selector}`);
      }
      if (!isCertificate) assert.equal(doc.querySelector('.forest-original-price').textContent, price);
    }
  }
});
