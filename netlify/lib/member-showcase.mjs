import {rarityStyle} from '../../public/card-design.js';
const levels=['Common','Rare','Epic','Legendary','Mythic','One of One'];
// Only select from the most recent mainnet scan, even for saved favorites.
export function showcase(scan,collector,avatar){
 const trees=scan?.items.filter(x=>x.nftree)??[];
 const byId=new Map(trees.map(x=>[x.id,x]));
 const picks=new Set([...(collector?.showcase||[]),avatar,collector?.avatar,...byId.keys()]);
 const featured=[...picks].filter(id=>byId.has(id)).slice(0,3).map(id=>{
  const {name,rarity}=byId.get(id);
  return {id,name,rarity};
 });
 let highlight=null,rank=-1;
 const tiers=new Map();
 for(const tree of trees){
  const label=rarityStyle(tree.rarity)?.label||'Unranked';
  const level=levels.indexOf(label);
  if(level>rank || (level===rank && tree.id===avatar)){
   rank=level;highlight={id:tree.id,name:tree.name,rarity:label};
  }
  tiers.set(label,(tiers.get(label)||0)+1);
 }
 return {highlight:rank>=0?highlight:null,bio:collector?.bio||'',featured,tiers:[...tiers],count:scan?trees.length:null,partial:!!scan?.warnings.length};
}
