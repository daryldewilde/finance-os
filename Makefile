.DEFAULT_GOAL := help

.PHONY: help infra-up infra-down be worker fe docker-up docker-down health test fe-check fe-build check eval-rag eval-agent eval-security drill-redis

BE_PYTHON ?= BE/.venv/bin/python
BE_UVICORN ?= BE/.venv/bin/uvicorn
BE_RQ ?= BE/.venv/bin/rq
BE_PYTEST ?= BE/.venv/bin/pytest
REDIS_URL ?= redis://127.0.0.1:6379/0
BE_HOST ?= 127.0.0.1
BE_PORT ?= 8000
COMPOSE_ENV := $(if $(wildcard BE/.env),--env-file BE/.env,$(if $(wildcard FE/.env),--env-file FE/.env,))

help:
	@echo "FinanceOS — Available make targets:"
	@echo ""
	@echo "Local Dev (Infra in Docker, Hot Reload on Host):"
	@echo "  make infra-up      - start Postgres (pgvector) & Redis in Docker"
	@echo "  make be            - start FastAPI backend on $(BE_HOST):$(BE_PORT)"
	@echo "  make worker        - start RQ background statement worker"
	@echo "  make fe            - start Next.js frontend dev server"
	@echo "  make infra-down    - stop Docker Compose services"
	@echo ""
	@echo "Full Docker Stack:"
	@echo "  make docker-up     - build and start all 5 Docker Compose services"
	@echo "  make docker-down   - stop all Docker Compose services"
	@echo ""
	@echo "Verification & Labs:"
	@echo "  make health        - check backend /health endpoint"
	@echo "  make test          - run backend pytest suite"
	@echo "  make fe-check      - run frontend ESLint and TypeScript typecheck"
	@echo "  make fe-build      - run frontend Next.js production build"
	@echo "  make check         - run backend tests + frontend lint/typecheck"
	@echo "  make eval-rag      - run live RAG evaluation lab (phase 8)"
	@echo "  make eval-agent    - run live LangGraph agent verification lab (phase 9)"
	@echo "  make eval-security - run live OWASP security red-team lab (phase 10)"
	@echo "  make drill-redis   - run live Redis outage & recovery drill (phase 12)"

infra-up:
	docker compose up -d --wait postgres redis

infra-down:
	docker compose down

be:
	$(BE_UVICORN) main:app --app-dir BE --host $(BE_HOST) --port $(BE_PORT) --reload

worker:
	PYTHONPATH=BE $(BE_RQ) worker financeos-statements --url $(REDIS_URL)

fe:
	npm --prefix FE run dev

docker-up:
	docker compose $(COMPOSE_ENV) up --build

docker-down:
	docker compose down

health:
	curl -fsS http://$(BE_HOST):$(BE_PORT)/health && echo ""

test:
	$(BE_PYTEST) -v BE/tests/

fe-check:
	npm --prefix FE run lint
	FE/node_modules/.bin/next typegen FE
	FE/node_modules/.bin/tsc -p FE/tsconfig.json --noEmit

fe-build:
	npm --prefix FE run build

check: test fe-check

eval-rag:
	$(BE_PYTHON) BE/labs/phase8_rag_eval.py

eval-agent:
	$(BE_PYTHON) BE/labs/phase9_agent_verification.py

eval-security:
	$(BE_PYTHON) BE/labs/phase10_security_redteam.py

drill-redis:
	$(BE_PYTHON) BE/labs/phase12_redis_outage_drill.py
