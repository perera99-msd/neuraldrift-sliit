# Zentio ERP — Release 3.0 Project Execution Guide

This directory contains the complete source code, **455 automated tests**, benchmark harness, knowledge base, and pre-built Next.js 15 static frontend (`web/out/`) for **Zentio ERP (Release 3.0)** by **Team Neural Drift (SLIIT)** (Innodata AI Catalyst '26 — University Track).

For full visual product screenshots, Mermaid architecture/failover flowcharts, benchmark tables, and Rule 03 AI disclosures, see:
- Root Release 3.0 Overview, Screenshots & Quickstart: [../README.md](../README.md)
- Multi-Agent Architecture & Mermaid Workflows: [../docs/Workflow.md](../docs/Workflow.md)
- Technical Specifications, 34-Table Schema & AI Disclosures: [../docs/PROJECT_DETAILS.md](../docs/PROJECT_DETAILS.md)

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
pytest project/tests -q -p no:cacheprovider
```
