# 星课 StarClass · Docker 部署说明

Self-hosted management system for training and fitness studios — Express + SQLite API and Vue 3 + Element Plus web console in one container.

## Quick Start (Docker Compose)

> **Recommended**: Run [`../deploy/deploy.sh`](../deploy/deploy.sh) from the repo root to automatically generate `JWT_SECRET`, build, start, initialize the DB, and optionally enable automatic HTTPS (`--host app.yourdomain.com`).

Manual steps if you prefer running `docker compose` directly:

```sh
git clone https://github.com/Hoodas101/starclass.git && cd starclass

# 1. Configure environment
cp .env.example .env
echo "JWT_SECRET=$(openssl rand -hex 32)" >> .env
echo "NODE_ENV=production" >> .env

# 2. Build & start
docker compose up -d --build

# 3. Initialize database (optional: run db/seed.js for demo data)
docker compose exec app node db/init.js
```

Open <http://localhost:3001> (health check: `GET /api/health`).

## Volumes & Backups

- `backend/uploads` and `/data` (SQLite database) are persisted in Docker volumes across rebuilds.
- Scheduled backups write to `/data/backups` inside the `data` volume. For disaster recovery, configure `BACKUP_OFFSITE_DIR` in `docker-compose.yml` to mirror snapshots to a host directory, or copy them out via `docker compose cp app:/data/backups .`.

## Key Environment Variables

| Variable | Purpose |
|---|---|
| `JWT_SECRET` | JWT signing secret (required; 32+ random bytes) |
| `DB_PATH` | SQLite path inside the container (default: `/data/data.db`) |
| `NODE_ENV` | Set to `production` to serve built assets and enforce secret checks |

See [`.env.example`](.env.example) for all options.
