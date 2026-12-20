import {getStore} from '@netlify/blobs';
import {getDatabase} from '@netlify/database';
import {isValidPersonalMessageSignature} from '@mysten/sui/verify';
import {handleReport} from '../../marketplace/admin-reports.mjs';

export default function handler(request){
 return handleReport(request,{getDatabase,getStore,verify:isValidPersonalMessageSignature});
}
