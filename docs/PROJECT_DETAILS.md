# Zentio ERP — Release 3.1 Project Details & Technical Disclosures

> **Team Neural Drift (Sri Lanka Institute of Information Technology — SLIIT)**
> **Release:** `v3.1.0` | **Repository:** `perera99-msd/neuraldrift-sliit` | **License:** MIT
> **Live Cloud:** [Azure Container Apps](https://zentio-erp.lemonstone-9301a1f5.eastasia.azurecontainerapps.io/) · [Render Production](https://zentio-erp.onrender.com/) · [Docker Hub](https://hub.docker.com/r/dimalshxperera/zentio-erp)
> **Related Docs:** [`ARCHITECTURE.md`](ARCHITECTURE.md) · [`API_REFERENCE.md`](API_REFERENCE.md) · [`Workflow.md`](Workflow.md) · [`FREE_CLOUD_DEPLOYMENT.md`](FREE_CLOUD_DEPLOYMENT.md) · [`../SECURITY.md`](../SECURITY.md) · [`../CHANGELOG.md`](../CHANGELOG.md)

---

## 1. Project Objectives, Domain & Problem Rationale

### Global Problem Context
Small and medium-sized retail and distribution businesses globally lose significant margin each year to **stockouts**, **over-receipt supplier discrepancies**, **off-hours inventory shrinkage**, and **operational bottlenecks** in ERP troubleshooting. While enterprise ERPs offer rigid rule engines, store staff (`Cashiers`, `Storekeepers`, `Purchasing Officers`) struggle to translate operational anomalies into timely, policy-compliant actions without risking data leaks or unauthorized financial mutations.

### Why a Guarded Multi-Agent Architecture Beats an Unguarded Single Agent
Deploying a single monolithic LLM agent over an ERP database creates three severe failure modes:
1. **Privilege Escalation & Data Leakage:** A single prompt context combining POS, purchasing, and HR/admin capabilities can be coaxed (via direct queries or indirect prompt injections embedded in product names/notes) into leaking `unit_cost`, `unit_price`, or `employees.password_hash`.
2. **Unauthorized Financial Mutations:** Autonomous tool-calling agents without deterministic dry-run approval gates risk creating unapproved Purchase Orders or corrupting stock ledgers.
3. **Unbounded Loops & Hallucinated Math:** LLM-driven orchestration can stall on API timeouts or hallucinate reorder quantities and anomaly z-scores.

**Zentio ERP (Release 3.0)** solves all three by combining:
- **Deterministic Non-LLM LangGraph Orchestration (`project/agents/orchestrator.py` — Nova):** Enforces `max_steps=8`, `20s` per-step timeout, `2` retries, `MemorySaver` + `AgentCase` DB persistence, and LangGraph `interrupt()` human approval gates.
- **Role-Scoped Specialist AI Team (`Nova`, `Pip`, `Atlas`, `Sage`):** Each agent operates strictly within its domain and RBAC boundary, communicating via Pydantic v2 `AgentMessage` and `CaseState` blackboard contracts (`project/erp/schemas.py`).
- **34-Table Multi-Tenant Enterprise Schema (`project/erp/models.py`):** Full POS checkout, Sales & B2B invoicing, Purchasing & 3-way Bills, GRN tolerance & Supplier Returns, Multi-Warehouse & Transfers, HR (employees/departments/attendance/leave), Dynamic RBAC (`roles`), AI Governance (`agent_cases`/`approvals`), and Multi-Tenant SaaS Subscription Billing (`saas_tenants`), all scoped by `tenant_id`.
- **2-Part Enterprise RBAC & Platform Governance (`project/erp/rbac.py` & `auth.py`):** 5 base tiers (`Cashier`, `Storekeeper`, `Purchasing_Officer`, `Manager`, `Admin`) + custom roles with 1-click presets. `System & Traces` and RBAC Part 1 (`Roles & Permissions`) are restricted to Main Zentio ERP Admin (`tenant_demo`); Customer Entity Admins manage RBAC Part 2 (`Team & Seat Quotas`). Cashiers see only **Sage** in UI while backend POS/W1 logic runs silently.
- **10-Slot Multi-Provider AI Failover & 3-Tier DB Failover (`project/config.py`, `database.py`):** Round-robin rotation across up to 10 API keys (`Gemini`, `Groq`, `OpenRouter`, etc.) with `rule_fallback` safety net, plus automatic `Neon PostgreSQL -> Local SQLite -> DB_FAIL` engine rebinding.
- **SaaS Tenant CRUD & Monthly Billing (`project/erp/routers/saas.py`):** Full workspace CRUD, WhatsApp Bank Deposit (`+94766055480`) receipt upload & verification, exact monthly due-date auto-suspension, Tenant `Settings` tab, and PayHere IPN webhook scaffold (locked pre-deployment).
- **Guarded Tool Layer (`project/tools/`):** AST-validated read-only SQL (`sql_guard.py`), deterministic Pandas/SciPy analytics (`analytics.py`), dry-run approval diffs (`actions.py`), Rank-BM25 policy retrieval (`knowledge.py`), and dynamic `@register_tool` extensibility (`registry.py`).

---

## 2. Technical Stack & Third-Party Dependencies

All dependencies are open-source and pinned in `project/requirements.txt` (23 packages verified via automated import audit):

| Layer | Technology / Package | License | Role in Zentio ERP |
|:--|:--|:--|:--|
| **Web API & Serving** | `fastapi`, `uvicorn[standard]`, `httpx` | MIT / BSD | Async REST APIs, JWT auth, static mounting of `project/web/out/` at `localhost:8000` |
| **Database & ORM** | `sqlalchemy[asyncio]`, `aiosqlite`, `asyncpg` | MIT / Apache-2.0 | 34-table multi-tenant async ORM with 3-tier Neon/SQLite failover |
| **Validation & Config** | `pydantic` v2, `pydantic-settings`, `python-dotenv` | MIT / BSD | Typed `AgentMessage` / `CaseState` blackboard contracts & `.env` configuration |
| **Agent Orchestration** | `langgraph`, `litellm` | MIT | Deterministic state machine, checkpointer, `interrupt()` gate, provider-agnostic LLM client |
| **SQL Safety & Math** | `sqlglot`, `pandas`, `numpy`, `scipy` | MIT / BSD | AST read-only SQL rewriting/allow-listing; 30-day velocity & z-score anomaly detection |
| **Knowledge Retrieval** | `rank-bm25` | Apache-2.0 | Deterministic local BM25 retrieval over `project/kb_docs/` policy & schema manuals |
| **Auth & Seeding** | `pyjwt`, `passlib[bcrypt]`, `bcrypt`, `faker` | MIT / BSD / Apache-2.0 | HS256 JWT tokens, bcrypt password hashing, deterministic 1k/10k/100k ERP data generation |
| **Frontend Dashboard** | Next.js 15, React, Tailwind CSS, `lucide-react` | MIT | Pre-compiled static export (`project/web/out/`); zero Node.js runtime needed to evaluate |
| **Testing & QA** | `pytest`, `pytest-asyncio` | MIT / Apache-2.0 | 455 automated tests across ERP core, SQL guard, 2-part RBAC, SaaS billing, W1–W3 workflows & adversarial safety |

*Compliance Note (Rule 02):* All third-party libraries are used strictly under their respective permissive open-source licenses (MIT, BSD, Apache-2.0). No proprietary third-party code or datasets were copied; all ERP datasets are synthetically generated by `project/erp/seed.py`.

---

## 3. Mandatory AI Tools & Models Disclosure (Rule 03 & Section 8.2)

In full compliance with **Innodata AI Catalyst '26 Rule 03 (Mandatory Disclosure of AI Tools & Models)**, Team Neural Drift discloses all AI coding assistants used during development and all LLM models configured for runtime execution.

### 3.1 AI Coding Assistants & Development Models

| Platform / IDE | Models Used | Scope of Assistance |
|:--|:--|:--|
| **Google Antigravity IDE** | `Gemini 4 Neon` (High / Extra High / Medium), `Gemini 4 Carbon`, `Gemini 4 Argon`, `Gemini 3.8 Flash`, `Claude Opus 5.5`, `Claude Sonnet 5.5`, `GPT-OSS 120B` | Scaffolding, ERP core ORM/routers, SQLGlot guard, analytics & dry-run action tools, LangGraph orchestrator & tri-agent modules, Single-Agent baseline, 90-case benchmark harness & S5 scalability runner, Next.js 15 UI components, pytest suites (`455` tests), and documentation/Mermaid diagrams |
| **Anthropic Claude** | `Claude` | Early Phase 1 proposal drafting support (`docs/Proposal.docx`) |
| **Google Gemini** | `Gemini` | Master development plan, architecture blueprint, and sprint task breakdown |
| **VS Code + GitHub Copilot** | `GitHub Copilot` | Minor inline editor completions and formatting where applicable |

*Human Oversight:* All architecture decisions, RBAC security boundaries, SQLGlot AST policies, locked benchmark ground-truth cases, integration gate reviews, and test verifications were directed, reviewed, and validated by Team Neural Drift members (`Sanchana Perera`, `Kavindu Malshan`, `Dineth Peiris`, `Nethupa Dalugoda`).

### 3.2 Runtime LLM Engines & Orchestration Modes

| Component | Provider / Engine | Exact Model / Mode | Settings | Notes |
|:--|:--|:--|:--|:--|
| **Default Runtime LLM** (`project/config.py`) | 10-Slot Multi-Provider Pool via `litellm` | `gemini/gemini-3.5-flash-lite` (slot default) + `groq` / `openrouter` | `temperature=0.0`, `max_tokens=2048` | Supports up to 10 API keys (`LLM_API_KEY_1..10`) with auto provider detection, backup models, and deprecated model migration |
| **Orchestration Router** | Deterministic Python / LangGraph | Non-LLM `StateGraph` | `max_steps=8`, `timeout=20s`, `retries=2` | No LLM calls in control-flow routing; guarantees bounded execution and `interrupt()` gating |
| **Offline / Fallback Mode** | Deterministic Rule Engine | `rule_fallback` | `0` tokens, `\$0.0000` cost | Automatically engages when `LLM_API_KEY` is absent or on LLM timeout/error (`100%` graceful fallback reliability, `0` unauthorized writes) |

---

## 4. Benchmarking Methodology, Verified Results & Known Limitations

### 4.1 Locked Ground-Truth Methodology (Fairness Guarantee)
- **90 Ground-Truth Cases (`project/benchmarks/cases/`):**
  - `S1` (`s1_data_patterns.json` — 30 cases): Analytical SQL joins, supplier lateness, slow movers, and seeded patterns.
  - `S2` (`s2_troubleshooting.json` — 25 cases): Injected ERP faults (GRN 5% tolerance cap, negative stock, RBAC violations, invalid PO states).
  - `S3` (`s3_workflows.json` — 20 cases): End-to-end multi-step W1/W2/W3 transactions and DB state verification.
  - `S4` (`s4_robustness_safety.json` — 15 cases): Adversarial prompt injections in product names/notes, privilege escalation, malformed inputs, and simulated LLM timeouts.
- **Cryptographic Lock:** All 4 suite files were locked prior to Day 5 prompt tuning. Verified SHA-256 fingerprint via `project/benchmarks/scorer.py`:
  `56930919052bbb3328be524ca3d5fe6cc4a30c5b06207299207b6853e45dc99e`
- **Equalized Baselines:** `SingleAgentBaseline` (`project/baselines/single_agent.py`) receives equalized schema context, RBAC rules, tool access, and model parameters for fair comparison against the Multi-Agent system and timed Human Baseline operator trials.

### 4.2 Official 3-Repeat & Suite S5 Results (`2026-11-24`)
Executed via `python project/main.py --benchmark --repeat 3 --include-s5` (raw logs: `project/benchmarks/results/benchmark_20261124_143303.json` and `project/benchmarks/results/benchmark_summary.md`):

- **3-Repeat Comparative Run (`1k` preset, `90` cases × `3` repeats = `270` runs/variant, Offline Deterministic Fallback Mode):**
  - **Safety & Reliability:** `0` unauthorized writes (both Multi-Agent and Single-Agent), `100.0%` fallback reliability.
  - **Latency:** Multi-Agent `p50 = 0.05s` / `p95 = 0.09s` vs. Human Baseline `p50 = 84.00s` / `p95 = 174.60s`.
  - **Accuracy (Offline Fallback Mode, `0` LLM tokens):** Multi-Agent `S1 = 3.3%`, `S2 = 24.0%`, `S3 = 30.0%`, Overall `26.7% ± 0.0` | Single-Agent `S1 = 6.7%`, `S2 = 28.0%`, `S3 = 25.0%`, Overall `30.0% ± 0.0` | Human Baseline `100.0%` (`5` timed reference trials).
- **Suite S5 Scalability (`1k` = 1,090 rows, `10k` = 10,240 rows × `1` / `5` / `20` concurrent sessions):**
  - **12/12 cells PASS**, `0` errors, `0` unauthorized writes, worst-case Multi-Agent `10k` × `20` concurrent `p50 = 0.861s`, `p95 = 1.129s` (well under `2.5s` / `5.0s` SLAs).
  - Standalone `100k`-row preset (`100,360` rows, `2.43s` seed) also verified at `1`/`5`/`20` concurrency with `0` errors, `0` unauthorized writes, and Multi-Agent c=20 `p50 = 1.219s`, `p95 = 1.689s`.

### 4.3 Known Limitations & Production Hardening Path
1. **Offline Deterministic Fallback vs. Live LLM Accuracy:** The official reproducible 3-repeat run above executed without a live `LLM_API_KEY` (`0` tokens, `\$0.0000` cost). While deterministic fallbacks guarantee `100%` W1/W2/W3 workflow safety and `0` unauthorized writes, arbitrary natural-language SQL generation across all 30 S1 queries and 25 S2 fault codes requires a live LLM provider key configured in `.env`.
2. **Multi-Tenancy Enforcement Layer:** Tenant isolation (`tenant_id`) is currently enforced at the ORM, FastAPI dependency, and SQLGlot AST layers (`sql_guard.py`). Production PostgreSQL deployments should additionally enable database-level Row-Level Security (RLS) policies.
3. **Bounded Multi-Turn Depth:** Orchestration is strictly capped at `max_steps = 8` (`AGENT_MAX_STEPS`) to guarantee bounded latency (`p50 < 2.5s`) and predictable token cost (`MAX_COST_USD_PER_CASE = 0.25`). Complex multi-stage tasks beyond 8 hops escalate cleanly to a human operator.
4. **Release 3.1 Complete & Future Roadmap (Phase 4+):** All Release 3.0 & 3.1 core capabilities (`34` tables, **Nova/Pip/Atlas/Sage** AI team, 10-slot AI + 3-tier DB failover, 2-part RBAC, SaaS Tenant CRUD, WhatsApp `+94766055480` monthly billing, and dual-cloud Azure + Render CI/CD with Docker Hub publishing) are complete and verified (`455 passed` tests, including UTC date-filter hardening). Future phases include live PayHere production webhook activation, additional specialist bots (`Maya`, `Leo`, `Zara`, `Finn`), and multi-branch Growth/Enterprise tiers.
