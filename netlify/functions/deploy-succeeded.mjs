import { connectLambda } from '@netlify/blobs';
import { syncIndexNow } from '../../server/indexnow/sync.mjs';

export function productionDeployId(event) {
  try {
    const body = JSON.parse(event.body);
    const deploy = body.payload ?? body;
    return deploy.context === 'production' && deploy.branch === 'main' &&
      /^[a-f0-9]{24}$/.test(deploy.id) ? deploy.id : undefined;
  } catch {
    return undefined;
  }
}

export const handler = async event => {
  const deployId = productionDeployId(event);
  if (deployId) {
    try {
      connectLambda(event);
      await syncIndexNow({ expectedDeployId: deployId, approveInitial: process.env.INDEXNOW_INITIAL_SUBMISSION === 'true' });
    } catch (error) {
      console.error('[indexnow] deploy event:', error.message);
    }
  }
  return { statusCode: 204 };
};
