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

test('all five Studio Print pages publish ten priced variants without claiming live checkout availability', async () => {
  const productPages = pages.filter(page => /^\/studio-editions\/[^/]+\/$/.test(page.path));
  assert.equal(productPages.length, 5);
  for (const page of productPages) {
    const doc = await documentFor(page);
    const url = site + page.path;
    const copy = doc.querySelector('.studio-product').textContent;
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
      assert.deepEqual(variant.offers, { '@type': 'Offer', url, price, priceCurrency: 'USD', description: 'Made to order.' });
      assert(new URL(variant.image).pathname.startsWith('/studio-editions/'));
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
