export default {
  publicDir:false,
  build:{
    target:'es2022',
    emptyOutDir:false,
    outDir:'public/battle/assets',
    lib:{entry:'src/garden-reroll.js',formats:['es'],fileName:()=> 'tree-reroll-v3.js'},
    rollupOptions:{output:{inlineDynamicImports:true}}
  }
};
