# Security Policy

## Supported Versions

| Version | Status | Security Updates |
| :--- | :--- | :--- |
| **v3.1.x** (`main`) | Active / Live Production | Supported |
| **v3.0.x** | Superseded by v3.1 | Upgrade to v3.1.x |
| **<= v1.0** | Historical Baseline | Unsupported |

---

## Security Architecture Highlights

Zentio ERP is engineered with defense-in-depth across every API, database, and AI agent layer:

1. **Authentication & Session Integrity (`project/erp/auth.py`):**
   - Passwords hashed with **bcrypt** (`passlib[bcrypt]`).
   - Stateless **HS256 JWT** tokens carrying `{sub, username, role, tenant_id, exp}` with recommended `>= 32-byte` RFC 7518 secret keys.
   - Optional real-time sign-in confirmation emails (`Asia/Colombo`, `UTC+05:30`) with sanitized audit logging.
2. **2-Part Dual-Scope RBAC & Multi-Tenant Isolation (`project/erp/rbac.py`):**
   - Strict `tenant_id` scoping across all **34 ORM tables** and API routers.
   - Protected immutable platform workspace (`tenant_demo`) returning `400 PROTECTED_PLATFORM_TENANT` on destructive mutations.
   - Role-scoped response DTOs redact `unit_cost` from Cashiers/Storekeepers and `unit_price` from Storekeepers.
3. **SQLGlot AST Query Guard (`project/tools/sql_guard.py`):**
   - Every AI-generated SQL statement is parsed into an AST before execution.
   - Rejects all non-`SELECT` DDL/DML (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `PRAGMA`, `ATTACH`) and multi-statements.
   - Globally blocks `employees.password_hash`, injects `tenant_id` predicates across `FROM`/`JOIN`/CTEs/subqueries, and clamps `LIMIT <= 200`.
4. **Human-in-the-Loop (HITL) Write Gating (`project/tools/actions.py`, `project/agents/orchestrator.py`):**
   - Whitelisted ERP mutations (`CREATE_PO`, `STOCK_ADJUSTMENT`, `PO_AMENDMENT`) execute as zero-write dry runs first and pause via LangGraph `interrupt()` until an authorized human reviewer approves.
5. **Prompt-Injection Defense & Secret Scrubbing:**
   - Untrusted catalog text (e.g., item names/notes) is sanitized prior to LLM synthesis.
   - Database error handlers, `/api/health`, startup banners, and JSONL traces automatically scrub passwords, connection credentials, and API keys.

---

## Reporting a Vulnerability

If you discover a security vulnerability in Zentio ERP:

1. **Do NOT open a public GitHub Issue** containing exploit payloads, credentials, or sensitive reproduction details.
2. Use **GitHub Private Vulnerability Reporting** under the repository's **Security** tab (`Security -> Advisories -> Report a vulnerability`), or contact the maintainers directly via GitHub (`@perera99-msd`).
3. Include:
   - Affected file path, endpoint, or agent module
   - Step-by-step reproduction instructions
   - Impact assessment and any suggested remediation

We aim to acknowledge reports within **48 hours** and issue a verified patch promptly.
