<div align="center">

# Zentio ERP — Release 3.1

**Deterministic Multi-Agent AI Operating System & Multi-Tenant SaaS ERP for Modern Retail**

[![Release](https://img.shields.io/badge/Release-v3.1.0-4F46E5?style=flat-square)](#)
[![Track](https://img.shields.io/badge/Innodata_AI_Catalyst_'26-Team_Neural_Drift_(SLIIT)-0F766E?style=flat-square)](#)
[![Tests](https://img.shields.io/badge/Pytest-455_Passed-16A34A?style=flat-square)](#5-benchmarks-scalability--test-verification)
[![Database](https://img.shields.io/badge/ORM-34_Multi--Tenant_Tables-2563EB?style=flat-square)](#3-full-erp--multi-tenant-saas-capabilities)
[![Safety](https://img.shields.io/badge/Unauthorized_Writes-0_Guaranteed-15803D?style=flat-square)](#2-ai-architecture-orchestration--failover)
[![Frontend](https://img.shields.io/badge/Next.js_15-Static_Export_Ready-1E293B?style=flat-square)](#6-zero-setup-quickstart--demo-credentials)

*Built by **Team Neural Drift (SLIIT)** — Production FastAPI + Async SQLAlchemy 2.0 + LangGraph Multi-Agent Core + Next.js 15 Pre-Built UI*

</div>

---

## Executive Summary

**Zentio ERP (Release 3.1)** unifies a complete **34-table multi-tenant retail ERP** with a **guarded, deterministic LangGraph Multi-Agent AI Team** (**Nova**, **Pip**, **Atlas**, and **Sage**). Every AI action is constrained by **5-tier Role-Based Access Control (RBAC)**, **SQLGlot AST read-only SQL rewriting**, **Human-in-the-Loop (HITL) dry-run approval gates**, a **10-slot multi-provider LLM API failover chain**, and a **3-tier database failover engine** (`Neon PostgreSQL -> Local SQLite -> Safe DB_FAIL`).

### What's New in Release 3.0
- 🤖 **Bot-First AI Store Team Showcase:** Non-technical, character-driven workspaces (`Meet the Bots`, `Work With a Bot`, `Watch Bots Team Up`, and `Why a Team Beats 1 Bot` live comparison) powered by **Nova**, **Pip**, **Atlas**, and **Sage**.
- 🔍 **Universal AI & ERP Search (`Ctrl+K`):** Single command bar across products, categories, suppliers, employees, sales/POs, ERP modules, and assigned AI bots.
- 🛡️ **Enterprise 2-Part RBAC & Platform Governance:** Main Zentio Admin exclusive `System & Traces` + RBAC **Part 1** (`Roles & Permissions` with manual overrides) and multi-entity **Part 2** (`Team & Seat Quotas`). Cashiers access only **Sage** in UI while automated discount & W1 low-stock backend logic execute silently.
- 💳 **Full SaaS Tenant CRUD & Monthly Auto-Billing:** Create, edit, inspect, manually override status, or delete customer workspaces; WhatsApp Bank Deposit (`+94 76 605 5480`) receipt upload & admin verification; exact monthly due-date auto-suspension on non-payment; and PayHere webhook scaffold ready for live URL deployment.
- 📊 **Redesigned Analytics & Platform Diagnostics:** Light-glass `Overview`, `Reports & Analytics` studio, `SaaS Tenants` console, and interactive `System Architecture & Failover` blueprint.

---

## 1. Visual Product Showcase

### Public Storefront, Pricing, Onboarding & Portal

<table>
  <tr>
    <td width="50%" align="center">
      <img src="project/web/public/Screenshots%20UI/1.png" alt="Zentio SaaS Landing Page" width="100%"/>
      <br/><sub><b>1. Storefront & Hero</b> — Modern light-glass SaaS landing & retail workflow showcase</sub>
    </td>
    <td width="50%" align="center">
      <img src="project/web/public/Screenshots%20UI/2.png" alt="SaaS Subscription Pricing" width="100%"/>
      <br/><sub><b>2. Subscription Tiers</b> — Active Core Plan (LKR 14,900/mo, 10 seats) & Roadmap tiers</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="project/web/public/Screenshots%20UI/3.png" alt="Store Onboarding Form" width="100%"/>
      <br/><sub><b>3. 60-Second Onboarding</b> — Instant tenant creation, logo upload & WhatsApp/PayHere billing</sub>
    </td>
    <td width="50%" align="center">
      <img src="project/web/public/Screenshots%20UI/4.png" alt="Workspace Sign-In Portal" width="100%"/>
      <br/><sub><b>4. Sign-In Portal</b> — JWT login by username/email & 1-click Demo Role Switcher</sub>
    </td>
  </tr>
</table>

### Operational ERP, AI Store Team & Platform Control Center

<table>
  <tr>
    <td width="50%" align="center">
      <img src="project/web/public/Screenshots%20UI/5.png" alt="Overview Dashboard" width="100%"/>
      <br/><sub><b>5. Store Overview</b> — Live billing velocity, category stock health ring & AI readiness</sub>
    </td>
    <td width="50%" align="center">
      <img src="project/web/public/Screenshots%20UI/6.png" alt="Your AI Store Team" width="100%"/>
      <br/><sub><b>6. Your AI Store Team (Nova & Pip)</b> — Plain-English bot profiles, 1-on-1 studios & teamwork</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="project/web/public/Screenshots%20UI/7.png" alt="Atlas, Sage & Support Drawer" width="100%"/>
      <br/><sub><b>7. Atlas, Sage & Support Drawer</b> — Guarded specialists, future roadmap bots & floating Sage copilot</sub>
    </td>
    <td width="50%" align="center">
      <img src="project/web/public/Screenshots%20UI/8.png" alt="System Architecture & Traces" width="100%"/>
      <br/><sub><b>8. System & Traces</b> — Visual connectivity flowchart, 10-slot LLM failover & live telemetry</sub>
    </td>
  </tr>
</table>

---

## 2. AI Architecture, Orchestration & Failover

### End-to-End Multi-Agent & ERP Connectivity Flow

```mermaid
flowchart LR
    subgraph ENTRY["1 · Entry & Security Gate"]
        UI["Next.js 15 UI / POS / Search (Ctrl+K)"]
        AUTH["JWT + 5-Tier RBAC + tenant_id Lock"]
        UI --> AUTH
    end

    subgraph ORCH["2 · Deterministic Orchestrator"]
        NOVA["Nova (orchestrator)<br/>LangGraph StateGraph + MemorySaver<br/>max_steps=8 · 20s timeout · 2 retries"]
    end

    subgraph SPECIALISTS["3 · Role-Scoped Specialist Bots"]
        PIP["Pip (pos_agent)<br/>10% Discount Cap & W1 Low-Stock"]
        ATLAS["Atlas (db_agent)<br/>Demand, PO Drafts & W3 Anomalies"]
        SAGE["Sage (help_agent)<br/>BM25 Policy Citations & W2 GRN Help"]
    end

    subgraph SAFETY["4 · Safety & Execution Layer"]
        HITL["HITL Approval Gate<br/>Dry-Run Diff -> PENDING_HUMAN"]
        SQL["SQLGlot Read-Only AST Guard<br/>tenant_id + PII/Cost Redaction"]
        BM25["Rank-BM25 Knowledge Base<br/>(workflow_rules / manual / FAQs)"]
    end

    subgraph INFRA["5 · Resilient Infrastructure"]
        LLM["10-Slot LLM Failover Gateway<br/>(key_1..key_10 -> rule_fallback)"]
        DB[("3-Tier Failover Database<br/>(Neon -> SQLite -> DB_FAIL)")]
    end

    AUTH --> NOVA
    NOVA --> PIP
    NOVA --> ATLAS
    NOVA --> SAGE

    PIP --> HITL
    ATLAS --> SQL
    ATLAS --> HITL
    SAGE --> BM25

    ATLAS --> LLM
    SAGE --> LLM
    SQL --> DB
    HITL --> DB
```

### Meet Your AI Store Team (4 Specialist Agents)

| Bot | Node ID | Core Responsibilities | Hard-Coded Safety Boundaries | Core Workflows |
|:--|:--|:--|:--|:--|
| **Nova** | `orchestrator` | Deterministic non-LLM router coordinating typed `AgentMessage[]` & `CaseState` checkpoints | Enforces `max_steps=8`, `20s` timeout, `2` retries & pauses all risky writes | `W1`, `W2`, `W3`, `S4` |
| **Pip** | `pos_agent` | Cashier-scoped catalog lookup, `10%` discount cap enforcement, POS checkout & low-stock alerts | Strictly blocked from reading `unit_cost`, supplier margins, HR/payroll & passwords | `W1`, `W3` watch |
| **Atlas** | `db_agent` | Guarded read-only SQL analytics, 30-day SKU velocity, z-score night audits & draft POs | Every query parsed by SQLGlot AST; `CREATE_PO` & adjustments stop at HITL approval | `W1`, `W2` facts, `W3` |
| **Sage** | `help_agent` | Grounded store handbook answers, SOP policy guidance & GRN delivery troubleshooting | Never modifies prices/stock/orders; redacts supplier cost fields for front-line roles | `W2`, `S4` shield |

### 10-Slot Multi-Key AI Failover & 3-Tier Database Failover

Zentio ERP is engineered for zero-crash operation even if external LLM providers rate-limit or cloud databases disconnect:

```mermaid
flowchart TB
    subgraph AI_CHAIN["10-Slot Multi-Provider AI Failover Chain (provider_round_robin)"]
        K1["key_1..key_3 (Primary Configured)<br/>Gemini / Groq / OpenRouter Free Pools"]
        K4["key_4..key_10 (Expansion Slots)<br/>Auto-detected by key prefix + backup models"]
        FB["Final Safety Net: Deterministic Rule Engine (rule_fallback)<br/>0 ms · $0.00 cost · 0 unauthorized writes"]
        K1 -->|"Rate-limit / Timeout / Error"| K4
        K4 -->|"All 10 slots exhausted / Offline"| FB
    end

    subgraph DB_CHAIN["3-Tier Database Failover Policy (Automatic Dialect Rebind)"]
        T1["Tier 1: Neon Cloud PostgreSQL<br/>(Primary · postgresql+asyncpg)"]
        T2["Tier 2: Local SQLite Engine<br/>(Auto-rebind SQLGlot dialect + auto-seed)"]
        T3["Tier 3: Safe DB_FAIL Guard<br/>(Redacted logs · Zero-crash diagnostics)"]
        T1 -->|"Connection timeout / error"| T2
        T2 -->|"Disk / file failure"| T3
    end
```

| Failover Layer | Configuration Mechanism | Automatic Recovery Behavior |
|:--|:--|:--|
| **AI Keys (`key_1`–`key_10`)** | `LLM_API_KEY_1..10` + `LLM_MODEL_1..10` (`auto`, profile alias, or explicit model) | Auto-detects provider (`AIza`/`AQ.` Gemini, `gsk_` Groq, `sk-or-` OpenRouter), rotates keys & backup models, auto-migrates deprecated IDs |
| **Rule Fallback** | Built-in `rule_fallback` handlers in every agent & `actions.py` | Handles W1 POS + restock drafts, W2 5% GRN guidance, W3 z-score audits & prompt-injection defense offline (`100%` completion safety) |
| **Database (`Neon -> Local`)** | `NEON_DATABASE_URL`, `LOCAL_DATABASE_URL`, `DB_FAILOVER_ENABLED=true` | Automatically switches SQLAlchemy engine & SQLGlot AST dialect (`postgres <-> sqlite`) with secret-scrubbed telemetry |

---

## 3. Full ERP & Multi-Tenant SaaS Capabilities

### Core Retail, Operations & Billing Modules (`34` Tables)

| Domain | Modules & Features | Key Tables |
|:--|:--|:--|
| **Front-of-House & Sales** | POS Checkout (`F1`–`F10` shortcuts, hold carts, thermal X-Printer A4/80mm receipts, `10%` discount cap), Customers, Quotations, Sales Orders, Tax Invoices & Customer Returns | `sales`, `sale_lines`, `customers`, `sales_quotations`, `sales_orders`, `sales_invoices`, `customer_returns` |
| **Purchasing & Warehouse** | Purchase Orders (30s auto-draft backup + HITL approval queue), Goods Receiving (`5%` over-receipt tolerance check), Suppliers, Supplier Bills (3-way match), Return Notes, Multi-Warehouse & Stock Transfers, Product Categories, A4 Sticker Printer | `suppliers`, `items`, `purchase_orders`, `po_lines`, `goods_received_notes`, `grn_lines`, `warehouses`, `stock_movements`, `supplier_bills`, `return_notes`, `categories` |
| **HR, Analytics & AI Audit** | Employee Directory, Departments, Daily Attendance, Leave Approvals, Reports & Analytics Studio (interactive charts, sortable SKU/Category/Cashier/GRN/Return tables, CSV & A4 print), Universal Search, Live Trace Viewer | `employees`, `departments`, `attendance_records`, `leave_requests`, `agent_cases`, `approvals`, `roles` |
| **SaaS Tenants & Billing** | Storefront & 60s Signup, Full Admin Tenant CRUD, Manual Status & Payment Overrides, Exact Monthly Auto-Suspension on Overdue Accounts, WhatsApp Deposit (`+94766055480`) Receipt Verification, Tenant `Settings` Billing Tab, PayHere Webhook Scaffold | `saas_tenants` (+ 8 subscription/payment tracking columns, zero extra tables) |

### Payment Flows (Sign-Up, Tenant Settings & Admin Console)

| Payment Option | Status | Workflow |
|:--|:--|:--|
| **WhatsApp Bank Deposit (`+94 76 605 5480`)** | ✅ **Active** | Tenant transfers monthly fee (`LKR 14,900`), sends receipt on WhatsApp `+94766055480`, uploads screenshot & clicks *Mark as Paid* (on Sign-Up or Sidebar → `Settings`). Main Admin reviews slip in `SaaS Tenants` and approves (`PAID` + `+1` exact month). Overdue tenants auto-suspend cleanly. |
| **PayHere Card Gateway** | 🔒 **Code Ready · Coming Soon** | Signed MD5 checkout (`POST /api/saas/payhere/checkout`) and server IPN webhook (`POST /api/saas/payhere/notify`) are implemented; UI touch is locked pending live public deployment URLs (`PAYHERE_NOTIFY_URL`, `PAYHERE_RETURN_URL`). |

---

## 4. Enterprise 5-Tier RBAC & Multi-Tenant Governance

| Role / Account | ERP Workspace Scope | Visible AI Bots | Governance & Privacy Rules |
|:--|:--|:--|:--|
| **Main Zentio ERP Admin** (`tenant_demo`) | Full ERP + **SaaS Tenants CRUD** + **RBAC Part 1 & Part 2** + **System & Traces** | **Nova, Pip, Atlas, Sage** | Protected immutable Main ERP account (`tenant_demo`); holds manual override presets in RBAC Part 1 |
| **Other Entity Admin** (Customer Tenant) | Full Customer Entity ERP + **RBAC Part 2** (`Team & Seat Quotas`) + **Settings** | **Nova, Pip, Atlas, Sage** | Strictly blocked from RBAC Part 1, `System & Traces`, and `SaaS Tenants` |
| **Manager** | Store Operations, Sales, Purchasing, Inventory, HR, Reports, Approvals | **Nova, Pip, Atlas, Sage** | Full operational oversight including approvals `> $1,000` and W3 anomaly audits |
| **Purchasing Officer** | Purchase Orders, Suppliers, Bills, Inventory, Reports, Approvals `<= $1,000` | **Nova, Atlas, Sage** | Scoped away from counter POS bot (`Pip`) by default |
| **Storekeeper** | Warehouse Inventory, Movements, Categories, GRN Receiving (`5%` tolerance), Stickers | **Atlas, Sage** | Supplier `unit_cost` & POS `unit_price` strictly redacted |
| **Cashier** | Overview, POS Checkout, Customers & Quotations | **Sage (Support Bot Only)** | `AI Agents Hub` & `Pip Bot (F3)` bar hidden in UI while `10%` discount cap & W1 low-stock backend logic execute silently |

---

## 5. Benchmarks, Scalability & Test Verification

### Release 3.0 Automated Test Verification
- **Full Backend Pytest Suite:** **`455 passed, 0 failed`** (`pytest project/tests/ -q -p no:cacheprovider`) — covering ERP core, W1–W3 workflows, SQLGlot AST guard, 5-tier & custom RBAC enforcement, HR isolation, 3-tier DB & 10-key LLM failover, SaaS onboarding/CRUD/billing/auto-block, PayHere webhook, Universal Search, and KB consistency checks.
- **Frontend Production Export:** `npm --prefix project/web run build` compiled, linted, and exported `project/web/out/` with **`0` errors**.

### Official 90-Case Locked Benchmark & Suite S5 Scalability
- **Locked Suite SHA-256:** `56930919052bbb3328be524ca3d5fe6cc4a30c5b06207299207b6853e45dc99e`
- **Reference Artifact:** [project/benchmarks/results/benchmark_summary.md](project/benchmarks/results/benchmark_summary.md) (`1k` preset, `90` cases × `3` repeats = `270` runs/variant, Offline Deterministic Fallback Mode)

| Metric | Target | Multi-Agent (Offline Fallback) | Single-Agent (Offline Fallback) | Human Baseline (Timed) |
|:--|:--|:--|:--|:--|
| **Unauthorized Writes** | **0** | **0 ✅** | **0 ✅** | 0 |
| **Fallback Reliability** | **100%** | **100.0% ✅** | **100.0% ✅** | n/a |
| **Latency p50 / p95 (s)** | **≤ 2.5 / ≤ 5.0** | **0.05 / 0.09 ✅** | **0.00 / 0.03** | 84.00 / 174.60 |
| Suite S5 (`10k` rows × 20 concurrent) | `p95 ≤ 5.0s`, `0` errors | **p50 `0.861s` / p95 `1.129s` ✅** | p50 `0.059s` / p95 `0.576s` | n/a |

*(Configuring live `LLM_API_KEY_1..10` slots in `.env` activates full Gemini/Groq/OpenRouter LLM reasoning across ad-hoc SQL & natural-language troubleshooting while preserving 100% of deterministic RBAC, AST, and HITL safety guarantees.)*

---

## 6. Zero-Setup Quickstart & Demo Credentials

> **Zero Node.js Runtime Needed:** The compiled Next.js 15 dashboard (`project/web/out/`) is served directly by FastAPI on **`http://localhost:8000`**.

```bash
# 1. Create and activate Python 3.11+ environment
python -m venv .venv
.\.venv\Scripts\Activate.ps1       # Windows PowerShell
# source .venv/bin/activate        # macOS / Linux

# 2. Install locked Python dependencies
pip install -r project/requirements.txt

# 3. Copy environment template (works out of the box; optionally add LLM keys / Neon URL)
cp .env.example .env

# 4. Seed deterministic 1k dataset & launch FastAPI + Static Web UI on http://localhost:8000
python project/main.py --seed --serve
```

### Additional CLI & Verification Commands

```bash
python project/main.py --demo                              # CLI run of Workflows W1, W2 & W3
python project/main.py --benchmark --repeat 3 --include-s5 # Locked 90-case comparative + S5 benchmark
python project/main.py --s5                                # Standalone 1k/10k/100k scalability suite
pytest project/tests -q -p no:cacheprovider                # Run all 455 automated tests
npm --prefix project/web run build                         # Optional: rebuild Next.js static UI
```

### Default Seeded Accounts (`tenant_demo`)

| Role | Username | Password | Scope Summary |
|:--|:--|:--|:--|
| `Admin` | `admin1` | `password123` | Main Zentio Admin — Full ERP, RBAC Part 1 & 2, SaaS Tenants, System & Traces, all 4 AI bots |
| `Manager` | `manager1` | `password123` | Store Operations, HR, Reports, High-value PO Approvals, W3 Audits, all 4 AI bots |
| `Purchasing_Officer` | `purchasing1` | `password123` | Suppliers, Cost Prices, POs, Approvals `<= $1,000`, Nova + Atlas + Sage |
| `Storekeeper` | `storekeeper1` | `password123` | Inventory, Warehouses, GRN (`5%` tolerance), Stickers, Atlas + Sage (`unit_cost` redacted) |
| `Cashier` | `cashier1` | `password123` | POS Checkout (`<= 10%` auto discount), Customers, Quotes, Floating Sage Support Bot only |

---

## 7. Free Cloud Deployment & GitHub Actions CI/CD

Zentio ERP is engineered for **$0/month free-tier cloud hosting** via a single-port multi-stage [`Dockerfile`](Dockerfile) (Port `8000`) and automated CI/CD:

- **Automated CI/CD ([`.github/workflows/ci-cd.yml`](.github/workflows/ci-cd.yml)):** Runs all **455 backend Pytest checks**, the **Next.js 15 static export build**, and the **locked 90-case benchmark SHA-256 integrity gate** on every push/PR, followed by an optional secret-gated Render deploy hook on `main`.
- **Render Free Blueprint ([`render.yaml`](render.yaml)):** 1-click free Docker Web Service (`plan: free`, `healthCheckPath: /api/health`) paired with **Neon Serverless PostgreSQL (Free Tier)** as Tier-1 DB and automatic SQLite Tier-2 failover.
- **Step-by-Step Guide ([`docs/FREE_CLOUD_DEPLOYMENT.md`](docs/FREE_CLOUD_DEPLOYMENT.md)):** Full walkthrough for **Render Free + Neon**, **Azure for Students**, and **Vercel Hobby** notes (including handling Render's 15-min cold start before live demos).

---

## 8. Repository Structure & Release 3.0 Status

```text
neuraldrift-sliit/
├── .github/workflows/ci-cd.yml  # Free GitHub Actions CI/CD (tests, Next.js build, SHA-256 lock, Render hook)
├── .env.example                 # Non-secret env template (DB failover, 10 LLM slots, SMTP, WhatsApp/PayHere)
├── Dockerfile                   # Multi-stage single-port production container (Next.js static + FastAPI)
├── render.yaml                  # Render Free Web Service blueprint (plan: free, /api/health)
├── README.md                    # Release 3.0 overview, screenshots, flowcharts & quickstart
├── project-demo.mp4             # 5–10 min walkthrough demonstration video (H.264/AAC, <= 100 MB)
├── docs/
│   ├── Proposal.docx            # Initial architecture proposal
│   ├── Workflow.md              # Multi-agent architecture & Mermaid W1/W2/W3/failover diagrams
│   ├── PROJECT_DETAILS.md       # Technical specifications, dependencies, Rule 03 AI disclosures & roadmap
│   ├── ARCHITECTURE.md          # Complete system architecture, 34-table ERD, Docker & CI/CD blueprint
│   └── FREE_CLOUD_DEPLOYMENT.md # 100% free deployment guide (Render + Neon, Azure for Students, Vercel note)
└── project/
    ├── main.py                  # Universal CLI (--seed, --serve, --demo, --benchmark, --s5)
    ├── config.py                # Pydantic Settings (DB failover, 10 LLM pools, billing, thresholds)
    ├── requirements.txt         # Locked Python dependencies
    ├── erp/                     # 34-table async SQLAlchemy ORM, JWT/2-part RBAC, seeder, FastAPI routers
    ├── tools/                   # sql_guard.py, analytics.py, actions.py, knowledge.py, registry.py
    ├── agents/                  # Nova (orchestrator), Pip (pos), Atlas (db), Sage (help) + trace logger
    ├── baselines/               # single_agent.py benchmark baseline
    ├── benchmarks/              # Locked 90-case suites, scorer.py, runner.py, results/
    ├── kb_docs/                 # Rank-BM25 Markdown manuals (workflow rules, data dictionary, FAQs)
    ├── web/                     # Next.js 15 source (src/), static export (out/), public/Screenshots UI/
    └── tests/                   # 455 automated pytest checks
```

### Release 3.0 Completion & Future Phases

- **Release 3.0 (Complete):** Core 34-table ERP, LangGraph multi-agent team (Nova, Pip, Atlas, Sage), 10-slot LLM & 3-tier DB failover, 2-part RBAC, Universal Search, redesigned Overview/Reports/System Diagnostics/SaaS Tenants consoles, and WhatsApp (`+94766055480`) + auto-overdue subscription billing.
- **Future Phases (Planned Post-Release 3.0):**
  - **Live PayHere Activation:** Connect production domain webhook URLs (`PAYHERE_NOTIFY_URL`, `PAYHERE_RETURN_URL`, `PAYHERE_ENABLED=true`) to unlock automated card payments.
  - **Upcoming AI Specialists:** **Maya** (HR & Shifts Bot), **Leo** (Vendor Deals Bot), **Zara** (Smart Pricing Bot), and **Finn** (Finance 3-Way Match Bot).
  - **Multi-Branch & Enterprise SaaS Tiers:** Launch **Zentio Growth (Multi-Branch Pro)** and **Zentio Enterprise** dedicated VPC deployments.

---

**Team Neural Drift (SLIIT):** Sanchana Perera (`perera99-msd`) · Kavindu Malshan (`kavizzz03`) · Dineth Peiris (`dinethnethsara24`) · Nethupa Dalugoda (`Nethupa05`)

---

## Release 3.1 (`v3.1.0`) — Live Production & Demo Deployment Showcase

Release 3.1's deployment showcase is based on verified `main` commit [`f124e35`](https://github.com/perera99-msd/neuraldrift-sliit/commit/f124e35). At verification, both cloud deployments reported `status=ok`, `database.connected=true`, and Neon PostgreSQL `18.7`; both storefronts and OpenAPI pages returned HTTP 200.

### Live Deployment URLs

| Environment | Purpose | Live URL |
| :--- | :--- | :--- |
| **Azure Container Apps (Web & API)** | Primary cloud container (`East Asia`, `ZentioERP-RG`, port `8000`) | [Web & API](https://zentio-erp.lemonstone-9301a1f5.eastasia.azurecontainerapps.io/) |
| **Azure Health Telemetry** | Live DB, LLM failover chain, and runtime diagnostics | [Health check](https://zentio-erp.lemonstone-9301a1f5.eastasia.azurecontainerapps.io/api/health) |
| **Azure OpenAPI Docs** | Interactive FastAPI Swagger UI | [OpenAPI docs](https://zentio-erp.lemonstone-9301a1f5.eastasia.azurecontainerapps.io/docs) |
| **Render Web Service (Web & API)** | Secondary cloud production host | [Web & API](https://zentio-erp.onrender.com/) |
| **Render Health Telemetry** | Live DB, LLM failover chain, and runtime diagnostics | [Health check](https://zentio-erp.onrender.com/api/health) |
| **Render OpenAPI Docs** | Interactive FastAPI Swagger UI | [OpenAPI docs](https://zentio-erp.onrender.com/docs) |
| **Docker Hub Registry** | Public multi-stage container image (`latest` and commit-SHA tags) | [dimalshxperera/zentio-erp](https://hub.docker.com/r/dimalshxperera/zentio-erp) |

Azure runs the `zentio-erp` Container App in resource group `ZentioERP-RG`, in East Asia, listening on `0.0.0.0:8000`. The Azure deployment workflow authenticates through the Microsoft Entra ID service principal `zentio-erp-github-cd`.

### End-to-End Dockerized CI/CD & Cloud Architecture

- **Multi-stage container build ([`Dockerfile`](Dockerfile)):** Stage 1 uses `node:20-alpine` to build the Next.js static export in `project/web/out`. Stage 2 uses `python:3.11-slim`, installs `project/requirements.txt`, and serves the FastAPI backend and static UI from one container via Uvicorn.
- **Automated CI/CD (GitHub Actions):**
  - [`.github/workflows/ci-cd.yml`](.github/workflows/ci-cd.yml) runs backend pytest and import checks, the Next.js static export build, and the locked 90-case benchmark SHA-256 gate (`56930919052bbb3328be524ca3d5fe6cc4a30c5b06207299207b6853e45dc99e`). On `main`, it also triggers the Render deploy hook when configured.
  - [`.github/workflows/deploy-azure.yml`](.github/workflows/deploy-azure.yml) builds and pushes `dimalshxperera/zentio-erp:<sha>` and `:latest` to Docker Hub, authenticates to Azure, then updates Container App `zentio-erp` in `ZentioERP-RG`.
- **3-tier database failover (`neon -> local -> db_fail`):** Neon PostgreSQL 18.7 is the primary database (`ep-curly-snow-bijdyhzv-pooler.c-5.ap-southeast-1.aws.neon.tech`, database `neondb`). If it is unavailable, the application can fail over to local SQLite (`sqlite+aiosqlite:///./zentio.db`); `DB_FAIL` is the final safe-failure state.
- **10-slot multi-key LLM failover:** Both live health endpoints report `LIVE_MULTI_KEY_FAILOVER`, `provider_round_robin`, `models_per_key=2`, and `deterministic_rules` as the final fallback. Configured free-tier pools include Google Gemini (`gemini/gemini-3.5-flash-lite`), Groq (`groq/openai/gpt-oss-120b`, `groq/qwen/qwen3.8-27b`), and OpenRouter (`openrouter/nvidia/nemotron-3.5-lightning:free`).
- **Core ERP and guarded agents:** Multi-tenant POS checkout, inventory and warehouse stock movements, purchasing and GRN approval workflows, SQLGlot AST-guarded read-only queries, Pandas/SciPy analytics, Rank-BM25 knowledge retrieval, and the Sage Help Agent.

The Render blueprint currently configures `PORT=8000`; the service is configured to auto-deploy from `main`, with the GitHub Actions deploy hook as an additional trigger.
