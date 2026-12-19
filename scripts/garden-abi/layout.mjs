// Compare the published binary interface and storage layout, independent of
// compiler table ordering. Treat the unpublished root as the original game ID.
const origin='656ac984c39b952b40ccaaad4c26a3e074c4c99f56e2bac0862b811557de448b';
function requireValue(ok,msg){if(!ok)throw Error(msg)}
export function layout(modules){
 const out={};
 for(const m of modules){
  const id=i=>m.identifiers[i];
  function moduleName(i){
   const h=m.module_handles[i],addr=m.address_identifiers[h.address];
   requireValue([origin,'0'.repeat(64),'1'.padStart(64,'0'),'2'.padStart(64,'0')].includes(addr),'Unexpected dependency');
   return (addr==='0'.repeat(64)?origin:addr)+'::'+id(h.name);
  }
  const root=moduleName(m.self_module_handle_idx);
  requireValue(root.startsWith(origin+'::')&&!out[root]&&!m.enum_defs.length,'Unexpected module or enum');
  function dt(i){const d=m.datatype_handles[i];return moduleName(d.module)+'::'+id(d.name)}
  function type(t){
   if(typeof t==='string')return t;
   if(t.Datatype!==undefined)return dt(t.Datatype);
   if(t.DatatypeInstantiation){const [i,args]=t.DatatypeInstantiation;return [dt(i),args.map(type)]}
   if(t.TypeParameter!==undefined)return 'T'+t.TypeParameter;
   for(const k of ['Vector','Reference','MutableReference'])if(t[k])return [k,type(t[k])];
   throw Error('Unknown signature token');
  }
  const structs={},calls={};
  for(const d of m.struct_defs){
   const h=m.datatype_handles[d.struct_handle];
   structs[id(h.name)]=[h.abilities,h.type_parameters,d.field_information.Declared.map(f=>[id(f.name),type(f.signature)])];
  }
  for(const f of m.function_defs){
   const h=m.function_handles[f.function],name=id(h.name);
   if(f.visibility==='Public'||f.is_entry)calls[name]=[f.visibility,f.is_entry,h.type_parameters,
     m.signatures[h.parameters].map(type),m.signatures[h.return_].map(type)];
  }
  out[root]={structs,calls};
 }
 return out;
}
export function check(previous,current){
 let structs=0,calls=0;
 requireValue(Object.keys(previous).length===8&&Object.keys(current).length===8,'Module count');
 for(const [mod,old] of Object.entries(previous)){
  for(const kind of ['structs','calls']){
   for(const [name,expected] of Object.entries(old[kind])){
    requireValue(JSON.stringify(current[mod]?.[kind]?.[name])===JSON.stringify(expected),'Incompatible '+mod+'::'+name);
    kind==='structs'?structs++:calls++;
   }
  }
 }
 requireValue(structs===40&&calls===175,'Incomplete baseline');
 return {modules:8,structs,calls};
}
