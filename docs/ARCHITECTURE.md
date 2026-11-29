# Zentio ERP — Complete System Architecture & Engineering Blueprint

**Team Neural Drift (SLIIT)** | **Innodata AI Catalyst '26 (University Track)**  
**Platform Version:** `Release 3.0` | **Branch:** `main` / `develop` | **Test Coverage:** `455 passed, 0 failed`  
**Benchmark Suite SHA-256:** `56930919052bbb3328be524ca3d5fe6cc4a30c5b06207299207b6853e45dc99e`  
**Database Model:** `34 Production ORM Tables` (Multi-Tenant SaaS + Full Enterprise Suite)

---

## Executive Summary & Design Philosophy

Zentio ERP is a commercial-grade, single-port, full-stack multi-agent ERP and SaaS retail platform. It blends deterministic transactional accounting (5% GRN over-receipt caps, atomic stock movement logs, dry-run approval gates) with a resilient autonomous AI agent collective (LangGraph state machines, 10-slot multi-key LLM failover, SQLGlot AST guards).

This document serves as the **authoritative system architecture specification** for software architects, DevOps engineers, and deployment planners. It details every layer, interface, security boundary, database schema, and operational lifecycle required to deploy, scale, and automate Zentio ERP via GitHub Actions CI/CD.

```mermaid
flowchart TD
    subgraph ClientLayer ["Client & Edge Layer"]
        B["Modern Web Browser / POS Terminal"]
        M["Mobile Barcode Scanner / Tablet"]
    end

    subgraph ContainerBoundary ["Single-Port Container Boundary (Port 8000)"]
        direction TB
        subgraph FrontendEngine ["Frontend Presentation Layer"]
            UI["Next.js 15 Static Single-Page App\n(HTML5, React 19, Tailwind, Framer Motion)"]
            ASSETS["Static Assets, Avatars & Icons\n(/_next/*, /Screenshots UI/*, /agents/*)"]
        end

        subgraph ReverseProxyFastAPI ["FastAPI Core Application Server"]
            STATIC_MOUNT["StaticFiles Mount (/)"]
            CORS["CORS & Request Middleware"]
            HEALTH["Diagnostics & Health Router\n(/api/health, /api/system/diagnostics)"]
            ROUTERS["11 Modular REST Routers\n(/api/auth, /api/pos, /api/inventory, /api/purchasing,\n/api/sales, /api/rbac, /api/saas, /api/agent, /api/search)"]
        end

        subgraph SecurityLayer ["Security & RBAC Enforcement"]
            JWT_GUARD["JWT Bearer Authenticator\n(HS256, 12h Expiry, Colombo SMTP Alerts)"]
            RBAC_CORE["2-Part Dual-Scope RBAC Engine\n(Platform Admin vs Tenant Admin; 5 Base Roles)"]
            SQL_GUARD["SQLGlot AST Query Guard\n(Read-Only AST Rewriter, Column Masking, Tenant Injection)"]
        end

        subgraph AgentOrchestration ["Autonomous Multi-Agent Subsystem"]
            ORCH["Deterministic LangGraph Orchestrator\n(StateGraph, MemorySaver Checkpointer, Watchdog)"]
            PIP["Pip — POS & Checkout Copilot"]
            NOVA["Nova — Stock & Inventory Controller"]
            SAGE["Sage — ERP Guidance & Knowledge Advisor"]
            ATLAS["Atlas — Enterprise DB & System Analyst"]
            GATE["Human-in-the-Loop Approval Gate\n(LangGraph interrupt, Dry-Run Diffs)"]
            LLM_FAILOVER["10-Slot Multi-Key LLM Failover Engine\n(Gemini 3.5 Flash Lite default, Groq, OpenRouter)"]
        end

        subgraph DataAccessLayer ["Data Persistence & Storage"]
            ORM["SQLAlchemy 2.0 Async Session Factory"]
            DB_FAILOVER["3-Tier Database Failover Engine\n(Tier-1: Neon PostgreSQL -> Tier-2: SQLite -> Tier-3: DB_FAIL)"]
            JSONL_LOGS["Append-Only Audit & Telemetry Stores\n(logs/traces.jsonl, logs/login_emails.jsonl, logs/saas_payment_proofs)"]
        end
    end

    subgraph ExternalServices ["External Infrastructure & Gateways"]
        NEON[("Neon Serverless PostgreSQL\n(Primary Cloud DB)")]
        GEMINI_API["Google Gemini API Cloud\n(gemini-3.5-flash-lite / 3.8-flash)"]
        GROQ_API["Groq Cloud LLM\n(Fast Fallback Models)"]
        OPENROUTER_API["OpenRouter Free Pool\n(Secondary Model Fallback)"]
        SMTP_SERVER["Enterprise SMTP Gateway\n(Colombo UTC+05:30 Sign-In Alerts)"]
        PAYHERE["PayHere Payment Gateway Sandbox\n(Merchant MD5 Verified IPN)"]
    end

    B -->|HTTP/HTTPS Port 8000| STATIC_MOUNT
    M -->|REST API Port 8000| ROUTERS
    STATIC_MOUNT --> UI
    UI -->|REST / JSON Calls| ROUTERS
    ROUTERS --> CORS --> JWT_GUARD --> RBAC_CORE
    ROUTERS --> SQL_GUARD
    ROUTERS --> ORCH
    ORCH --> PIP & NOVA & SAGE & ATLAS
    PIP & NOVA & SAGE & ATLAS --> GATE
    PIP & NOVA & SAGE & ATLAS --> LLM_FAILOVER
    LLM_FAILOVER --> GEMINI_API & GROQ_API & OPENROUTER_API
    ROUTERS & GATE --> ORM --> DB_FAILOVER
    DB_FAILOVER -->|Primary TLS Connection| NEON
    DB_FAILOVER -->|Emergency Fallback| DataAccessLayer
    JWT_GUARD --> SMTP_SERVER
    ROUTERS --> PAYHERE
```

---

## 1. High-Level Component & Layer Architecture

### 1.1 Single-Port Containerization Topology
Zentio ERP compiles into a self-contained runtime requiring **exactly one open inbound port** (`8000` by default, or configurable via `PORT` / `ZENTIO_SERVE_PORT`):
- **Frontend Layer**: Next.js 15 statically compiled (`project/web/out/`) mounted by FastAPI at `/` via starlette `StaticFiles(html=True)`.
- **Backend API Layer**: FastAPI served via Uvicorn under the `/api/*` path prefix.
- **Interactive Documentation**: Swagger UI served at `/docs` and OpenAPI JSON schema at `/openapi.json`.
- **Catch-All 404 Guard**: Non-existent `/api/*` routes are intercepted and returned as structured JSON 404 errors, preventing accidental HTML index injection into API consumers.

### 1.2 Technology Stack Matrix
| Domain | Technology / Library | Version / Runtime | Architectural Purpose |
| :--- | :--- | :--- | :--- |
| **Backend Runtime** | Python | `3.11+` | Async core server runtime |
| **API Framework** | FastAPI | `0.115+` | High-throughput asynchronous REST gateway |
| **ASGI Web Server** | Uvicorn | `0.32+` | Production ASGI event-loop runner |
| **ORM / Data Layer** | SQLAlchemy | `2.0+ (asyncio)` | Asynchronous data modeling with portable SQLite/Postgres dialect |
| **PostgreSQL Driver** | `asyncpg` | `0.30+` | High-performance binary asynchronous PG wire driver |
| **SQLite Driver** | `aiosqlite` | `0.20+` | Zero-configuration local async failover driver |
| **SQL AST Security** | SQLGlot | `26.0+` | Complete AST SQL parsing, validation, rewriting, and role isolation |
| **Agent State Engine** | LangGraph | `0.2.50+` | StateGraph workflow orchestration with pause/resume interrupts |
| **Agent State Store** | `langgraph.checkpoint.memory` | In-Memory / Hybrid | State persistence across conversational multi-turn sessions |
| **LLM Gateway** | LiteLLM | `1.52+` | Unified multi-provider abstraction supporting 10-key rotation |
| **Information Retrieval** | `rank-bm25` | `0.2.2+` | In-memory tokenized BM25 knowledge search across markdown docs |
| **Frontend Framework** | Next.js | `15.3.x` | React 19 single-page static export (`output: 'export'`) |
| **UI Styling** | Tailwind CSS | `3.4.x` | Utility-first light-glass executive theme design system |
| **Component Icons** | Lucide React | `0.460+` | Comprehensive clean iconography |
| **Animation Engine** | Framer Motion | `11.11+` | Hardware-accelerated UI transitions and toast alerts |

---

## 2. Multi-Tenant Enterprise Data Architecture (34 ORM Tables)

Every database table in Zentio ERP implements strict multi-tenancy via an indexed `tenant_id` column. The schema is 100% dialect-portable across PostgreSQL (production Neon serverless) and SQLite (emergency local failover), featuring idempotent column migrations at startup.

```mermaid
erDiagram
    SAAS_TENANTS ||--o{ EMPLOYEES : "provisions"
    SAAS_TENANTS ||--o{ ITEMS : "owns catalog"
    SAAS_TENANTS ||--o{ PURCHASE_ORDERS : "issues"
    SAAS_TENANTS ||--o{ GOODS_RECEIVED_NOTES : "receives"
    SAAS_TENANTS ||--o{ SALES : "processes"
    SAAS_TENANTS ||--o{ AGENT_CASES : "logs"

    EMPLOYEES ||--o{ SALES : "cashier records"
    EMPLOYEES ||--o{ PURCHASE_ORDERS : "purchaser creates"
    ROLES ||--o{ EMPLOYEES : "assigns permissions"
    
    ITEMS ||--o{ PO_LINES : "ordered in"
    ITEMS ||--o{ GRN_LINES : "received in"
    ITEMS ||--o{ SALE_LINES : "sold in"
    ITEMS ||--o{ STOCK_MOVEMENTS : "tracks changes"
    
    PURCHASE_ORDERS ||--o{ PO_LINES : "contains"
    PURCHASE_ORDERS ||--o{ GOODS_RECEIVED_NOTES : "fulfilled by"
    GOODS_RECEIVED_NOTES ||--o{ GRN_LINES : "contains"
    
    SALES ||--o{ SALE_LINES : "contains"
    SALES_INVOICES ||--o{ SALES_INVOICE_LINES : "details"
    
    AGENT_CASES ||--o{ APPROVALS : "triggers"
    AGENT_CASES ||--o{ AGENT_TRACES : "emits"
```

### Table Directory by Business Domain

#### 1. Platform Governance & SaaS Lifecycle (3 Tables)
1. `saas_tenants`: Tenant identifier, business legal name, contact email, phone, address, status (`ACTIVE`, `PENDING_APPROVAL`, `SUSPENDED`, `REJECTED`), subscription tier, base package limits (`max_cashiers`, `max_managers`, etc.), `billing_status` (`TRIAL`, `PAID`, `OVERDUE`, `EXEMPT`), `billing_plan`, `monthly_fee_lkr`, `next_payment_due_at`, `payment_method`, and admin review notes.
2. `saas_payment_proofs`: Storage for manual bank deposit slips submitted via WhatsApp flow (`bank_ref`, `slip_image_url`, `whatsapp_phone`, `review_status`, `reviewed_by`).
3. `platform_audit_logs`: Immutable security ledger for multi-tenant provisioning, status changes, and administrative actions.

#### 2. Authentication & Dynamic RBAC (3 Tables)
4. `employees`: User master record (`username`, `email`, `password_hash`, `role` enum, `assigned_role` foreign key, `tenant_id`, `is_active`).
5. `roles`: Granular custom roles table with base role inheritance (`name`, `description`, `base_role`, `is_system`, `tasks_json`).
6. `role_task_assignments`: Task permission mapping linking granular capability keys to specific system or custom roles.

#### 3. Multi-Agent AI Subsystem & Approvals (3 Tables)
7. `agent_cases`: Persisted LangGraph blackboard containing conversational history, active agent nodes, dry-run diffs, and execution status (`OPEN`, `IN_PROGRESS`, `PENDING_HUMAN`, `COMPLETED`, `FAILED`).
8. `approvals`: Human-in-the-loop review queue rows holding JSON-serialized proposed action parameters, evidence rationales, reviewing user ID, and decision timestamps (`PENDING`, `APPROVED`, `REJECTED`).
9. `agent_traces`: Append-only execution trace entries capturing tool call telemetry, latency, token consumption, and model routing metadata.

#### 4. Master Item Catalog & Multi-Warehouse Logistics (5 Tables)
10. `items`: Central SKU registry (`sku`, `name`, `category_id`, `unit_price`, `unit_cost`, `stock_qty`, `reorder_point`, `lead_time_days`, `is_active`).
11. `item_categories`: Hierarchical merchandise categories for stock organization and tax classification.
12. `suppliers`: Verified vendor directory (`supplier_code`, `name`, `email`, `lead_time_days`, `rating`, `payment_terms`).
13. `warehouses`: Physical and logical distribution centers (`code`, `name`, `location`, `capacity_sqft`, `is_active`).
14. `warehouse_bins`: Granular aisle, shelf, and bin tracking coordinates within warehouses.

#### 5. Purchasing & Inbound Supply Chain Suite (8 Tables)
15. `purchase_orders`: Inbound procurement headers (`po_number`, `supplier_id`, `status`, `total_amount`, `expected_delivery_date`).
16. `po_lines`: Line-item SKU breakdown (`po_id`, `item_id`, `quantity_ordered`, `unit_price`, `total_price`).
17. `supplier_quotations`: Price quotes solicited from suppliers during procurement tenders.
18. `quotation_lines`: Specific unit pricing offered by suppliers during bidding.
19. `goods_received_notes`: Physical receipt inspection records (`grn_number`, `po_id`, `warehouse_id`, `received_by`, `received_at`).
20. `grn_lines`: Inbound unit counts received with strict 5% over-receipt tolerance checking.
21. `supplier_returns`: Outbound debit notes and return authorizations for damaged or non-conforming items.
22. `supplier_return_lines`: Specific items returned to suppliers with credit reconciliation status.

#### 6. Inventory Movements & Stock Control Suite (5 Tables)
23. `stock_movements`: Append-only, double-entry inventory audit ledger tracking all quantity deltas (`movement_type`: `SALE`, `GRN`, `ADJUSTMENT`, `RETURN`, `TRANSFER`).
24. `stock_adjustments`: Manager-authorized stock count reconciliations and shrinkage write-offs.
25. `stock_adjustment_lines`: Individual SKU variance lines within an adjustment voucher.
26. `stock_transfers`: Inter-warehouse or inter-branch inventory transfer transit vouchers.
27. `stock_transfer_lines`: Units transferred between source and destination warehouses.

#### 7. Sales, POS Checkout & Customer CRM Suite (7 Tables)
28. `customers`: Retail loyalty profiles, commercial accounts, credit limits, and contact information.
29. `sales`: Retail point-of-sale checkout transactions (`sale_number`, `cashier_id`, `payment_method`, `tendered_amount`, `change_due`, `card_bank`, `card_last4`, `card_approval_code`, `is_voided`).
30. `sale_lines`: Individual basket SKUs sold (`sale_id`, `item_id`, `quantity`, `unit_price`, `discount_pct`, `line_total`).
31. `sales_quotations`: Outbound formal estimates and commercial pro-forma offers for B2B clients.
32. `sales_quotation_lines`: Line items detailed in outbound sales quotations.
33. `sales_invoices`: Official tax invoices generated for commercial B2B settlement.
34. `sales_invoice_lines`: Detailed line items and applicable tax brackets on commercial invoices.

---

## 3. High-Availability 3-Tier Database Failover Engine

To guarantee zero downtime during cloud outages, network partitions, or database connection pool exhaustion, Zentio ERP embeds an automated 3-tier database fallback controller in `project/erp/database.py`:

```mermaid
flowchart TD
    START(["System Boot / Health Probe"]) --> TIER1{"Tier 1: Connect to Primary Cloud DB\n(NEON_DATABASE_URL / asyncpg)"}
    TIER1 -->|Success (Latency < 2000ms)| ACTIVE_PG["Active State: NEON_POSTGRESQL\n(Full Multi-Tenant Production Mode)"]
    TIER1 -->|Connection Timeout / DNS Error / TLS Failure| TIER2_CHECK{"DB_FAILOVER_ENABLED == true?"}
    
    TIER2_CHECK -->|Yes| TIER2["Tier 2: Bind to Local SQLite Engine\n(data/zentio.db / aiosqlite)"]
    TIER2 --> INIT_SQLITE["Execute Idempotent Schema Migrations\nEnable PRAGMA foreign_keys = ON"]
    INIT_SQLITE --> SEED_CHECK{"DEMO_MODE == true?"}
    SEED_CHECK -->|Yes| AUTO_SEED["Auto-seed 1k Benchmark Dataset\n(1,090 Rows + Ground-Truth Anomalies)"]
    SEED_CHECK -->|No| ACTIVE_SQLITE["Active State: LOCAL_SQLITE_FALLBACK\n(Read/Write Standalone Emergency Mode)"]
    AUTO_SEED --> ACTIVE_SQLITE
    
    TIER2_CHECK -->|No| TIER3["Tier 3: DB_FAIL State\n(FastAPI /api/health returns HTTP 503)"]
    TIER2 -->|Disk I/O Error / Permissions Error| TIER3
```

- **Tier 1 (Neon Cloud PostgreSQL)**: High-concurrency production tier using `asyncpg` with connection pooling (`pool_size=10`, `max_overflow=20`, `pool_recycle=300`, `pool_pre_ping=True`).
- **Tier 2 (Local SQLite)**: Activated automatically if Tier 1 fails during startup or runtime health validation. Applies foreign key pragmas and idempotently provisions the full 34-table schema.
- **Tier 3 (`DB_FAIL`)**: Safe lockdown state. Prevents data corruption; returns structured error payloads and sets HTTP 503 on `GET /api/health?strict=true`.

---

## 4. Multi-Agent AI Subsystem & 10-Slot Failover Architecture

Zentio ERP features four specialized autonomous agents orchestrated by a deterministic LangGraph state machine (`project/agents/orchestrator.py`):

```mermaid
flowchart LR
    subgraph AgentsCollective ["Zentio Autonomous AI Collective"]
        PIP["Pip (POS & Checkout)\n• Fast SKU lookup\n• Discount policy cap (<10%)\n• Low-stock W1 alert trigger"]
        NOVA["Nova (Stock & Inventory)\n• 5% GRN over-receipt guard\n• Variance analysis\n• Velocity & reorder math"]
        SAGE["Sage (Knowledge & Guide)\n• BM25 manual search\n• Policy troubleshooting\n• Safe SOP citations"]
        ATLAS["Atlas (DB & Analytics)\n• SQLGlot AST guarded SQL\n• Off-hours anomaly audit\n• Dry-run PO proposal"]
    end

    USER_QUERY(["User / Cashier Query"]) --> ROUTER{"Deterministic Orchestrator Router\n(Zero-LLM Intent Classification)"}
    ROUTER -->|Checkout / Barcode| PIP
    ROUTER -->|GRN / Over-receipt| NOVA
    ROUTER -->|How-to / SOP Guide| SAGE
    ROUTER -->|SQL / Audit / Trends| ATLAS

    PIP -->|Stock <= Reorder Point| W1_EVENT["W1 Event Triggered"]
    W1_EVENT --> ATLAS
    ATLAS -->|Propose PO| GATE{"LangGraph interrupt()\nApproval Gate"}
    GATE -->|Manager Approves| EXECUTE["Atomic DB Write via actions.py"]
```

### 4.1 Agent Role Matrix
| Agent Name | Avatar Identifier | Focus Domain | Key Guarded Tools & Capabilities |
| :--- | :--- | :--- | :--- |
| **Pip** | `bot_pip.jpg` | POS, Checkout, Front-of-House | Barcode resolution, price check, discount policy verification (`<=10%`), atomic bill settlement, X-Printer thermal receipt generation. |
| **Nova** | `bot_nova.jpg` | Stock Control, GRN, Inbound Logistics | GRN receipt tolerance check (`<=5%`), SKU lead time tracking, warehouse bin verification, inventory variance analysis. |
| **Sage** | `bot_sage.jpg` | Knowledge Base, User Guidance, Policies | Rank-BM25 retrieval over 4 markdown manuals, procedural citations, role-safe guidance with zero cost leakage. |
| **Atlas** | `bot_atlas.jpg` | Analytics, SQL, System Diagnostics | SQLGlot AST guarded read-only SQL, off-hours shrinkage audit (`00:00-05:00 UTC`), 30-day velocity calculation, dry-run `CREATE_PO` synthesis. |

### 4.2 10-Slot Multi-Key LLM Failover Engine
Located in `project/agents/llm_client.py` and configured in `project/config.py`:
- **Chained Redundancy**: Scans `LLM_API_KEY_1` through `LLM_API_KEY_10`.
- **Default Production Model**: `gemini/gemini-3.5-flash-lite` (providing ultra-fast <1.2s inference and high tokens-per-minute quota).
- **Two-Level Tiered Recovery**:
  1. **Level 1 (Model Fallback)**: If a provider returns `503 Service Unavailable`, `404 Not Found`, or `502 Bad Gateway`, the client automatically switches to a backup model under the **same API key**.
  2. **Level 2 (Key Slot Failover)**: If a slot hits `429 Rate Limit`, quota exhaustion, or authentication expiry, the client immediately switches to the **next API key slot**.
- **Deterministic Offline Fallback**: If all 10 slots are exhausted or offline, the orchestrator gracefully switches to rule-based deterministic synthesis, guaranteeing **zero crashes and zero unauthorized writes**.

---

## 5. Security, RBAC & Data Isolation Architecture

### 5.1 2-Part Dual-Scope RBAC Architecture
Zentio ERP separates platform governance from tenant administration:
1. **Part 1 — Platform System Admin (Zentio Main Entity)**:
   - Full access to **SaaS Tenants Lifecycle Console** (create, approve, suspend, delete customer workspaces).
   - Access to **System Diagnostics & Traces** (live LLM key health, failover stats, database latency).
   - Platform tenant `tenant_demo` is strictly **immutable** (`400 PROTECTED_PLATFORM_TENANT` on any deletion or status mutation).
2. **Part 2 — Tenant Company Admin (Customer Business Entity)**:
   - Access restricted strictly to the tenant's own commercial workspace.
   - Capability to manage internal company employees, create custom roles, configure cashier permissions, and view tenant billing settings.
   - Strict tenant isolation: Cannot view, access, or query other customer tenants.

### 5.2 5 Built-In System Base Roles
- **Cashier**: Access limited to POS Checkout terminal, own receipts, and public item catalogs (strictly masks item `unit_cost`).
- **Storekeeper**: Access limited to Goods Received Notes (GRN) and warehouse stock (strictly masks procurement `unit_price`).
- **Purchasing Officer**: Full access to Purchase Orders, suppliers, and quotation management.
- **Manager**: Authority to review dry-run approvals, execute stock adjustments, view shrinkage analytics, and inspect reports.
- **Admin**: Complete administrative control within the workspace.

### 5.3 SQLGlot AST Query Guard
Located in `project/tools/sql_guard.py`:
- Parses every LLM-generated SQL query into a Concrete Syntax Tree (AST).
- **Blocks Destructive Statements**: Explicitly rejects `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `TRUNCATE`, `PRAGMA`, and multi-statement queries.
- **Tenant Isolation Injection**: Dynamically traverses the AST and injects `tenant_id = '<current_tenant>'` into every `FROM`, `JOIN`, subquery, and Common Table Expression (CTE).
- **Column Masking**: Blocks access to `password_hash` across all roles; blocks `unit_cost` for Cashiers and Storekeepers.
- **Query Clamping**: Enforces an upper limit of `LIMIT <= 200` to prevent memory exhaustion.

### 5.4 Colombo-Time Login Email Notifications
Located in `project/erp/email_service.py`:
- Dispatches secure HTML + plain-text sign-in notifications on every user login.
- Formatted in Sri Lanka Standard Time (`Asia/Colombo`, `UTC+05:30`).
- Implements graceful fallback to append-only JSONL logging (`logs/login_emails.jsonl`) if SMTP credentials are not configured.

---

## 6. SaaS Subscription Lifecycle & Monthly Auto-Billing

Zentio ERP includes an end-to-end multi-tenant subscription engine:
- **Sign-Up Onboarding (`SaasOnboardingForm.tsx`)**: Self-service workspace creation with initial admin credential setup.
- **WhatsApp Bank Deposit (`+94 76 605 5480`)**:
  - Customers deposit monthly subscription fees (Default: LKR 14,900 / month).
  - Customers upload deposit slips via the portal and notify via WhatsApp.
  - Platform Admin reviews slip in the **SaaS Tenants Console** and approves with 1 click (`POST /api/saas/tenants/{id}/approve-payment`), extending access by `+30 days`.
- **PayHere Automated Card Gateway**:
  - Merchant-signed checkout generation (`POST /api/saas/payhere/checkout`).
  - Secure IPN Webhook (`POST /api/saas/payhere/notify`): Verifies PayHere MD5 checksum and automatically marks tenant `PAID`, incrementing `next_payment_due_at` with zero human delay.
- **Automated Overdue Suspension**:
  - Middleware inspects `next_payment_due_at` on every login.
  - If payment is overdue, tenant status transitions to `SUSPENDED` / `OVERDUE` and user login is rejected with `403 TENANT_SUSPENDED`.

---

## 7. Containerization & Deployment Architecture

### 7.1 Multi-Stage Production Dockerfile Blueprint
The project root contains a hardened, two-stage Dockerfile designed for minimal image footprint and fast startup:

```dockerfile
# Stage 1: Build Next.js 15 Static Single-Page UI
FROM node:20-alpine AS frontend-builder
WORKDIR /build/web
COPY project/web/package.json project/web/package-lock.json ./
RUN npm ci --prefer-offline
COPY project/web ./
RUN npm run build

# Stage 2: Production Python 3.11 Runtime
FROM python:3.11-slim AS production-runtime
WORKDIR /app
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PORT=8000 \
    APP_ENV=production

# Install system dependencies & security updates
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Install Python backend dependencies
COPY project/requirements.txt ./project/requirements.txt
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r project/requirements.txt

# Copy application backend source
COPY project ./project
COPY docs ./docs

# Copy compiled frontend static export from Stage 1
COPY --from=frontend-builder /build/web/out ./project/web/out

# Create persistent storage directories
RUN mkdir -p logs data logs/saas_payment_proofs

# Expose single application port
EXPOSE 8000

# Healthcheck probe
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -f http://localhost:8000/api/health || exit 1

# Launch FastAPI app with automatic schema verification
CMD ["python", "project/main.py", "--seed", "--serve", "--host", "0.0.0.0", "--port", "8000"]
```

### 7.2 Configuration Environment Variables
| Variable | Required | Default | Architectural Description |
| :--- | :--- | :--- | :--- |
| `APP_ENV` | Optional | `production` | Runtime mode (`production`, `development`, `test`). |
| `PORT` | Optional | `8000` | Inbound TCP listen port for Uvicorn. |
| `JWT_SECRET` | **Required** | None | HS256 encryption key for session tokens. |
| `NEON_DATABASE_URL` | Recommended | None | Tier-1 Serverless PostgreSQL connection URL. |
| `DATABASE_URL` | Optional | `sqlite+aiosqlite:///data/zentio.db` | Fallback primary database URL. |
| `DB_FAILOVER_ENABLED` | Optional | `true` | Enables automatic Tier-2 SQLite fallback on DB connection failure. |
| `LLM_API_KEY_1..10` | Optional | None | Ordered 10-slot multi-key LLM failover pool. |
| `LLM_DEFAULT_MODEL` | Optional | `gemini/gemini-3.5-flash-lite` | Primary model identifier. |
| `LOGIN_EMAIL_ENABLED`| Optional | `false` | Enables Colombo-time sign-in notifications. |
| `SMTP_HOST` / `SMTP_USER`| Optional | None | SMTP provider connection settings. |
| `PAYHERE_MERCHANT_ID`| Optional | None | PayHere payment gateway merchant credentials. |
| `SAAS_WHATSAPP_NUMBER`| Optional | `+94766055480` | Official billing WhatsApp support contact. |

---

## 8. GitHub Actions CI/CD Pipeline Blueprint

The following complete GitHub Actions workflow (`.github/workflows/ci-cd.yml`) defines end-to-end automated verification, test matrix execution, Docker image building, and production deployment:

```yaml
name: Zentio ERP CI/CD Pipeline

on:
  push:
    branches: [ main, develop ]
    tags: [ 'v*' ]
  pull_request:
    branches: [ main, develop ]

env:
  PYTHON_VERSION: "3.11"
  NODE_VERSION: "20.x"
  PORT: 8000

jobs:
  # -------------------------------------------------------------
  # Job 1: Backend Automated Test Matrix & Code Verification
  # -------------------------------------------------------------
  backend-test:
    name: Backend Test Suite (455 Tests)
    runs-on: ubuntu-latest
    steps:
      - name: Checkout Codebase
        uses: actions/checkout@v4

      - name: Setup Python Runtime
        uses: actions/setup-python@v5
        with:
          python-version: ${{ env.PYTHON_VERSION }}
          cache: 'pip'

      - name: Install Dependencies
        run: |
          python -m pip install --upgrade pip
          pip install -r project/requirements.txt pytest flake8

      - name: Lint Python Codebase
        run: |
          flake8 project/ --count --select=E9,F63,F7,F82 --show-source --statistics

      - name: Run Full Pytest Suite
        run: |
          pytest project/tests/ -v -p no:cacheprovider --durations=10

      - name: Verify Knowledge Base Integrity
        run: |
          pytest project/tests/test_kb_docs.py -v

  # -------------------------------------------------------------
  # Job 2: Frontend Static Build & Type Validation
  # -------------------------------------------------------------
  frontend-build:
    name: Frontend Build & Static Export
    runs-on: ubuntu-latest
    steps:
      - name: Checkout Codebase
        uses: actions/checkout@v4

      - name: Setup Node.js Runtime
        uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: 'npm'
          cache-dependency-path: project/web/package-lock.json

      - name: Install Frontend Dependencies
        working-directory: project/web
        run: npm ci

      - name: Build Next.js Static Export
        working-directory: project/web
        run: npm run build

      - name: Upload Static UI Artifact
        uses: actions/upload-artifact@v4
        with:
          name: nextjs-static-export
          path: project/web/out/
          retention-days: 7

  # -------------------------------------------------------------
  # Job 3: Locked Benchmark & Seeder Verification
  # -------------------------------------------------------------
  benchmark-verification:
    name: Benchmark Suite Lock Check
    needs: [ backend-test ]
    runs-on: ubuntu-latest
    steps:
      - name: Checkout Codebase
        uses: actions/checkout@v4

      - name: Setup Python
        uses: actions/setup-python@v5
        with:
          python-version: ${{ env.PYTHON_VERSION }}
          cache: 'pip'

      - name: Install Dependencies
        run: pip install -r project/requirements.txt

      - name: Verify Benchmark SHA-256 Fingerprint
        run: |
          python -c "
          from project.benchmarks.scorer import suite_fingerprint
          fp = suite_fingerprint()
          expected = '56930919052bbb3328be524ca3d5fe6cc4a30c5b06207299207b6853e45dc99e'
          assert fp == expected, f'Benchmark fingerprint mismatch: {fp} != {expected}'
          print('Benchmark Suite Lock Verified:', fp)
          "

  # -------------------------------------------------------------
  # Job 4: Container Build & Container Registry Push
  # -------------------------------------------------------------
  docker-build:
    name: Build & Push Docker Image
    needs: [ backend-test, frontend-build, benchmark-verification ]
    runs-on: ubuntu-latest
    if: github.ref == 'refs/heads/main' || startsWith(github.ref, 'refs/tags/v')
    steps:
      - name: Checkout Codebase
        uses: actions/checkout@v4

      - name: Set up Docker Buildx
        uses: actions/setup-buildx-action@v3

      - name: Login to GitHub Container Registry (GHCR)
        uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}

      - name: Extract Docker Metadata
        id: meta
        uses: docker/metadata-action@v5
        with:
          images: ghcr.io/${{ github.repository }}
          tags: |
            type=raw,value=latest,enable=${{ github.ref == 'refs/heads/main' }}
            type=semver,pattern={{version}}

      - name: Build and Push Production Image
        uses: docker/build-push-action@v5
        with:
          context: .
          push: true
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
          cache-from: type=gha
          cache-to: type=gha,mode=max

  # -------------------------------------------------------------
  # Job 5: Production Deployment Webhook / Cloud Run
  # -------------------------------------------------------------
  deploy-production:
    name: Trigger Production Deployment
    needs: [ docker-build ]
    runs-on: ubuntu-latest
    if: github.ref == 'refs/heads/main' || startsWith(github.ref, 'refs/tags/v')
    steps:
      - name: Deploy to Cloud Provider (Webhook / CLI)
        run: |
          echo "Triggering deployment for image: ghcr.io/${{ github.repository }}:latest"
          # Example webhook trigger:
          # curl -X POST "${{ secrets.DEPLOY_WEBHOOK_URL }}"
```

---

## 9. Architectural Verification & Quality Gates

Before any production release or pull request merge, the system must pass all **7 Quality Gates**:

1. **Gate 1 (Unit & Integration Tests)**: All 455 pytest test cases must pass with 0 failures (`pytest project/tests/ -q -p no:cacheprovider`).
2. **Gate 2 (Knowledge Base Consistency)**: All 4 Markdown manuals under `project/kb_docs/` must strictly match the 34 ORM table definitions and 5% threshold numbers (`pytest project/tests/test_kb_docs.py`).
3. **Gate 3 (Frontend Compilation)**: Next.js static build must export cleanly without TypeScript or React hydration errors (`npm --prefix project/web run build`).
4. **Gate 4 (Benchmark Suite Integrity)**: Benchmark SHA-256 fingerprint must match `56930919052bbb3328be524ca3d5fe6cc4a30c5b06207299207b6853e45dc99e`.
5. **Gate 5 (Zero Secret Exposure)**: Startup logs, trace files, and health endpoints must scrub and redact all passwords, JWT secrets, and API keys.
6. **Gate 6 (Immutability of System Entities)**: Main tenant `tenant_demo` and built-in system roles must remain completely protected from deletion or suspension.
7. **Gate 7 (Single-Port Conformance)**: The application must serve both the Next.js SPA, all 11 REST API routers, and Swagger documentation through port `8000`.

---
*Document Version: Release 3.0 Final | Innodata AI Catalyst '26 | Team Neural Drift (SLIIT)*
