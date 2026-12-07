import {apiClient} from '@/lib/apiClient';
import {ownPrice} from '../../shared/referrerPricing.mjs';
export function saveReferrerTariff(referrer,type,itemId,price) {
 return apiClient.put(`/referrers/${referrer.id}/prices/${type}/${itemId}`, {price,expectedPrice:ownPrice(referrer.listaprecios,type,itemId)});
}
