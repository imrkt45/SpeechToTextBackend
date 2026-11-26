import http from 'node:http';
import app from './app.js';
import config from './config.js';
import pool, { waitForDatabase } from './db/pool.js';
import { runMigrations } from './db/migrate.js';
import { attachTranscriptionSocket } from './realtime/socketServer.js';

const start = async () => {
  await waitForDatabase();
  await runMigrations();

  const server = http.createServer(app);
  const wss = attachTranscriptionSocket(server);

  server.listen(config.port, () => {
    console.log(`API listening on http://localhost:${config.port}`);
    console.log(`WebSocket available at ws://localhost:${config.port}/ws/transcribe`);
    console.log(`Using Whisper service at ${config.whisper.url}`);
  });

  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down...`);
    for (const client of wss.clients) client.close(1001, 'Server shutting down');
    wss.close();
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

start().catch((error) => {
  console.error('Failed to start server:', error);
  process.exit(1);
});
