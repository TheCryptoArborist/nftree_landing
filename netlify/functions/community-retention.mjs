import {getDatabase} from '@netlify/database';

// Netlify scheduled functions have no public HTTP endpoint. UTC every 15 minutes.
export const config = {schedule:'7,22,37,52 * * * *'};

export default async function communityRetention(){
  try {
    const [result] = await getDatabase().sql`SELECT public.tree_purge_departed_members() AS removed`;
    console.info('Community retention completed', {removed:result.removed});
  } catch {
    // Avoid leaking database error details, keys or wallet addresses into logs.
    throw new Error('Community retention failed. Check migration and delete dependencies.');
  }
}
