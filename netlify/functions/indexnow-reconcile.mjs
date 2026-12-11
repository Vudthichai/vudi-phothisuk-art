import { syncIndexNow } from '../../server/indexnow/sync.mjs';

export default async function handler(_request, context) {
  const deploy = context.deploy;
  if (deploy?.context === 'production') {
    // The canonical manifest proves publication even if the scheduler omits the published flag.
    await syncIndexNow({ expectedDeployId: deploy.id || undefined, approveInitial: process.env.INDEXNOW_INITIAL_SUBMISSION === 'true' });
  }
  return new Response(null, { status: 204 });
}

export const config = { schedule: '*/15 * * * *' };
