import { syncIndexNow } from '../../server/indexnow/sync.mjs';

export function productionDeployId(body) {
  const deploy = body?.payload;
  return deploy?.state === 'ready' && deploy.context === 'production' && deploy.branch === 'main' &&
    typeof deploy.id === 'string' && /^[a-f0-9]{24}$/.test(deploy.id) ? deploy.id : undefined;
}

export default async function handler(request) {
  const body = await request.json().catch(() => undefined);
  const deployId = productionDeployId(body);
  if (deployId) {
    await syncIndexNow({ expectedDeployId: deployId, approveInitial: process.env.INDEXNOW_INITIAL_SUBMISSION === 'true' });
  }
  return new Response(null, { status: 204 });
}
