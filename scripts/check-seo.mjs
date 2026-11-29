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
  assert.equal(pages.filter(page => page.path.startsWith('/studio-editions/')).length, 6);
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
    if (meta.social) {
      assert.equal(doc.querySelector('meta[property="og:url"]').content, site + page.path);
      assert.equal(doc.querySelector('meta[property="og:image"]').content, meta.social.image);
      assert.equal(doc.querySelector('meta[name="twitter:card"]').content, 'summary_large_image');
    } else assert(page.path.startsWith('/coa/'), `missing sharing metadata: ${page.path}`);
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
    if (meta.social) await access('dist' + new URL(meta.social.image).pathname);
  }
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
  assert(!xml.includes('404.html'));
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

test('each print ships safe no-JS HTML and only verified sizes get an in-stock offer', async () => {
  const { enrichStudioHtml } = await import('../netlify/edge-functions/studio-discoverability.ts');
  const productPages = pages.filter(page => /^\/studio-editions\/[^/]+\/$/.test(page.path));
  assert.equal(productPages.length, 5);
  for (const page of productPages) {
    const artwork = page.path.split('/')[2];
    const html = await readFile('dist' + page.path + 'index.html', 'utf8');
    const graph = doc => JSON.parse(doc.querySelector('#page-schema').textContent)['@graph'];
    const group = doc => graph(doc).find(node => node['@type'] === 'ProductGroup');
    const plain = dom(html);
    assert(!plain.querySelector('.studio-product-copy').textContent.includes('Coming Soon'));
    assert(!plain.querySelector('meta[name=description]').content.includes('Coming Soon'));
    assert(group(plain).hasVariant.every(variant => !variant.offers));

    const all = dom(await enrichStudioHtml(html, async () => ({ products: { [artwork]: ['9x12', '12x16'] } })));
    assert.equal(group(all).url, site + page.path);
    assert.deepEqual(group(all).hasVariant.map(variant => [variant.size, variant.offers.price, variant.offers.priceCurrency,
      variant.offers.url, variant.offers.availability]), [
      ['9 × 12 inches', '45.00', 'USD', site + page.path, 'https://schema.org/InStock'],
      ['12 × 16 inches', '95.00', 'USD', site + page.path, 'https://schema.org/InStock'],
    ]);
    assert([...all.querySelectorAll('.studio-size-availability li')].every(item => item.textContent.includes('Available to order')));

    const partial = dom(await enrichStudioHtml(html, async () => ({ products: { [artwork]: ['12x16'], unknown: ['9x12'] } })));
    assert(!group(partial).hasVariant[0].offers);
    assert.equal(group(partial).hasVariant[1].offers.availability, 'https://schema.org/InStock');
    assert(partial.querySelector('[data-studio-availability$=":9x12"]').textContent.includes('Check availability'));

    const unavailable = dom(await enrichStudioHtml(html, async () => ({ products: {} })));
    assert(group(unavailable).hasVariant.every(variant => !variant.offers));
    assert(!unavailable.querySelector('.studio-product-copy').textContent.includes('Available to order'));
  }
});

test('listing cards use the lowest verified size price and never mark unverified products available', async () => {
  const { enrichStudioHtml } = await import('../netlify/edge-functions/studio-discoverability.ts');
  const html = await readFile('dist/studio-editions/index.html', 'utf8');
  const doc = dom(await enrichStudioHtml(html, async () => ({ products: { 'mother-nature': ['12x16'] } })));
  const motherNature = doc.querySelector('[data-studio-starting-price="mother-nature"]');
  assert.equal(motherNature.textContent, 'Starting at $95');
  assert.equal(doc.querySelector('[data-studio-availability="mother-nature"]').textContent, 'Available to order');
  assert.equal(doc.querySelector('[data-studio-availability="ethereal-bloom"]').textContent, 'Check availability');
});
