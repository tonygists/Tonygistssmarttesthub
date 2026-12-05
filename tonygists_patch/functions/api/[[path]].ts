import worker, { type Env } from '../../cloudflare-worker/worker';

export const onRequest = async (context: {
  request: Request;
  env: Env;
  waitUntil?: (promise: Promise<any>) => void;
  passThroughOnException?: () => void;
}): Promise<Response> => {
  return worker.fetch(context.request, context.env, context);
};
