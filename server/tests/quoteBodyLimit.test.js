const express=require('express');
const request=require('supertest');
const jsonBody=require('../middleware/jsonBody');
function app(){const instance=express();instance.use(jsonBody);instance.use((req,res)=>res.json({items:req.body.items?.length}));instance.use((e,req,res,next)=>res.status(e.status||500).json({code:e.code}));return instance;}
const payload={items:Array.from({length:500},(_,n)=>({item_id:String(n),item_name:'Estudio institucional '.repeat(12),base_price:100,final_price:90,quantity:100,discount_mode:'price',discount_value:90}))};
describe('institutional quote payload size',()=>{
 it.each([['post','/api/quotes'],['put','/api/quotes/id']])('supports a 500-line proposal on %s %s',async(method,path)=>{const response=await request(app())[method](path).send(payload);expect(response.status).toBe(200);expect(response.body.items).toBe(500);});
 it('rejects requests beyond the bounded 1 MB limit',async()=>{const response=await request(app()).post('/api/quotes').send({notes:'x'.repeat(1024*1024)});expect(response.status).toBe(413);expect(response.body.code).toBe('PAYLOAD_TOO_LARGE');});
});
