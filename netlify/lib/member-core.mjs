import {isAddress} from '../../public/collector-protocol.js';

export function memberMessage({owner,nickname,avatar,revision,issuedAt,action}) {
  if(!isAddress(owner)||!Number.isSafeInteger(revision)||revision<0||!Number.isSafeInteger(issuedAt)) throw Error('Invalid profile request.');
  if(!['publish','leave'].includes(action))throw Error('Unknown action.');
  if(action==='publish'){
    if(typeof nickname!=='string'||!/^[A-Za-z0-9][A-Za-z0-9 _-]{0,22}[A-Za-z0-9]$/.test(nickname)
       || /admin|moderator|official|support|verified|staff/i.test(nickname.replace(/[^a-z]/gi,'')))throw Error('Choose a 2–24 character player name without staff titles or special symbols.');
    if(avatar!==''&&!isAddress(avatar))throw Error('Select an owned NFTree.');
  }else if(nickname!==''||avatar!==''||revision===0)throw Error('Invalid removal request.');
  const purpose=action==='publish'?'Publish my wallet, display name and selected artwork in the public TREE directory, gallery and arcade.':'Remove my public TREE membership and display name.';
  return ['TREE Community | tree-token.xyz',purpose,'No transaction or transfer is authorized.',JSON.stringify({owner,nickname,avatar,revision,issuedAt,action})].join('\n');
}

export async function saveMember(body,{verify,art,save,now=Date.now()}) {
  let message;
  try{message=memberMessage(body)}catch(error){return [400,{error:error.message}]}
  const {owner,signature,avatar,issuedAt,revision,nickname,action}=body;
  if(Math.abs(now-issuedAt)>300000 || typeof signature!=='string'||signature.length>16384 ||
     !await verify(new TextEncoder().encode(message),signature,owner))return [403,{error:'Signature invalid or expired. Check your wallet and try again.'}];
  if(avatar && !(await art(owner)).some(item=>item.id===avatar))return [409,{error:'NFTree ownership could not be confirmed. Reload your artwork.'}];
  const row=await save(owner,action==='leave'?null:nickname,avatar,revision);
  return row?[200,row]:[409,{error:'Profile changed or name taken. Refresh and try another name.'}];
}
