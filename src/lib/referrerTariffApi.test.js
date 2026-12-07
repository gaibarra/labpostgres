import {it,expect,vi,beforeEach} from 'vitest';
import {apiClient} from './apiClient';
import {saveReferrerTariff} from './referrerTariffApi';
import {loadReferrers} from './loadReferrers';
vi.mock('./apiClient',()=>({apiClient:{put:vi.fn(),get:vi.fn()}}));
beforeEach(()=>vi.clearAllMocks());
it('removes only the chosen override and sends its original value',()=>{saveReferrerTariff({id:'r',listaprecios:{studies:[{itemId:'s',price:10}]}},'study','s',null);expect(apiClient.put).toHaveBeenCalledWith('/referrers/r/prices/study/s',{price:null,expectedPrice:10});});
it('loads subsequent pages without losing the directory response',async()=>{apiClient.get.mockResolvedValueOnce({data:[{id:'1'}],page:{total:2}}).mockResolvedValueOnce({data:[{id:'2'}],page:{total:2}});expect(await loadReferrers()).toEqual([{id:'1'},{id:'2'}]);expect(apiClient.get).toHaveBeenLastCalledWith('/referrers?limit=5000&page=2');});
