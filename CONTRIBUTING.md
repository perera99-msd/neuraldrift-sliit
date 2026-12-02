# Contributing to Zentio ERP

Thank you for your interest in contributing to **Zentio ERP**! Whether you are fixing a bug, improving the multi-agent orchestration, adding new ERP modules, or refining documentation, we welcome well-tested pull requests.

---

## 1. Branching Strategy

We follow a clean two-trunk Git workflow:

- **`main`** — Production-ready branch. Pushes to `main` automatically run CI (`ci-cd.yml`) and trigger live deployments to **Azure Container Apps** (`deploy-azure.yml`) and **Render**.
- **`develop`** — Integration branch for upcoming features and fixes.
- **Feature / Fix Branches** — Always branch off `develop` using descriptive prefixes:
  - `feat/<short-name>` — New features or modules
  - `fix/<short-name>` — Bug fixes
  - `docs/<short-name>` — Documentation updates
  - `ci/<short-name>` — CI/CD and deployment workflow improvements

---

## 2. Local Development Setup

### Prerequisites
- **Python 3.11+** (tested on 3.11 and 3.12)
- **Node.js 20+** (only required if editing the Next.js 15 frontend under `project/web/src/`)
- **Git**

### Backend Setup
```bash
# 1. Clone the repository and switch to develop
git clone https://github.com/perera99-msd/neuraldrift-sliit.git
cd neuraldrift-sliit
git checkout develop
git checkout -b feat/your-feature

# 2. Create and activate a virtual environment
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
source .venv/bin/activate

# 3. Install Python dependencies
pip install -r project/requirements.txt

# 4. Copy non-secret environment template
cp .env.example .env

# 5. Seed the deterministic 1k dataset and start FastAPI + Static UI on :8000
python project/main.py --seed --serve
```

### Frontend Development (Optional)
If you edit React/Next.js files inside `project/web/src/`:
```bash
cd project/web
npm ci
npm run dev       # Local dev server (hot reload)
npm run build     # Export static bundle into project/web/out/ served by FastAPI
```

---

## 3. Coding & Architecture Guidelines

1. **Multi-Tenant Isolation First:** Every new ORM model in `project/erp/models.py` MUST include an indexed `tenant_id` column, and every router query MUST filter by `current_user.tenant_id`.
2. **RBAC & Field Redaction:** Enforce permissions using `require_roles(...)` / `require_task(...)` and preserve column redaction (`unit_cost` hidden from Cashiers/Storekeepers; `employees.password_hash` globally blocked).
3. **Zero Unapproved AI Writes:** Any mutating agent action MUST pass through `project/tools/actions.py` (`dry_run_action` -> `submit_action_for_approval` -> human decision -> `execute_approved_action`).
4. **UTC Storage, Local Presentation:** Always store timestamps in UTC (`utc_now()`) and filter API date ranges consistently in UTC; format display dates for `Asia/Colombo` (`UTC+05:30`) at presentation/notification boundaries.
5. **Zero Secrets in Git:** Never commit `.env`, API keys, database URLs with credentials, SMTP passwords, SQLite `.db` files, or runtime `logs/`.

---

## 4. Verification Checklist Before Opening a Pull Request

Run all checks locally before pushing:

```bash
# 1. Run full backend automated test suite (455 tests)
python -m pytest project/tests -q -p no:cacheprovider

# 2. Rebuild Next.js static export if frontend files changed
npm --prefix project/web run build

# 3. Verify Knowledge Base consistency tests
python -m pytest project/tests/test_kb_docs.py -q

# 4. Verify the locked 90-case benchmark suite remains untouched
python -c "from project.benchmarks.scorer import suite_fingerprint; print(suite_fingerprint())"
```

> **Note on Benchmark Integrity:** Do **not** modify `project/benchmarks/cases/*.json` unless intentionally versioning the benchmark suite and updating the CI SHA-256 gate in `.github/workflows/ci-cd.yml`.

---

## 5. Commit Message Convention

We use [Conventional Commits](https://www.conventionalcommits.org/):

- `feat(scope): short description`
- `fix(scope): short description`
- `docs(scope): short description`
- `ci(scope): short description`
- `refactor(scope): short description`
- `test(scope): short description`

---

## 6. Submitting Your Pull Request

1. Push your feature branch to GitHub.
2. Open a Pull Request targeting `develop` using the provided PR template.
3. Wait for all GitHub Actions checks (`Backend Tests & Import Check`, `Frontend Build & Static Export`, `Locked 90-Case Benchmark SHA-256 Gate`) to pass.
4. Address any reviewer comments and keep your branch cleanly synced with `develop`.
