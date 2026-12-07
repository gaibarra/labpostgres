import {apiClient} from '@/lib/apiClient';
// Selection controls need the full directory, not just the first server page.
export async function loadReferrers() {
 const rows=[];
 for(let page=1;;page++){
  const result=await apiClient.get(`/referrers?limit=5000&page=${page}`);
  const batch=Array.isArray(result)?result:result?.data||[];
  rows.push(...batch);
  if(!batch.length||!result.page||rows.length>=result.page.total)return rows;
 }
}
