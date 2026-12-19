# Original pool referrals • verification candidate

**Inactive.** This patch prepares a private service, buyer adapter and isolated tests. It changes no public page, payment route or production schema. The checkout test runner recognizes the commit subject “Verify original NFTree pool referrals without activation” only on the NFTree.net production builder. Only the temporary test copy gets a synthetic start checkpoint and the pool tables. No deployment or funds are authorized by this document.

## Evidence

The NFTree.net sales feed reported four pools with 3,561 total originals at 25 SUI. Purchase Da64RXmgZQDzdUqyi7PD2nJhKTeB3KgHJj9VxZn8q8y4 at Sui checkpoint 327974422 delivered original #1213 from pool 1 and created a 25 SUI coin at the Tree Fund address. The event alone omits the pool and referrer. The reader checks actual transaction bytes, call arguments, original delivery, pool mutation and coin ownership. This historical receipt is a read-only example and cannot earn a new commission.

Staged modules ran in memory on NFTree.net with the workspace browser certificate exception. A single provider supplied the historical read. The 36 receipt and distribution checks and eight buyer checks used simulated failures, wallet responses and payouts. No actual distribution, signing or independent-provider agreement was tested. PostgreSQL and end-to-end service checks are still pending.

## Proposed disbursement

Each eligible sale keeps its specific 25 SUI coin untouched until settlement. Only the Tree Fund wallet 0x956624f2fbbdf16bb5e334b550efd975ff7677e34bbd4e18cb6f485756af6c08 can authorize that spend. Verify control separately. Use address balance for gas and a fresh bounded expiration. Never substitute other wallet funds if the coin was moved. Keep 1.25 SUI in that coin. Pay 20 SUI to Tree Treasury, 1 SUI to the verified referrer and 1.375 SUI per developer. Without referral each developer receives 1.875 SUI. No additional buyer charge. A treasury transfer does not prove a buyback or charitable donation.

The service requires a signed pre-purchase review and rechecks immutable root and linked wallet enrollment. It holds unresolved temporary terms, changed bindings, self-referral, ambiguous or late sales and divergent evidence. Only verified payout evidence may insert a commission. The immutable sale coin reference prevents a second proposal from spending the same original version. An uncertain settlement must be looked up by its original digest before retry.

## Remaining launch gates

1. Run the isolated NFTree.net database checks with a separately approved build. Validate service access controls, independent archived providers, full payout ownership proofs and treasury gas. Resolve legacy temporary terms without silently turning a referred buyer into a direct sale.
2. Obtain approval for delayed settlement. The existing contract transfers all proceeds to Tree Fund. Automatic calculation still needs treasury approval to release funds. If immediate payment is mandatory, do not activate this route.
3. Wire authenticated private review endpoints, buyer disclosure and referral confirmation into the homepage mint button. Require the wallet's exact reviewed bytes, an explicit purchase confirmation and durable digest recovery. Never expose buyer binding lookups publicly or fall back silently to legacy purchase. Keep historic partner claims independent.
4. Add checkpoint monitoring with a reviewed launch boundary, automatic exception capture for unrecognized direct purchases, a pending admin queue and payout history. Separate provider identities must be pinned by the operator. Require fresh coin and payout simulation checks and authenticated treasury approval. Do not treat proposed or unsigned amounts as earnings.
5. Rehearse all paths on NFTree.net before separately authorizing production schema changes and activation. Retain the original collection, four existing pools, current receipt history and all other applications.
