/** Reproducible UI-only adaptation of the current shipped PvP bundle. */
export function buildPvpPreview(original, garden) {
  let result = original;
  function replaceOnce(before, after) {
    if (result.split(before).length !== 2) throw new Error("PvP patch no longer matches: " + before.slice(0, 80));
    result = result.replace(before, () => after);
  }
  function section(source, start, end) {
    const a = source.indexOf(start), b = source.indexOf(end, a);
    if (a < 0 || b < 0) throw new Error("Missing approved UI section: " + start);
    return source.slice(a, b);
  }
  // The live leaderboard has a standings widget that the isolated preview omits.
  const standing = `
function TreeStanding({address}){
 const host=p.useRef(null);
 p.useEffect(()=>{
  let active=true,stop;
  import("./tree-standings.js").then(({register})=>{
   if(active&&host.current)stop=register(host.current,address);
  }).catch(()=>{});
  return ()=>{active=false;stop?.()};
 },[address]);
 return a.jsx("span",{ref:host,className:"tree-standing",style:{display:"contents"}});
}
`;
  replaceOnce(standing, "");
  replaceOnce(",a.jsx(TreeStanding,{address:e},e)", "");
  const handoff = 'import{EndSharePrompt as ArcadeEndSharePrompt}from"./arcade-end-share-prompt.js";\n';
  replaceOnce(handoff, handoff + 'import {socialCardComponent} from "./garden-bot-social-card.js";\nimport {TREE_RANK_SOURCES as rankSourceDefinitions,formatTreeRankSource as formatRankSource} from "./garden-bot-tree-rank-sources.js";\n');
  const modal = section(garden, "const PreviewSocialCard=", "const CY=")
    .replace('open:e,nftIdentity,identityStatus,onShareReady:receiveShare}', 'open:e,nftIdentity,identityStatus,onShareReady:receiveShare,mode:"PvP Battle"}');
  replaceOnce(section(original, "function TY(", "const CY="), modal);
  replaceOnce(section(original, "function $A(", "function SY("), section(garden, "function $A(", "function SY("));
  // Both bundles already use TREE Lock. Refuse a different source list.
  const sources = 'function R2(e){return e==="suidex-v2"||e==="suidex-v3"||e==="tree-lock"}';
  for (const bundle of [original, garden]) {
    if (bundle.split(sources).length !== 2) throw Error("Unexpected proof source list");
  }
  replaceOnce('[lr,_l]=p.useState(null),', '[lr,_l]=p.useState(null),[previewBonusDetails,setPreviewBonusDetails]=p.useState(null),[forfeitConfirm,setForfeitConfirm]=p.useState(!1),');
  const escape = section(garden, 'p.useEffect(()=>{if(previewBonusDetails===null', 'const previewBattleNft=');
  replaceOnce('const sP=async(gardenReview)=>', escape + 'const sP=async(gardenReview)=>');
  replaceOnce('onClick:()=>_l(I),disabled:St||th,', 'onClick:()=>setPreviewBonusDetails(I),disabled:St||th,');
  const oldForfeit = section(original, 'a.jsx("button",{className:"gb-battle-forfeit-button"', ',(eh||R?.battleVersion==="bot-v2"');
  const newForfeit = section(garden, 'a.jsxs("details",{className:"gb-match-options-disclosure"', ',(eh||R?.battleVersion==="bot-v2"');
  replaceOnce(oldForfeit, newForfeit);
  const dialogs = section(garden, 'previewBonusDetails!==null&&a.jsx', 'a.jsx(sY,{isOpen:U');
  replaceOnce('a.jsx(sY,{isOpen:U', dialogs + 'a.jsx(sY,{isOpen:U');
  replaceOnce('a.jsx(Bs,{path:"/battle/pvp",children:', 'a.jsx(Bs,{path:"/battle/pvp-preview",children:a.jsx(B2,{pageMode:"pvp"})}),a.jsx(Bs,{path:"/battle/pvp",children:');
  return result;
}
