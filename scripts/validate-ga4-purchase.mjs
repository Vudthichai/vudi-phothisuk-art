import { readFileSync } from 'node:fs';
import { purchasePayload } from '../server/commerce/studio-analytics.mjs';

try {
  const secret = readFileSync(0, 'utf8').trim();
  if (!secret || /\s/.test(secret)) throw new Error();
  const fixture = purchasePayload({
    orderId: 'validation-only', artwork: 'mother-nature', size: '9x12', quantity: 1,
    unitCents: 4500, shippingCents: 1285, taxCents: 405,
    analytics: { clientId: '12345.67890', sessionId: Math.floor(Date.now() / 1000) },
  });
  const url = new URL('https://www.google-analytics.com/debug/mp/collect');
  url.search = new URLSearchParams({ measurement_id: 'G-0S3J4CK8RP', api_secret: secret });
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...fixture, validation_behavior: 'ENFORCE_RECOMMENDATIONS' }),
    signal: AbortSignal.timeout(8000), redirect: 'error',
  });
  if (!response.ok) {
    console.error('GA4 validation endpoint returned HTTP ' + response.status);
    process.exitCode = 1;
  } else {
    const { validationMessages } = await response.json();
    if (!Array.isArray(validationMessages)) throw new Error();
    if (validationMessages.length) {
      console.error('GA4 validation rejected the fixture:', validationMessages.map(message =>
        /^[A-Z_]+$/.test(message.validationCode) ? message.validationCode : 'UNKNOWN').join(', '));
      process.exitCode = 1;
    } else {
      console.log('PASS: GA4 debug endpoint returned no validation messages. No purchase was recorded.');
    }
  }
} catch {
  console.error('GA4 validation could not complete. Check the input secret and network access.');
  process.exitCode = 1;
}
