import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import config from './config.js';
import { query } from './db/pool.js';
import { checkWhisperHealth } from './stt/whisperClient.js';
import { SUPPORTED_LANGUAGES } from './utils/validation.js';
import transcriptionRoutes from './routes/transcriptions.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

const app = express();

app.disable('x-powered-by');
app.use(helmet());
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || config.corsOrigins.includes('*') || config.corsOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
  }),
);
app.use(express.json({ limit: '1mb' }));
if (config.env !== 'test') app.use(morgan(config.env === 'production' ? 'combined' : 'dev'));

app.get('/api/health', async (req, res) => {
  const [database, whisper] = await Promise.all([
    query('SELECT 1')
      .then(() => true)
      .catch(() => false),
    checkWhisperHealth(),
  ]);
  const healthy = database && whisper;
  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    services: { database, whisper },
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/languages', (req, res) => {
  res.json({ data: SUPPORTED_LANGUAGES });
});

app.use('/api/transcriptions', transcriptionRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
