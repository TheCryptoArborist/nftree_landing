import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL(".", import.meta.url));

export default ({mode}) => ({
  root: rootDir,
  publicDir: false,
  build: {
    emptyOutDir: false,
    lib: {
      entry: path.resolve(rootDir, mode === "admin" ? "src/admin-registry.js" : "src/wallet-mint.js"),
      formats: ["iife"],
      name: "NFTreeWalletMintBundle",
      fileName: () => mode === "admin" ? "nftree-admin-registry.js" : "nftree-wallet-mint.js",
    },
    outDir: path.resolve(rootDir, "public/assets"),
    rollupOptions: {
      output: {
        extend: true,
      },
    },
  },
});
