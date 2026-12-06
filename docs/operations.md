# Local operations

Copy `.env.example` to `.env`, then run `docker compose up --build`. API health: http://localhost:8000/health/live and readiness: /health/ready. MinIO console: http://localhost:9001.

## Migrations
Run `docker compose run --rm api alembic upgrade head` after adding migrations. No domain tables exist yet; create migrations as models are introduced.

## Backup and restore (local development)
Backup: `docker compose exec -T db pg_dump -U movingon movingon > movingon.sql`. Restore into an empty local database: `docker compose exec -T db psql -U movingon movingon < movingon.sql`. Back up production database and object storage separately using provider snapshots/versioning and test restores before launch. Local volumes are development persistence, not production backups.
