import {describe,it,expect} from 'vitest';
import {calculateQuote} from '../../../../../shared/quotePricing.mjs';
import {priceQuotedOrder} from '../../../../../shared/quoteOrderPricing.mjs';
import {buildQuoteDocument} from '../quoteDocument';
const item={item_type:'study',item_id:'id',item_name:'Glucosa',base_price:100,quantity:3,discount_mode:'percent',discount_value:10};
describe('commercial quote calculations',()=>{
 it('recalculates percent and amount when quantities change',()=>{const q={items:[item],discount_mode:'percent',discount_value:5};expect(calculateQuote(q).total_price).toBe(256.5);expect(calculateQuote({...q,items:[{...item,quantity:10}]}).total_price).toBe(855);});
 it('allows explicit free prices and negotiated markups',()=>{expect(calculateQuote({items:[{...item,discount_mode:'price',discount_value:0}]}).total_price).toBe(0);expect(calculateQuote({items:[{...item,discount_mode:'price',discount_value:120}]}).total_price).toBe(360);});
 it('rejects invalid, excessive and ambiguous discounts and quantities',()=>{for(const patch of [{quantity:0},{quantity:1.5},{base_price:null},{discount_value:101},{discount_value:-1}])expect(()=>calculateQuote({items:[{...item,...patch}]})).toThrow();expect(()=>calculateQuote({items:[item,item]})).toThrow();expect(()=>calculateQuote({items:[item],discount_value:9999})).toThrow();});
 it('tariffs with unknown volumes do not display a sum of unrelated unit prices',()=>{const q=calculateQuote({mode:'tariff',items:[{...item,quantity:null}]});expect(q.has_estimate).toBe(false);expect(q.items[0].line_total).toBeNull();});
 it('allocates the full global discount exactly across units',()=>{const q={mode:'services',items:[{...item,final_price:90}],subtotal:270,descuento:1};const prices=[0,1,2].map(n=>priceQuotedOrder(q,[{type:'study',id:'id'}],{'study:id':n}).total_price);expect(prices).toEqual([89.67,89.66,89.67]);});
});
describe('public document',()=>{
 const q={quote_number:'COT-0001',status:'Emitida',quote_date:'2026-12-07',recipient:{name:'<script>alert(1)</script>',contact_name:'Contacto'},subject:'Propuesta',notes:'SECRETO INTERNO',mode:'services',items:[{...item,final_price:90,line_total:270}],subtotal:270,total_price:270,conditions:{scope:'Alcance público'}};
 it('escapes supplied content and excludes internal notes',()=>{const html=buildQuoteDocument(q);expect(html).not.toContain('<script>');expect(html).toContain('&lt;script&gt;');expect(html).not.toContain('SECRETO INTERNO');expect(html).toContain('Alcance público');});
 it('uses frozen recipient, prices and lab identity after issuance',()=>{const html=buildQuoteDocument({...q,recipient:{name:'Nombre actualizado'},issued_snapshot:{quote:{...q,recipient:{name:'Nombre original'},lab_snapshot:{labInfo:{name:'Laboratorio original'}}},items:q.items}},{labInfo:{name:'Nuevo laboratorio'}});expect(html).toContain('Nombre original');expect(html).toContain('Laboratorio original');expect(html).not.toContain('Nuevo laboratorio');});
 it('unit tariff without volumes has no total heading',()=>{const html=buildQuoteDocument({...q,mode:'tariff',has_estimate:false,items:[{...item,quantity:null,final_price:90}]});expect(html).not.toContain('Total estimado:');expect(html).toContain('Precio unitario acordado');});
});
