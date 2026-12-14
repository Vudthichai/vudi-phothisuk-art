import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import onDeploy, { productionDeployId } from '../netlify/functions/deploy-succeeded.mjs';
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
  const event = overrides => ({ payload: {
    id: first.deployId, branch: 'main', state: 'ready', context: 'production',
    created_at: '2026-12-11T12:00:00Z', ...overrides,
  }, site: { id: 'fixture-site', url: origin } });
  assert.equal(productionDeployId(event()), first.deployId);
  assert.equal(productionDeployId(event({ context: 'deploy-preview' })), undefined);
  assert.equal(productionDeployId(event({ branch: 'feature' })), undefined);
  assert.equal(productionDeployId(event({ state: 'building' })), undefined);
  assert.equal(productionDeployId({}), undefined);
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
  for (const slug of ['sahara', 'navy', 'carnations']) assert(loc.includes('/studio-editions/' + slug + '/'));
  assert(Object.values(manifest.pages).every(value => /^[a-f0-9]{64}$/.test(value)));
});

test('production handlers use the SDK strong endpoint and submit the canonical inventory once after approval', async t => {
  const manifest = { ...JSON.parse(await readFile('dist' + manifestPath, 'utf8')),
    context: 'production', branch: 'main', deployId: first.deployId, commit: first.commit };
  const oldApproval = process.env.INDEXNOW_INITIAL_SUBMISSION;
  const oldBlobContext = process.env.NETLIFY_BLOBS_CONTEXT;
  t.after(() => {
    for (const [name, value] of [['INDEXNOW_INITIAL_SUBMISSION', oldApproval], ['NETLIFY_BLOBS_CONTEXT', oldBlobContext]]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  delete process.env.INDEXNOW_INITIAL_SUBMISSION;
  process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(JSON.stringify({
    edgeURL: 'https://cached.blobs.test',
    uncachedEdgeURL: 'https://strong.blobs.test',
    siteID: 'fixture-site',
    deployID: first.deployId,
    token: 'fixture-token',
  })).toString('base64');
  let value, version = 0;
  const acknowledged = [], operations = [];
  t.mock.method(console, 'info', () => {});
  t.mock.method(globalThis, 'fetch', async (input, options = {}) => {
    const url = new URL(input);
    if (url.href === origin + manifestPath) return Response.json(manifest);
    if (url.href === origin + keyPath) return new Response(key);
    if (url.href === endpoint) {
      acknowledged.push(JSON.parse(options.body).urlList);
      return new Response(null, { status: 202 });
    }
    assert.equal(url.origin, 'https://strong.blobs.test', 'strong reads and writes use the uncached endpoint');
    assert(url.pathname.endsWith('/published-pages'));
    const headers = new Headers(options.headers);
    const etag = `"revision-${version}"`;
    const method = options.method.toUpperCase();
    if (method === 'GET') {
      return value ? Response.json(value, { headers: { etag } }) : new Response(null, { status: 404 });
    }
    assert.equal(method, 'PUT');
    const noneMatch = headers.get('if-none-match');
    const match = headers.get('if-match');
    if (noneMatch === '*' ? Boolean(value) : match !== etag) {
      operations.push('conflict');
      return new Response(null, { status: 412 });
    }
    operations.push(noneMatch === '*' ? 'create' : 'compare-and-swap');
    value = JSON.parse(options.body);
    return new Response(null, { status: 200, headers: { etag: `"revision-${++version}"` } });
  });
  const event = () => new Request(origin + '/.netlify/functions/deploy-succeeded', {
    method: 'POST', body: JSON.stringify({
      payload: { id: first.deployId, state: 'ready', context: 'production', branch: 'main', created_at: '2026-12-11T12:00:00Z' },
      site: { id: 'fixture-site', url: origin },
    }),
  });
  const scheduled = { deploy: { id: first.deployId, context: 'production', branch: 'main', published: true } };
  await reconcile(null, { deploy: { ...scheduled.deploy, context: 'branch-deploy' } });
  assert.equal(globalThis.fetch.mock.callCount(), 0);
  assert.equal((await onDeploy(event())).status, 204);
  assert.deepEqual(operations, ['create']);
  assert.deepEqual(Object.keys(value.pages).sort(), Object.keys(manifest.pages).sort());
  assert.equal(value.initialSubmitted, false);
  assert.deepEqual(acknowledged, []);
  await reconcile(null, { deploy: { context: 'production', id: first.deployId } });
  assert.deepEqual(operations, ['create']);
  assert.deepEqual(acknowledged, []);

  process.env.INDEXNOW_INITIAL_SUBMISSION = 'true';
  await Promise.all([onDeploy(event()), reconcile(null, scheduled)]);
  assert(operations.includes('conflict'), 'overlapping runs should encounter an SDK conditional-write conflict');
  assert.equal(value.initialSubmitted, true);
  assert.deepEqual(acknowledged, [Object.keys(manifest.pages).sort().map(path => origin + path)]);
  await reconcile(null, scheduled);
  await onDeploy(event());
  assert.equal(acknowledged.length, 1);
});
