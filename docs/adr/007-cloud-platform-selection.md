# ADR 007: Cloud Platform Selection for FinanceOS Production Stack

## Status
Accepted (Phase 11)

## Context
FinanceOS has grown into a 5-component Dockerized system:
1. Next.js App Router frontend (`FE/Dockerfile`, standalone Node server)
2. FastAPI async backend (`BE/Dockerfile`, uvicorn)
3. Redis-backed RQ statement processing worker (`BE/Dockerfile`, `rq worker financeos-statements`)
4. Managed **PostgreSQL 16 + `pgvector`**
5. Managed **Redis 7** (AI cache, rate limiting, and RQ broker)

We need a managed cloud deployment platform for a solo production engineer that supports long-lived background workers, native `pgvector` on PostgreSQL 16, managed Redis, zero-ops TLS/DNS, GitHub CI/CD deploy hooks, and predictable early-stage cost.

## Options Considered
1. **Render (Selected Blueprint: `render.yaml`)**:
   - Services: `Basic-256mb` Managed Postgres 16 with `pgvector` (`$7/mo`), Managed Redis Free/Starter (`$0–$10/mo`), `Starter` Docker web services for Frontend (`$7/mo`), Backend (`$7/mo`), and Background Worker (`$7/mo`).
   - Total estimated fixed infra: **`~$28–$38/mo`** (`$29/mo` baseline in unit economics).
2. **Fly.io (Containers + Managed Postgres / Upstash Redis)**:
   - Low-latency multi-region Firecracker microVMs (`~$5–$15/mo` across 3 VMs + Postgres volume), great control, scales to zero optionally.
   - Trade-off: Managed Postgres failover/upgrades and Redis add operational CLI management (`flyctl`) vs. one-click blueprint.
3. **Vercel (Frontend) + Railway (Backend + Worker + Postgres + Redis)**:
   - Polished developer UX on Next.js, usage-based pricing (`~$15–$30/mo`).
   - Trade-off: Splitting FE onto Vercel and BE/Worker onto Railway duplicates secret management and adds cross-origin/cookie proxy edge cases unless routed cleanly.
4. **AWS (ECS Fargate + RDS Postgres + ElastiCache + ALB + ECR)**:
   - Enterprise-grade VPC isolation, IAM, KMS, Multi-AZ RDS.
   - Trade-off: Baseline ALB + NAT Gateway + RDS + ElastiCache easily costs `$80–$150+/mo` and adds significant Terraform/VPC DevOps overhead explicitly deferred by Roadmap v3.

## Trade-offs
| Criterion | Render (`render.yaml`) | Fly.io | AWS (ECS + RDS) |
| :--- | :--- | :--- | :--- |
| **Background Worker + API + Postgres + Redis in 1 IaC file** | Native (`render.yaml`) | Requires multiple `fly.toml` + Upstash | Complex (Terraform / CDK) |
| **`pgvector` Support Out of the Box** | Included on PostgreSQL 16 | Included (`fly pg` / Supabase) | Included on RDS 16 |
| **Zero-Downtime Deploys & Rollbacks** | Built-in health-gated `/health` swap + commit rollback | Built-in machine rolling swap | Blue/green ALB setup |
| **Monthly Baseline Cost (5 services)** | **`~$29/mo`** | `~$20–$35/mo` | `$85–$150+/mo` |

## Decision
We choose **Render** defined declaratively in [render.yaml](file:///home/daryl/AI_Engineering/finance-os/render.yaml), paired with GitHub Actions ([.github/workflows/ci.yml](file:///home/daryl/AI_Engineering/finance-os/.github/workflows/ci.yml)) for automated testing, image validation, `/health`-gated staging rollout, and production promotion.

## Consequences & Triggers to Revisit
- **Simplicity & Cost**: All 5 containers/datastores sit behind internal networking with zero Kubernetes/Terraform boilerplate (`~$29/mo` baseline infrastructure + `~$4–$8.50/mo` AI spend at 1,000 DAU depending on Redis cache hit rate).
- **Triggers to switch platforms**:
  1. **Edge latency requirements across West Africa / Europe** -> move frontend/API to **Fly.io** regional VMs closer to users.
  2. **Enterprise compliance / private VPC / KMS / SOC2** -> migrate to **AWS ECS + RDS + ElastiCache** once revenue justifies dedicated DevOps investment.
