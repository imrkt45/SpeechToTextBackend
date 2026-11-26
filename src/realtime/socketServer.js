import { WebSocketServer } from 'ws';
import config from '../config.js';
import TranscriptionSession from './TranscriptionSession.js';

const isOriginAllowed = (origin) => {
  if (!origin) return true;
  return config.corsOrigins.includes('*') || config.corsOrigins.includes(origin);
};

export const attachTranscriptionSocket = (server) => {
  const wss = new WebSocketServer({
    server,
    path: '/ws/transcribe',
    maxPayload: 1024 * 1024,
    verifyClient: ({ origin }) => isOriginAllowed(origin),
  });

  wss.on('connection', (socket) => {
    const session = new TranscriptionSession(socket);
    socket.isAlive = true;

    socket.on('pong', () => {
      socket.isAlive = true;
    });

    socket.on('message', (data, isBinary) => {
      session.handleMessage(data, isBinary).catch((error) => {
        console.error('Session error:', error);
        session.sendError('Unexpected server error', true);
      });
    });

    socket.on('close', () => {
      session.dispose().catch((error) => console.error('Failed to dispose session:', error));
    });

    socket.on('error', (error) => {
      console.error('WebSocket error:', error.message);
    });

    session.send({ type: 'ready' });
  });

  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.isAlive) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      socket.ping();
    }
  }, 30000);

  wss.on('close', () => clearInterval(heartbeat));

  return wss;
};
