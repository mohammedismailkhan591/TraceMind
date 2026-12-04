import test from 'node:test';
import assert from 'node:assert/strict';

import { callGeminiWithFallback, classifyGeminiError } from '../lib/gemini.js';

const KEY = 'SECRET_KEY_SHOULD_NEVER_LEAK_1234567890';
const noSleep = async () => {};

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function successBody(payload) {
  return {
    candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
  };
}

function modelFromUrl(url) {
  const match = String(url).match(/models\/([^:]+):generateContent/);
  return match ? decodeURIComponent(match[1]) : '';
}

const payload = { title: 'Hello', category: 'Tech', summary: 'ok' };

test('primary model success returns normalized payload on first attempt', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(modelFromUrl(url));
    return jsonResponse(200, successBody(payload));
  };

  const outcome = await callGeminiWithFallback({
    models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
    apiKey: KEY,
    parts: [{ text: 'hi' }],
    fetchImpl,
    sleep: noSleep,
  });

  assert.equal(outcome.ok, true);
  assert.equal(outcome.model, 'gemini-3.8-flash');
  assert.deepEqual(outcome.payload, payload);
  // No failed attempts on a clean first-try success.
  assert.equal(outcome.attempts.length, 0);
  assert.deepEqual(calls, ['gemini-3.8-flash']);
});

test('primary failure falls back to secondary success', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    const model = modelFromUrl(url);
    calls.push(model);
    if (model === 'gemini-3.8-flash') {
      return jsonResponse(500, { error: { message: 'Internal server error' } });
    }
    return jsonResponse(200, successBody(payload));
  };

  const outcome = await callGeminiWithFallback({
    models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
    apiKey: KEY,
    parts: [{ text: 'hi' }],
    fetchImpl,
    sleep: noSleep,
  });

  assert.equal(outcome.ok, true);
  assert.equal(outcome.model, 'gemini-3.5-flash-lite');
  assert.deepEqual(outcome.payload, payload);
  // 2 failed attempts on primary (500 retried once); secondary succeeds.
  assert.equal(outcome.attempts.length, 2);
  assert.equal(calls[0], 'gemini-3.8-flash');
  assert.equal(calls[calls.length - 1], 'gemini-3.5-flash-lite');
});

test('both models unavailable (404) yields model_unavailable', async () => {
  const fetchImpl = async () =>
    jsonResponse(404, { error: { message: 'model not found' } });

  const outcome = await callGeminiWithFallback({
    models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
    apiKey: KEY,
    parts: [{ text: 'hi' }],
    fetchImpl,
    sleep: noSleep,
  });

  assert.equal(outcome.ok, false);
  assert.equal(outcome.kind, 'model_unavailable');
  // 404 is non-retryable: exactly one attempt per model.
  assert.equal(outcome.attempts.length, 2);
});

test('quota exhaustion (429) retries then fails with rate_limit', async () => {
  const fetchImpl = async () =>
    jsonResponse(429, { error: { message: 'Resource has been exhausted' } });

  const outcome = await callGeminiWithFallback({
    models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
    apiKey: KEY,
    parts: [{ text: 'hi' }],
    fetchImpl,
    sleep: noSleep,
  });

  assert.equal(outcome.ok, false);
  assert.equal(outcome.kind, 'rate_limit');
  // 429 is retryable once per model: 2 models x 2 attempts.
  assert.equal(outcome.attempts.length, 4);
});

test('invalid model response (200 but non-JSON) yields invalid_json', async () => {
  const fetchImpl = async () =>
    new Response('this is not json', {
      status: 200,
      headers: { 'Content-Type': 'text/plain' },
    });

  const outcome = await callGeminiWithFallback({
    models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
    apiKey: KEY,
    parts: [{ text: 'hi' }],
    fetchImpl,
    sleep: noSleep,
  });

  assert.equal(outcome.ok, false);
  assert.equal(outcome.kind, 'invalid_json');
  assert.equal(outcome.attempts.length, 2);
});

test('request timeouts retry then fail with timeout', async () => {
  const fetchImpl = async () => {
    throw new Error('The operation was aborted due to timeout');
  };

  const outcome = await callGeminiWithFallback({
    models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
    apiKey: KEY,
    parts: [{ text: 'hi' }],
    fetchImpl,
    sleep: noSleep,
    timeoutMs: 50,
  });

  assert.equal(outcome.ok, false);
  assert.equal(outcome.kind, 'timeout');
  // Timeout is retryable once per model: 2 models x 2 attempts.
  assert.equal(outcome.attempts.length, 4);
});

test('API key never appears in the outcome or attempt log', async () => {
  const fetchImpl = async () =>
    jsonResponse(500, { error: { message: 'boom' } });

  const outcome = await callGeminiWithFallback({
    models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
    apiKey: KEY,
    parts: [{ text: 'hi' }],
    fetchImpl,
    sleep: noSleep,
  });

  assert.ok(!JSON.stringify(outcome).includes(KEY));
});

test('classifyGeminiError maps statuses to failure kinds', () => {
  assert.equal(classifyGeminiError(404, ''), 'model_unavailable');
  assert.equal(classifyGeminiError(400, 'unsupported model'), 'model_unavailable');
  assert.equal(classifyGeminiError(400, 'bad json body'), 'bad_request');
  assert.equal(classifyGeminiError(429, ''), 'rate_limit');
  assert.equal(classifyGeminiError(503, ''), 'provider_error');
  assert.equal(classifyGeminiError(408, ''), 'timeout');
  assert.equal(classifyGeminiError(401, ''), 'config');
  assert.equal(classifyGeminiError(403, ''), 'config');
  assert.equal(classifyGeminiError(413, ''), 'too_large');
});