// Match exact origin-qualified datatypes, including reference mutability.
// The unpublished module address has already been normalized by layout().
export function verifyIsolation(before,after,routes){
 const require=(ok,message)=>{if(!ok)throw Error(message)};
 const key=mod=>Object.keys(before).find(k=>k.endsWith('::'+mod));
 const battle=key('battle'),queue=key('matchmaking'),config=key('config');
 const additions=new Map([
  [battle,['ArenaPvp','ArenaBot','ArenaPvpUpdate','ArenaBotUpdate','ArenaBotMoveResolved']],
  [queue,['ArenaQueue','ArenaPending']],[config,['ArenaQueueKey','ArenaAdmissionKey','ArenaAdmissionsChanged']]
 ]);
 const remap=new Map([
  [queue+'::MatchmakingQueueV3',queue+'::ArenaQueue'],
  [battle+'::PvpBattleV3',battle+'::ArenaPvp'],
  [battle+'::RankedBotBattleV2',battle+'::ArenaBot']
 ]);
 const mapType=x=>Array.isArray(x)?x.map(mapType):remap.get(x)??x;
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const expected=new Map(Object.keys(before).map(k=>[k,{}]));
 const disabled=new Set(['join_queue','join_queue_v2','join_queue_from_kiosk','join_queue_v2_from_kiosk']);
 const clock=['Reference','2'.padStart(64,'0')+'::clock::Clock'];
 let guarded=0;
 for(const [name,mod] of routes){
  if(disabled.has(name))continue;
  const owner=key(mod),old=before[owner].calls[name];
  const sig=['Private',true,...mapType(old.slice(2))];
  // Proof-based joins already take a Clock. Standard joins and every
  // arena move take it immediately before Random.
  if(/^(join_queue_v3|create_ranked_bot_battle_v2_standard|use_ability_id_(pvp_v3|ranked_bot_v2))/.test(name)
     && !sig[3].some(t=>equal(t,clock)))sig[3].splice(-2,0,clock);
  expected.get(owner)['safe_'+name]=sig;
  guarded++;
 }
 require(guarded===19,'Wrong guarded entry count');
 for(const name of ['surrender_pvp_v3','claim_timeout_win_pvp_v3','admin_force_close_pvp_v3',
    'admin_force_close_pvp_v3_with_winner','surrender_ranked_bot_v2','claim_timeout_win_ranked_bot_v2',
    'admin_force_close_ranked_bot_v2']){
  const sig=mapType(before[battle].calls[name]);
  if(name.startsWith('claim_timeout_win_'))sig[3].splice(-1,0,clock);
  expected.get(battle)['arena_'+name]=sig;
 }
 expected.get(queue).cancel_arena_queue=mapType(before[queue].calls.cancel_queue_v3);
 const toggle=structuredClone(before[config].calls.set_paused);
 toggle[0]='Private';
 toggle[1]=true;
 toggle[3][2][0]='Reference';
 expected.get(config).set_arena_admissions=toggle;
 const create=structuredClone(before[queue].calls.create_queue_v3);
 create[0]='Private';
 create[3][0]=['MutableReference',config+'::Config'];
 expected.get(queue).create_arena_queue=create;
 for(const [mod,old] of Object.entries(before)){
  const next=after[mod],names=expected.get(mod);
  for(const kind of ['calls','structs']){
   const fresh=Object.keys(next[kind]).filter(n=>!Object.hasOwn(old[kind],n)).sort();
   const wanted=kind==='calls'?Object.keys(names):additions.get(mod)??[];
   require(equal(fresh,wanted.sort()),'Unexpected '+kind+' in '+mod);
  }
  for(const [name,sig] of Object.entries(names)){
   require(equal(next.calls[name],sig),'Invalid generation or signature for '+name);
  }
 }
 for(const [legacy,isolated] of remap){
  const mod=isolated.slice(0,isolated.lastIndexOf('::'));
  const shape=(x,id)=>x[mod].structs[id.split('::').pop()];
  const prev=shape(before,legacy),next=shape(after,isolated);
  require(equal(prev[0],next[0]),'Changed object abilities '+isolated);
  const fields=JSON.stringify(prev[2]).replaceAll(queue+'::PendingV3',queue+'::ArenaPending');
  require(JSON.stringify(next[2])===fields,'Changed object fields '+isolated);
 }
 return guarded;
}
