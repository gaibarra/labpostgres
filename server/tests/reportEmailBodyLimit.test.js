/* global describe, it, expect */
const express = require('express');
const request = require('supertest');
const jsonBody = require('../middleware/jsonBody');
const { AppError, errorResponse } = require('../utils/errors');

function fixture() {
  const app=express();
  app.use(jsonBody);
  app.use((req,res)=>res.json({bytes:Buffer.from(req.body?.pdfBase64||'','base64').length}));
  app.use((error,_req,res,_next)=>res.status(error instanceof AppError?error.status:500).json(errorResponse(error)));
  return app;
}
const route='/api/work-orders/test-order/send-report/email';

describe('Report email request body limit',()=>{
  it.each([150*1024,2*1024*1024,8*1024*1024])('accepts a %i-byte attachment including base64 overhead',async bytes=>{
    const response=await request(fixture()).post(route).send({pdfBase64:Buffer.alloc(bytes,65).toString('base64')});
    expect(response.status).toBe(200);expect(response.body.bytes).toBe(bytes);
  });
  it('supports a trailing slash and query parameters',async()=>{
    const response=await request(fixture()).post(route+'/?test=1').send({pdfBase64:Buffer.alloc(150*1024,65).toString('base64')});
    expect(response.status).toBe(200);
  });
  it.each(['/api/work-orders/test-order','/api/config',route+'/other'])('retains the default limit on %s',async path=>{
    const response=await request(fixture()).post(path).send({pdfBase64:Buffer.alloc(150*1024,65).toString('base64')});
    expect(response.status).toBe(413);expect(response.body.code).toBe('PAYLOAD_TOO_LARGE');
  });
  it('does not increase the limit for other HTTP methods',async()=>{
    expect((await request(fixture()).put(route).send({pdfBase64:Buffer.alloc(150*1024,65).toString('base64')})).status).toBe(413);
  });
  it('rejects oversized reports with a useful 413 response instead of a 500 and stack trace',async()=>{
    const response=await request(fixture()).post(route).send({pdfBase64:Buffer.alloc(10*1024*1024,65).toString('base64')});
    expect(response.status).toBe(413);expect(response.body.code).toBe('PAYLOAD_TOO_LARGE');
    expect(response.body.error).toMatch(/reporte supera/);expect(response.body.stack).toBeUndefined();
  });
});
