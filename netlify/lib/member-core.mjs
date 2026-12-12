import {isAddress} from '../../public/collector-protocol.js';

export function memberMessage({owner,nickname,avatar,revision,issuedAt,action,arcade,player,standings,activity,showcaseMonth}) {
  if(!isAddress(owner)||!Number.isSafeInteger(revision)||revision<0||!Number.isSafeInteger(issuedAt)) throw Error('Invalid profile request.');
  if(!['publish','leave'].includes(action))throw Error('Unknown action.');
  if(action==='publish'){
    if(typeof nickname!=='string'||!/^[A-Za-z0-9][A-Za-z0-9 _-]{0,22}[A-Za-z0-9]$/.test(nickname)
       || /admin|moderator|official|support|verified|staff/i.test(nickname.replace(/[^a-z]/gi,'')))throw Error('Choose a 2–24 character player name without staff titles or special symbols.');
    if(avatar!==''&&!isAddress(avatar))throw Error('Select an owned NFTree.');
  }else if(nickname!==''||avatar!==''||revision===0)throw Error('Invalid removal request.');
  const purpose=action==='publish'?'Publish my wallet, display name and selected artwork in the public TREE directory, gallery and arcade.':'Remove my public TREE membership and display name.';
  const fields={owner,nickname,avatar,revision,issuedAt,action};
  if(arcade!==undefined){
    if(action!=='publish'||!Array.isArray(arcade)||arcade.length>5||new Set(arcade).size!==arcade.length||
      arcade.some(id=>typeof id!=='string'||!/^(seedling|sapling|deep-roots|full-canopy|arcade-passport)$/.test(id)))throw Error('Invalid Arcade selection.');
    fields.arcade=arcade;
  }
  if(player!==undefined){
    if(action!=='publish'||typeof player!=='boolean')throw Error('Invalid player identity choice.');
    fields.player=player;
  }
  if(standings!==undefined){
    if(action!=='publish'||typeof standings!=='boolean')throw Error('Invalid public leaderboard choice.');
    fields.standings=standings;
  }
  if(activity!==undefined){
    if(action!=='publish'||typeof activity!=='boolean')throw Error('Invalid activity preference.');
    fields.activity=activity;
  }
  if(showcaseMonth!==undefined){
    if(action!=='publish'||typeof showcaseMonth!=='string'||(showcaseMonth&&(!avatar||!/^\d{4}-(0[1-9]|1[0-2])$/.test(showcaseMonth))))throw Error('Choose an NFTree for this month.');
    fields.showcaseMonth=showcaseMonth;
  }
  return ['TREE Community | tree-token.xyz',purpose,...(arcade!==undefined?['Public Arcade badges: '+(arcade.join(', ')||'none')]:[]),...(player!==undefined?['Show TREE player identity in Garden Battles and Grove Chess: '+(player?'yes':'no')]:[]),...(standings!==undefined?['Link my public Garden Bot, PvP and Overall standings to my TREE profile: '+(standings?'yes':'no')]:[]),...(activity!==undefined?['Share my Garden Battles wins and badges in the public TREE Community feed: '+(activity?'yes':'no')]:[]),...(showcaseMonth!==undefined?['Feature my selected NFTree in the public TREE monthly showcase (UTC): '+(showcaseMonth||'off')]:[]),'No transaction or transfer is authorized.',JSON.stringify(fields)].join('\n');
}

export async function saveMember(body,{verify,art,save,now=Date.now()}) {
  let message;
  try{message=memberMessage(body)}catch(error){return [400,{error:error.message}]}
  const {owner,signature,avatar,issuedAt,revision,nickname,action}=body;
  if(Math.abs(now-issuedAt)>300000 || typeof signature!=='string'||signature.length>16384 ||
     !await verify(new TextEncoder().encode(message),signature,owner))return [403,{error:'Signature invalid or expired. Check your wallet and try again.'}];
  if(body.showcaseMonth&&body.showcaseMonth!==new Date(now).toISOString().slice(0,7))return [409,{error:'The challenge month changed. Refresh and try again.'}];
  if(avatar && !(await art(owner)).some(item=>item.id===avatar))return [409,{error:'NFTree ownership could not be confirmed. Reload your artwork.'}];
  const row=await save(owner,action==='leave'?null:nickname,avatar,revision,action==='leave'?[]:body.arcade,action==='leave'?false:body.player,action==='leave'?false:body.standings,action==='leave'?false:body.activity,action==='leave'?'':body.showcaseMonth);
  return row?[200,row]:[409,{error:'Profile changed or name taken. Refresh and try another name.'}];
}

// No game history, balance, profile bio or personal badge choices in this projection.
export function playerIdentity(member,publicBoard=false){
 if((publicBoard?member?.standings:member?.player)!==true)return null;
 const {owner,nickname,avatar,founding}=member;
 return {owner,nickname,avatar:avatar||member.highlight?.id||member.featured?.[0]?.id||'',founding,suinsName:member.nameStatus==='verified'?member.suinsName:null,rarity:member.highlight?.rarity||null};
}
