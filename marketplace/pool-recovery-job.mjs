// Intentionally unreachable from HTTP. Wire to a private schedule only after
// capacity review, isolated rehearsal and separate launch approval.
import {poolReaders} from './pool-capture.mjs';
import {recordPoolSale} from './pool-service.mjs';
import {recoverBatch} from './pool-recovery.mjs';

export async function recoverSignedPurchases({db,client}){
 const readers=poolReaders();
 if(!readers)return {disabled:true};
 return recoverBatch({db,client,...readers},recordPoolSale);
}
