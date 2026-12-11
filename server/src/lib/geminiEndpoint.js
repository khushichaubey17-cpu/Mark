import config from '../config.js';

// Backend selection is explicit. Never infer a billing destination from a key
// prefix or retry an authentication failure against another Google service.
export function geminiGenerateUrl(model, settings = config.gemini) {
  const backend = settings.backend || 'developer';
  if (!['developer', 'vertex-express'].includes(backend))
    throw new Error('GEMINI_BACKEND must be developer or vertex-express.');
  const path = backend === 'vertex-express'
    ? '/v1/publishers/google/models/' : '/v1beta/models/';
  return settings.baseUrl.replace(/\/+$/, '') + path + encodeURIComponent(model) + ':generateContent';
}
