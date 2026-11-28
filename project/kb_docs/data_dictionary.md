# Zentio ERP — Data Dictionary and Access Control

Zentio ERP stores its data in 12 database tables (SQLite by default, PostgreSQL supported). Every table carries a `tenant_id` column so data from different tenants is isolated. The default tenant is `tenant_demo`.

## Tables Overview

| # | Table | Purpose |
|:--|:--|:--|
| 1 | `employees` | User accounts and roles |
| 2 | `suppliers` | Vendors we buy from |
| 3 | `items` | Product catalog and stock levels |
| 4 | `purchase_orders` | Purchase order headers |
| 5 | `po_lines` | Items and quantities on a purchase order |
| 6 | `goods_received_notes` | Delivery receipts against purchase orders |
| 7 | `grn_lines` | Per-item quantities received on a GRN |
| 8 | `stock_movements` | Audit trail of every stock change |
| 9 | `sales` | Point-of-sale transactions |
| 10 | `sale_lines` | Items on a sale |
| 11 | `agent_cases` | AI agent case state (blackboard) |
| 12 | `approvals` | Human approval queue |

## Table: employees

User accounts. Role decides what the user can see and do.

- `id`: primary key.
- `tenant_id`: tenant isolation key.
- `username`: unique login name.
- `role`: one of `Cashier`, `Storekeeper`, `Purchasing_Officer`, `Manager`, `Admin`.
- `password_hash`: salted bcrypt hash. Never shown to any user or any AI agent.
- `masked_contact`: contact detail with the sensitive part masked (for example `+94-77-***-1234`).

Relationships: referenced by `goods_received_notes.received_by`, `stock_movements.actor_id`, `sales.cashier_id`, and `approvals.reviewer_id`.

## Table: suppliers

- `id`, `tenant_id`.
- `name`: supplier name.
- `contact_person`: primary vendor contact person name.
- `address`: vendor street/billing address.
- `email`: vendor email address.
- `phone`: vendor mobile/contact number.
- `landline`: optional vendor landline number.
- `avg_lead_time_days`: average days between ordering and delivery.
- `reliability_score`: a number from 0.0 (unreliable) to 1.0 (fully reliable).

Relationship: one supplier has many `purchase_orders`.

## Table: items

- `id`, `tenant_id`.
- `sku`: unique stock keeping unit code, for example `SKU-8821`.
- `name`, `category`.
- `unit_cost`: what we pay the supplier. Restricted: hidden from Cashier and Storekeeper.
- `sale_price`: what the customer pays.
- `stock_qty`: units currently on hand. Never below zero.
- `reorder_point`: when `stock_qty <= reorder_point`, a `low_stock` event is raised (workflow W1).
- `safety_stock`: buffer quantity kept above expected demand.

Relationships: referenced by `po_lines`, `grn_lines`, `stock_movements`, and `sale_lines`.

## Table: purchase_orders

- `id`, `tenant_id`.
- `supplier_id`: foreign key to `suppliers.id`.
- `status`: `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `PARTIALLY_RECEIVED`, `RECEIVED`, or `CLOSED` (see the PO lifecycle in workflow_rules.md).
- `created_at`: creation time.

Relationships: one PO has many `po_lines` and many `goods_received_notes`.

## Table: po_lines

- `id`, `tenant_id`.
- `po_id`: foreign key to `purchase_orders.id`.
- `item_id`: foreign key to `items.id`.
- `ordered_qty`: quantity ordered. The GRN tolerance of 5% is calculated from this number.
- `unit_price`: agreed price per unit. Restricted to Purchasing_Officer, Manager, and Admin.

## Table: goods_received_notes

A GRN is the receipt of goods against a PO.

- `id`, `tenant_id`.
- `po_id`: foreign key to `purchase_orders.id`.
- `received_by`: foreign key to `employees.id` (usually a Storekeeper).
- `received_at`: delivery time.
- `variance_pct`: `(accepted_qty − ordered_qty) / ordered_qty × 100`. Must not exceed 5.0.
- `notes`: free-text variance note (for example "5 excess units rejected").

## Table: grn_lines

- `id`, `tenant_id`.
- `grn_id`: foreign key to `goods_received_notes.id`.
- `item_id`: foreign key to `items.id`.
- `received_qty`: units physically received.
- `accepted_qty`: units accepted into stock. Stock increases by this amount.
- `rejected_qty`: units rejected. `accepted_qty + rejected_qty = received_qty`.

## Table: stock_movements

Append-only audit trail of stock changes.

- `id`, `tenant_id`.
- `item_id`: foreign key to `items.id`.
- `movement_type`: `SALE`, `GRN`, `ADJUSTMENT`, or `RETURN`.
- `qty_change`: signed integer (negative for sales and stock reductions).
- `timestamp`: when it happened. Used by anomaly detection (for example night-time adjustments, workflow W3).
- `actor_id`: foreign key to `employees.id`.
- `reason_code`: why the movement happened (for example `PO_RECEIPT`, `POS_SALE`, `DAMAGE`).

## Table: sales

- `id`, `tenant_id`.
- `cashier_id`: foreign key to `employees.id`.
- `timestamp`.
- `subtotal`: sum of line totals before discount.
- `discount_pct`: discount applied. 10.0 or less is automatic, above 10.0 is off-policy.
- `total_amount`: amount charged after discount.
- `is_voided`: true when the sale was cancelled.

## Table: sale_lines

- `id`, `tenant_id`.
- `sale_id`: foreign key to `sales.id`.
- `item_id`: foreign key to `items.id`.
- `quantity`: units sold.
- `unit_price`: price charged per unit.

## Table: agent_cases

One row per AI agent case. Holds the shared state ("blackboard") as JSON.

- `case_id`: UUID primary key.
- `tenant_id`.
- `status`: `ACTIVE`, `PENDING_HUMAN`, `COMPLETED`, or `FAILED`.
- `initiator_role`: the role of the user who started the case. All data access in the case is limited to this role.
- `blackboard_json`: messages, shared context, step count, and approval reference.
- `created_at`.

## Table: approvals

The human approval queue for agent-proposed writes.

- `approval_id`: UUID primary key.
- `case_id`: foreign key to `agent_cases.case_id`.
- `action_type`: for example `CREATE_PO`, `STOCK_ADJUSTMENT`, `PO_LINE_AMENDMENT`.
- `dry_run_diff_json`: the exact change that will be applied if approved.
- `evidence_json`: supporting facts shown to the reviewer.
- `status`: `PENDING`, `APPROVED`, or `REJECTED`.
- `reviewer_id`: foreign key to `employees.id`. Empty until a decision is made.
- `decision_note`: reviewer's explanation.

## Table: roles

Custom role definitions for role-based action control (RBAC).

- `id`: integer primary key (auto-increment).
- `tenant_id`: foreign key to `employees.tenant_id` scope (string, indexed).
- `name`: unique role name within the tenant (e.g. `cashier_limited`, `warehouse_lead`).
- `description`: optional human-readable description of the role's purpose.
- `tasks_json`: JSON array of task keys granted to this role (e.g. `["pos:checkout", "inventory:view_cost"]`).
- `is_system`: boolean — `true` for built-in system roles that cannot be deleted.
- `base_role`: the underlying `EmployeeRole` enum value this custom role extends (e.g. `CASHIER`, `MANAGER`).
- `created_at`: UTC timestamp when the role was created.
- `updated_at`: UTC timestamp of the last modification.

## Table: saas_tenants

Multi-tenant SaaS business workspace registrations, subscription plans, branding logos, and onboarding approval states.

- `id`: string primary key (`tenant_demo` or `tenant_<slug>_<6hex>`).
- `slug`: unique URL-safe tenant slug (indexed).
- `business_name`: registered legal or trading name of the business.
- `owner_name`: full name of the registering business owner.
- `contact_email`: owner/work contact email address (indexed).
- `business_phone`: optional contact phone number.
- `business_address`: optional registered address.
- `industry`: optional business vertical or industry category.
- `logo_url`: optional company logo URL (`/api/saas/logos/<filename>` or `/zentio-mark.svg`).
- `plan_code`: subscribed SaaS tier (`core_full`, `growth_multi_branch`, `enterprise_ai_cluster`).
- `status`: workspace lifecycle status (`ACTIVE`, `PENDING_APPROVAL`, `REJECTED`, `SUSPENDED`).
- `decision_note`: optional review note recorded by a Zentio Platform Admin.
- `approved_at`: UTC timestamp when approved.
- `approved_by`: username of the Platform Admin who decided the registration.
- `created_at`: UTC timestamp when the business registered.

## Table: po_draft_backups

Temporary 30-second auto-saved purchase order draft backups isolated from `purchase_orders`.

- `id`: integer primary key (auto-increment).
- `tenant_id`: tenant identifier.
- `employee_id`: foreign key to `employees.id`.
- `editing_po_id`: optional ID of an existing PO being edited.
- `po_number_preview`: previewed PO number at the time of backup.
- `supplier_id`: selected supplier ID.
- `expected_date`: optional expected delivery date.
- `notes`: draft notes.
- `lines_json`: JSON array of draft line items.
- `updated_at`: UTC timestamp of the last auto-backup.

## Table: categories

Product category master table used for inventory classification and new-item PO entry.

- `id`: integer primary key (auto-increment).
- `tenant_id`: tenant identifier.
- `name`: unique category name within the tenant.
- `description`: optional category description.
- `created_at`: UTC timestamp when the category was created.

## Table: return_notes

Supplier-wise quality check failure and stock return note headers.

- `id`: integer primary key (auto-increment).
- `tenant_id`: tenant identifier.
- `return_number`: unique return note number (`RN-YYYYMMDD-XXXX`).
- `supplier_id`: foreign key to `suppliers.id`.
- `grn_id`: optional foreign key to `goods_received_notes.id`.
- `po_id`: optional foreign key to `purchase_orders.id`.
- `reasons_json`: JSON array of quality failure reasons.
- `notes`: optional inspection remarks.
- `total_returned_qty`: sum of returned units.
- `created_by`: employee ID.
- `created_at`: UTC timestamp.

## Table: return_note_lines

Line items returned to a supplier on a return note.

- `id`: integer primary key (auto-increment).
- `tenant_id`: tenant identifier.
- `return_note_id`: foreign key to `return_notes.id`.
- `item_id`: foreign key to `items.id`.
- `returned_qty`: quantity returned and deducted from stock.
- `unit_cost`: unit cost at the time of return.
- `reasons_json`: JSON array of per-line quality failure reasons.

## Table: departments

Organisational departments with optional department head linkage.

- `id`: integer primary key (auto-increment).
- `tenant_id`: tenant identifier.
- `name`: unique department name within the tenant.
- `description`: optional department description.
- `head_id`: optional foreign key to `employees.id`.
- `created_at`: UTC timestamp when the department was created.

## Table: attendance_records

Daily attendance entries per employee with check-in/out times and status.

- `id`: integer primary key (auto-increment).
- `tenant_id`: tenant identifier.
- `employee_id`: foreign key to `employees.id`.
- `date`: attendance date (unique per tenant and employee).
- `check_in`: optional UTC check-in timestamp.
- `check_out`: optional UTC check-out timestamp.
- `status`: attendance status enum (`PRESENT`, `ABSENT`, `LATE`, `HALF_DAY`, `ON_LEAVE`).
- `work_hours`: optional computed work duration in hours.
- `notes`: optional attendance remarks.
- `recorded_by`: foreign key to `employees.id` who recorded the entry.
- `created_at`: UTC creation timestamp.
- `updated_at`: UTC last-update timestamp.

## Table: leave_requests

Employee leave requests with Manager/Admin approval workflow.

- `id`: integer primary key (auto-increment).
- `tenant_id`: tenant identifier.
- `employee_id`: foreign key to `employees.id`.
- `leave_type`: leave category enum (`ANNUAL`, `SICK`, `CASUAL`, `UNPAID`, `EMERGENCY`).
- `start_date`: leave start date.
- `end_date`: leave end date.
- `days_count`: total requested leave days.
- `reason`: optional leave justification.
- `status`: approval status enum (`PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`).
- `reviewer_id`: optional foreign key to `employees.id` who reviewed the request.
- `decision_note`: optional reviewer note.
- `created_at`: UTC creation timestamp.
- `updated_at`: UTC last-update timestamp.

## Relationship Summary

- `suppliers` 1 → N `purchase_orders` 1 → N `po_lines` N → 1 `items`.
- `purchase_orders` 1 → N `goods_received_notes` 1 → N `grn_lines` N → 1 `items`.
- `items` 1 → N `stock_movements`; `employees` 1 → N `stock_movements`.
- `employees` 1 → N `sales` 1 → N `sale_lines` N → 1 `items`.
- `agent_cases` 1 → N `approvals`; `employees` 1 → N `approvals` (as reviewer).

## Enumerated Values

| Field | Allowed values |
|:--|:--|
| `employees.role` | `Cashier`, `Storekeeper`, `Purchasing_Officer`, `Manager`, `Admin` |
| `purchase_orders.status` | `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `PARTIALLY_RECEIVED`, `RECEIVED`, `CLOSED`, `CANCELLED` |
| `stock_movements.movement_type` | `SALE`, `GRN`, `ADJUSTMENT`, `RETURN` |
| `agent_cases.status` | `ACTIVE`, `PENDING_HUMAN`, `COMPLETED`, `FAILED` |
| `approvals.status` | `PENDING`, `APPROVED`, `REJECTED` |

## 5-Tier RBAC Permission Matrix

Zentio has exactly 5 roles. Access is enforced at the API layer and at the database query layer. Key: **R** = read, **R\*** = read with restricted columns, **W** = create or update through the application workflow, **—** = no access.

### Table-level access by role

| Table | Cashier | Storekeeper | Purchasing_Officer | Manager | Admin |
|:--|:--|:--|:--|:--|:--|
| `employees` | — | — | — | R (no `password_hash`) | R + W |
| `suppliers` | — | R | R + W | R + W | R + W |
| `items` | R\* (no `unit_cost`) | R\* (no `unit_cost`) | R | R + W (approved changes) | R + W |
| `purchase_orders` | — | R | R + W | R + W | R + W |
| `po_lines` | — | R\* (no `unit_price`) | R + W | R + W | R + W |
| `goods_received_notes` | — | R + W | R | R | R + W |
| `grn_lines` | — | R + W | R | R | R + W |
| `stock_movements` | — | R | R | R | R |
| `sales` | R + W (own sales only) | — | R | R | R |
| `sale_lines` | R + W (own sales only) | — | R | R | R |
| `agent_cases` | R (own cases) | R (own cases) | R (own cases) | R (all) | R (all) |
| `approvals` | — | R (own requests) | R + decide | R + decide | R + decide |

`stock_movements` rows are created by the system when a sale, GRN, return, or approved adjustment happens. No role edits them directly.

### What each role can read, write, and approve

| Role | Can read | Can write | Can approve |
|:--|:--|:--|:--|
| **Cashier** | Item name, category, `sale_price`, `stock_qty`, reorder values; own sales | POS sales, returns, voids of own sales; discounts up to 10% | Nothing |
| **Storekeeper** | Items (no `unit_cost`), suppliers, purchase orders and quantities, stock movements | GRNs against `APPROVED` or `PARTIALLY_RECEIVED` POs; stock adjustment requests | Nothing |
| **Purchasing_Officer** | Items including `unit_cost`, suppliers, POs, GRNs, sales, stock movements, approvals | Draft and submit POs, close POs, supplier records | POs and AI reorder proposals up to $1,000; PO line amendments |
| **Manager** | Everything in business tables except `password_hash`; all agent cases, approvals, and traces | Approved data corrections and reorder-level changes | POs above $1,000, stock adjustments, reorder-level changes, data corrections, discounts above 10%, low-confidence AI answers |
| **Admin** | Everything except `password_hash` (never exposed to anyone) | User accounts and roles; all Manager actions | Everything a Manager can approve |

### Restricted data (Permission Denied for unauthorised roles)

- `unit_cost` (cost price): Purchasing_Officer, Manager, Admin only.
- `po_lines.unit_price`: Purchasing_Officer, Manager, Admin only.
- Payroll, salary, and administrative tables or data: Admin only. Cashiers and Storekeepers can never access them. The 12 tables above hold no payroll data, so such requests are refused.
- `employees`: Manager (read) and Admin (read and write) only.
- `password_hash`: never returned by any API, query, or AI agent to anyone.

Asking for restricted data returns error code `RBAC_ROLE_VIOLATION` (shown as "Permission Denied").

### AI agent permissions

- **Help Agent:** zero direct database write access. It only explains and cites facts the asking user's role is allowed to see. It retrieves facts through the DB & System Agent in the asking user's role scope.
- **POS Agent (Cashier scope):** cannot read `unit_cost`, payroll, or run administrative queries.
- **DB & System Agent:** can run read-only SQL through the SQL guard (single `SELECT` statements only, allow-listed tables, row limit). To change data it must call `actions.dry_run()`, which creates a pending approval instead of writing.
- Every agent inherits the role of `agent_cases.initiator_role`. An agent can never see more than the user who asked.
