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

let queue = Promise.resolve();
let activeRequests = 0;

export const isWhisperBusy = () => activeRequests > 0;

const enqueue = (task) => {
  activeRequests += 1;
  const run = queue.then(task).finally(() => {
    activeRequests -= 1;
  });
  queue = run.catch(() => {});
  return run;
};

const requestTranscription = async (pcmBuffer, { language, prompt }) => {
  const form = new FormData();
  form.append('file', new Blob([pcmToWav(pcmBuffer, config.realtime.sampleRate)], { type: 'audio/wav' }), 'audio.wav');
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
      headers: config.whisper.apiKey ? { 'X-API-Key': config.whisper.apiKey } : undefined,
      body: form,
      signal: controller.signal,
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`Whisper service responded with ${response.status}: ${body.slice(0, 200)}`);
    }
    const result = await response.json();
    return {
      text: cleanText(result.text),
      language: toLanguageCode(result.language),
    };
  } finally {
    clearTimeout(timer);
  }
};

export const transcribePcm = (pcmBuffer, { language = 'auto', prompt } = {}) =>
  enqueue(() => requestTranscription(pcmBuffer, { language, prompt }));

export const checkWhisperHealth = async () => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(`${config.whisper.url}/health`, { signal: controller.signal });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};
