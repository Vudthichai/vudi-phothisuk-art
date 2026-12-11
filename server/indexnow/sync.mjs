import { getStore } from '@netlify/blobs';
import { endpoint, host, isPublicPath, key, keyPath, manifestPath, maxUrls, origin } from './protocol.mjs';

const recordKey = 'published-pages';
const timeoutMs = 5_000;
const leaseMs = 120_000;

function publicPages(value) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length <= maxUrls && Object.entries(value).every(([path, rev]) =>
      isPublicPath(path) && typeof rev === 'string' && /^[a-f0-9]{64}$/.test(rev));
}

export function changedPaths(before, after, initial = false) {
  return [...new Set([
    ...Object.keys(after).filter(path => initial || before[path] !== after[path]),
    ...Object.keys(before).filter(path => !(path in after)),
  ])].sort();
}

async function publishedManifest(fetcher) {
  const reply = await fetcher(origin + manifestPath, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
  if (!reply.ok) throw new Error(`Manifest HTTP ${reply.status}`);
  const data = await reply.json();
  if (data.version !== 1 || data.context !== 'production' || data.branch !== 'main' ||
      !/^[a-f0-9]{40}$/.test(data.commit) || !/^[a-f0-9]{24}$/.test(data.deployId) ||
      !publicPages(data.pages) || !Object.hasOwn(data.pages, '/')) {
    throw new Error('Invalid published production manifest');
  }
  return data;
}

function retryAt(reply, now) {
  const header = reply.headers.get('retry-after');
  const time = header && (/^\d+$/.test(header) ? now + Number(header) * 1000 : Date.parse(header));
  const fallback = reply.status === 429 || reply.status >= 500 ? 15 * 60_000 : 6 * 60 * 60_000;
  return Math.max(now + fallback, Number.isFinite(time) ? time : 0);
}

export async function syncIndexNow({
  expectedDeployId,
  approveInitial = false,
  fetcher = fetch,
  openStore = () => getStore({ name: 'indexnow-v1', consistency: 'strong' }),
  now = Date.now,
  log = entry => console.info('[indexnow]', JSON.stringify(entry)),
} = {}) {
  let manifest;
  try {
    manifest = await publishedManifest(fetcher);
    if (expectedDeployId && expectedDeployId !== manifest.deployId) {
      log({ outcome: 'not-current', deploy: expectedDeployId });
      return;
    }
    const store = openStore();
    const entry = await store.getWithMetadata(recordKey, { type: 'json' });
    const previous = entry?.data;
    if (previous && (!publicPages(previous.pages) || typeof previous.initialSubmitted !== 'boolean' || !entry.etag)) {
      throw new Error('Invalid saved submission state');
    }
    const timestamp = now();
    if (previous?.leaseUntil > timestamp || previous?.retryAt > timestamp) return;

    const initial = approveInitial && !previous?.initialSubmitted;
    const paths = initial || previous ? changedPaths(previous?.pages ?? {}, manifest.pages, initial) : [];
    const condition = entry ? { onlyIfMatch: entry.etag } : { onlyIfNew: true };
    const next = { pages: manifest.pages, initialSubmitted: Boolean(previous?.initialSubmitted || initial) };

    if (!paths.length) {
      if (!previous) {
        const saved = await store.setJSON(recordKey, next, condition);
        if (saved.modified) log({ outcome: 'baseline', deploy: manifest.deployId, count: Object.keys(next.pages).length });
      }
      return;
    }

    if (paths.length > maxUrls) throw new Error('Change set exceeds IndexNow batch limit');
    const baseline = { pages: previous?.pages ?? manifest.pages, initialSubmitted: Boolean(previous?.initialSubmitted) };
    const claimed = await store.setJSON(recordKey, { ...baseline, leaseUntil: timestamp + leaseMs }, condition);
    if (!claimed.modified || !claimed.etag) return;
    const locked = { onlyIfMatch: claimed.etag };
    const deploy = manifest.deployId;
    const defer = at => store.setJSON(recordKey, { ...baseline, retryAt: at }, locked);

    try {
      const proof = await fetcher(origin + keyPath, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
      if (!proof.ok || (await proof.text()).trim() !== key) throw new Error('Live verification file unavailable or incorrect');
      if ((await publishedManifest(fetcher)).deployId !== deploy) {
        await store.setJSON(recordKey, baseline, locked);
        log({ outcome: 'superseded', deploy });
        return;
      }
      const reply = await fetcher(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ host, key, keyLocation: origin + keyPath, urlList: paths.map(path => origin + path) }),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      const details = { deploy, count: paths.length, initial, status: reply.status };
      if (reply.status !== 200 && reply.status !== 202) {
        await defer(retryAt(reply, now()));
        log({ outcome: 'rejected', ...details });
        return;
      }
      const saved = await store.setJSON(recordKey, next, locked);
      log({ outcome: saved.modified ? 'accepted' : 'accepted-state-conflict', ...details });
    } catch (error) {
      await defer(now() + 15 * 60_000);
      throw error;
    }
  } catch (error) {
    log({ outcome: 'error', deploy: manifest?.deployId, message: error.message });
  }
}
