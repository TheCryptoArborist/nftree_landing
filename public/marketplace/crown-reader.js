// Adapted from TREE Arcade netlify/functions/nftree-wallet.ts for a read-only browser preview.
const NFTREE_PACKAGE_ID = '0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705';
const NFTREE_TYPE = `${NFTREE_PACKAGE_ID}::collection::NFT`;
function normalizeSuiAddress(value) {
    const match = String(value || '').toLowerCase().match(/^0x([a-f0-9]{1,64})$/);
    return match ? `0x${match[1].padStart(64, '0')}` : null;
}
const GRAPHQL_URL = 'https://graphql.mainnet.sui.io/graphql';
const KIOSK_OWNER_CAP_TYPE = '0x2::kiosk::KioskOwnerCap';
const KIOSK_ITEM_SUFFIX = '::kiosk::Item';
async function graphql(query, variables, signal) {
    const result = await fetch(GRAPHQL_URL, {
        method: 'POST',
        signal,
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            query,
            variables
        })
    });
    const payload = await result.json().catch(()=>({}));
    if (!result.ok || Array.isArray(payload.errors) && payload.errors.length) throw new Error('Sui GraphQL verification failed.');
    return payload.data;
}
const OWNED_OBJECTS_QUERY = `query OwnedObjects($first: Int!, $after: String, $type: String!, $owner: SuiAddress!) {
  objects(first: $first, after: $after, filter: { type: $type, owner: $owner }) {
    pageInfo { hasNextPage endCursor }
    nodes { address asMoveObject { contents { json } } }
  }
}`;
async function getOwnedObjects(owner, type, signal) {
    const nodes = [];
    const ids = new Set();
    let after = null;
    for(let pageNumber = 0; pageNumber < 100; pageNumber += 1){
        const data = await graphql(OWNED_OBJECTS_QUERY, {
            first: 50,
            after,
            type,
            owner
        }, signal);
        const connection = data?.objects;
        if (!Array.isArray(connection?.nodes)) throw new Error('Owned object page was unavailable.');
        for (const node of connection.nodes){
            const id = normalizeSuiAddress(node?.address);
            if (!id || ids.has(id)) throw new Error('Owned object identities were invalid.');
            ids.add(id);
            nodes.push(node);
        }
        if (connection.pageInfo?.hasNextPage !== true) return nodes;
        after = connection.pageInfo?.endCursor || null;
        if (!after) throw new Error('Owned object scan lacked a cursor.');
    }
    throw new Error('Owned object scan did not reach its end.');
}
const KIOSK_FIELDS_QUERY = `query KioskFields($kiosk: SuiAddress!, $first: Int!, $after: String) {
  object(address: $kiosk) {
    dynamicFields(first: $first, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { name { type { repr } json } }
    }
  }
}`;
async function getKioskItemIds(kiosk, signal) {
    const ids = new Set();
    let after = null;
    for(let pageNumber = 0; pageNumber < 100; pageNumber += 1){
        const data = await graphql(KIOSK_FIELDS_QUERY, {
            kiosk,
            first: 50,
            after
        }, signal);
        const fields = data?.object?.dynamicFields;
        if (!Array.isArray(fields?.nodes)) throw new Error('Kiosk contents were unavailable.');
        for (const node of fields.nodes){
            if (!String(node?.name?.type?.repr || '').endsWith(KIOSK_ITEM_SUFFIX)) continue;
            const id = normalizeSuiAddress(node?.name?.json?.id);
            if (!id || ids.has(id)) throw new Error('Kiosk item identities were invalid.');
            ids.add(id);
        }
        if (fields.pageInfo?.hasNextPage !== true) return [
            ...ids
        ];
        after = fields.pageInfo?.endCursor || null;
        if (!after) throw new Error('Kiosk scan lacked a cursor.');
    }
    throw new Error('Kiosk scan did not reach its end.');
}
async function getObjectTypes(ids, signal) {
    const result = new Map();
    const batches = [];
    for(let offset = 0; offset < ids.length; offset += 20)batches.push(ids.slice(offset, offset + 20));
    const responses = await Promise.all(batches.map(async (batch)=>{
        const fields = batch.map((id, index)=>`o${index}: object(address: "${id}") { asMoveObject { contents { type { repr } } } }`).join('\n');
        const data = await graphql(`query KioskItemTypes { ${fields} }`, {}, signal);
        return {
            batch,
            data
        };
    }));
    responses.forEach(({ batch, data })=>batch.forEach((id, index)=>{
            const type = String(data?.[`o${index}`]?.asMoveObject?.contents?.type?.repr || '');
            if (!type) throw new Error('A Kiosk item type was unavailable.');
            result.set(id, type);
        }));
    return result;
}
export async function ownsOriginal(address, signal) {
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(), 26_000);
    const abort = ()=>controller.abort();
    signal.throwIfAborted();
    signal.addEventListener("abort", abort, {
        once: true
    });
    try {
        const [directNftrees, ownerCaps] = await Promise.all([
            getOwnedObjects(address, NFTREE_TYPE, controller.signal),
            getOwnedObjects(address, KIOSK_OWNER_CAP_TYPE, controller.signal)
        ]);
        const kioskIds = ownerCaps.map((cap)=>normalizeSuiAddress(cap.asMoveObject?.contents?.json?.for));
        if (kioskIds.some((id)=>!id) || new Set(kioskIds).size !== kioskIds.length) throw new Error('Kiosk ownership capabilities were invalid.');
        const kioskItems = (await Promise.all(kioskIds.map((id)=>getKioskItemIds(id, controller.signal)))).flat();
        if (new Set(kioskItems).size !== kioskItems.length) throw new Error('Kiosk item identities overlapped.');
        const itemTypes = await getObjectTypes(kioskItems, controller.signal);
        const kioskCount = kioskItems.filter((id)=>itemTypes.get(id) === NFTREE_TYPE).length;
        return directNftrees.length + kioskCount > 0;
    } finally{
        signal.removeEventListener("abort", abort);
        controller.abort();
        clearTimeout(timeout);
    }
}
