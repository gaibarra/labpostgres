export function hasConfiguredAI(integrations = {}) {
  return !!(integrations.openaiApiKeyConfigured || integrations.deepseekKeyConfigured
    || integrations.openaiApiKey || integrations.openAIKey || integrations.openaiApiKeyPreview || integrations.deepseekKey);
}
