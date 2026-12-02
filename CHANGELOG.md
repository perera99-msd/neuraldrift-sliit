# Changelog

All notable changes to **Zentio ERP** are documented in this file.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Added
- Standard open-source repository documentation: `LICENSE` (MIT), `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `CHANGELOG.md`, and GitHub PR/Issue templates.
- Comprehensive REST API specification in `docs/API_REFERENCE.md` covering all 14 FastAPI routers (130+ endpoints).

### Changed
- Aligned `docs/ARCHITECTURE.md`, `docs/PROJECT_DETAILS.md`, `docs/Workflow.md`, `docs/FREE_CLOUD_DEPLOYMENT.md`, `project/README.md`, and root `README.md` with exact Release 3.1 live deployments, 34 verified ORM table names, and dual CI/CD pipelines.

### Fixed
- Fixed UTC vs. `Asia/Colombo` midnight date mismatch in `project/tests/test_po_management.py` (`date_from` filter) so CI never flakes between 00:00 and 05:30 Sri Lanka time.

---

## [3.1.0] — 2026-11-29

### Added
- **Live Dual-Cloud Production Deployments:**
  - Primary hosting on **Azure Container Apps** (`East Asia`, `ZentioERP-RG`, Port `8000`) automated via `.github/workflows/deploy-azure.yml` and Docker Hub (`dimalshxperera/zentio-erp`).
  - Secondary hosting on **Render Free Web Service** via `render.yaml` and optional deploy hook in `.github/workflows/ci-cd.yml`.
- **Free GitHub Actions CI/CD Pipeline (`.github/workflows/ci-cd.yml`):**
  - 455-test Python 3.11 suite + core import check.
  - Next.js 15 static export build verification (`project/web/out/index.html`).
  - Cross-platform (Linux LF / Windows CRLF) 90-case locked benchmark SHA-256 integrity gate.
- **Free Cloud Deployment Guide (`docs/FREE_CLOUD_DEPLOYMENT.md`)** covering Render + Neon PostgreSQL, Azure for Students, and Vercel Hobby notes.
- Project walkthrough demonstration video (`project-demo.mp4`).

### Fixed
- Isolated `LOGIN_EMAIL_ENABLED="true"` inside `project/tests/test_auth_login_email.py` for clean CI test runs.
- Updated Admin demo portal quick-login credentials (`rootadmin` / `demo123`) and fixed signup form static viewport sizing.

---

## [3.0.0] — 2026-11-29

### Added
- **34-Table Full Enterprise ERP Expansion:** Added full Purchasing Suite (Supplier Bills, Return Notes, PO Draft Backups), Multi-Warehouse & Transfers, Sales Suite (Customers, Quotations, Sales Orders, Invoices, Customer Returns), and HR Suite (Departments, Attendance, Leave Requests).
- **Bot-First AI Store Team Showcase (`AiAgentsHub.tsx`):** Character-driven workspaces for **Nova**, **Pip**, **Atlas**, and **Sage**, plus side-by-side Multi-Agent vs. Single-Agent live comparison (`POST /api/agent/compare`).
- **Universal AI & ERP Search (`Ctrl+K`, `GET /api/search`):** Instant cross-module search across items, categories, suppliers, employees, sales/POs, and assigned bots.
- **2-Part Dual-Scope Enterprise RBAC:** Main Zentio Admin exclusive `System & Traces` + RBAC Part 1 (`Roles & Permissions` with manual overrides) and Customer Entity Admin RBAC Part 2 (`Team & Seat Quotas`). Cashiers scoped to **Sage** in UI while backend POS/W1 logic runs silently.
- **SaaS Tenant Full CRUD & Monthly Auto-Billing (`project/erp/routers/saas.py`):**
  - Full Admin CRUD with immutable `tenant_demo` protection (`400 PROTECTED_PLATFORM_TENANT`).
  - WhatsApp Bank Deposit (`+94 76 605 5480`) receipt upload, admin slip lightbox review, and 1-click `+1 month` approval.
  - Automatic overdue suspension (`403 TENANT_SUSPENDED`) when `next_payment_due_at` passes unpaid.
  - Tenant `Settings` workspace (`TenantSettingsWorkspace.tsx`) and PayHere MD5 checkout/IPN webhook scaffold.
- **Redesigned Executive Consoles:** Light-glass `Overview`, `Reports & Analytics` studio (interactive charts, CSV & A4 print), `SaaS Tenants` console, and visual `System & Traces` architecture/failover diagnostics.
- **Expanded Test Suite:** Grown to **455 passing automated Pytest tests**.

---

## [1.0-frozen] — 2026-11-24

### Added
- Locked 90-case comparative benchmark suite (`S1`–`S4`, SHA-256: `56930919052bbb3328be524ca3d5fe6cc4a30c5b06207299207b6853e45dc99e`).
- 3-repeat Multi-Agent vs. Single-Agent vs. Human Baseline evaluation harness and Suite S5 (`1k`/`10k`/`100k` × `1`/`5`/`20` concurrent sessions) scalability runner.
- 10-slot multi-key LLM failover chain (`Gemini`, `Groq`, `OpenRouter` + `rule_fallback`) and 3-tier database failover (`Neon PostgreSQL -> Local SQLite -> DB_FAIL`).
- Colombo-time (`Asia/Colombo`, `UTC+05:30`) SMTP login notification alerts and X-Printer 80mm/58mm thermal POS receipts.

---

## [0.5-mvp] — 2026-11-22

### Added
- Initial deterministic LangGraph orchestrator (`StateGraph`, `MemorySaver`, `interrupt()` approval gate) coordinating `pos_agent`, `db_agent`, and `help_agent`.
- Guarded tool layer: SQLGlot AST read-only SQL guard, Pandas/SciPy analytics, dry-run action interceptor, Rank-BM25 knowledge retriever, and `@register_tool` plugin registry.
- Single-port FastAPI + Next.js 15 static export architecture (`project/web/out/` served on Port `8000`).
