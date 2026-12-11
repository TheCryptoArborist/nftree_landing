# NFTree gallery direction

The owner's stated purpose (December 11, 2026): showcase the artwork side of NFTs in the TREE ecosystem. These pages focus on NFT ownership, collecting, and viewing artwork. Games, rewards, and other utility should not dominate the gallery experience.

Shared galleries are read-only NFTree collections, without wallet connection requirements, owner-edit controls, or game/reward prompts. The public address is the gallery identity; never infer a real person's name. Only NFTrees appear in shared galleries. Personal browser preferences and other collections remain in the connected-wallet gallery.

The Top 10 page uses artwork previews to invite collection exploration. Counts are checkpoint snapshots, not valuations or proof of personal identity. Known project inventory is excluded using the same project address as the TREE rewards configuration. Unknown custody is reported, never silently assigned. The hourly GitHub workflow only updates the data snapshot; failed scans preserve the last verified snapshot and the UI warns after three hours.

Ownership scanner: adapted from tree-token.xyz/rewards-app/src/snapshotClient.ts (checkpoint pagination and kiosk capability verification). No signing, wallet secrets, transactions or payout functionality is used.

Show holders’ default SuiNS names for recognition when reverse and forward lookup agree; keep the shortened wallet visible underneath. Never substitute an unverified custom name.

Collector profiles persist in Netlify Database. Public edits require a wallet personal-message signature binding owner, content, revision and a five-minute expiry. Chosen avatar/showcase IDs must be NFTrees currently owned by that wallet. Profile rendering also filters transferred NFTs out of the current collection. SuiNS names remain verified, never user-entered aliases.

Share cards are 1200×1200 PNGs drawn from original NFTree image files (or an explicitly labeled still from original animated media), contained in frames without cropping. Cards never replace unavailable artwork with generated illustrations. Image downloads are limited to metadata of the exact NFTree type and fixed HTTPS IPFS gateways.

SuiNS search accepts dot names and member@community notation. Readable gallery links resolve current mainnet destinations on load/refresh; permanent wallet links remain available. Missing names never fall back to the connected wallet. SuiNS avatar publishing is a separate wallet-approved transaction, restricted to a directly owned active name and a currently owned NFTree, including kiosk holdings. The transaction changes only avatar metadata; it never transfers the NFT or changes the name target.
