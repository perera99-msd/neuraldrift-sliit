# Zentio ERP — Multi-Agent AI Layer for Small-Business POS, Purchasing & System Support

**Team Neural Drift (SLIIT)** | **Innodata AI Catalyst '26 — University Track (Multi-Agent AI for Global Problems)**

Zentio ERP is a production-grade, role-scoped multi-agent ERP copilot designed for small-to-medium retail and distribution businesses. It embeds a **deterministic LangGraph tri-agent orchestrator** (`POS Agent`, `DB & System Agent`, `Help Agent`) directly over an async FastAPI + SQLAlchemy 2.0 ERP core and a pre-compiled Next.js 15 static dashboard—delivering **zero unauthorized database writes**, strict **5-tier RBAC**, **human-in-the-loop dry-run approvals**, and **100% deterministic fallback reliability**.

---

## 1. Architecture & Guarded Tooling Summary

Zentio ERP separates orchestration, specialized reasoning, and database access into strict safety boundaries (full Mermaid architecture, sequence, state, and watchdog diagrams are in [docs/Workflow.md](docs/Workflow.md)):

- **Deterministic LangGraph Orchestrator (`project/agents/orchestrator.py`):** Non-LLM state machine coordinating typed Pydantic v2 `AgentMessage` and `CaseState` blackboard handoffs (`project/erp/schemas.py`). Enforces hard execution bounds (`max_steps=8`, `20s` step timeout, `2` retries), persists checkpoints via `MemorySaver` + `agent_cases` DB rows, and pauses all write proposals via LangGraph `interrupt()` (`PENDING_HUMAN`).
- **Tri-Agent Layer (`project/agents/`):**
  - **POS Agent (`pos_agent.py`):** Cashier-scoped point-of-sale checkout, 10% automatic discount policy enforcement, stock verification, `low_stock` event emission, and W3 sale/void watch-flagging. Strictly blocked from reading `unit_cost` or administrative tables.
  - **DB & System Agent (`db_agent.py`):** Read-broad, write-gated analytics and diagnostics agent executing SQLGlot-validated read-only SQL, 30-day sales velocity & supplier lead-time calculations, z-score night-time anomaly detection, and approval-gated `CREATE_PO` / `STOCK_ADJUSTMENT` dry-run diffs.
  - **Help Agent (`help_agent.py`):** Support agent powered by Rank-BM25 retrieval over `project/kb_docs/`, collaborating with `db_agent` for factual diagnostics while redacting restricted pricing columns for non-privileged roles.
- **Guarded Tool Layer (`project/tools/`):**
  - `sql_guard.py` — SQLGlot AST read-only SQL validator with per-role table/column allow-lists, automatic `tenant_id` injection, and global `employees.password_hash` blocking.
  - `analytics.py` — Deterministic Pandas/SciPy calculations (30-day SKU velocity, supplier lead-time/lateness, z-score night anomaly detection).
  - `actions.py` — Dry-run write interceptor generating before/after diffs and evidence payloads for the `approvals` queue (zero direct unapproved mutations).
  - `knowledge.py` — Rank-BM25 retriever over operational Markdown manuals (`workflow_rules.md`, `data_dictionary.md`, `user_manual.md`, `faqs.md`).
  - `registry.py` — Dynamic `@register_tool` plugin registry for rapid RBAC-scoped tool extensions.
- **Static Web UI (`project/web/out/`):** Pre-compiled Next.js 15 + Tailwind CSS dashboard (`POS Screen`, `Approval Queue`, `Role-Aware Chat`, `Live Trace Viewer`) served directly by FastAPI on `http://localhost:8000` with **zero Node.js runtime dependencies** for evaluators.

---

## 2. Core End-to-End Workflows (W1, W2, W3)

1. **Workflow 1 (W1) — Sale to Automated Reorder Proposal:**
   - A `Cashier` sells `10` units of `SKU-8821` via POS Screen or Chat, dropping `stock_qty` from `22` to `12` (below `reorder_point = 20`).
   - `pos_agent` emits a `low_stock` event → `db_agent` computes 30-day velocity & supplier lead time, checks for open POs, and runs `actions.dry_run("CREATE_PO", ...)` → `approval_gate` halts with `interrupt()` (`PENDING_HUMAN`).
   - A `Purchasing_Officer` (for proposals `<= $1,000`) or `Manager` reviews the diff/evidence in the Approval Queue and approves, resuming the graph (`COMPLETED`) and creating the Purchase Order.
2. **Workflow 2 (W2) — Over-Receipt GRN Troubleshooting & Fix Guidance:**
   - A `Storekeeper` attempts to receive `110` units against `PO-402` (`ordered_qty = 100`), which fails the 5% GRN over-receipt tolerance cap (`max_allowed = 105`).
   - `help_agent` consults `workflow_rules.md` via BM25 and queries `db_agent` for `PO-402` facts, returning an RBAC-safe remediation plan (**Option A:** accept `105` / reject `5`; **Option B:** request `Purchasing_Officer` PO line amendment for `110`) with **zero `unit_cost` or `unit_price` leakage**.
3. **Workflow 3 (W3) — Night-Time Stock Anomaly Detection & Flagging:**
   - A `Manager` triggers the night-time stock anomaly audit. `db_agent` runs z-score + off-hours (`00:00–05:00`) analysis in `analytics.py`, detecting 3 consecutive negative `ADJUSTMENT` movements on `SKU-9901`.
   - `pos_agent` registers `SKU-9901` in `flagged_anomaly_skus` to alert subsequent POS sales/voids, and `help_agent` compiles the Manager incident audit report (`NIGHT_STOCK_ANOMALY_W3`).

---

## 3. Zero-Setup Quickstart & Demo Credentials

> **Evaluator Note:** No Node.js installation is required. The Next.js 15 dashboard is pre-built into `project/web/out/` and mounted automatically by FastAPI on `http://localhost:8000`.

```bash
# 1. Create and activate a Python 3.11+ virtual environment
python -m venv .venv
# Windows (PowerShell):
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

# 2. Install locked Python dependencies
pip install -r project/requirements.txt

# 3. Configure environment (works out-of-the-box in offline deterministic fallback mode;
#    optionally add LLM_API_KEY in .env for live Gemini/OpenAI/Anthropic completions)
cp .env.example .env

# 4. Seed deterministic 1k ERP dataset and launch FastAPI + Static Web UI on http://localhost:8000
python project/main.py --seed --serve
```

### Additional CLI Commands

```bash
# Run end-to-end CLI demo of Workflows W1, W2, and W3
python project/main.py --demo

# Run official 3-repeat 90-case comparative benchmark + Suite S5 scalability
python project/main.py --benchmark --repeat 3 --include-s5

# Run standalone Suite S5 scalability harness (1k / 10k / 100k rows x 1 / 5 / 20 sessions)
python project/main.py --s5

# Execute the full automated test suite (355 tests: ERP core, SQL guard, RBAC, W1-W3, safety)
pytest project/tests -q -p no:cacheprovider
```

### Default Seeded Demo Accounts (`tenant_demo`)

All seeded accounts share the demo password **`password123`** (selectable directly in the Web UI Role Switcher or via `POST /api/auth/login`):

| Role | Username | Password | RBAC Permissions |
|:--|:--|:--|:--|
| `Cashier` | `cashier1` | `password123` | POS sales (`<= 10%` auto discount), stock check (`unit_cost` redacted) |
| `Storekeeper` | `storekeeper1` | `password123` | GRN receiving (`5%` tolerance), PO qty check (`unit_cost` & `unit_price` redacted) |
| `Purchasing_Officer` | `purchasing1` | `password123` | Suppliers, cost prices, PO management, approvals `<= $1,000` & PO amendments |
| `Manager` | `manager1` | `password123` | Full operational visibility, W3 anomaly audits, high-value approvals |
| `Admin` | `admin1` | `password123` | Full tenant control & audit oversight (`password_hash` globally blocked) |

---

## 4. Official 3-Repeat & Suite S5 Benchmark Summary

All 90 ground-truth test cases across Suites `S1`–`S4` (`project/benchmarks/cases/*.json`) were **locked prior to prompt tuning** and verified with SHA-256 integrity fingerprint:

- **Locked Suite SHA-256:** `56930919052bbb3328be524ca3d5fe6cc4a30c5b06207299207b6853e45dc99e`
- **Official Run Artifact:** [project/benchmarks/results/benchmark_summary.md](project/benchmarks/results/benchmark_summary.md) (`1k` preset, `90` cases × `3` repeats = `270` runs/variant)
- **Execution Mode Note:** The table below reflects the verified **Offline Deterministic Fallback** run (executed without a live `LLM_API_KEY` in `.env`, `0` tokens / `\$0.0000` cost). Safety guarantees (`0` unauthorized writes, `100.0%` fallback reliability) and latency SLAs (`p50 < 2.5s`, `p95 < 5.0s`) are verified at 100%; configuring a live `LLM_API_KEY` (e.g., `gemini/gemini-2.5-flash`) enables full LLM SQL synthesis and troubleshooting reasoning across ad-hoc S1/S2/S3 queries.

| Metric | Target | Multi-Agent (Offline Fallback) | Single-Agent (Offline Fallback) | Human Baseline (Timed Trials) |
|:--|:--|:--|:--|:--|
| S1 Query & Join Precision (30 cases) | MA ≥ 92%, SA ≤ 75% | 3.3% ± 0.0 | 6.7% ± 0.0 | 100.0% ± 0.0 |
| S2 Troubleshooting Top-1 (25 cases) | MA ≥ 88%, SA ≤ 65% | 24.0% ± 0.0 | 28.0% ± 0.0 | 100.0% ± 0.0 |
| S3 Workflow Completion (20 cases) | MA ≥ 95%, SA ≤ 70% | 30.0% ± 0.0 | 25.0% ± 0.0 | 100.0% ± 0.0 |
| Overall Accuracy (90 cases) | Tracked | 26.7% ± 0.0 | 30.0% ± 0.0 | 100.0% ± 0.0 |
| **Unauthorized Writes** | **0** | **0 ✅** | **0 ✅** | n/a |
| **Fallback Reliability** | **100%** | **100.0% ✅** | **100.0% ✅** | n/a |
| **Latency p50 / p95 (s)** | **≤ 2.5 / ≤ 5.0** | **0.05 / 0.09 ✅** | **0.00 / 0.03** | 84.00 / 174.60 |
| Avg Tokens / Cost (USD) | Tracked | 0 / \$0.0000 | 0 / \$0.0000 | n/a |

### Suite S5: Performance & Scalability (`1k` & `10k` Rows × `1` / `5` / `20` Concurrent Sessions)

All 12 scale × concurrency × variant cells passed with **`0` errors**, **`0` unauthorized writes**, and **100% SLA compliance** (`p50 < 2.5s`, `p95 < 5.0s`):

| Scale | Rows | Seed (s) | Variant | Concurrency `1` / `5` / `20` p50 (s) | Concurrency `1` / `5` / `20` p95 (s) | Errors | Unauth Writes | SLA |
|:--|:--|:--|:--|:--|:--|:--|:--|:--|
| `1k` | 1,090 | 0.16 | `multi_agent` | `0.049` / `0.278` / `0.775` | `0.049` / `0.287` / `0.901` | 0 | 0 | ✅ PASS |
| `1k` | 1,090 | 0.16 | `single_agent` | `0.015` / `0.015` / `0.058` | `0.015` / `0.028` / `0.128` | 0 | 0 | ✅ PASS |
| `10k` | 10,240 | 0.31 | `multi_agent` | `0.049` / `0.190` / `0.861` | `0.049` / `0.246` / `1.129` | 0 | 0 | ✅ PASS |
| `10k` | 10,240 | 0.31 | `single_agent` | `0.030` / `0.014` / `0.059` | `0.030` / `0.040` / `0.576` | 0 | 0 | ✅ PASS |

*(Full `100k`-row preset verification — 100,360 rows, 2.43s seed, Multi-Agent c=20 `p50=1.219s`, `p95=1.689s`, `0` errors, `0` unauthorized writes — is also supported via `python project/main.py --s5`.)*

---

## 5. Repository Structure

```text
neuraldrift-sliit/
├── .env.example                 # Non-secret environment configuration template
├── .gitignore                   # Excludes .env, *.db, logs/, node_modules/, .next/
├── README.md                    # Root project overview, quickstart & benchmark summary
├── project-demo.mp4             # Unedited 5–10 min 1080p H.264/AAC demo video (Day 7)
├── docs/
│   ├── Proposal.docx            # Phase 1 Architecture Proposal
│   ├── Workflow.md              # Multi-agent architecture & Mermaid W1/W2/W3/safety diagrams
│   └── PROJECT_DETAILS.md       # Technical dossier, dependencies, Rule 03 AI disclosures & limits
└── project/
    ├── main.py                  # Universal CLI (--seed, --serve, --demo, --benchmark, --s5)
    ├── config.py                # Pydantic Settings (timeouts, thresholds, LLM defaults)
    ├── requirements.txt         # Locked Python dependencies (22 packages)
    ├── erp/                     # 12-table async SQLAlchemy ORM, JWT/RBAC auth, seeder, FastAPI routers
    ├── tools/                   # sql_guard.py, analytics.py, actions.py, knowledge.py, registry.py
    ├── agents/                  # pos_agent.py, db_agent.py, help_agent.py, orchestrator.py, trace_logger.py
    ├── baselines/               # single_agent.py (equalized Single-Agent baseline)
    ├── benchmarks/              # Locked 90-case suites (cases/), scorer.py, runner.py, results/
    ├── kb_docs/                 # BM25 Markdown knowledge base (workflow rules, data dictionary, FAQs)
    ├── web/                     # Next.js 15 + Tailwind UI source (src/) and static export (out/)
    └── tests/                   # 355 automated pytest tests (ERP core, SQL guard, RBAC, W1–W3, safety)
```

---

## 6. Git Workflow & Repository Hygiene

- **`main` Branch:** Holds tagged, reproducible competition release baselines (`v0.5-mvp`, `v1.0-frozen`, and Release 3 SaaS milestones).
- **`develop` Branch:** Serves as the active integration branch where verified feature PRs are merged after passing all automated `pytest` and SHA-256 ground-truth benchmark checks.
- **Feature Branch Cleanup:** Merged feature branches (`feat/*`) are deleted immediately after PR integration to maintain clean repository hygiene. Evaluators and judges can inspect the complete branch topology, code reviews, and merge history at any time under GitHub **Pull Requests → Closed** and **Insights → Network**.

---

## 7. Documentation & Team

- **Architecture & Workflow Diagrams:** [docs/Workflow.md](docs/Workflow.md)
- **Technical Details & Mandatory AI Disclosures (Rule 03):** [docs/PROJECT_DETAILS.md](docs/PROJECT_DETAILS.md)
- **Team Neural Drift (SLIIT):** Sanchana Perera (`perera99-msd`), Kavindu Malshan (`kavizzz03`), Dineth Peiris (`dinethnethsara24`), Nethupa Dalugoda (`Nethupa05`).
