const { AppError } = require('../utils/errors');

const clean = value => typeof value === 'string' ? value.trim() : '';

// Resolve on every operation: saving a key takes effect immediately and keys
// are never cached across laboratories. Tenant credentials take precedence.
async function resolveProvider(req = {}) {
  const db = req.tenantPool || require('../db').pool;
  const { rows } = await db.query('SELECT integrations_settings FROM lab_configuration ORDER BY created_at ASC LIMIT 1');
  const settings = rows[0]?.integrations_settings || {};
  const openai = clean(settings.openaiApiKey) || clean(settings.openAIKey);
  const deepseek = clean(settings.deepseekKey);
  if (openai) return provider('openai', openai);
  if (deepseek) return provider('deepseek', deepseek);
  // Server defaults are for single-tenant installations only.
  if (!req.tenantPool) {
    if (clean(process.env.OPENAI_API_KEY)) return provider('openai', clean(process.env.OPENAI_API_KEY));
    if (clean(process.env.DEEPSEEK_API_KEY)) return provider('deepseek', clean(process.env.DEEPSEEK_API_KEY));
  }
  return null;
}

// Protocol/model reference: https://api-docs.deepseek.com/ and /guides/json_mode/
function provider(id, apiKey) {
  return id === 'deepseek'
    ? { id, label: 'DeepSeek', apiKey, url: 'https://api.deepseek.com/chat/completions', model: process.env.DEEPSEEK_MODEL || 'deepseek-flash' }
    : { id, label: 'OpenAI', apiKey, url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini' };
}

function requireProvider(config) {
  if (!config) throw new AppError(400, 'Configura una clave de OpenAI o DeepSeek en Administración → Integraciones.', 'AI_MISSING_KEY');
  return config;
}

async function chatCompletion(config, body, timeoutMs = 60000) {
  requireProvider(config);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(config.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({ ...body, model: config.id === 'deepseek' ? config.model : (body.model || config.model),
        ...(config.id === 'deepseek' ? { thinking: { type: 'disabled' } } : {}) }),
      signal: controller.signal,
    });
    // Never forward provider response bodies: they may echo credentials or prompts.
    if (!response.ok) {
      const reason = response.status === 401 || response.status === 403 ? 'Revisa la clave y los permisos de la cuenta.'
        : response.status === 429 ? 'Revisa el saldo o el límite de solicitudes de la cuenta.' : 'Intenta nuevamente.';
      throw new AppError(502, `${config.label} no pudo completar la solicitud. ${reason}`, 'AI_API_FAIL');
    }
    const data = await response.json();
    if (!data?.choices?.[0]?.message?.content?.trim()) throw new AppError(502, `${config.label} devolvió una respuesta vacía. Intenta nuevamente.`, 'AI_EMPTY_RESPONSE');
    return data;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(502, error.name === 'AbortError' ? `${config.label} tardó demasiado en responder. Intenta nuevamente.` : `No se pudo conectar con ${config.label}. Intenta nuevamente.`, 'AI_API_FAIL');
  } finally { clearTimeout(timer); }
}

module.exports = { resolveProvider, requireProvider, chatCompletion };
