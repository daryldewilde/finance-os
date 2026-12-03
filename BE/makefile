.PHONY: help install run db-up db-down test lint format

PYTHON ?= .venv/bin/python
PIP ?= $(PYTHON) -m pip
HOST ?= 0.0.0.0
PORT ?= 8000

help:
	@echo "Available targets:"
	@echo "  make install   - create venv and install project dependencies"
	@echo "  make db-up     - start PostgreSQL via Docker Compose"
	@echo "  make run       - run the FastAPI app with uvicorn"
	@echo "  make db-down   - stop PostgreSQL containers"
	@echo "  make test      - run tests"
	@echo "  make lint      - run lint checks"
	@echo "  make format    - format code"

install:
	python3 -m venv .venv
	$(PIP) install --upgrade pip
	$(PIP) install -e .
	$(PIP) install pytest ruff

run:
	$(PYTHON) -m uvicorn main:app --host $(HOST) --port $(PORT) --reload

db-up:
	docker compose up -d postgres_db

db-down:
	docker compose down

test:
	$(PYTHON) -m pytest -q

lint:
	$(PYTHON) -m ruff check .

format:
	$(PYTHON) -m ruff format .
