import {describe,it,expect} from 'vitest';
import {resolveReferrerPrice,numericPrice} from './referrerPricing.mjs';
const ref=(name,studies=[],packages=[])=>({name,listaprecios:{studies,packages}});
describe('reference price contract',()=>{
 for(const type of ['study','package']){
  const make=(name,price)=>ref(name,...(type==='study'?[[{itemId:'item',price}],[]]:[[],[{itemId:'item',price}]]));
  it(`${type}: own price precedes Particular, including zero`,()=>{
   expect(resolveReferrerPrice(make('Doctor',35),make('Particular',100),type,'item')).toMatchObject({price:35,source:'own'});
   expect(resolveReferrerPrice(make('Doctor',0),make('Particular',100),type,'item')).toMatchObject({price:0,source:'own'});
  });
  it(`${type}: inherits Particular, then reports missing instead of free`,()=>{
   expect(resolveReferrerPrice(ref('Doctor'),make('Particular',0),type,'item')).toMatchObject({price:0,source:'particular'});
   expect(resolveReferrerPrice(ref('Doctor'),make('Particular','120.50'),type,'item').price).toBe(120.5);
   expect(resolveReferrerPrice(ref('Doctor'),ref('Particular'),type,'item')).toMatchObject({price:null,source:'missing'});
  });
 }
 it('does not parse malformed legacy values as free or partial amounts',()=>{for(const value of ['',null,undefined,false,{},[],NaN,Infinity,-1,'20 pesos'])expect(numericPrice(value)).toBe(null);});
 it('does not mutate lists',()=>{const a=Object.freeze({name:'Doctor',listaprecios:Object.freeze({studies:Object.freeze([Object.freeze({itemId:'item',price:20})])})});expect(resolveReferrerPrice(a,null,'study','item').price).toBe(20);});
});
