import {cents} from './quotePricing.mjs';
// Allocate a services quote's global discount across its units deterministically.
// Each unit receives the difference of two cumulative rounded allocations.
export function priceQuotedOrder(quote, selected, consumed={}) {
 let offset=0;const lines=new Map();
 for(const i of quote.items){lines.set(`${i.item_type}:${i.item_id}`,{...i,offset});offset+=cents(i.final_price)*(i.quantity||0);}
 const counts={...consumed};let subtotal=0,discount=0;
 const items=selected.map(item=>{
  const key=`${item.type}:${item.id}`,line=lines.get(key);
  if(!line)throw new Error(`El concepto ${item.nombre||item.id} no forma parte de esta propuesta.`);
  const used=counts[key]||0;
  if(quote.mode==='services'&&used>=line.quantity)throw new Error(`Se agotó la cantidad cotizada de ${line.item_name}.`);
  const unit=cents(line.final_price);let share=0;
  if(quote.mode==='services'&&Number(quote.subtotal)>0){const base=cents(quote.subtotal),global=cents(quote.descuento||0),start=line.offset+used*unit;share=Math.round(global*(start+unit)/base)-Math.round(global*start/base);}
  counts[key]=used+1;subtotal+=unit;discount+=share;
  return {...item,nombre:line.item_name,precio:unit/100};
 });
 return {selected_items:items,subtotal:subtotal/100,descuento:discount/100,total_price:(subtotal-discount)/100};
}
