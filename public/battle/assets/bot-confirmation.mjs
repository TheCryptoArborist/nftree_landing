// Read-only. An unchanged score or an unrelated transaction is never a receipt.
export function sameMove(state,battleId,owner,digest){
 return !!digest && !!owner && !!battleId && state?.battleId===battleId &&
   state.isBotBattle===true && state.lastTransactionDigest===digest &&
   state.player1?.toLowerCase()===owner.toLowerCase();
}
export async function confirmBotMove(receipt,readBattle,expected){
 try { return await receipt(); }
 catch (failure) {
   const {battleId,owner,digest}=expected;
   let state;
   try { state=await readBattle(); } catch { throw failure; }
   if(!sameMove(state,battleId,owner,digest))throw failure;
   return {state};
 }
}
