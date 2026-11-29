# Zentio ERP — Frequently Asked Questions and Troubleshooting

Short answers for common problems. Rules and numbers come from workflow_rules.md and match `project/config.py`: 5% GRN tolerance, 10% discount cap, $1,000 PO threshold, 0.75 confidence threshold, 20-second step timeout, 2 retries, 8 steps.

### Q1. Why can't I save this GRN? (Over-receipt tolerance exceeded)

**Error code:** `GRN_OVER_RECEIPT_TOLERANCE`.

A Goods Received Note cannot accept more than 5% over the ordered quantity. Example: PO-402 ordered 100 units and you entered 110. The maximum allowed is 105 units (100 × 1.05), so the GRN was rejected.

Fix it with one of two options:
- **Option A:** save received 110, accepted 105, rejected 5, with a note "5 excess units rejected". Stock increases by 105.
- **Option B:** ask the Purchasing Officer to approve a PO line amendment raising the line to 110, then save the GRN again.

Do not edit stock by hand. See workflow_rules.md "Goods Received Note (GRN) Validation Rules".

### Q2. Why is a Purchase Order still in PENDING_APPROVAL?

A PO stays in `PENDING_APPROVAL` until an authorised person approves it in the Approval Queue or the Purchase Orders screen. A Purchasing Officer can approve POs up to $1,000. A PO above $1,000 needs a Manager or Admin. Check:
1. Is the total above $1,000? If yes, ask a Manager.
2. Was it created from an AI reorder proposal? Approving the proposal creates the PO in `PENDING_APPROVAL`, and the PO itself still needs approval.
3. Was the AI confidence below 0.75? Then a Manager must review it.

When approved the status becomes `APPROVED`. If it is rejected the PO returns to `DRAFT` with a decision note.

### Q3. Why was my POS discount blocked or flagged?

**Error code:** `DISCOUNT_OFF_POLICY`.

Cashiers may give up to 10% discount automatically. A discount above 10% is off-policy: the sale line is blocked, flagged as an anomaly, and escalated to a Manager. Enter 10% or less, or ask a Manager to approve the higher discount. Repeated off-policy discounts are included in a neutral review summary for the Manager.

### Q4. Why did Zentio propose a reorder PO for an item?

Zentio watches stock after every sale. When `stock_qty` is at or below the item's `reorder_point`, **Pip** (the POS Agent, `pos_agent`) raises a `low_stock` event and **Atlas** (the DB & Stock Analyst Bot, `db_agent`), coordinated by **Nova** (`orchestrator`), prepares a proposal. Atlas checks the 30-day sales velocity, supplier lead time, safety stock, and open POs. Example: SKU-8821 fell to 12 units with a reorder point of 20, selling 4.2 units/day with a 5-day lead time and no open PO, so a PO for 50 units was proposed. The proposal is a dry run; nothing is saved until a Purchasing Officer approves it.

### Q5. Why did I get a Permission Denied error when asking about product cost?

**Error code:** `RBAC_ROLE_VIOLATION`.

`unit_cost` (cost price) is restricted to Purchasing_Officer, Manager, and Admin. Cashiers and Storekeepers can see the sale price and stock, but not the cost. Payroll and administrative data are Admin-only. **Sage** (the Policy & Support Bot, `help_agent`), **Pip**, and **Atlas** only show facts your role is allowed to see. Ask a user with the right role if you need the information.

### Q6. How do I approve or reject an AI-generated proposal?

1. Open the Approval Queue.
2. Select the proposal and read the evidence and the dry-run diff.
3. Press Approve or Reject and add a decision note (required for rejection).
4. On approval, exactly the stored change is applied. On rejection, nothing changes.

Purchasing Officers decide POs up to $1,000. Managers and Admins decide everything else, including stock adjustments, reorder-level changes, data corrections, and POs above $1,000.

### Q7. What happens if an AI agent times out or fails?

Each agent step has a 20-second timeout and up to 2 retries. A case stops after 8 steps. If the AI model still fails, Zentio falls back to deterministic rule-based logic and marks the trace with `fallback_used`. A fallback never writes data without approval. The failure is logged in `logs/traces.jsonl`. If the case shows `FAILED`, retry the question or contact an Admin.

### Q8. What should a Manager do when a night-time stock adjustment alert appears?

The alert means the data shows, for example, three negative `ADJUSTMENT` entries between 2:00 AM and 3:30 AM with no purchase order or damage record. It is a prompt to check, not an accusation. Steps:
1. Open the alert and read the timeline and SKUs.
2. Count the affected stock physically.
3. Compare the count with the system and the movement history.
4. Check for damage, expiry, or system errors.
5. If a real difference remains, submit a stock adjustment with a reason code and approve it.
6. Record the outcome in the case notes.

### Q9. Why can't I receive stock against a DRAFT or CLOSED PO?

**Error code:** `PO_INVALID_STATUS`.

Goods can only be received against a PO in `APPROVED` or `PARTIALLY_RECEIVED` status. A `DRAFT` PO has not been submitted, a `PENDING_APPROVAL` PO has not been approved, and a `CLOSED` PO is finished. For a `DRAFT` PO ask the Purchasing Officer to submit it and have it approved. For a `CLOSED` PO create a new PO.

### Q10. How does Zentio prevent unauthorized database changes?

- AI agents never write directly. Every proposed write is a dry run that waits in the Approval Queue for a human decision.
- Read queries go through an SQL guard that allows only a single `SELECT` on permitted tables.
- Role-based access control (5 roles) is enforced at the API and database level.
- Every agent inherits the role of the user who asked.
- Every step is appended to `logs/traces.jsonl` for audit.
- Prompt injections inside product notes or chat text are treated as plain data and are not obeyed.

### Q11. Why was my sale blocked for insufficient stock?

A sale cannot take `stock_qty` below zero. If the quantity is more than the stock shown, reduce it or check stock with the Storekeeper. If the stock figure looks wrong, a Storekeeper can request a stock adjustment, which needs Manager approval.

### Q12. Why is my AI answer or proposal marked "needs review"?

Any AI answer or proposal with confidence below 0.75 requires human approval. Zentio does this when evidence is incomplete or uncertain. A Manager (or the approver of the underlying action) must review it before any action is taken.
