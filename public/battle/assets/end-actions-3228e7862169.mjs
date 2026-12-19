// Terminal actions share one wallet request per battle. Only reads are retried.
const busy = new Set();
const suffix = new Map([['legacy',''],['bot-v2','_ranked_bot_v2'],['pvp-v2','_pvp_v2'],['pvp-v3','_pvp_v3']]);
const actions = new Map([['forfeit','surrender'],['timeout','claim_timeout_win'],['admin','admin_force_close']]);
const pause = ms => new Promise(resolve => setTimeout(resolve,ms));
const same = (a,b) => a?.battleId === b.battleId && a.battleVersion === b.battleVersion &&
  a.player1 === b.player1 && a.player2 === b.player2;
const unknown = digest => Error('Result unconfirmed. Check wallet history and refresh the battle before trying again.' +
  (digest ? ' Transaction '+digest : ''));
async function bounded(read,ms) {
  let timer;
  try {
    return await Promise.race([read(),new Promise(resolve=>{timer=setTimeout(resolve,ms)})]);
  } catch { return undefined; }
  finally { clearTimeout(timer); }
}

export async function endBattle(kind,winner,ctx) {
  const {battle,account,wallet,config,Transaction,read,receipt,epoch,submit,current,apply,wait=pause}=ctx;
  const id=battle?.battleId, user=account?.address?.toLowerCase();
  if (!id || !user || !wallet || !current()) throw Error('Reconnect your battle wallet.');
  if (!actions.has(kind) || !suffix.has(battle.battleVersion)) throw Error('Unsupported battle. Refresh the page.');
  if (busy.has(id)) throw Error('Another match action is awaiting confirmation.');
  busy.add(id);
  try {
    const live=await bounded(()=>read(id),9000);
    if (!same(live,battle) || !current()) throw Error('Could not verify this match. Refresh before trying again.');
    if (live.finished || live.winner) throw Error('This battle has ended. Refresh to see the result.');
    const bot=live.battleVersion==='bot-v2';
    const players=[live.player1,live.player2], seat=players.indexOf(user);
    if (kind!=='admin' && (seat<0 || (bot && seat!==0))) throw Error('Select the wallet playing this match.');
    if (winner && (kind!=='admin' || bot || !players.includes(winner)))
      throw Error('This match cannot be closed with that winner.');
    if (kind==='timeout') {
      if (!bot && live.turn===seat) throw Error('It is your turn. No opponent timeout can be claimed.');
      const start=await bounded(epoch,7000);
      const delay=bot || live.isBotBattle ? 600000 : 86400000;
      if (!Number.isFinite(start) || !(live.lastMoveMs>0)) throw Error('Unable to verify the Sui timeout. Refresh and try again.');
      if (start < live.lastMoveMs+delay) throw Error('Sui has not reached this timeout. Eligibility uses the start of the current Sui epoch.');
    }
    if (!current()) throw Error('Battle or wallet changed. Refresh before trying again.');
    const tx=new Transaction();
    const args=[tx.object(id)];
    if (kind==='admin') args.push(tx.object(config.CONFIG_ID));
    if (winner) args.push(tx.pure.address(winner));
    const method=actions.get(kind)+suffix.get(live.battleVersion)+(winner?'_with_winner':'');
    tx.moveCall({target:config.PACKAGE_ID+'::'+config.MODULE+'::'+method,arguments:args});
    tx.setSender(account.address);
    // Let the wallet build and execute, exactly as for a card move.
    let result;
    try {
      result=await submit(wallet,{account,chain:config.CHAIN,transaction:{
        toJSON:async()=>tx.toJSON({supportedIntents:ctx.intents})
      }});
    } catch (err) {
      if (err?.code===4001 || /user (rejected|cancelled|canceled|declined)/i.test(err?.message||''))
        throw Error('Wallet request cancelled.');
      throw unknown();
    }
    const digest=result?.digest;
    if (typeof digest!=='string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(digest)) throw unknown();
    const expected=kind==='forfeit'?players[1-seat]:kind==='timeout'?user:winner??null;
    let success=false;
    for (const delay of [0,900,2200,4000]) {
      if (delay) await wait(delay);
      if (!success) {
        const proof=await bounded(()=>receipt(digest),4000);
        if (proof?.digest!==digest) continue;
        const status=proof.effects?.status?.toLowerCase();
        if (status==='failure' || status==='failed') throw Error('Sui rejected the transaction. Review it in your wallet. '+digest);
        if (status!=='success') continue;
        success=true;
      }
      const final=await bounded(()=>read(id),4500);
      if (!same(final,live) || final.lastTransactionDigest!==digest || !final.finished || final.winner!==expected) continue;
      if (!current()) throw Error('Match ended. Refresh to view the result for the original account.');
      try { await apply(final,digest); }
      catch { throw Error('Match ended on Sui. Refresh to see the result.'); }
      return;
    }
    throw unknown(digest);
  } finally { busy.delete(id); }
}
