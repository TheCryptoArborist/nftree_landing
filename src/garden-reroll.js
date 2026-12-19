import { SuiGraphQLClient } from '@mysten/sui/graphql';
import { Transaction } from '@mysten/sui/transactions';

const url = 'https://graphql.mainnet.sui.io/graphql';
const TREE = '0x6c5a609f6d0288523ce4a6ed87d19ae127f62073ab75fd9b0b1c9b455d4895cf::tree::TREE';
const pkg = '0x4a77289a2cd3d54c18f16a17cc7fe7b8890322e60e566df8683391d5a479f7ec';

export async function selectCoins(client, owner, cost, signal) {
  const ids = new Set();
  let cursor, total = 0n;
  for (let page = 0; page < 20; page++) {
    const result = await client.listCoins({owner, coinType:TREE, limit:50, cursor, signal});
    for (const coin of result.objects) {
      if (ids.has(coin.objectId) || !/^0x[0-9a-f]{64}$/i.test(coin.objectId) ||
          !/^\d+$/.test(coin.balance)) throw Error('Incomplete coin data');
      if (!BigInt(coin.balance)) continue;
      ids.add(coin.objectId);
      total += BigInt(coin.balance);
      if (total >= cost) return [...ids];
    }
    if (!result.hasNextPage) return [];
    if (!result.cursor || result.cursor === cursor) throw Error('Incomplete coin page');
    cursor = result.cursor;
  }
  throw Error('Too many coins');
}

// Simulate the same resolved transaction the wallet receives. Never sign or broadcast here.
export async function prepareReroll({owner, battle, config, random, cost, verify}) {
  const signal = AbortSignal.timeout(25000);
  const client = new SuiGraphQLClient({network:'mainnet', url,
    fetch:(input,init)=>fetch(input,{...init,signal})});
  let ids;
  try {
    ids = await selectCoins(client, owner, cost, signal);
  } catch {
    throw Error('Reroll blocked: could not load your liquid TREE. No wallet request was sent. Refresh the battle.');
  }
  if (!ids.length) throw Error('Reroll blocked: you need '+(Number(cost)/1e6).toLocaleString()+' liquid TREE.');
  const tx = new Transaction();
  tx.setSender(owner);
  const coin = tx.object(ids[0]);
  if (ids.length > 1) tx.mergeCoins(coin,ids.slice(1).map(id=>tx.object(id)));
  const [payment] = tx.splitCoins(coin,[tx.pure.u64(cost)]);
  tx.moveCall({target:pkg+'::battle::reroll_pvp_v3_moves',typeArguments:[TREE],
    arguments:[tx.object(battle),tx.object(config),payment,tx.object(random)]});
  // Sui may select a newer Validity format for address-balance gas.
  // Request a bounded ValidDuring window understood by this SDK before resolution.
  await setRerollWindow(tx, client, signal);
  const bytes = await tx.build({client});
  const result = await client.simulateTransaction({transaction:bytes,signal,include:{balanceChanges:true}});
  if (result.$kind !== 'Transaction' || !result.Transaction.status.success)
    throw Error('Reroll blocked: simulation failed. Refresh the battle and check your SUI gas balance. No wallet request was sent.');
  verify({effects:{status:{status:'success'}},balanceChanges:result.Transaction.balanceChanges.map(
    ({address,amount,coinType})=>({owner:{AddressOwner:address},amount,coinType})
  )},owner,cost);
  return Transaction.from(bytes);
}

export async function setRerollWindow(tx, client, signal) {
  const [{chainIdentifier}, {systemState}] = await Promise.all([
    client.getChainIdentifier({signal}), client.getCurrentSystemState({signal})
  ]);
  if (chainIdentifier !== '4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S')
    throw Error('Reroll blocked: Sui mainnet could not be verified. No wallet request was sent.');
  const epoch = BigInt(systemState.epoch);
  tx.setExpiration({ValidDuring:{
    minEpoch:String(epoch), maxEpoch:String(epoch+1n),
    minTimestamp:null, maxTimestamp:null, chain:chainIdentifier,
    nonce:crypto.getRandomValues(new Uint32Array(1))[0]
  }});
}

// Shared with the Garden Battles lock controls. Both actions use the same network and SDK.
export {SuiGraphQLClient, Transaction, TREE, url};
