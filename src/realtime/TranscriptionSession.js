import config from '../config.js';
import { isWhisperBusy, transcribePcm } from '../stt/whisperClient.js';
import { createTranscription } from '../services/transcriptionService.js';
import { normalizeLanguage } from '../utils/validation.js';
import { frameRms, mostFrequent, toInt16Array } from './audio.js';

const { sampleRate } = config.realtime;
const FRAME_SAMPLES = Math.round(sampleRate * 0.02);
const msToSamples = (ms) => Math.round((ms * sampleRate) / 1000);
const samplesToMs = (samples) => Math.round((samples * 1000) / sampleRate);

const SILENCE_SAMPLES = msToSamples(config.realtime.silenceMs);
const MAX_SEGMENT_SAMPLES = msToSamples(config.realtime.maxSegmentMs);
const MIN_SPEECH_SAMPLES = msToSamples(config.realtime.minSpeechMs);
const PRE_ROLL_SAMPLES = msToSamples(400);
const IDLE_TRIM_SAMPLES = msToSamples(1500);
const MIN_PARTIAL_GROWTH = msToSamples(400);
const MIN_PARTIAL_AUDIO = msToSamples(1500);

const DEVANAGARI_HINT = 'नमस्ते, आज की meeting में हम project के बारे में बात करेंगे।';
const ARABIC_SCRIPT = /[\u0600-\u06FF]/;
const AUTO_MODE_LANGUAGES = new Set(['en', 'hi']);

export default class TranscriptionSession {
  constructor(socket) {
    this.socket = socket;
    this.state = 'idle';
    this.language = 'auto';
    this.title = '';
    this.totalSamples = 0;
    this.segments = [];
    this.finalChain = Promise.resolve();
    this.segmentId = 0;
    this.partialInFlight = false;
    this.pendingFinals = 0;
    this.partialTimer = null;
    this.sessionTimer = null;
    this.resetSegment();
  }

  resetSegment() {
    this.segmentChunks = [];
    this.segmentSamples = 0;
    this.segmentStartSample = this.totalSamples;
    this.speechSamples = 0;
    this.lastVoiceSample = this.totalSamples;
    this.lastPartialSamples = 0;
  }

  send(payload) {
    if (this.socket.readyState === this.socket.OPEN) {
      this.socket.send(JSON.stringify(payload));
    }
  }

  sendError(message, fatal = false) {
    this.send({ type: 'error', message, fatal });
  }

  async handleMessage(data, isBinary) {
    if (isBinary) {
      this.handleAudio(data);
      return;
    }

    let message;
    try {
      message = JSON.parse(data.toString());
    } catch {
      this.sendError('Invalid control message');
      return;
    }

    switch (message.type) {
      case 'start':
        this.start(message);
        break;
      case 'stop':
        await this.stop({ save: true });
        break;
      case 'cancel':
        await this.stop({ save: false });
        break;
      case 'ping':
        this.send({ type: 'pong' });
        break;
      default:
        this.sendError(`Unknown message type: ${message.type}`);
    }
  }

  start({ language, title }) {
    if (this.state !== 'idle') {
      this.sendError('Session already started');
      return;
    }

    const normalized = normalizeLanguage(language);
    if (!normalized) {
      this.sendError('Unsupported language', true);
      return;
    }

    this.language = normalized;
    this.title = typeof title === 'string' ? title.trim().slice(0, 255) : '';
    this.state = 'recording';
    this.startedAt = new Date();
    this.partialTimer = setInterval(() => this.emitPartial(), config.realtime.partialIntervalMs);
    this.sessionTimer = setTimeout(() => {
      this.send({ type: 'info', message: 'Maximum session length reached, stopping.' });
      this.stop({ save: true });
    }, config.realtime.maxSessionMs);
    this.send({ type: 'started', language: this.language, sampleRate });
  }

  handleAudio(buffer) {
    if (this.state !== 'recording') return;

    const samples = toInt16Array(buffer);
    if (samples.length === 0) return;

    for (let offset = 0; offset < samples.length; offset += FRAME_SAMPLES) {
      const end = Math.min(offset + FRAME_SAMPLES, samples.length);
      if (frameRms(samples, offset, end) >= config.realtime.energyThreshold) {
        this.speechSamples += end - offset;
        this.lastVoiceSample = this.totalSamples + end;
      }
    }

    this.segmentChunks.push(Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
    this.segmentSamples += samples.length;
    this.totalSamples += samples.length;

    const hasSpeech = this.speechSamples >= MIN_SPEECH_SAMPLES;

    if (!hasSpeech && this.segmentSamples > IDLE_TRIM_SAMPLES) {
      this.trimIdleAudio();
      return;
    }

    const silence = this.totalSamples - this.lastVoiceSample;
    if (hasSpeech && (silence >= SILENCE_SAMPLES || this.segmentSamples >= MAX_SEGMENT_SAMPLES)) {
      this.finalizeSegment();
    }
  }

  trimIdleAudio() {
    const combined = Buffer.concat(this.segmentChunks);
    const keepBytes = PRE_ROLL_SAMPLES * 2;
    const kept = combined.subarray(Math.max(0, combined.length - keepBytes));
    this.segmentChunks = [kept];
    this.segmentSamples = kept.length / 2;
    this.segmentStartSample = this.totalSamples - this.segmentSamples;
    this.speechSamples = 0;
  }

  previousText() {
    return this.segments.map((segment) => segment.text).join(' ');
  }

  buildPrompt({ withScriptHint = false } = {}) {
    const context = this.previousText().slice(-150);
    return [withScriptHint && DEVANAGARI_HINT, context].filter(Boolean).join(' ');
  }

  async transcribeFinal(audio) {
    const result = await transcribePcm(audio, {
      language: this.language,
      prompt: this.buildPrompt({ withScriptHint: this.language === 'hi' }),
      retryOnRateLimit: true,
    });

    if (this.language !== 'auto' || !result.text) return result;

    const misdetected = !AUTO_MODE_LANGUAGES.has(result.language) || ARABIC_SCRIPT.test(result.text);
    if (!misdetected) return result;

    return transcribePcm(audio, {
      language: 'hi',
      prompt: this.buildPrompt({ withScriptHint: true }),
      retryOnRateLimit: true,
    });
  }

  async emitPartial() {
    if (this.state !== 'recording' || this.partialInFlight || this.pendingFinals > 0 || isWhisperBusy()) return;
    if (this.speechSamples < MIN_SPEECH_SAMPLES) return;
    if (this.segmentSamples < MIN_PARTIAL_AUDIO) return;
    if (this.segmentSamples - this.lastPartialSamples < MIN_PARTIAL_GROWTH) return;

    const segmentId = this.segmentId;
    const audio = Buffer.concat(this.segmentChunks);
    this.lastPartialSamples = this.segmentSamples;
    this.partialInFlight = true;

    try {
      const result = await transcribePcm(audio, {
        language: this.language,
        prompt: this.buildPrompt(),
      });
      if (segmentId === this.segmentId && this.state === 'recording') {
        this.send({ type: 'partial', segmentId, text: result.text });
      }
    } catch (error) {
      console.error('Partial transcription failed:', error.message);
    } finally {
      this.partialInFlight = false;
    }
  }

  finalizeSegment() {
    if (this.segmentSamples === 0) return;

    const segmentId = this.segmentId;
    const hadSpeech = this.speechSamples >= MIN_SPEECH_SAMPLES;
    const audio = Buffer.concat(this.segmentChunks);
    const startMs = samplesToMs(this.segmentStartSample);
    const endMs = samplesToMs(this.segmentStartSample + this.segmentSamples);

    this.segmentId += 1;
    this.resetSegment();

    if (!hadSpeech) {
      this.send({ type: 'final', segmentId, text: '', startMs, endMs });
      return;
    }

    this.pendingFinals += 1;
    this.finalChain = this.finalChain.then(async () => {
      try {
        const result = await this.transcribeFinal(audio);
        if (result.text) {
          this.segments.push({ text: result.text, startMs, endMs, detectedLanguage: result.language });
        }
        this.send({
          type: 'final',
          segmentId,
          text: result.text,
          language: result.language,
          startMs,
          endMs,
        });
      } catch (error) {
        console.error('Final transcription failed:', error.message);
        this.send({ type: 'final', segmentId, text: '', startMs, endMs });
        this.sendError('Speech recognition service is unavailable. Is the Whisper container running?');
      } finally {
        this.pendingFinals -= 1;
      }
    });
  }

  clearTimers() {
    clearInterval(this.partialTimer);
    clearTimeout(this.sessionTimer);
    this.partialTimer = null;
    this.sessionTimer = null;
  }

  async stop({ save }) {
    if (this.state !== 'recording') return;
    this.state = 'stopping';
    this.clearTimers();

    if (save) this.finalizeSegment();
    this.send({ type: 'processing' });
    await this.finalChain;

    if (!save) {
      this.state = 'closed';
      this.send({ type: 'discarded' });
      return;
    }

    const content = this.previousText();
    if (!content) {
      this.state = 'closed';
      this.send({ type: 'saved', transcription: null, message: 'No speech detected, nothing saved.' });
      return;
    }

    try {
      const transcription = await createTranscription({
        title: this.title || `Recording ${this.startedAt.toISOString().replace('T', ' ').slice(0, 19)} UTC`,
        content,
        language: this.language,
        detectedLanguage: mostFrequent(this.segments.map((segment) => segment.detectedLanguage)),
        durationSeconds: Number((this.totalSamples / sampleRate).toFixed(2)),
        source: 'live',
        segments: this.segments,
      });
      this.send({ type: 'saved', transcription });
    } catch (error) {
      console.error('Failed to save transcription:', error);
      this.sendError('Failed to save transcription to the database', true);
    } finally {
      this.state = 'closed';
    }
  }

  async dispose() {
    if (this.state === 'recording') {
      await this.stop({ save: true });
    }
    this.clearTimers();
    this.state = 'closed';
  }
}
