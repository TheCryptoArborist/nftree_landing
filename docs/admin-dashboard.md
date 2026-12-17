# NFTree inventory workspace

Open https://nftree.net/marketplace/admin/ directly. Choose the wallet app,
press Connect wallet and choose the Sui address marked Project admin.
If Slush already shares the project address, select Verify admin directly.
If only the personal account appears, allow the project account alongside
it in Slush and choose Request access. The admin page cannot change Slush
permissions. If the wallet limits sharing to a single address per site,
use a second wallet app or separate browser profile. Browser drafts remain
in the original profile. Do not clear site storage.
The admin page never reads or updates the homepage wallet selection.
Clearing the admin selection affects only this tab.
Switch wallet locks the workspace and returns to this selector.
Choose a tab before verification to open that view after signing in. The workspace stays empty and editing is disabled until verification. Wallet help contains the required address, rescan and clear-selection controls.
The first navigation row links to the NFTree site. Use the
second row for Inventory, TradePort listings, Unpriced, Drafts, For review
and Locked. These views reset filters and selection. Save edits first.
Verify the project wallet with a read-only personal message. The page never
asks for a seed phrase, coin payment or transaction approval.

1. Search by serial, object ID or rarity. Filter wallet, kiosk or TradePort.
   Selecting a page affects only its unlocked rows. Changing pages or filters
   clears the selection. Save changes first.
2. Select one NFTree for an individual SUI price. Selecting multiple applies
   the same proposed price to each after confirmation. Use increments of
   0.0000002 SUI. The referral checkbox changes the payout preview only.
3. Save the draft, then select it again to mark it for review. A price change
   resets review status. Discard removes only a local proposal. No action
   lists, delists, transfers, changes a pool or modifies an existing price.
4. Refresh before exporting. Export produces unsigned JSON with approval
   always false. Missing or locked objects are withheld. Recheck external
   prices and custody independently before any future listing.

Drafts persist in this browser's site storage. They are unencrypted and
available to anyone with access to the browser profile. Use a trusted device.
Clearing site data deletes drafts. Export is a review copy, with no import or
cloud sync. The automatic 30-minute lock hides the view. It does not revoke
the wallet connection or erase drafts.

The read endpoint accepts a time-bound admin proof for historical review
data only. The proof can be replayed within its short window and grants no
write permissions. No signing credentials are stored. A current public
wallet or TradePort match alone cannot establish unsold status.
The historical list contains non-pool IDs from the prior inventory audit.
Previously sold #221, unknown IDs, mismatches and unresolved review rows stay
locked. New project inventory needs a reviewed update to the historical
list. No changes to the original NFTree contract are needed.

## Verification

The commit-specific NFTree.net production build runs 59 checks covering inventory, sign-in and layout.
They do not validate a real admin signature or the visual workflow.
After publishing, verify the page and locked state on NFTree.net. The owner
can exercise wallet verification, single and bulk edits, refresh, export,
discard and account switching without a transaction.

## TradePort price preparation

On the TradePort listings tab, select individual rows or use Copy all matching
to include all filtered pages. The confirmation shows the count and the sum
of proposed asking prices. No money moves. The admin dashboard reads both
NFTree.net feeds again and checks original ID, serial, listing UUID, listing
time, admin address, kiosk, restricted status and exact SUI ask against the
reviewed snapshot. Cached prices can lag. This is a planning check only.
Any mismatch in the selected batch stops the copy. Refresh and review holds
before trying again. Existing drafts are skipped, including customized prices.
Older TradePort drafts without listing details need to be saved again to
bind them to the reviewed listing before being marked for review.

Open Drafts to adjust prices. Export only creates an unsigned review file.
No TradePort cancellation, new listing, transfer or on-chain approval occurs.
For the 30 direct listings, the admin scan reads the original NFT, its
dynamic field and TradePort listing object. Missing or inconsistent records
stay locked. A new batch rechecks the entire custody path before saving. Check the
replacement history of #1002 separately. Never include prior sale #221.
Independent unsold provenance and custody checks are still required for
every draft before any separately authorized on-chain step.

## Pilot review

Start with one to three saved TradePort drafts. Select the rows, choose
Mark for review, then Check pilot batch. The count includes all marked
TradePort drafts across filters and pages. Save price edits first.
The check re-reads the site feeds. A missing or changed record stops the
report. Refresh inventory and check the For review tab. Clear pilot marks
returns all marked TradePort proposals to draft status without changing
prices, even when a marked original is unavailable.

Compare both referral scenarios and the two asking price columns. Download
review JSON to keep a dated copy in MIST. The combined project fee already
includes both developer payments. The report is unsigned, may become stale
and cannot authorize a sale. Leave TradePort listings active until the
marketplace checkout is approved and a separate migration is authorized.
