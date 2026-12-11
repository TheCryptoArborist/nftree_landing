# NFTree Landing

Clean NFTree-only landing and storefront for `nftree.net`.

- Root page: NFTree collection landing, live shop, and game links.
- `/mint`: redirects to the NFTree shop section on the root page.
- `/api/nftree-listings`: reads active NFTree listings from TradePort.

This project is intentionally NFTree-only.

## My Grove

- `/grove`: read-only wallet gallery; NFTrees receive large frames, other NFT art smaller cards.
- Uses the shared wallet connection. No signatures or transactions are requested by the gallery.
- `/api/nftree-grove?owner=0x…`: Sui gRPC ownership, display metadata, standard and personal kiosk inventories, and kiosk listing labels. It does not depend on Tradeport availability.
- Search, rarity/collection filters, full artwork dialog, and per-wallet browser-local featured/hidden collection preferences.
- Other applications' custody schemes and objects without supported image metadata are not included. Bounded scans and upstream failures surface partial-results warnings.
- Validation: `npm run lint`, `npm test`, `npm run build`.
