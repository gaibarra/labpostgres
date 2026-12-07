const JSON5 = require('json5');
const { z } = require('zod');
const { AppError } = require('../utils/errors');

const responseSchema = z.object({
  summary: z.string().trim().min(1),
  outOfRangeRecommendations: z.array(z.object({
    parameterName: z.string().trim().min(1),
    result: z.union([z.string(), z.number()]),
    status: z.enum(['bajo', 'alto', 'normal', 'invalido-alfanumerico', 'no-evaluable']),
    explanation: z.string().trim().min(1),
    recommendations: z.array(z.string().trim().min(1)),
  })),
  inRangeComments: z.array(z.object({
    parameterName: z.string().trim().min(1), comment: z.string().trim().min(1),
  })).default([]),
  finalDisclaimer: z.string().trim().min(1).default('La información no sustituye la valoración clínica profesional.'),
});

// Token-limited responses can even contain parseable but incomplete objects.
// https://api-docs.deepseek.com/api/create-chat-completion/
function parseRecommendationResponse(data) {
  const choice = data?.choices?.[0];
  if (choice?.finish_reason === 'content_filter' || choice?.message?.refusal) {
    throw new AppError(502, 'El proveedor no pudo generar recomendaciones para esta solicitud.', 'AI_RESPONSE_UNAVAILABLE');
  }
  if (choice?.finish_reason !== 'stop') {
    throw new AppError(502, 'La respuesta de la IA quedó incompleta. Intenta generar las recomendaciones nuevamente.', 'AI_INCOMPLETE_RESPONSE');
  }
  const content = typeof choice.message?.content === 'string'
    ? choice.message.content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1') : '';
  let parsed;
  try { parsed = JSON.parse(content); }
  catch { try { parsed = JSON5.parse(content); } catch { /* Reject incomplete JSON; never patch clinical text. */ } }
  const checked = responseSchema.safeParse(parsed);
  if (!checked.success) {
    // Do not expose provider text, patient data, or schema errors in responses/logs.
    throw new AppError(502, 'La IA devolvió una respuesta con formato inválido. Intenta generar las recomendaciones nuevamente.', 'AI_BAD_JSON');
  }
  return checked.data;
}

module.exports = { parseRecommendationResponse };
