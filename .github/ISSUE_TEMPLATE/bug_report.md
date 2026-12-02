---
name: Bug Report
about: Report a reproducible bug in Zentio ERP backend, frontend, AI agents, or CI/CD
title: "[BUG] "
labels: bug
---

## Bug Description
A clear and concise description of what went wrong.

## Steps to Reproduce
1. Role / account used (e.g., `Cashier`, `Manager`, `Admin`, tenant ID)
2. Endpoint, UI screen, or CLI command executed
3. Input payload or prompt sent
4. Actual error / behavior observed

## Expected Behavior
What you expected to happen instead.

## Environment
- **Host:** Local (`localhost:8000`) / Azure Container Apps / Render
- **Database Tier:** Neon PostgreSQL / Local SQLite
- **LLM Mode:** Live Multi-Key / Offline Rule Fallback
- **OS & Python/Node Version:** e.g., Windows 11 / Ubuntu 24.04, Python 3.11

## Logs / Screenshots
Paste sanitized stack traces or `/api/health` output (never include API keys or passwords).
