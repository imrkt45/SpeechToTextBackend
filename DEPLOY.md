# Deployment

Two ways to deploy:

- **Option A: Render + Groq + Neon** - free, no credit card needed. The backend sleeps when idle.
- **Option B: a single VM** (Oracle Cloud free tier, AWS, DigitalOcean...) - everything self-hosted and always on, needs a card for signup.

The backend talks to any OpenAI-compatible transcription API. Locally that is the self-hosted Whisper container. Free hosting plans don't have enough RAM/CPU to run Whisper, so Option A uses Groq, which serves the open-source `whisper-large-v3-turbo` model through a free API.

# Option A: Render + Groq + Neon

| Part           | Where                                 |
| -------------- | ------------------------------------- |
| Speech to text | Groq API (`whisper-large-v3-turbo`)   |
| PostgreSQL     | Neon                                  |
| Backend        | Render Web Service (Docker)           |
| Frontend       | Render Static Site                    |

## A1. Groq API key

1. Create an account at https://console.groq.com (email or Google login).
2. API Keys > Create API Key. Copy it (starts with `gsk_`), it is shown only once.

Free tier limits for whisper-large-v3-turbo are about 20 requests per minute and 7,200 audio seconds per hour. The backend backs off when it gets a 429 and retries final segments, and partial results are sent less often (`PARTIAL_INTERVAL_MS=4000`) to stay under the limit.

## A2. PostgreSQL on Neon

1. Create an account at https://neon.tech and create a project (pick a region close to Render's region, e.g. Singapore).
2. Copy the connection string from the dashboard. It looks like `postgresql://user:password@ep-xxx.region.aws.neon.tech/neondb?sslmode=require`.

Tables are created automatically when the backend starts.

## A3. Backend on Render

1. Create an account at https://render.com (sign in with GitHub).
2. New > Web Service, connect the backend GitHub repo.
   - Name: `stt-backend`
   - Region: Singapore (or the one closest to Neon)
   - Root Directory: leave empty if the backend has its own repo, otherwise `backend`
   - Language: Docker
   - Instance Type: Free
3. Environment variables:

| Key                   | Value                                                  |
| --------------------- | ------------------------------------------------------ |
| `NODE_ENV`            | `production`                                           |
| `DATABASE_URL`        | Neon connection string                                 |
| `DB_SSL`              | `true`                                                 |
| `WHISPER_URL`         | `https://api.groq.com/openai`                          |
| `WHISPER_API_KEY`     | Groq API key                                           |
| `WHISPER_MODEL`       | `whisper-large-v3-turbo`                               |
| `WHISPER_HEALTH_PATH` | `/v1/models`                                           |
| `PARTIAL_INTERVAL_MS` | `4000`                                                 |
| `CORS_ORIGINS`        | frontend URL, e.g. `https://stt-frontend.onrender.com` |

4. Create Web Service. Render sets `PORT` itself, the app reads it.
5. Check: `https://stt-backend.onrender.com/api/health` should show `database: true` and `whisper: true`.

Leave the health check path empty in Render settings, so a temporary problem with the speech service doesn't make Render mark the deploy as failed.

## A4. Frontend on Render

1. New > Static Site, frontend repo.
   - Name: `stt-frontend`
   - Root Directory: leave empty if the frontend has its own repo, otherwise `frontend`
   - Build Command: `npm ci && npm run build`
   - Publish Directory: `dist`
2. Environment variables:
   - `VITE_API_URL` = `https://stt-backend.onrender.com`
   - `VITE_WS_URL` = `wss://stt-backend.onrender.com/ws/transcribe`
3. After creating it: Redirects/Rewrites > Add rule
   - Source: `/*`, Destination: `/index.html`, Action: Rewrite
4. If the final frontend URL differs from `CORS_ORIGINS` on the backend, update it there.

## Free tier notes

- Render free web services sleep after 15 minutes without traffic. The first request after that takes about a minute.
- Before a demo, open the backend `/api/health` URL once and wait until both services show `true`.

# Option B: single VM

Backend, PostgreSQL and Whisper run on one VM with Docker Compose. Caddy sits in front and gets an HTTPS certificate automatically. The frontend is deployed separately (see the frontend README).

Only ports 80 and 443 are open to the internet. PostgreSQL and Whisper are reachable only inside the Docker network.

## 1. Create the VM (Oracle Cloud Always Free)

1. Sign up at https://www.oracle.com/cloud/free/ and pick a home region.
2. Compute > Instances > Create instance
   - Image: Ubuntu 22.04 or 24.04
   - Shape: Ampere (VM.Standard.A1.Flex), 4 OCPU, 24 GB RAM
   - Add your SSH public key
3. If you get "out of capacity", try again later or pick a different availability domain.
4. Note the public IP of the instance.

Any other Linux VM with at least 2 CPU and 4 GB RAM (AWS, DigitalOcean, Hetzner...) works the same way.

## 2. Open ports 80 and 443

In Oracle Cloud: Networking > Virtual Cloud Networks > your VCN > Security Lists > Default > Add Ingress Rules

| Source CIDR | Protocol | Port |
| ----------- | -------- | ---- |
| 0.0.0.0/0   | TCP      | 80   |
| 0.0.0.0/0   | TCP      | 443  |

Oracle's Ubuntu images also block these ports in iptables, so open them on the VM too:

```bash
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

## 3. Install Docker

```bash
ssh ubuntu@YOUR_VM_IP
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
exit
```

Log in again so the group change applies.

## 4. Get the code and configure

```bash
git clone https://github.com/YOUR_USERNAME/YOUR_REPO.git
cd YOUR_REPO/backend
cp .env.production.example .env.production
nano .env.production
```

Set:

- `DOMAIN` - a domain pointing to the VM. Without your own domain you can use sslip.io: for IP `140.238.10.20` use `api.140.238.10.20.sslip.io`
- `CORS_ORIGINS` - the frontend URL, e.g. `https://stt-frontend.onrender.com`
- `DB_PASSWORD` - a long random password (`openssl rand -hex 24`)
- `WHISPER_CPU_THREADS` - number of CPU cores of the VM

## 5. Start

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

The first start downloads the Whisper model, which takes a few minutes:

```bash
docker compose -f docker-compose.prod.yml logs -f whisper
```

Check:

```bash
curl https://api.YOUR_VM_IP.sslip.io/api/health
```

It should return `"status":"ok"`.

## 6. Deploy the frontend

Deploy the `frontend` folder as a Render Static Site (see the frontend README) with:

```
VITE_API_URL=https://api.YOUR_VM_IP.sslip.io
VITE_WS_URL=wss://api.YOUR_VM_IP.sslip.io/ws/transcribe
```

If the frontend URL is different from what you put in `CORS_ORIGINS`, update `.env.production` and run the `up -d` command again.

## Updating

```bash
git pull
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

## Troubleshooting

- Health check fails with `whisper: false` - the model is still loading, check the whisper logs.
- Browser says WebSocket blocked or CORS error - `CORS_ORIGINS` must exactly match the frontend URL (with `https://`, without a trailing slash).
- Caddy can't get a certificate - ports 80/443 are not open (step 2), or sslip.io hit the Let's Encrypt rate limit. In that case use a free domain from https://www.duckdns.org pointing to the VM IP.
