// Inspect the compiled calls. Both wallet and kiosk variants, standard and
// proof-backed, must reach the check. Exits must remain independent of it.
export function verifyAdmissions(modules){
 const calls=new Map();
 for(const m of modules){
  function ref(i){
   const h=m.function_handles[i];
   return m.identifiers[m.module_handles[h.module].name]+'::'+m.identifiers[h.name];
  }
  for(const f of m.function_defs){
   const links=new Set();
   for(const op of f.code?.code??[]){
    if(op.Call!==undefined)links.add(ref(op.Call));
    if(op.CallGeneric!==undefined)links.add(ref(m.function_instantiations[op.CallGeneric].handle));
   }
   calls.set(ref(f.function),links);
  }
 }
 function requirePath(from,to,want=true){
  const seen=new Set();
  function walk(name){
   if(name===to)return true;
   if(seen.has(name))return false;
   seen.add(name);
   return [...(calls.get(name)??[])].some(walk);
  }
  if(!calls.has(from)||!calls.has(to)||walk(from)!==want)throw Error('Admission path mismatch '+from+' -> '+to);
 }
 const gate='config::assert_admissions';
 requirePath('config::set_arena_admissions','config::update_admissions');
 for(const suffix of ['','_from_kiosk']){
  for(const name of ['matchmaking::safe_join_queue_v3','matchmaking::safe_join_queue_v3_with_fifth_move',
      'battle::safe_create_ranked_bot_battle_v2_standard','battle::safe_create_ranked_bot_battle_v2_with_fifth_move'])
   requirePath(name+suffix,gate);
 }
 for(const name of ['matchmaking::cancel_arena_queue','matchmaking::create_arena_queue','tree_lock::unlock',
   'battle::arena_claim_timeout_win_pvp_v3','battle::arena_claim_timeout_win_ranked_bot_v2',
   'battle::arena_surrender_pvp_v3','battle::arena_surrender_ranked_bot_v2',
   'battle::arena_admin_force_close_pvp_v3','battle::arena_admin_force_close_pvp_v3_with_winner',
   'battle::arena_admin_force_close_ranked_bot_v2',
   'battle::safe_use_ability_id_pvp_v3','battle::safe_use_ability_id_pvp_v3_with_fifth_move',
   'battle::safe_use_ability_id_ranked_bot_v2','battle::safe_use_ability_id_ranked_bot_v2_with_fifth_move',
   'battle::safe_reroll_pvp_v3_moves','battle::safe_reroll_ranked_bot_v2_moves_free'])
   requirePath(name,gate,false);
}
