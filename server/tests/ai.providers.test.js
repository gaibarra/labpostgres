const express = require('express');
const request = require('supertest');
const { resolveProvider, chatCompletion } = require('../services/aiProvider');
let app, settings, fetchMock;
const saved = [];
const db = { query: async sql => sql.startsWith('SELECT') ? { rows: [{ integrations_settings: settings }] } : { rows: [] }, options: { database: 'ai_test' } };
const result = content => ({ ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] }) });
beforeAll(() => {
  const auth = (_req, _res, next) => next(); auth.requireAuth = auth;
  for (const [name, exports] of Object.entries({ '../db': { pool: db }, '../middleware/auth': auth, '../middleware/permissions': { requirePermission: () => auth }, '../services/tenantResolver': {} })) {
    const id = require.resolve(name); saved.push([id, require.cache[id]]);
    require.cache[id] = { id, filename: id, loaded: true, exports };
  }
  app = express(); app.use(express.json());
  app.use((req, _res, next) => { req.tenantPool = db; req.auth = { tenant_id: 'test-lab' }; next(); });
  app.use('/ai', require('../routes/ai'));
  app.use('/marketing', require('../routes/marketing'));
  app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.message, code: err.code }));
});
beforeEach(() => {
  settings = { deepseekKey: 'synthetic-deepseek-secret' };
  vi.stubEnv('AI_PARAM_ALLOW_OPENAI', '1');
  vi.stubEnv('AI_PARAM_FORCE_STUB', '0');
  vi.stubEnv('DEEPSEEK_MODEL', 'deepseek-flash');
  fetchMock = vi.fn(async () => result({ parameters: [] }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
afterAll(() => { for (const [id, value] of saved) { if (value) require.cache[id] = value; else delete require.cache[id]; } });
async function poll(kind, id) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const response = await request(app).get(`/ai/${kind}/job/${id}`).expect(200);
    if (['done', 'error'].includes(response.body.status)) return response.body;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('Job did not finish');
}
function assertDeepSeek() {
  expect(fetchMock).toHaveBeenCalled();
  for (const [url, options] of fetchMock.mock.calls) {
    expect(url).toBe('https://api.deepseek.com/chat/completions');
    expect(options.headers.Authorization).toBe('Bearer synthetic-deepseek-secret');
    expect(JSON.parse(options.body).model).toBe('deepseek-flash');
  }
}
test('DeepSeek only: synchronous and asynchronous study assistance use the saved provider', async () => {
  const response = await request(app).post('/ai/generate-study-details').send({ studyName: 'Prueba' }).expect(200);
  expect(response.body.ai_meta.source).toBe('deepseek');
  expect(JSON.stringify(response.body)).not.toContain('secret');
  const start = await request(app).post('/ai/generate-study-details/async').send({ studyName: 'Prueba' }).expect(200);
  const job = await poll('generate-study-details', start.body.jobId);
  expect(job.status).toBe('done'); expect(job.result.ai_meta.source).toBe('deepseek'); assertDeepSeek();
});
test('DeepSeek only: individual parameters use actual provider output rather than a stub', async () => {
  fetchMock.mockResolvedValue(result({ name: 'Analito de prueba', unit: 'u', decimal_places: 2, valorReferencia: [{ sexo: 'Ambos', edadMin: 0, edadMax: 120, unidadEdad: 'años', valorMin: null, valorMax: null }] }));
  const start = await request(app).post('/ai/generate-parameter/async').send({ studyName: 'Prueba', desiredParameterName: 'Analito de prueba' }).expect(200);
  const job = await poll('generate-parameter', start.body.jobId);
  expect(job.status).toBe('done'); expect(job.parameter.notes).toContain('DeepSeek'); assertDeepSeek();
});
test('DeepSeek only: recommendations use selected model and omit patient identity', async () => {
  fetchMock.mockResolvedValue(result({ summary: 'Resumen sintético', outOfRangeRecommendations: [] }));
  const response = await request(app).post('/ai/recommendations').send({ patientInfo: { age: 40, sex: 'Femenino', name: 'PRIVATE NAME' }, results: [{ parameterName: 'Prueba', result: 1 }] }).expect(200);
  expect(response.body.provider).toBe('deepseek'); expect(response.body.summary).toBe('Resumen sintético');
  expect(fetchMock.mock.calls[0][1].body).not.toContain('PRIVATE NAME'); assertDeepSeek();
});
test('DeepSeek only: email and educational guide generation use the provider', async () => {
  fetchMock.mockResolvedValue(result({ subject: 'Información', body: 'Hola {{nombre_suscriptor}}, contenido sintético', guide: { title: 'Guía' } }));
  const response = await request(app).post('/marketing/email/generate-template').send({ audience: 'Público', topic: 'Servicios', includeGuide: true }).expect(200);
  expect(response.body._meta).toMatchObject({ provider: 'deepseek', usedFallback: false }); expect(response.body.guide.title).toBe('Guía'); assertDeepSeek();
});
test('DeepSeek only: general marketing content is generated', async () => {
  fetchMock.mockResolvedValue(result('Contenido sintético'));
  const response = await request(app).post('/marketing/generate').send({ prompt: 'Crear texto' }).expect(200);
  expect(response.body.generated).toBe('Contenido sintético'); assertDeepSeek();
});
test('OpenAI keeps precedence and the existing request format', async () => {
  settings.openaiApiKey = 'synthetic-openai';
  await request(app).post('/ai/generate-study-details').send({ studyName: 'Prueba' }).expect(200);
  expect(fetchMock.mock.calls[0][0]).toBe('https://api.openai.com/v1/chat/completions');
  const body = JSON.parse(fetchMock.mock.calls[0][1].body); expect(body.model).toBe('gpt-4o-mini'); expect(body.thinking).toBeUndefined();
});
test('updated keys apply immediately and credentials are isolated by laboratory', async () => {
  expect((await resolveProvider({ tenantPool: db })).apiKey).toBe('synthetic-deepseek-secret');
  settings.deepseekKey = 'replacement'; expect((await resolveProvider({ tenantPool: db })).apiKey).toBe('replacement');
  vi.stubEnv('OPENAI_API_KEY', 'server-secret');
  expect(await resolveProvider({ tenantPool: { query: async () => ({ rows: [{ integrations_settings: {} }] }) } })).toBeNull();
});
test('no credentials: studies, recommendations, emails and content report the actionable configuration error', async () => {
  settings = {};
  for (const [route, body] of [
    ['/ai/generate-study-details', { studyName: 'Prueba' }], ['/ai/recommendations', { results: [{ result: 2 }] }],
    ['/marketing/email/generate-template', { audience: 'Público', topic: 'Prueba' }], ['/marketing/generate', { prompt: 'Prueba' }]
  ]) {
    const response = await request(app).post(route).send(body).expect(400);
    expect(response.body.code).toBe('AI_MISSING_KEY'); expect(response.body.error).toContain('DeepSeek');
  }
  expect(fetchMock).not.toHaveBeenCalled();
});
test('provider errors are explicit and never leak response bodies or masquerade as successful output', async () => {
  fetchMock.mockResolvedValue({ ok: false, status: 401, text: async () => 'synthetic-deepseek-secret' });
  const response = await request(app).post('/marketing/email/generate-template').send({ audience: 'Público', topic: 'Prueba' }).expect(502);
  expect(response.body.error).toContain('DeepSeek'); expect(JSON.stringify(response.body)).not.toContain('secret');
  const start = await request(app).post('/ai/generate-parameter/async').send({ studyName: 'Prueba', desiredParameterName: 'Prueba' }).expect(200);
  expect((await poll('generate-parameter', start.body.jobId)).status).toBe('error');
});
test('empty provider responses fail explicitly', async () => {
  fetchMock.mockResolvedValue(result('   '));
  await expect(chatCompletion(await resolveProvider({ tenantPool: db }), {})).rejects.toMatchObject({ code: 'AI_EMPTY_RESPONSE' });
});

const recommendation = (patch = {}) => ({ summary: 'Resumen sintético para pruebas.', outOfRangeRecommendations: [], inRangeComments: [], ...patch });
const completed = (content, finishReason = 'stop') => ({ ok: true, json: async () => ({ choices: [{ finish_reason: finishReason, message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] }) });
const askRecommendations = name => request(app).post('/ai/recommendations').send({ patientInfo: { age: 40, sex: 'Femenino' }, results: [{ parameterName: name, result: '1', status: 'normal' }] });

test('long structured recommendations receive an adequate output budget in a single provider call', async () => {
  const rows = Array.from({ length: 25 }, (_, i) => ({ parameterName: `Parámetro sintético ${i}`, result: '1', status: 'no-evaluable', explanation: 'Texto de prueba para comprobar la recepción completa de una respuesta extensa.', recommendations: ['Primera observación sintética para verificar la estructura del reporte.', 'Segunda observación sintética para verificar la estructura del reporte.', 'Tercera observación sintética para verificar la estructura del reporte.'] }));
  fetchMock.mockResolvedValue(completed(recommendation({ outOfRangeRecommendations: rows })));
  const response = await askRecommendations('long-structured-response').expect(200);
  expect(response.body.outOfRangeRecommendations).toHaveLength(25);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const body = JSON.parse(fetchMock.mock.calls[0][1].body);
  expect(body.max_tokens).toBe(8192);
  expect(body.response_format).toEqual({ type: 'json_object' });
});

test('token-truncated responses are rejected safely and never cached', async () => {
  fetchMock.mockResolvedValueOnce(completed('{"summary":"PRIVATE_SYNTHETIC_FRAGMENT', 'length')).mockResolvedValueOnce(completed(recommendation()));
  const failed = await askRecommendations('truncated-not-cached').expect(502);
  expect(failed.body.code).toBe('AI_INCOMPLETE_RESPONSE');
  expect(JSON.stringify(failed.body)).not.toContain('PRIVATE_SYNTHETIC_FRAGMENT');
  expect(failed.body).not.toHaveProperty('raw');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const success = await askRecommendations('truncated-not-cached').expect(200);
  expect(success.body.summary).toBe('Resumen sintético para pruebas.');
  expect(success.body.cached).not.toBe(true);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('parseable JSON marked as length is still treated as incomplete', async () => {
  fetchMock.mockResolvedValue(completed(recommendation(), 'length'));
  const response = await askRecommendations('valid-json-but-length').expect(502);
  expect(response.body.code).toBe('AI_INCOMPLETE_RESPONSE');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('malformed JSON does not disclose response excerpts in API errors or debug logs', async () => {
  vi.stubEnv('AI_DEBUG', '1');
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    fetchMock.mockResolvedValue(completed('{"summary":"PRIVATE_SYNTHETIC_FRAGMENT'));
    const response = await askRecommendations('malformed-no-excerpts').expect(502);
    expect(response.body.code).toBe('AI_BAD_JSON');
    expect(response.body.error).toContain('formato inválido');
    expect(JSON.stringify(response.body)).not.toContain('PRIVATE_SYNTHETIC_FRAGMENT');
    expect(JSON.stringify(log.mock.calls)).not.toContain('PRIVATE_SYNTHETIC_FRAGMENT');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  } finally { log.mockRestore(); }
});

test.each([[], null, { summary: 'Incomplete object' }, recommendation({ outOfRangeRecommendations: [{ parameterName: 'Prueba' }] })])('wrong-shaped JSON is rejected instead of becoming an apparently valid report: %j', async invalid => {
  fetchMock.mockResolvedValue(completed(invalid));
  const response = await askRecommendations('invalid-shape-'+JSON.stringify(invalid)).expect(502);
  expect(response.body.code).toBe('AI_BAD_JSON');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('complete fenced JSON is accepted without inventing missing text', async () => {
  fetchMock.mockResolvedValue(completed('```json\n'+JSON.stringify(recommendation())+'\n```'));
  const response = await askRecommendations('fenced-complete-json').expect(200);
  expect(response.body.summary).toBe('Resumen sintético para pruebas.');
});

test('provider filtering produces one explicit failure without retrying', async () => {
  fetchMock.mockResolvedValue(completed('PRIVATE_FILTERED_RESPONSE', 'content_filter'));
  const response = await askRecommendations('filtered-result').expect(502);
  expect(response.body.code).toBe('AI_RESPONSE_UNAVAILABLE');
  expect(JSON.stringify(response.body)).not.toContain('PRIVATE_FILTERED_RESPONSE');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('recommendations retain the existing input payload limit', async () => {
  fetchMock.mockResolvedValue(completed(recommendation()));
  await request(app).post('/ai/recommendations').send({ patientInfo: { age: 40, sex: 'Femenino' }, results: Array.from({ length: 60 }, (_,i) => ({ parameterName: 'Input-limit-test-'+String(i).padStart(2,'0'), result: 'synthetic value', refRange: 'synthetic reference range', status: 'normal' })) }).expect(200);
  const prompt = JSON.parse(fetchMock.mock.calls[0][1].body).messages[1].content;
  expect(prompt.split('Resultados (JSON):\n')[1]).toHaveLength(4000);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
