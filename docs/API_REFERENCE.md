# Zentio ERP — Complete REST API Reference (`Release 3.1`)

Zentio ERP exposes a unified FastAPI backend across **14 modular REST routers** plus health telemetry under `/api/*`, automatically documented at interactive Swagger UI (`/docs`) and OpenAPI schema (`/openapi.json`):

- **Local Swagger UI:** `http://localhost:8000/docs`
- **Live Azure Swagger UI:** [zentio-erp.lemonstone-9301a1f5.eastasia.azurecontainerapps.io/docs](https://zentio-erp.lemonstone-9301a1f5.eastasia.azurecontainerapps.io/docs)
- **Live Render Swagger UI:** [zentio-erp.onrender.com/docs](https://zentio-erp.onrender.com/docs)

---

## Authentication, Multi-Tenancy & Standard Errors

| Concept | Behavior |
| :--- | :--- |
| **Auth Header** | `Authorization: Bearer <HS256_JWT_TOKEN>` (minted via `POST /api/auth/login`) |
| **Tenant Isolation** | Every endpoint reads `current_user.tenant_id` from the verified JWT — never trusts client-supplied tenant IDs for mutations |
| **RBAC Enforcement** | Enforced via `require_roles(...)` (5 base roles) and `require_task(...)` (granular role task permissions) |
| **Common Errors** | `401` (Invalid/Expired JWT), `403` (Insufficient Role / `TENANT_SUSPENDED`), `400 PROTECTED_PLATFORM_TENANT` (`tenant_demo` protected), `422` (Pydantic validation / policy error such as `>10%` Cashier discount or `>5%` GRN tolerance) |

---

## 1. System Health (`project/erp/app.py`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Live DB tier & latency, 10-slot LLM failover chain telemetry, runtime profile, and network info (`?strict=true` returns HTTP `503` on `db_fail`). |

---

## 2. Authentication & Session (`project/erp/routers` / `project/erp/auth.py` — `/api/auth`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public | Authenticate by username **or email** + optional `tenant_id`, returns JWT + Colombo-time login email status. |
| `GET` | `/api/auth/tenants` | Public | Returns public tenant IDs (includes `tenant_demo`; hides private customer tenants). |
| `GET` | `/api/auth/login-emails` | Bearer | Returns sanitized login email dispatch history (scoped to user, or full tenant for Admin/Manager). |
| `GET` | `/api/auth/me` | Bearer | Returns current authenticated `EmployeeResponse` (excluding `password_hash`). |
| `GET` | `/api/auth/me/permissions` | Bearer | Returns effective role metadata, UI capabilities, and visible AI bot list for current user. |

---

## 3. Multi-Agent AI, Traces & Benchmarks (`project/erp/routers/agent_api.py` — `/api/agent`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/agent/chat` | Bearer | Execute a role- and tenant-scoped query through `ZentioOrchestrator` (`Nova -> Pip/Atlas/Sage -> HITL Gate`). |
| `POST` | `/api/agent/resume` | Bearer | Resume a `PENDING_HUMAN` LangGraph `AgentCase` after approval decision. |
| `GET` | `/api/agent/traces` | Admin (`tenant_demo`) / Authorized | Query tenant-scoped JSONL execution traces (`logs/traces.jsonl`). |
| `GET` | `/api/agent/catalog` | Bearer | Return role-filtered character profiles (`Nova`, `Pip`, `Atlas`, `Sage`) and capabilities. |
| `POST` | `/api/agent/compare` | Manager / Admin | Run live side-by-side **Multi-Agent Team vs. Single-Agent Baseline** comparison. |
| `GET` | `/api/agent/benchmarks` | Admin / Manager | Return verified benchmark summary metrics and suite lock fingerprint. |

---

## 4. Human-in-the-Loop Approvals (`project/erp/routers/approvals.py` — `/api/approvals`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/approvals/` | Bearer | List tenant approval proposals (`PENDING`, `APPROVED`, `REJECTED`) with dry-run diffs. |
| `GET` | `/api/approvals/{approval_id}` | Bearer | Inspect a single approval proposal and its evidence payload. |
| `POST` | `/api/approvals/{approval_id}/decision` | Purchasing / Manager / Admin | Decide (`APPROVED`/`REJECTED`) on a proposal; executes atomic DB action via `actions.py` on approval (alias: `/decide`). |

---

## 5. Universal Search (`project/erp/routers/search.py` — `/api/search`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/search` | Bearer | `Ctrl+K` unified command search across SKUs, categories, suppliers, employees, POs/sales, UI modules, and role-permitted AI bots. |

---

## 6. POS Checkout & Thermal Receipts (`project/erp/routers/pos.py` — `/api/pos`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/pos/items` | `pos:view` | Role-scoped catalog (`unit_cost` strictly omitted for Cashiers & Storekeepers). |
| `GET` | `/api/pos/items/paginated` | `pos:view` | Server-side paginated/searchable item catalog for 10,000+ SKUs. |
| `GET` | `/api/pos/items/by-sku/{sku}` | `pos:view` | Indexed fast barcode/SKU lookup. |
| `GET` | `/api/pos/sales` | `pos:view` | Sales list (Cashiers see only their own bills). |
| `GET` | `/api/pos/sales/paginated` | `pos:view` | High-scale paginated & date-filtered sales history for 100,000+ records. |
| `GET` | `/api/pos/sales/{sale_id}/receipt` | `pos:view` | DB-backed X-Printer 80mm/58mm & A4 receipt payload with Colombo timestamps. |
| `POST` | `/api/pos/sales` | `pos:checkout` | Atomic POS checkout (`<=10%` Cashier discount cap, Cash/Card/Mobile/Other payment metadata, `SALE` movement, and automatic W1 `LowStockAlert`). |
| `POST` | `/api/pos/sales/{sale_id}/void` | `pos:void_sale` | Void a sale, restore inventory quantities, and record a `RETURN` movement. |

---

## 7. Purchase Orders, Suppliers & Categories (`project/erp/routers/po.py` — `/api/po`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/po/suppliers`, `/api/po/suppliers/{supplier_id}` | Purchasing / Manager / Admin | Full supplier master CRUD (blocks deleting suppliers linked to existing POs). |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/po/categories`, `/api/po/categories/{category_id}` | Purchasing / Storekeeper / Manager / Admin | Product category taxonomy CRUD. |
| `GET` / `PUT` / `DELETE` | `/api/po/draft-backup` | Purchasing / Manager / Admin | Auto-saved 30-second PO draft backup recovery (`po_draft_backups`). |
| `GET` | `/api/po/company-header` | Bearer | Returns active tenant branding metadata for printable POs & receipts. |
| `GET` | `/api/po/next-number` | Purchasing / Manager / Admin | Thread-safe preview of next sequential `PO-YYYYMM-XXXX` number. |
| `GET` | `/api/po/`, `/api/po/{po_id}` | Storekeeper / Purchasing / Manager / Admin | List/search POs (`search`, `date_from`, `date_to`, `status`, `sort`); strictly omits `unit_price` for Storekeepers. |
| `POST` / `PUT` / `DELETE` | `/api/po/`, `/api/po/{po_id}` | Purchasing / Manager / Admin | Create/edit/cancel POs with concurrent-safe auto-numbering. |
| `PATCH` | `/api/po/{po_id}/status` | Purchasing (`<=$1,000`) / Manager / Admin | Enforce valid PO state transitions and approval cost thresholds. |

---

## 8. Goods Received Notes & Supplier Returns (`project/erp/routers/grn.py` — `/api/grn`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/grn/`, `/api/grn/{grn_id}` | Storekeeper / Purchasing / Manager / Admin | Inspect Goods Received Notes and received line quantities. |
| `POST` | `/api/grn/` | `grn:create` | Receive stock against an `APPROVED` / `PARTIALLY_RECEIVED` PO while enforcing the strict **5% over-receipt tolerance cap** (`ordered_qty * 1.05`). |
| `POST` | `/api/grn/quick` | `grn:create` | Streamlined quick GRN receiving workflow for direct intake. |
| `GET` / `POST` | `/api/grn/returns` | Storekeeper / Purchasing / Manager / Admin | List and create supplier return / debit notes for damaged or excess goods. |

---

## 9. Purchasing Payables & Supplier Bills (`project/erp/routers/purchasing.py` — `/api/purchasing`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/purchasing/bills`, `/api/purchasing/bills/{bill_id}` | Purchasing / Manager / Admin | 3-way matched supplier bills & accounts payable lifecycle. |
| `POST` | `/api/purchasing/bills/{bill_id}/pay` | Purchasing / Manager / Admin | Record supplier bill payment & settle payable balance. |
| `PUT` | `/api/purchasing/returns/{return_id}/status` | Purchasing / Manager / Admin | Update return note disposition status. |

---

## 10. Stock & Inventory Control (`project/erp/routers/stock.py` — `/api/stock`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/stock/items`, `/api/stock/items/{item_id}` | Inventory roles | Role-scoped item catalog CRUD (masks `unit_cost` for Storekeepers). |
| `GET` | `/api/stock/items/{sku}` | Inventory roles | Look up item stock details by SKU. |
| `GET` | `/api/stock/movements` | Inventory / Manager / Admin | Inspect immutable inventory ledger (`SALE`, `GRN`, `ADJUSTMENT`, `RETURN`, `TRANSFER`). |
| `POST` | `/api/stock/adjustments` | `inventory:adjust_stock` (Manager / Admin) | Record positive/negative stock adjustments while blocking negative resulting stock. |

---

## 11. Multi-Warehouse & Transfers (`project/erp/routers/warehouses.py` — `/api/warehouses`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/warehouses/`, `/api/warehouses/{warehouse_id}` | Storekeeper / Manager / Admin | Multi-warehouse registry CRUD. |
| `GET` | `/api/warehouses/stocks` | Storekeeper / Manager / Admin | Query per-warehouse SKU stock levels (`warehouse_stocks`). |
| `GET` / `POST` | `/api/warehouses/transfers` | Storekeeper / Manager / Admin | Execute inter-warehouse stock transfers with atomic ledger movements. |

---

## 12. B2B Sales Suite & CRM (`project/erp/routers/sales.py` — `/api/sales`)

| Resource | Endpoints | Highlights |
| :--- | :--- | :--- |
| **Customers** | `GET / POST` `/api/sales/customers`, `PUT / DELETE` `/{customer_id}` | Retail & B2B customer directory and credit tracking. |
| **Quotations** | `GET / POST` `/api/sales/quotations`, `PUT / DELETE` `/{quote_id}`, `POST /{quote_id}/convert-to-order` | Formal price quotes with 1-click conversion to Sales Orders. |
| **Sales Orders** | `GET / POST` `/api/sales/orders`, `PUT / DELETE` `/{order_id}`, `POST /{order_id}/dispatch`, `POST /{order_id}/convert-to-invoice` | Order fulfillment, dispatch deduction, and 1-click tax invoicing. |
| **Tax Invoices** | `GET / POST` `/api/sales/invoices`, `PUT / DELETE` `/{invoice_id}`, `POST /{invoice_id}/record-payment` | Commercial invoicing and partial/full settlement tracking. |
| **Customer Returns** | `GET / POST` `/api/sales/returns`, `PUT / DELETE` `/{return_id}`, `POST /{return_id}/approve` | RMA & credit refund workflows restoring stock upon approval. |

---

## 13. Human Resources (`project/erp/routers/hr.py` — `/api/hr`)

| Resource | Endpoints | Auth Scope |
| :--- | :--- | :--- |
| **Employees** | `GET / POST` `/api/hr/employees`, `GET / PUT / DELETE` `/{employee_id}`, `PATCH /{employee_id}/terminate` | Manager / Admin |
| **Attendance** | `GET / POST` `/api/hr/attendance`, `GET /api/hr/attendance/summary`, `GET / PUT / DELETE` `/{record_id}` | Manager / Admin |
| **Leave** | `GET / POST` `/api/hr/leave`, `GET /api/hr/leave/my`, `PUT /{leave_id}/decision`, `DELETE /{leave_id}` | Self-service (`/my`, `POST`) + Manager/Admin approval |
| **Departments** | `GET / POST` `/api/hr/departments`, `PUT /{dept_id}` | Manager / Admin |

---

## 14. 2-Part Dual-Scope RBAC (`project/erp/routers/rbac.py` — `/api/rbac`)

| Method | Path | Scope | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/rbac/tasks` | Part 1 (Main Admin) | Canonical assignable RBAC action catalog grouped by module. |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/rbac/roles`, `/api/rbac/roles/{role_id}` | Part 1 (Main Admin) | Manage built-in & custom roles with granular task toggles (blocks deleting system/in-use roles). |
| `GET` | `/api/rbac/quotas` | Part 2 (Any Entity Admin) | Current Base Package per-role seat consumption & limits. |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/rbac/users`, `/api/rbac/users/{user_id}` | Part 2 (Any Entity Admin) | Tenant user CRUD with seat quota enforcement and last-Admin protection. |
| `PUT` / `PATCH` | `/api/rbac/users/{user_id}/role` | Part 2 (Any Entity Admin) | Reassign employee system or custom role. |

---

## 15. SaaS Tenants & Monthly Auto-Billing (`project/erp/routers/saas.py` — `/api/saas`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/saas/plans` | Public | Subscription plan catalog (`core_full`: `LKR 14,900/mo`, 10-seat quotas). |
| `POST` | `/api/saas/register` | Public | 60-second business onboarding (logo upload + WhatsApp deposit slip upload + `marked_paid` flag). |
| `GET` | `/api/saas/logos/{filename}`, `/payment-proofs/{filename}` | Public / Auth | Serve uploaded business logos and deposit screenshots securely. |
| `GET` / `POST` | `/api/saas/tenants` (`/registrations`) | Main Admin (`tenant_demo`) | List & create customer SaaS workspaces. |
| `GET` / `PUT` / `DELETE` | `/api/saas/tenants/{tenant_id}` | Main Admin (`tenant_demo`) | Inspect, edit, manually override status/billing, or delete tenant (`tenant_demo` protected with `400`). |
| `POST` | `/api/saas/tenants/{tenant_id}/payment-proof` | Main Admin / Tenant | Upload bank deposit proof screenshot for review. |
| `POST` | `/api/saas/tenants/{tenant_id}/approve-payment` | Main Admin (`tenant_demo`) | Verify WhatsApp deposit slip & extend billing by `+1` exact month. |
| `POST` | `/api/saas/tenants/{tenant_id}/status` (`/decide`) | Main Admin (`tenant_demo`) | Approve, reject, suspend, or re-activate customer tenant. |
| `GET` | `/api/saas/my-subscription` | Tenant Admin | Current subscription plan, due date, and payment status for `Settings` workspace. |
| `POST` | `/api/saas/my-subscription/whatsapp-payment` | Tenant Admin | Submit monthly WhatsApp (`+94766055480`) bank slip & mark paid from Tenant `Settings`. |
| `POST` | `/api/saas/payhere/checkout` | Tenant Admin | Generate signed MD5 PayHere checkout payload (scaffold ready for live domain activation). |
| `POST` | `/api/saas/payhere/notify` | PayHere IPN | Verify MD5 signature and auto-activate tenant for `+1 month` without manual admin intervention. |
