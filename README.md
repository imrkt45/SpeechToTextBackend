# Speech to Text - Backend

Node.js (Express) API for real-time speech to text. Audio is streamed from the browser over a WebSocket, transcribed by a self-hosted [Whisper](https://github.com/ahmetoner/whisper-asr-webservice) container (faster-whisper engine), and saved to PostgreSQL.

## Stack

- Node.js 20, Express 5, `ws`
- PostgreSQL 16
- Whisper ASR webservice (open source, runs locally in Docker)

## Running with Docker

```bash
cp .env.example .env
docker compose up -d --build
```

This starts three containers:

| Service  | Port | Notes                                   |
| -------- | ---- | --------------------------------------- |
| postgres | 5432 | data stored in the `postgres_data` volume |
| whisper  | 9000 | model is downloaded on first start      |
| backend  | 4000 | runs DB migrations on startup           |

The first start takes a few minutes because Whisper downloads the model. Check `docker compose logs -f whisper` and wait until it is ready.

Health check: `curl http://localhost:4000/api/health`

## Running the API locally (without Docker for Node)

```bash
docker compose up -d postgres whisper
npm install
npm run dev
```

## Whisper model

The model is set with `WHISPER_MODEL` (default `base`). `base` is fast enough for live use on a CPU. `small` gives much better Hindi / Hinglish results but is around 3x slower on CPU. On a machine with a GPU or more cores, `small` or `medium` is recommended.

```bash
WHISPER_MODEL=small docker compose up -d
```

## How the real-time flow works

1. The browser captures the microphone, downsamples to 16 kHz mono PCM and sends binary chunks over `ws://localhost:4000/ws/transcribe`.
2. The server keeps a buffer for the current segment and uses a simple energy based voice detector to find pauses.
3. While the user is speaking, the current segment is sent to Whisper every ~1.2s and a `partial` result is pushed back.
4. When a pause is detected (or the segment gets too long), the segment is transcribed again and a `final` result is pushed.
5. On stop, the full transcript and its segments are stored in PostgreSQL and a `saved` message is returned.

Requests to Whisper go through a single queue so partial and final requests don't compete for CPU. Partial results are skipped while Whisper is busy.

For mixed Hindi + English in auto mode, Whisper sometimes writes Hindi in Urdu script. When that happens the segment is transcribed again with `language=hi` and a short Devanagari prompt.

### WebSocket messages

Client to server:

```json
{ "type": "start", "language": "auto", "title": "Standup notes" }
<binary PCM16 frames>
{ "type": "stop" }
{ "type": "cancel" }
```

Server to client: `ready`, `started`, `partial`, `final`, `processing`, `saved`, `discarded`, `error`.

## REST API

| Method | Endpoint                    | Description                          |
| ------ | --------------------------- | ------------------------------------ |
| GET    | `/api/health`               | database and whisper status          |
| GET    | `/api/languages`            | supported language codes             |
| GET    | `/api/transcriptions`       | list with `page`, `limit`, `search`, `language`, `source`, `sortBy`, `order` |
| GET    | `/api/transcriptions/stats` | totals for the dashboard             |
| GET    | `/api/transcriptions/:id`   | one transcription with its segments  |
| POST   | `/api/transcriptions`       | create (`title`, `content`, `language`) |
| PUT    | `/api/transcriptions/:id`   | update any of `title`, `content`, `language` |
| PATCH  | `/api/transcriptions/:id`   | same as PUT                          |
| DELETE | `/api/transcriptions/:id`   | delete                               |

## Database

Migrations are plain SQL files in `src/db/migrations` and run automatically on startup (or with `npm run migrate`).

- `transcriptions` - title, content, language, detected language, duration, source (`live` / `manual`), timestamps
- `transcription_segments` - the original segments of a live recording with start/end offsets

## Environment variables

See `.env.example`. The main ones:

| Variable             | Default                 |
| -------------------- | ----------------------- |
| `PORT`               | `4000`                  |
| `CORS_ORIGINS`       | `http://localhost:5173` |
| `DB_HOST` ... `DB_NAME` | local postgres       |
| `DATABASE_URL`       | overrides the DB_* values if set |
| `WHISPER_URL`        | `http://localhost:9000` |
| `WHISPER_MODEL`      | `base`                  |
| `WHISPER_API_KEY`    | empty (sent as a Bearer token when set) |
| `WHISPER_HEALTH_PATH`| `/health`               |
| `SILENCE_MS`         | `800`                   |
| `MAX_SEGMENT_MS`     | `8000`                  |
| `ENERGY_THRESHOLD`   | `0.012`                 |

## Project structure

```
src/
  app.js                  express app and routes
  server.js               http + websocket server, startup
  config.js
  db/                     pool, migrations
  routes/                 REST routes
  services/               database queries
  stt/                    whisper client, wav helper
  realtime/               websocket server and transcription session
  middleware/
  utils/
```
# SpeechToTextBackend
