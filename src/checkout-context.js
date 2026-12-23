// Read-only adapter shared by the two prospective checkout paths.
// Read again after each async step. The service still determines eligibility.
export function checkoutContext(panel,buyer,network,source){
 if(!['official','original-pool'].includes(source)||network!=='sui:mainnet')
   throw Error('Unsupported checkout');
 const invite=panel.checkoutInvite(buyer);
 const shopping=panel.shopping;
 return Object.freeze({buyer,network,source,shopping,revision:shopping,invite});
}
