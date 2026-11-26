import config from '../config.js';
import { pcmToWav } from './wav.js';

const HALLUCINATIONS = new Set([
  'thank you.',
  'thank you',
  'thanks for watching!',
  'thanks for watching.',
  'thank you for watching.',
  'thank you for watching!',
  'please subscribe.',
  'you',
  '.',
  'bye.',
  'धन्यवाद',
  'धन्यवाद।',
]);

const LANGUAGE_CODES = {
  english: 'en',
  hindi: 'hi',
  marathi: 'mr',
  bengali: 'bn',
  tamil: 'ta',
  telugu: 'te',
  gujarati: 'gu',
  kannada: 'kn',
  malayalam: 'ml',
  punjabi: 'pa',
  urdu: 'ur',
};

const removeRepeats = (text) => text.replace(/(\S.{1,40}?)(?:[\s,]+\1){2,}/gu, '$1');

const cleanText = (text) => {
  const trimmed = removeRepeats((text || '').replace(/\s+/g, ' ').trim());
  if (HALLUCINATIONS.has(trimmed.toLowerCase())) return '';
  return trimmed;
};
const toLanguageCode = (language) => {
  if (!language) return null;
  const value = language.toLowerCase();
  return LANGUAGE_CODES[value] || value;
};

const MAX_RATE_LIMIT_RETRIES = 2;
const MAX_RETRY_WAIT_MS = 20000;

let queue = Promise.resolve();
let activeRequests = 0;
let rateLimitedUntil = 0;

export const isWhisperBusy = () => activeRequests > 0 || Date.now() < rateLimitedUntil;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const authHeaders = () => (config.whisper.apiKey ? { Authorization: `Bearer ${config.whisper.apiKey}` } : {});

const retryAfterMs = (response) => {
  const seconds = Number.parseFloat(response.headers.get('retry-after'));
  return Number.isFinite(seconds) ? Math.ceil(seconds * 1000) : 5000;
};

const enqueue = (task) => {
  activeRequests += 1;
  const run = queue.then(task).finally(() => {
    activeRequests -= 1;
  });
  queue = run.catch(() => {});
  return run;
};

const postAudio = async (wav, { language, prompt }) => {
  const form = new FormData();
  form.append('file', new Blob([wav], { type: 'audio/wav' }), 'audio.wav');
  form.append('model', config.whisper.model);
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');
  if (language && language !== 'auto') form.append('language', language);
  if (prompt) form.append('prompt', prompt);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.whisper.timeoutMs);

  try {
    const response = await fetch(`${config.whisper.url}/v1/audio/transcriptions`, {
      method: 'POST',
      headers: authHeaders(),
      body: form,
      signal: controller.signal,
    });
    const body = response.ok ? await response.json() : await response.text().catch(() => '');
    return { response, body };
  } finally {
    clearTimeout(timer);
  }
};

const requestTranscription = async (pcmBuffer, options) => {
  const wav = pcmToWav(pcmBuffer, config.realtime.sampleRate);

  for (let attempt = 0; ; attempt += 1) {
    const { response, body } = await postAudio(wav, options);

    if (response.status === 429) {
      const waitMs = retryAfterMs(response);
      rateLimitedUntil = Date.now() + waitMs;
      const canRetry = options.retryOnRateLimit && attempt < MAX_RATE_LIMIT_RETRIES && waitMs <= MAX_RETRY_WAIT_MS;
      if (!canRetry) throw new Error('Whisper service rate limit reached');
      await sleep(waitMs);
      continue;
    }

    if (!response.ok) {
      throw new Error(`Whisper service responded with ${response.status}: ${String(body).slice(0, 200)}`);
    }

    return {
      text: cleanText(body.text),
      language: toLanguageCode(body.language),
    };
  }
};

export const transcribePcm = (pcmBuffer, { language = 'auto', prompt, retryOnRateLimit = false } = {}) =>
  enqueue(() => requestTranscription(pcmBuffer, { language, prompt, retryOnRateLimit }));

export const checkWhisperHealth = async () => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(`${config.whisper.url}${config.whisper.healthPath}`, {
      headers: authHeaders(),
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};
