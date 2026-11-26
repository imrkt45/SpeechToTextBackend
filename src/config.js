import 'dotenv/config';

const toInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const toFloat = (value, fallback) => {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const config = {
  env: process.env.NODE_ENV || 'development',
  port: toInt(process.env.PORT, 4000),
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  db: {
    connectionString: process.env.DATABASE_URL,
    host: process.env.DB_HOST || 'localhost',
    port: toInt(process.env.DB_PORT, 5432),
    user: process.env.DB_USER || 'stt_user',
    password: process.env.DB_PASSWORD || 'stt_password',
    database: process.env.DB_NAME || 'stt_db',
    ssl: process.env.DB_SSL === 'true',
  },
  whisper: {
    url: (process.env.WHISPER_URL || 'http://localhost:9000').replace(/\/$/, ''),
    timeoutMs: toInt(process.env.WHISPER_TIMEOUT_MS, 60000),
    model: process.env.WHISPER_MODEL || 'base',
    apiKey: process.env.WHISPER_API_KEY || '',
    healthPath: process.env.WHISPER_HEALTH_PATH || '/health',
  },
  realtime: {
    sampleRate: 16000,
    partialIntervalMs: toInt(process.env.PARTIAL_INTERVAL_MS, 1200),
    silenceMs: toInt(process.env.SILENCE_MS, 800),
    maxSegmentMs: toInt(process.env.MAX_SEGMENT_MS, 8000),
    minSpeechMs: toInt(process.env.MIN_SPEECH_MS, 250),
    energyThreshold: toFloat(process.env.ENERGY_THRESHOLD, 0.012),
    maxSessionMs: toInt(process.env.MAX_SESSION_MS, 30 * 60 * 1000),
  },
};

export default config;
