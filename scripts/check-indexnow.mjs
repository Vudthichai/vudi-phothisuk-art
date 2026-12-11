import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { productionDeployId } from '../netlify/functions/deploy-succeeded.mjs';
import reconcile from '../netlify/functions/indexnow-reconcile.mjs';
import { key, keyPath, manifestPath, origin, endpoint } from '../server/indexnow/protocol.mjs';
import { changedPaths, syncIndexNow } from '../server/indexnow/sync.mjs';
import { indexNowRevision } from './indexnow-manifest.mjs';

const digest = char => char.repeat(64);
const deploy = char => char.repeat(24);
const first = { version: 1, context: 'production', branch: 'main', commit: 'a'.repeat(40), deployId: deploy('a'),
  pages: { '/': digest('a'), '/collections/oceans/': digest('a'), '/about/': digest('a') } };

function fixture() {
  let record;
  let version = 0;
  let time = 1000;
  const store = {
    async getWithMetadata() {
      return record ? { data: structuredClone(record), etag: String(version) } : null;
    },
    async setJSON(_name, data, condition) {
      if (condition.onlyIfNew ? Boolean(record) : condition.onlyIfMatch !== String(version)) return { modified: false };
      record = structuredClone(data);
      return { modified: true, etag: String(++version) };
    },
  };
  const sent = [], logs = [];
  const session = { sent, logs, manifest: structuredClone(first), response: 200, proof: key, advance: ms => { time += ms; } };
  session.run = options => syncIndexNow({
    now: () => time,
    openStore: () => store,
    log: entry => logs.push(entry),
    async fetcher(url, options) {
      if (url === origin + manifestPath) return Response.json(session.manifest);
      if (url === origin + keyPath) return new Response(session.proof);
      assert.equal(url, endpoint);
      assert.equal(options.method, 'POST');
      sent.push(JSON.parse(options.body));
      if (session.response instanceof Error) throw session.response;
      return new Response(null, { status: session.response, headers: session.retryAfter ? { 'Retry-After': session.retryAfter } : {} });
    },
    ...options,
  });
  return session;
}

test('event filters previews, other branches, and malformed bodies', async () => {
  const event = payload => ({ body: JSON.stringify({ payload }) });
  assert.equal(productionDeployId(event({ id: first.deployId, branch: 'main', context: 'production' })), first.deployId);
  assert.equal(productionDeployId(event({ id: first.deployId, branch: 'main', context: 'deploy-preview' })), undefined);
  assert.equal(productionDeployId(event({ id: first.deployId, branch: 'feature', context: 'production' })), undefined);
  assert.equal(productionDeployId({ body: '{}' }), undefined);
  assert.equal((await reconcile(null, { deploy: { context: 'deploy-preview' } })).status, 204);
});

test('baseline stays quiet, subsequent deploys submit only added, changed and removed URLs', async () => {
  const f = fixture();
  await f.run();
  assert.equal(f.logs.at(-1).outcome, 'baseline');
  assert.equal(f.sent.length, 0);
  f.manifest.deployId = deploy('b');
  f.manifest.pages['/'] = digest('b');
  f.manifest.pages['/exhibitions/'] = digest('a');
  delete f.manifest.pages['/about/'];
  await f.run({ expectedDeployId: first.deployId });
  assert.equal(f.sent.length, 0);
  await Promise.all([f.run(), f.run()]);
  assert.deepEqual(f.sent, [{ host: new URL(origin).hostname, key, keyLocation: origin + keyPath,
    urlList: [origin + '/', origin + '/about/', origin + '/exhibitions/'] }]);
  await f.run();
  assert.equal(f.sent.length, 1);
  assert.equal(f.logs.at(-1).status, 200);
});

test('initial submission requires approval and the exact live verification key', async () => {
  const f = fixture();
  f.proof = 'wrong';
  await f.run({ approveInitial: true });
  assert.equal(f.sent.length, 0);
  f.advance(16 * 60_000);
  await f.run();
  assert.equal(f.sent.length, 0);
  f.response = 202;
  f.proof = key;
  await f.run({ approveInitial: true });
  await f.run({ approveInitial: true });
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].urlList.length, 3);
  assert.equal(f.logs.at(-1).status, 202);
});

test('rejects private, preview and invalid canonical inventories', async () => {
  for (const path of ['/dev/example/', '/private/secret/', 'https://other.test/', '/about?invite=secret', '/about']) {
    const f = fixture();
    f.manifest.pages[path] = digest('b');
    await f.run({ approveInitial: true });
    assert.equal(f.sent.length, 0);
    assert.equal(f.logs.at(-1).outcome, 'error');
  }
  const f = fixture();
  f.manifest.context = 'deploy-preview';
  await f.run({ approveInitial: true });
  assert.equal(f.sent.length, 0);
});

test('429 honors Retry-After, network errors retain the last accepted inventory', async () => {
  const f = fixture();
  await f.run();
  f.manifest.pages['/'] = digest('b');
  f.response = 429;
  f.retryAfter = '1200';
  await f.run();
  f.advance(16 * 60_000);
  f.manifest.deployId = deploy('b');
  await f.run();
  assert.equal(f.sent.length, 1);
  f.advance(5 * 60_000);
  f.response = new Error('network');
  await f.run();
  assert.equal(f.logs.at(-1).outcome, 'error');
  f.advance(16 * 60_000);
  f.response = 200;
  await f.run();
  assert.deepEqual(f.sent.map(p => p.urlList), Array.from({ length: 3 }, () => [origin + '/']));
  assert.equal(f.logs.at(-1).outcome, 'accepted');
  assert.deepEqual(changedPaths(first.pages, first.pages), []);
});

test('revision ignores shared navigation, CSS and JavaScript and detects same-day content changes', () => {
  const page = { indexable: true, path: '/', title: 'Home', description: 'Portfolio', jsonLd: {} };
  const html = text => `<main><nav><a href="/old">Navigation</a></nav><h1>${text}</h1><img src="/art.webp" alt="Painting"></main>`;
  const date = '2026-12-09';
  const stable = indexNowRevision(html('Artwork'), page, date);
  assert.equal(indexNowRevision(html('Artwork').replace('/old', '/new/').replace('<h1>', '<h1 class="new">'), page, date), stable);
  assert.notEqual(indexNowRevision(html('New artwork'), page, date), stable);
  assert.notEqual(indexNowRevision(html('Artwork').replace('art.webp', 'new.webp'), page, date), stable);
});

test('build publishes the plaintext key and exactly the sitemap inventory', async () => {
  assert.equal(await readFile('dist' + keyPath, 'utf8'), key + '\n');
  const manifest = JSON.parse(await readFile('dist' + manifestPath, 'utf8'));
  const sitemap = await readFile('dist/sitemap.xml', 'utf8');
  const loc = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, url]) => new URL(url).pathname);
  assert.deepEqual(Object.keys(manifest.pages).sort(), loc.sort());
  assert.equal(loc.length, 55);
  assert(Object.values(manifest.pages).every(value => /^[a-f0-9]{64}$/.test(value)));
});
