# Deployment & Rollback Runbook (CI/CD Pipeline Walkthrough)

## 1. Pipeline Overview ([.github/workflows/ci.yml](file:///home/daryl/AI_Engineering/finance-os/.github/workflows/ci.yml))

Every pull request and push to `main` executes:
1. **`frontend`**: `npm ci` → `npm run lint` → `npx tsc -p tsconfig.json --noEmit` → `npm run build` (verifies Next.js `standalone` production bundle).
2. **`backend`**: `uv sync --frozen` → `py_compile` across all modules → `pytest -v tests/` → static secret grep guard across code and docs.
3. **`docker`** (`needs: [frontend, backend]`): `docker compose config -q` + builds both `BE/Dockerfile` and `FE/Dockerfile` to catch broken Docker layers before deploy.
4. **`deploy-staging`** (on `main` push): calls `RENDER_STAGING_DEPLOY_HOOK`, then polls `$STAGING_API_URL/health` up to 60s until Postgres & Redis report healthy (`HTTP 200`).
5. **`deploy-production`** (`needs: deploy-staging`, protected `production` GitHub environment): triggers `RENDER_PROD_DEPLOY_HOOK` and verifies `$PROD_API_URL/health`.

## 2. What Happens If Deploy Fails Halfway?

- **Case A — New Backend Container Fails `/health` (Broken migration, missing env var, bad startup)**:
  - Render keeps the *previous* healthy container receiving traffic while the new container fails `healthCheckPath: /health`. Zero downtime occurs if `/health` fails fast; CI's smoke check exits non-zero so `deploy-production` never triggers automatically after a broken staging deploy.
- **Case B — Partial Rollout or Post-Deploy Bug Passes `/health` (e.g., runtime error on upload or high 5xx rate)**:
  1. **Confirm impact**: Check `GET /metrics` (`requests.error_rate_percent`, `db_errors`, `statements.encoding_sanitized_count`) and server logs filtering by `X-Request-ID`.
  2. **Immediate Code Rollback** (faster than debugging forward in prod):
     - In Render Dashboard (or Render CLI), click **Rollback to Previous Healthy Deploy** on `financeos-backend`, `financeos-worker`, and `financeos-frontend`, OR revert the offending PR on GitHub (`git revert <sha> && git push origin main`) so CI builds and deploys the clean commit.
  3. **Verify recovery**: Poll `GET /health` (`status: "ok"`), verify 5xx error rate returns to `0%` on `GET /metrics`, and confirm RQ queued uploads continue draining safely without duplicates (idempotent worker design in [BE/worker.py](file:///home/daryl/AI_Engineering/finance-os/BE/worker.py)).
- **Case C — Schema Change Already Ran Before Failure**:
  - FinanceOS uses additive, backward-compatible DDL in [BE/main.py](file:///home/daryl/AI_Engineering/finance-os/BE/main.py) (`ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`). Never drop or rename active columns in the same deploy as app code so the previous release keeps running cleanly during an instant rollback.
