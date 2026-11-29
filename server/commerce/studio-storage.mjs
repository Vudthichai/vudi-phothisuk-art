import { createHash } from 'node:crypto';
import { getStore } from '@netlify/blobs';

export function openStudioStore(config) {
  const namespace = createHash('sha256')
    .update(JSON.stringify([config.merchantId, config.locationId, config.mode]))
    .digest('hex').slice(0, 24);
  return getStore('studio-orders-v1-' + namespace);
}
