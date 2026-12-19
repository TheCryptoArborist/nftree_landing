// Public queue fingerprint. Do not accept arbitrary links from the queue or a request.
const quick='0xb380a69e611ad7636f2b7993fab6656c272c0802fd7a6ec35448a58956a0c38f';
const token=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export function pvpUrl(entry,fallback){
 if(entry.queueId!==quick)return fallback;
 if(entry.targetGrowth!==50||entry.entryFeeMist!==3000000000||!token.test(entry.previousTransaction||''))
   throw Error('Cannot identify the active 50 Growth entry');
 return 'https://nftree.net/battle/pvp?invite='+entry.previousTransaction;
}
export function receiptLabel(chat,thread){
 const name=chat?.username?.toLowerCase();
 if(name==='cryptoarborist'&&Number(thread)===115319)return 'cryptoarborist/115319';
 if(name==='thickquidity'&&!thread)return 'thickquidity';
 return 'other';
}
export function deliveryKey(d){return JSON.stringify([d.chatId,d.messageThreadId??null])}
export function pendingRoutes(destinations,rows,alreadyNotified,now){
 // Do not replay pre-upgrade messages or add new subscribers to an existing broadcast.
 if(!rows.length)return alreadyNotified?[]:destinations;
 return destinations.filter(d=>rows.some(r=>r.route===deliveryKey(d)&&!r.message_id&&
   r.attempts<3&&r.retry_at!==null&&r.retry_at<=now));
}
