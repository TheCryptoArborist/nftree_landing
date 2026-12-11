// Only show a default reverse name that also resolves back to the same wallet.
export async function holderName(client, owner, signal) {
  try {
    const result = await client.defaultNameServiceName({address:owner,signal});
    const name = result.data?.name;
    if (!name) return {suinsName:null,nameStatus:'none'};
    if (typeof name !== 'string' || name.length > 255 || /[\u0000-\u001f\u007f]/.test(name)) return {suinsName:null,nameStatus:'unavailable'};
    const resolved = await client.resolveNameServiceAddress({name,signal});
    return resolved.address?.toLowerCase() === owner.toLowerCase() ? {suinsName:name,nameStatus:'verified'} : {suinsName:null,nameStatus:'none'};
  } catch(error) {
    const missing = error?.code === 5 || error?.code === 'NOT_FOUND' || /name.*(?:not found|expired|does not exist)/i.test(error?.message||'');
    return {suinsName:null,nameStatus:missing?'none':'unavailable'};
  }
}
