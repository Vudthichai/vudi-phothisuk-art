export const origin = 'https://vudiphothisukart.com';
export const host = new URL(origin).hostname;
export const key = 'cbf53fde5c2c49b08a7a7cc29614b176';
export const keyPath = `/${key}.txt`;
export const manifestPath = '/indexnow-manifest.json';
export const endpoint = 'https://api.indexnow.org/indexnow';
export const maxUrls = 10_000;

export function isPublicPath(path) {
  return typeof path === 'string' && /^\/(?:[a-z0-9-]+\/)*$/.test(path) &&
    !/^\/(?:dev|api|private|admin)(?:\/|$)/.test(path);
}
