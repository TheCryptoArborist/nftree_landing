import { SuiGrpcClient } from '@mysten/sui/grpc';
import { loadGrove } from './grove-core.mjs';
const client = new SuiGrpcClient({ network: 'mainnet', baseUrl: process.env.SUI_GRPC_URL || process.env.SUI_RPC_URL || 'https://fullnode.mainnet.sui.io:443' });
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
export default async function handler(request) {
  if (request.method !== 'GET') return json({ error: 'Use GET to view a gallery.' }, 405);
  const address = new URL(request.url).searchParams.get('owner') || '';
  if (!/^0x[a-f0-9]{64}$/i.test(address)) return json({ error: 'A valid Sui wallet address is required.' }, 400);
  try { return json(await loadGrove(client, address.toLowerCase(), AbortSignal.timeout(22_000))); }
  catch { return json({ error: 'Your collection could not be loaded from Sui. Please try again.' }, 503); }
}
