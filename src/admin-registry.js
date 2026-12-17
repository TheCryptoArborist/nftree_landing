// Per-document discovery only. No minting, transaction or site disconnect interface.
import { getWallets } from '@mysten/wallet-standard';
window.NFTreeAdminRegistry = getWallets();
