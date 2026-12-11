import { syncIndexNow } from '../../server/indexnow/sync.mjs';

export default async function handler(_request, context) {
  if (context.deploy?.context === 'production') {
    await syncIndexNow({ approveInitial: process.env.INDEXNOW_INITIAL_SUBMISSION === 'true' });
  }
  return new Response(null, { status: 204 });
}

export const config = { schedule: '*/15 * * * *' };
