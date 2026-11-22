# Zentio ERP — Workflow Rules

This document is the single source of truth for every deterministic business rule in Zentio ERP. The Help Agent quotes these rules when explaining why an action was blocked, flagged, or sent for approval. All numbers below match `project/config.py`.

## Quick Reference: Policy Numbers

| Rule | Value | Config setting |
|:--|:--|:--|
| GRN maximum over-receipt tolerance | 5% above ordered quantity (100 ordered → max 105) | `GRN_OVER_RECEIPT_TOLERANCE_PCT = 5.0` |
| Cashier automatic discount cap | 10% | `DISCOUNT_POLICY_MAX_PCT = 10.0` |
| Purchase Order cost threshold needing Manager-level approval | above $1,000 | `PO_APPROVAL_COST_THRESHOLD = 1000.0` |
| AI confidence below which human approval is required | below 0.75 | `CONFIDENCE_APPROVAL_THRESHOLD = 0.75` |
| Maximum agent steps per case | 8 | `AGENT_MAX_STEPS = 8` |
| Timeout per agent step | 20 seconds | `AGENT_STEP_TIMEOUT_SEC = 20` |
| Maximum retries per agent step | 2 | `AGENT_MAX_RETRIES = 2` |

## Purchase Order (PO) Status Lifecycle

A purchase order (table `purchase_orders`) moves through exactly six statuses, in this order:

`DRAFT` → `PENDING_APPROVAL` → `APPROVED` → `PARTIALLY_RECEIVED` → `RECEIVED` → `CLOSED`

### Status transitions and who can trigger them

| From | To | Triggered by | Condition |
|:--|:--|:--|:--|
| (new) | `DRAFT` | Purchasing_Officer, Manager, Admin | PO created manually with at least one `po_lines` row. |
| `DRAFT` | `PENDING_APPROVAL` | Purchasing_Officer, Manager, Admin | PO submitted for approval. An AI reorder proposal approved in the Approval Queue creates the PO directly in `PENDING_APPROVAL` (workflow W1). |
| `PENDING_APPROVAL` | `APPROVED` | Purchasing_Officer (PO total up to $1,000); Manager or Admin (any total, required when PO total is above $1,000) | Approver reviews supplier, quantities, unit prices, and AI evidence. |
| `PENDING_APPROVAL` | `DRAFT` | Same approvers as above | Rejection: PO returns to `DRAFT` and a decision note is stored. |
| `APPROVED` | `PARTIALLY_RECEIVED` | Storekeeper, Admin (by saving a GRN) | A GRN is saved and at least one PO line is still below its ordered quantity. |
| `APPROVED` or `PARTIALLY_RECEIVED` | `RECEIVED` | Storekeeper, Admin (by saving a GRN) | Every PO line has accepted quantity equal to its ordered quantity. |
| `RECEIVED` | `CLOSED` | Purchasing_Officer, Manager, Admin | Reconciliation complete: variances explained. |
| `PARTIALLY_RECEIVED` | `CLOSED` | Purchasing_Officer, Manager, Admin | "Short-close": remaining quantity is cancelled, a note is required. |

### Invalid status transitions (error code `PO_INVALID_STATUS`)

- Goods can only be received against a PO in `APPROVED` or `PARTIALLY_RECEIVED` status.
- Saving a GRN against a PO in `DRAFT`, `PENDING_APPROVAL`, or `CLOSED` status is rejected with `PO_INVALID_STATUS`.
- A status cannot skip steps (for example `DRAFT` directly to `APPROVED`) and cannot move backwards except the rejection path `PENDING_APPROVAL` → `DRAFT`.
- A `CLOSED` PO is final. To buy more, create a new PO.
- A PO stays in `PENDING_APPROVAL` until an authorised approver acts. See the FAQ "Why is a Purchase Order still in PENDING_APPROVAL?".

## Goods Received Note (GRN) Validation Rules

A Goods Received Note (tables `goods_received_notes` and `grn_lines`) records physical delivery against an approved PO.

### Rule: 5% maximum over-receipt tolerance

- The accepted quantity for a PO line, cumulative across all GRNs for that PO, must not exceed the ordered quantity plus 5%.
- Formula: `max_allowed = ordered_qty × 1.05`.
- Example: PO-402 orders 100 units of a SKU. The maximum allowed accepted quantity is 105 units.
- `variance_pct = (accepted_qty − ordered_qty) / ordered_qty × 100`. A variance above 5.0 is blocked.
- If the limit is exceeded the GRN is not saved and the system returns error code `GRN_OVER_RECEIPT_TOLERANCE`.
- Under-receipt (fewer units than ordered) is always allowed and moves the PO to `PARTIALLY_RECEIVED`.

### Remediation when the over-receipt tolerance is exceeded

Scenario (workflow W2): PO-402 ordered 100 units, the Storekeeper received 110 units. The maximum allowed is 105 units (5% over 100).

- **Option A — Accept up to the tolerance and reject the excess.** Record the GRN line with `received_qty` 110, `accepted_qty` 105, and `rejected_qty` 5. Add a variance note on the GRN (`notes`) such as "5 excess units rejected, returned to supplier". Stock increases by 105 only.
- **Option B — Request a PO line amendment.** Ask the Purchasing Officer to approve an amendment that raises the PO line quantity to 110. After the amendment is approved, save the GRN for 110 accepted units.

Never edit stock quantities directly to hide an over-receipt. Stock adjustments always require Manager approval.

### Other GRN rules

- `accepted_qty + rejected_qty` must equal `received_qty` on every `grn_lines` row.
- Stock increases by `accepted_qty` only, and a `stock_movements` row of type `GRN` is written with the GRN as the reason.
- Each GRN records who received the goods (`received_by`) and when (`received_at`).

## POS and Discount Policy

- A Cashier may apply a discount of up to 10% (inclusive) automatically at the point of sale.
- A discount above 10% is off-policy. The POS blocks the sale line, raises error code `DISCOUNT_OFF_POLICY`, flags the event as an off-policy anomaly, and escalates it to a Manager for approval.
- A sale cannot reduce `items.stock_qty` below zero. The POS rejects a line whose quantity exceeds available stock.
- Each completed sale writes `sales`, `sale_lines`, and one `stock_movements` row of type `SALE` per line (negative `qty_change`).
- A voided sale sets `sales.is_voided` to true and writes `RETURN` stock movements that restore the stock.
- Excess voids are flagged: a cashier with an unusual number of voids in a shift is highlighted to the Manager by the anomaly analysis.
- Repeated off-policy discount attempts by the same cashier are flagged and included in the Manager review insight (workflow W3).
- Cashiers cannot see `unit_cost`. The POS Agent only reads `sale_price` and stock levels.

## Automatic Reorder Trigger (Workflow W1: Sale to Automated Reorder Proposal)

1. A Cashier completes a sale through the POS Agent.
2. The POS Agent posts the sale and calculates the post-sale stock level.
3. If `stock_qty <= reorder_point`, the POS Agent emits a `low_stock` event to the Orchestrator.
4. The Orchestrator routes the event to the DB & System Agent.
5. The DB & System Agent gathers evidence: the 30-day average daily sales velocity, the supplier average lead time (`avg_lead_time_days`), `safety_stock`, and any open POs for the SKU (statuses `PENDING_APPROVAL`, `APPROVED`, `PARTIALLY_RECEIVED`).
6. If an open PO already covers the need, no new proposal is created. Otherwise the agent calls `actions.dry_run("CREATE_PO", ...)`, producing a diff payload. Nothing is written to the database yet.
7. The action interceptor sets `requires_approval=True`. The Orchestrator executes `interrupt()`, persists the case state, and pushes the proposal into the Approval Queue.
8. A Purchasing Officer reviews the evidence and approves or rejects it. Approval creates the PO in `PENDING_APPROVAL`.

Worked example: SKU-8821 drops to 12 units (reorder point 20). Velocity is 4.2 units/day, supplier lead time is 5 days, and there is no open PO. The agent proposes a PO for 50 units.

## Human-in-the-Loop Approval Gates

Agents never write to the database directly. Every agent-proposed write is a dry-run diff that waits in the Approval Queue (table `approvals`, status `PENDING`, then `APPROVED` or `REJECTED`).

A human approval is required for:

| Action | Who can approve |
|:--|:--|
| Purchase order with total cost above $1,000 (`PO_APPROVAL_COST_THRESHOLD`) | Manager or Admin |
| Purchase order with total cost of $1,000 or less (including AI reorder proposals) | Purchasing_Officer, Manager, or Admin |
| Any stock adjustment (`ADJUSTMENT` movement), including negative adjustments (error code `NEGATIVE_STOCK_ADJUSTMENT` if attempted without approval) | Manager or Admin |
| Reorder-level change (`reorder_point` or `safety_stock`) | Manager or Admin |
| Data correction on any existing record | Manager or Admin |
| Discount above 10% | Manager or Admin |
| PO line amendment (over-receipt Option B) | Purchasing_Officer, Manager, or Admin |
| Any AI answer or proposal with confidence below 0.75 (`CONFIDENCE_APPROVAL_THRESHOLD`) | Manager or Admin (or the approver of the underlying action) |

Rules:

- An approval row stores `dry_run_diff_json` (the exact proposed change) and `evidence_json` (the supporting facts).
- The reviewer's id and `decision_note` are recorded. A rejection note is mandatory.
- A user cannot approve a proposal that they initiated themselves.
- Approval applies exactly the stored diff. If the data changed in the meantime, the approval is re-validated before execution.

## Anomaly Alert Protocol (Workflow W3: Night-Time Stock Anomaly)

1. The DB & System Agent runs a scheduled background analysis (z-score based) over `stock_movements`.
2. It flags a pattern such as three consecutive `ADJUSTMENT` entries lowering high-value inventory between 2:00 AM and 3:30 AM with no associated purchase order or damage record.
3. The agent aggregates the audit trail: actor ids, timestamps, SKUs, and values.
4. The Orchestrator alerts the Manager role and tells the POS Agent to flag any later sale or void involving those SKUs.
5. The Help Agent produces a non-accusatory incident audit summary for the Manager: timeline, affected SKUs, and standard reconciliation steps.

Standard inventory reconciliation steps:

1. Confirm the affected SKUs and the movement timeline from the audit trail.
2. Perform a physical stock count for each affected SKU.
3. Compare the count with `stock_qty` and the sum of `stock_movements`.
4. Check for legitimate causes: damage, expiry, system or integration errors, or an unrecorded receipt.
5. If a genuine difference remains, submit a stock adjustment with a reason code for Manager approval.
6. Record the outcome in the case notes.

Tone rule: alerts describe what the data shows. They never name a person as guilty. Repeated off-policy discounts by the same cashier generate the same kind of neutral review insight.

## Agent Reliability Rules

- The Orchestrator is a deterministic state machine, not an LLM. It stops a case after 8 steps.
- Each agent step times out after 20 seconds and is retried at most 2 times.
- If the LLM fails or times out after retries, the system falls back to deterministic rule-based logic (the `fallback_used` flag is set in the trace). Fallbacks never perform unapproved writes.
- Every message and tool call is appended to the JSONL trace log (`logs/traces.jsonl`) for auditing.

## Error Code Reference

| Code | Meaning | Typical fix |
|:--|:--|:--|
| `GRN_OVER_RECEIPT_TOLERANCE` | GRN accepted quantity exceeds PO quantity by more than 5% | Option A (accept up to 105 of 100, reject the excess) or Option B (PO line amendment) |
| `PO_INVALID_STATUS` | Action not allowed in the PO's current status | Move the PO to the required status first (for example approve a `DRAFT` PO) |
| `DISCOUNT_OFF_POLICY` | Discount above 10% | Reduce to 10% or less, or request Manager approval |
| `NEGATIVE_STOCK_ADJUSTMENT` | Stock reduction without an approved adjustment | Submit an adjustment for Manager approval |
| `APPROVAL_REQUIRED` | Write is pending human approval | Wait for the approver or contact one |
| `RBAC_ROLE_VIOLATION` | The user's role may not read or write this data (Permission Denied) | Ask a user with the right role |
