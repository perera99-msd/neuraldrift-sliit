# Zentio ERP — Release 3.1 Project Execution Guide

This directory contains the complete source code, **455 automated tests**, benchmark harness, Rank-BM25 knowledge base, and pre-built Next.js 15 static frontend (`web/out/`) for **Zentio ERP (Release 3.1)** by **Team Neural Drift (SLIIT)**.

## Documentation Index

- **Root Release 3.1 Overview, Live URLs, Screenshots & Quickstart:** [`../README.md`](../README.md)
- **Complete System Architecture & 34-Table Reference:** [`../docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md)
- **REST API Reference (14 Routers / 130+ Endpoints):** [`../docs/API_REFERENCE.md`](../docs/API_REFERENCE.md)
- **Multi-Agent Architecture & Mermaid Workflows:** [`../docs/Workflow.md`](../docs/Workflow.md)
- **Technical Specifications, Benchmark Evidence & AI Disclosures:** [`../docs/PROJECT_DETAILS.md`](../docs/PROJECT_DETAILS.md)
- **Free Cloud Deployment & Dual CI/CD Guide:** [`../docs/FREE_CLOUD_DEPLOYMENT.md`](../docs/FREE_CLOUD_DEPLOYMENT.md)
- **Contribution Guidelines & Security Policy:** [`../CONTRIBUTING.md`](../CONTRIBUTING.md) · [`../SECURITY.md`](../SECURITY.md)

## Quick Run Commands (from repository root)

```bash
# Install Python dependencies
pip install -r project/requirements.txt

# Seed 1k deterministic ERP dataset and serve FastAPI + Static Web UI at http://localhost:8000
python project/main.py --seed --serve

# Run CLI demo of Workflows W1, W2, and W3
python project/main.py --demo

# Run locked 90-case 3-repeat benchmark + Suite S5 scalability
python project/main.py --benchmark --repeat 3 --include-s5

# Run standalone Suite S5 scalability (1k / 10k / 100k x 1 / 5 / 20 sessions)
python project/main.py --s5

# Run all 455 automated pytest tests
python -m pytest project/tests -q -p no:cacheprovider
```

## Run via Docker (Single-Port Container)

```bash
docker build -t zentio-erp:local .
docker run -p 8000:8000 --env-file .env.example zentio-erp:local
```
