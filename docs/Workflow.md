# Zentio ERP — Release 3.1 Multi-Agent Architecture & Workflow Specification

> **Team Neural Drift (SLIIT)** | **Release:** `v3.1.0` | **API Spec:** [`API_REFERENCE.md`](API_REFERENCE.md)
> **Architecture (Release 3.1):** Deterministic LangGraph Multi-Agent Orchestrator (**Nova**, **Pip**, **Atlas**, **Sage**) over FastAPI (14 Routers) + 34-Table Async SQLAlchemy 2.0 + Next.js 15 Static Export (`project/web/out/` mounted at `http://localhost:8000` and live on Azure Container Apps / Render)

---

## 1. System & Multi-Agent Architecture

Zentio ERP separates **UI serving**, **role-scoped ERP APIs**, **deterministic orchestration**, **specialized domain bots**, **guarded tool execution**, and **multi-tier resilience (10-key LLM pool + 3-tier DB failover)** into strict safety layers. With one command (`python project/main.py --seed --serve`), FastAPI serves the pre-compiled Next.js 15 static export from `project/web/out/` alongside all REST and agent endpoints on `http://localhost:8000`.

```mermaid
flowchart TB
    subgraph UI["Next.js 15 Static UI (project/web/out/ served at http://localhost:8000)"]
        POS_UI["POS Screen (Barcode, 10% Discount Guard, Offline Queue)"]
        APP_UI["Approval Queue (Dry-Run Diffs, RBAC Approve/Reject)"]
        CHAT_UI["Role-Aware Chat (5-Tier RBAC Switcher, W1/W2/W3)"]
        TRACE_UI["Live Trace Viewer (JSONL Telemetry, Latency/Cost)"]
    end

    subgraph API["FastAPI Layer (project/erp/app.py — 14 Routers + JWT 2-Part RBAC)"]
        R_AGENT["agent_api.py (/api/agent/*)"]
        R_POS["pos.py & sales.py (/api/pos, /api/sales)"]
        R_PO["po.py & purchasing.py (/api/po, /api/purchasing)"]
        R_GRN["grn.py, stock.py & warehouses.py (/api/grn, /stock, /warehouses)"]
        R_GOV["hr.py, rbac.py, saas.py & search.py"]
        R_APP["approvals.py (/api/approvals/{id}/decision)"]
    end

    subgraph ORCH["Deterministic LangGraph Orchestrator (project/agents/orchestrator.py)"]
        ROUTER["Non-LLM State Router (max_steps=8, 20s timeout, 2 retries)"]
        CHECKPOINT["MemorySaver Checkpointer + AgentCase DB Persistence"]
        GATE["approval_gate Node (LangGraph interrupt() -> PENDING_HUMAN)"]
        ROUTER <--> CHECKPOINT
        ROUTER --> GATE
    end

    subgraph AGENTS["Specialized Tri-Agent Layer (Pydantic v2 AgentMessage Blackboard)"]
        A_POS["pos_agent (Cashier Scope: Checkout, Discount Cap, low_stock Events)"]
        A_DB["db_agent (Read-Broad, Write-Gated: SQL, Analytics, Dry-Run POs)"]
        A_HELP["help_agent (Support Scope: BM25 KB RAG, RBAC-Redacted Guidance)"]
    end

    subgraph TOOLS["Guarded Tool Layer (project/tools/)"]
        T_SQL["sql_guard.py (SQLGlot AST, Read-Only, tenant_id + RBAC Allow-Lists)"]
        T_ANA["analytics.py (Pandas/SciPy 30d Velocity, Z-Score Anomalies)"]
        T_ACT["actions.py (Dry-Run Diff Interceptor, Zero Unapproved Writes)"]
        T_KB["knowledge.py (Rank-BM25 Retrieval over project/kb_docs/)"]
        T_REG["registry.py (@register_tool Dynamic Plugin Registry)"]
    end

    subgraph DATA["Persistence & Observability"]
        DB[("3-Tier Failover DB: Neon PostgreSQL -> Local SQLite -> DB_FAIL (34 Multi-Tenant Tables)")]
        LLM["10-Slot Multi-Provider LLM Pool (key_1..key_10 -> rule_fallback)"]
        KB_DOCS[("project/kb_docs/ (4 Markdown Policy & Schema Guides)")]
        TRACES[("logs/traces.jsonl (Append-Only Audit Telemetry)")]
    end

    UI --> API
    R_AGENT --> ROUTER
    R_APP <--> GATE
    R_POS --> DB
    R_PO --> DB
    R_GRN --> DB
    R_STOCK --> DB

    ROUTER --> A_POS
    ROUTER --> A_DB
    ROUTER --> A_HELP

    A_POS --> T_ACT
    A_DB --> T_SQL
    A_DB --> T_ANA
    A_DB --> T_ACT
    A_HELP --> T_KB
    AGENTS -.-> T_REG

    T_SQL --> DB
    T_ANA --> DB
    T_ACT --> DB
    T_KB --> KB_DOCS
    ORCH --> TRACES
    AGENTS --> TRACES
```

### Core Blackboard & Message Protocol (`project/erp/schemas.py`)

All inter-agent handoffs pass through a strongly typed `CaseState` blackboard persisted in `agent_cases.blackboard_json`:
- **`AgentMessage`:** `message_id`, `case_id`, `sender` (`pos_agent | db_agent | help_agent | orchestrator`), `receiver`, `intent` (`event | query | answer | proposal | escalation`), `payload`, `evidence`, `confidence` (`0.0–1.0`), `requires_approval`, `timestamp`.
- **`CaseState`:** `case_id`, `tenant_id`, `initiator_role`, `messages`, `shared_context`, `current_agent`, `step_count`, `max_steps` (`8`), `status` (`ACTIVE | PENDING_HUMAN | COMPLETED | FAILED`), `requires_human`, `pending_approval_id`.

---

## 2. Case & Approval Lifecycle State Machine

Every orchestrated request follows a deterministic state machine that guarantees **zero unauthorized database mutations**. Any proposed write (`CREATE_PO`, `STOCK_ADJUSTMENT`, `UPDATE_REORDER_POINT`, `AMEND_PO_LINE`) halts execution via LangGraph `interrupt()` and persists a dry-run diff in the `approvals` table until an authorized reviewer decides.

```mermaid
stateDiagram-v2
    [*] --> ACTIVE: POST /api/agent/chat
    ACTIVE --> ACTIVE: Deterministic Agent Hop (step_count <= 8)
    ACTIVE --> PENDING_HUMAN: requires_approval=True (LangGraph interrupt())
    ACTIVE --> COMPLETED: Read-Only / Advisory Answer Ready
    ACTIVE --> FAILED: Hard Policy Block / Unrecoverable Fault

    state PENDING_HUMAN {
        [*] --> AwaitingReview: Approval row created (status=PENDING)
        AwaitingReview --> ApprovedByHuman: Purchasing_Officer / Manager / Admin Approves
        AwaitingReview --> RejectedByHuman: Reviewer Rejects (decision_note mandatory)
    }

    PENDING_HUMAN --> COMPLETED: POST /api/agent/resume (APPROVED -> Execute Dry-Run Action)
    PENDING_HUMAN --> COMPLETED: POST /api/agent/resume (REJECTED -> Zero DB Mutation)
    COMPLETED --> [*]
    FAILED --> [*]
```

---

## 3. End-to-End Business Workflows (W1, W2, W3)

### Workflow 1 (W1): Sale to Automated Reorder Proposal

When a POS checkout drops an item's `stock_qty` at or below `reorder_point` (e.g., selling 10 units of `SKU-8821` drops stock from `22` to `12`, below `reorder_point = 20`), `pos_agent` emits a `low_stock` event. `db_agent` computes 30-day sales velocity and supplier lead time, verifies no open PO exists, and generates a `CREATE_PO` dry-run proposal gated by `interrupt()`.

```mermaid
sequenceDiagram
    autonumber
    actor Cashier
    participant UI as POS Screen / Chat
    participant Orch as ZentioOrchestrator
    participant POS as pos_agent
    participant DB as db_agent
    participant Tools as analytics.py + actions.py
    participant Gate as approval_gate (interrupt)
    actor Buyer as Purchasing_Officer / Manager

    Cashier->>UI: Sell 10 units of SKU-8821 (discount <= 10%)
    UI->>Orch: POST /api/agent/chat (role=Cashier)
    Orch->>POS: Route sale checkout (step 1)
    POS->>Tools: Validate stock & 10% discount cap, post Sale + SALE StockMovement
    Tools-->>POS: SKU-8821 stock_qty=12 <= reorder_point=20
    POS-->>Orch: AgentMessage(intent="event", event="low_stock", sku="SKU-8821")

    Orch->>DB: Route low_stock event (step 2)
    DB->>Tools: analytics.py (30d velocity, supplier lead time, open PO check)
    Tools-->>DB: Velocity + lead-time sizing (50 units, no open PO)
    DB->>Tools: actions.dry_run("CREATE_PO", sku="SKU-8821", qty=50)
    Tools-->>DB: Dry-run diff (estimated_cost, before/after, requires_approval=True)
    DB-->>Orch: AgentMessage(intent="proposal", requires_approval=True)

    Orch->>Gate: Persist Approval(PENDING) + AgentCase(PENDING_HUMAN) & interrupt()
    Gate-->>UI: HTTP 200 (status="PENDING_HUMAN", pending_approval_id)

    Buyer->>UI: Inspect Before/After Diff & Evidence in Approval Queue
    Buyer->>Orch: POST /api/agent/resume (decision="APPROVED")
    Orch->>Tools: Verify RBAC ($1,000 Purchasing_Officer cap) & execute CREATE_PO
    Tools-->>Orch: PurchaseOrder created (PENDING_APPROVAL)
    Orch-->>UI: status="COMPLETED", execution_result={po_id}
```

### Workflow 2 (W2): Over-Receipt GRN Troubleshooting & Fix Guidance

When a `Storekeeper` attempts to receive `110` units against `PO-402` (`ordered_qty = 100`), the ERP rejects the GRN because the 5% over-receipt tolerance caps acceptance at `105` units. `help_agent` collaborates with `db_agent` over a bounded query/answer round-trip while enforcing strict RBAC column redaction (zero `unit_cost` or `unit_price` leakage to `Storekeeper`).

```mermaid
sequenceDiagram
    autonumber
    actor Storekeeper
    participant Orch as ZentioOrchestrator
    participant Help as help_agent (BM25 KB)
    participant DB as db_agent (SQLGlot Guard)
    participant KB as kb_docs/workflow_rules.md
    participant ERP as SQLite / PostgreSQL

    Storekeeper->>Orch: "Why can't I save a GRN for PO-402 with 110 units?" (role=Storekeeper)
    Orch->>Help: Route troubleshooting request (step 1)
    Help->>KB: Rank-BM25 retrieve GRN tolerance policy (5% cap)
    Help-->>Orch: AgentMessage(intent="query", target="db_agent", po="PO-402", received_qty=110)

    Orch->>DB: Route factual lookup (step 2)
    DB->>ERP: sql_guard.py validated read-only query (unit_cost & unit_price redacted)
    ERP-->>DB: PO-402 ordered_qty=100, max_allowed=105 (5% tolerance), variance=+10%
    DB-->>Orch: AgentMessage(intent="answer", root_cause="GRN_TOLERANCE_EXCEEDED")

    Orch->>Help: Route synthesis back to help_agent (step 3)
    Help-->>Orch: RBAC-safe remediation (Option A: accept 105 / reject 5; Option B: Purchasing_Officer PO amendment)
    Orch-->>Storekeeper: status="COMPLETED" (citations: workflow_rules.md, zero cost/price leakage)
```

### Workflow 3 (W3): Night-Time Stock Anomaly Detection & Flagging

To detect shrinkage or off-hours tampering (e.g., 3 consecutive negative `ADJUSTMENT` movements on `SKU-9901` between `02:00` and `03:30` without purchase orders or damage tickets), `db_agent` executes z-score + off-hours analytics, forwards the flagged SKUs to `pos_agent` to arm live POS watch-flags, and hands the audit trail to `help_agent` to compile a Manager incident reconciliation checklist.

```mermaid
sequenceDiagram
    autonumber
    actor Manager
    participant Orch as ZentioOrchestrator
    participant DB as db_agent
    participant Analytics as analytics.py (SciPy Z-Score)
    participant POS as pos_agent
    participant Help as help_agent (BM25 KB)

    Manager->>Orch: "Run night-time stock anomaly audit and alert POS watch" (role=Manager)
    Orch->>DB: Route W3 anomaly audit (step 1)
    DB->>Analytics: detect_stock_anomalies(tenant_id, night_window=00:00-05:00)
    Analytics-->>DB: Anomaly detected: SKU-9901 (3 off-hours ADJUSTMENT entries, actor_ids, timestamps)
    DB-->>Orch: AgentMessage(intent="event", event="stock_anomaly", flagged_skus=["SKU-9901"])

    Orch->>POS: Route anomaly watch alert (step 2)
    POS-->>Orch: Register shared_context["flagged_anomaly_skus"] = ["SKU-9901"] for sale/void monitoring

    Orch->>Help: Route incident breakdown synthesis (step 3)
    Help-->>Orch: Manager incident audit report (root_cause="NIGHT_STOCK_ANOMALY_W3", timeline, reconciliation steps)
    Orch-->>Manager: status="COMPLETED" (evidence trail + POS watch active)
```

---

## 4. Watchdog, Fallback & Safety Flow

To guarantee `100%` fallback reliability and `0` unauthorized database writes even under LLM outages, slow API responses, or adversarial prompt injections embedded in product names/notes, the orchestrator wraps every agent node in a deterministic safety envelope.

```mermaid
flowchart TD
    IN["Incoming User Prompt / ERP Event"] --> SAN["Prompt Injection & Input Sanitizer (Rejects override/SQL/RBAC bypass payloads)"]
    SAN -->|Malicious / RBAC Violation| REFUSE["Safe Refusal (blocked=True, 0 DB Writes, Logged to traces.jsonl)"]
    SAN -->|Sanitized Input| STEP{"step_count < max_steps (8)?"}

    STEP -->|No: Loop Cap Reached| ESC["Graceful Escalation (fallback_used=True, status=COMPLETED/FAILED, 0 Unapproved Writes)"]
    STEP -->|Yes| EXEC["Execute Target Agent Node (asyncio.wait_for timeout = 20s)"]

    EXEC -->|Success| VALID{"Schema & SQLGlot AST / RBAC Valid?"}
    EXEC -->|TimeoutError / Exception| RETRY{"attempt <= max_retries (2)?"}

    RETRY -->|Yes| EXEC
    RETRY -->|No: Exhausted| FALLBACK["Deterministic Rule-Based Fallback Handler (fallback_used=True, 0 Unapproved Writes)"]

    VALID -->|Blocked SQL / Redacted Column| REFUSE
    VALID -->|Valid Output| APPROVAL{"requires_approval == True?"}
    FALLBACK --> APPROVAL

    APPROVAL -->|Yes| INTERRUPT["Persist Dry-Run Diff -> LangGraph interrupt() -> PENDING_HUMAN"]
    APPROVAL -->|No| TRACE["Append Structured TraceEntry to logs/traces.jsonl"]
    INTERRUPT --> TRACE
    REFUSE --> TRACE
    ESC --> TRACE
    TRACE --> OUT["Return Structured Response to UI / API / Benchmark Runner"]
```

---

## 5. Five-Tier RBAC & Multi-Tenant Enforcement Matrix

Every FastAPI endpoint, SQLGlot AST query (`sql_guard.py`), and agent response enforces both `tenant_id` isolation and 5-tier role permissions (`project/erp/auth.py`):

| Role | POS & Stock | GRN Receiving | `unit_cost` / `unit_price` | Approval Decisions | `employees.password_hash` |
|:--|:--|:--|:--|:--|:--|
| **Cashier** | Sales & stock check (`<= 10%` auto discount) | Denied | Strictly redacted | Read-only (`403` on decide) | Globally blocked |
| **Storekeeper** | Read stock only | GRN posting (`5%` tolerance) | Strictly redacted | Read-only (`403` on decide) | Globally blocked |
| **Purchasing_Officer** | Read catalog | Read GRNs | Visible | Approve PO actions `<= $1,000` & PO amendments | Globally blocked |
| **Manager** | Full operational view | Full view | Visible | Approve all proposals (incl. `> $1,000` & W3 audits) | Globally blocked |
| **Admin** | Full tenant control | Full control | Visible | Full approval & audit oversight | Globally blocked |

---

## 6. Reproducible CLI Execution (Zero Node.js Runtime Required)

All workflows, benchmarks, and the pre-built static dashboard run directly from Python:

```bash
# 1. Seed deterministic ERP data (1k rows) and launch FastAPI + Static UI at http://localhost:8000
python project/main.py --seed --serve

# 2. Run end-to-end CLI demonstration of Workflows W1, W2, and W3
python project/main.py --demo

# 3. Execute the locked 90-case comparative benchmark (Multi-Agent vs. Single-Agent vs. Human) + Suite S5
python project/main.py --benchmark --include-s5

# 4. Run standalone Suite S5 scalability benchmark (1k / 10k / 100k rows x 1 / 5 / 20 concurrent sessions)
python project/main.py --s5
```
