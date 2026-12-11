import test from 'node:test';
import assert from 'node:assert/strict';
import config from '../config.js';
import { geminiGenerateUrl } from './geminiEndpoint.js';
import { callMaps } from './mapsDiscovery.js';
import { probeGeminiKey } from './llm.js';

test('Developer and Express modes use their distinct documented paths', () => {
  assert.equal(geminiGenerateUrl('gemini-test', { backend: 'developer', baseUrl: 'https://generativelanguage.googleapis.com' }),
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent');
  assert.equal(geminiGenerateUrl('gemini-test', { backend: 'vertex-express', baseUrl: 'https://aiplatform.googleapis.com/' }),
    'https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-test:generateContent');
  assert.throws(() => geminiGenerateUrl('model', { backend: 'unknown', baseUrl: 'https://example.com' }), /GEMINI_BACKEND/);
});

test('Express grounded requests retain tools and API-key headers; key probe does not call Developer API', async () => {
  const previous = { backend: config.gemini.backend, baseUrl: config.gemini.baseUrl, apiKey: config.gemini.apiKey };
  try {
    Object.assign(config.gemini, { backend: 'vertex-express', baseUrl: 'https://aiplatform.googleapis.com', apiKey: 'fixture-only' });
    let calls = 0;
    await probeGeminiKey({ fetchImpl: async () => { throw new Error('Developer key probe must not run'); } });
    await callMaps({ model: 'gemini-test', system: 'JSON', user: 'Find companies', groundingTool: 'google_search',
      fetchImpl: async (url, options) => {
        calls++;
        assert.equal(url, 'https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-test:generateContent');
        assert.equal(options.headers['x-goog-api-key'], 'fixture-only');
        assert.deepEqual(JSON.parse(options.body).tools, [{ google_search: {} }]);
        return Response.json({ candidates: [{ content: { parts: [{ text: '{}' }] }, finishReason: 'STOP' }], usageMetadata: {} });
      } });
    assert.equal(calls, 1);
  } finally { Object.assign(config.gemini, previous); }
});
