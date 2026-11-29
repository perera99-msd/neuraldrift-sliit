# Zentio ERP — User Manual

Step-by-step guides for each role across the full Zentio ERP platform. Your AI Store Team includes four specialist bots: **Nova** (AI Team Lead / `orchestrator`), **Pip** (Cashier & Counter Bot / `pos_agent`), **Atlas** (Stock & Buying Analyst Bot / `db_agent`), and **Sage** (Policy & Receiving Helper Bot / `help_agent`).

The web workspace includes:
- **Overview**: Executive KPIs, revenue & category charts, stock health, and AI Store Team quick actions.
- **AI Agents (Your AI Store Team)**: Meet **Nova**, **Pip**, **Atlas**, and **Sage**, work with any specialist bot 1-on-1, watch multi-bot teamwork live, and compare team performance.
- **POS Checkout**: Barcode/SKU point-of-sale terminal, cash/card/mobile payments, thermal receipts, and **Pip** counter assistant.
- **Sales Suite**: **Customers**, **Quotations** (with 1-click conversion to orders), **Sales Orders** (confirm & dispatch), **Invoices & Payments**, and **Customer Returns** (credit notes & restock/scrap).
- **Purchasing Suite**: **Purchase Orders & Approvals**, **Goods Receiving (GRN)**, **Suppliers**, **Supplier Bills** (3-way PO/GRN match), and **Supplier Returns**.
- **Inventory Suite**: **Products** catalog, **Stock Movements** ledger, **Warehouses & Transfers**, **Product Categories**, and **Sticker Printer** (A4 barcode labels).
- **Human Resources**: Employee directory, departments, daily attendance check-in/out, and leave approvals.
- **Reports & Analytics**, **Role & Access (RBAC)**, **SaaS Tenants**, and **System & Traces** (backend health, LLM failover, and live agent traces).

What you can see depends on your role. For rules and numbers see workflow_rules.md; for table fields see data_dictionary.md.

## Signing In

1. Open http://localhost:8000.
2. Enter your username and password. The system issues a login token valid for 480 minutes (8 hours).
3. Your role (Cashier, Storekeeper, Purchasing_Officer, Manager, or Admin) is shown in the header. Menus and data are limited to that role.
4. Press `Ctrl + K` at any time to use **Universal Search** across products, employees, categories, suppliers, customers, warehouses, orders, and AI bots.
5. After 8 hours, sign in again.

## Your AI Store Team & Support Chat (all roles)

1. Click the floating **Ask Sage · Support Bot** button in the bottom-right corner for instant store policy, staff access, and delivery (GRN) troubleshooting.
2. Open **AI Agents** in the left sidebar to work directly with:
   - **Nova** (`orchestrator`) — AI Team Lead who coordinates multi-bot tasks and pauses risky actions for human approval.
   - **Pip** (`pos_agent`) — Cashier & Counter Bot for item price/stock checks, POS checkouts, 10% discount rule checks, and W1 low-stock alerts.
   - **Atlas** (`db_agent`) — Stock & Buying Analyst Bot for 30-day sales velocity, slow movers, supplier reliability, warehouse/sales analytics, W3 night anomaly checks, and dry-run Purchase Order proposals.
   - **Sage** (`help_agent`) — Policy & Receiving Helper Bot for handbook guidance, W2 5% GRN over-receipt resolution, and privacy/injection protection.
3. If you ask for data your role cannot access (for example a Cashier asking for `unit_cost`), you get "Permission Denied".
4. If an answer shows low confidence (below 0.75) or proposes creating/amending an order, it pauses for human review.

## Cashier Guide

### Process a POS sale

1. Open the POS Screen.
2. Scan or search each item by SKU or name. Check the quantity.
3. If the quantity is more than the stock shown, reduce it. Sales cannot take stock below zero.
4. Review the subtotal.
5. Apply a discount if needed (see below).
6. Press Complete Sale. Zentio saves the sale, reduces stock, and records the movement.
7. If stock falls to or below the item's reorder point, Zentio automatically starts a reorder review for the Purchasing Officer. You do not need to do anything.

### Apply a valid discount

1. Enter the discount percentage in the discount box.
2. A discount of 10% or less is applied automatically.
3. A discount above 10% is blocked (`DISCOUNT_OFF_POLICY`) and flagged to a Manager. Reduce it to 10% or less, or ask a Manager to approve a larger discount.
4. Repeated attempts at off-policy discounts are noticed by the system and shown to the Manager in a neutral review summary.

### Handle returns and voids

1. Open the sale from Recent Sales.
2. Choose Return for part of a sale, or Void to cancel the whole sale.
3. Select the reason. The system restores the stock with a `RETURN` movement.
4. Voided sales are marked `is_voided`. Unusually many voids in one shift are flagged to the Manager.
5. You can only void your own sales.

## Storekeeper Guide

### Log a GRN against an approved purchase order

1. Open Purchase Orders and find the PO. Its status must be `APPROVED` or `PARTIALLY_RECEIVED`. A `DRAFT`, `PENDING_APPROVAL`, or `CLOSED` PO cannot be received (`PO_INVALID_STATUS`).
2. Choose New GRN for that PO.
3. For each line, enter the received quantity, the accepted quantity, and the rejected quantity (accepted + rejected = received).
4. Add notes for any damage or difference.
5. Save. Stock increases by the accepted quantity.
6. The PO moves to `PARTIALLY_RECEIVED` if some lines are still short, or `RECEIVED` when all lines are complete.

### Handle over-receipts and variances

1. The maximum accepted quantity is the ordered quantity plus 5%. For 100 ordered, the maximum is 105.
2. If the GRN is rejected with `GRN_OVER_RECEIPT_TOLERANCE`, choose one option:
   - **Option A:** enter received 110, accepted 105, rejected 5, and add a note "5 excess units rejected". Return the excess to the supplier.
   - **Option B:** ask the Purchasing Officer to approve a PO line amendment that raises the ordered quantity, then save the GRN again.
3. If you received fewer units than ordered, save the GRN with the real quantities. The PO stays `PARTIALLY_RECEIVED` until the rest arrives.
4. Never change stock numbers by hand. A stock correction needs a Manager's approval.
5. If you are stuck, ask the chat: "Why can't I save this GRN?".

## Purchasing Officer Guide

### Review AI reorder proposals in the Approval Queue

1. Open the Approval Queue. Pending proposals show the item, suggested quantity, and supplier.
2. Open a proposal and read the evidence panel: 30-day sales velocity, supplier lead time, current stock, reorder point, safety stock, and any open POs.
3. Check the proposed change (the dry-run diff). Nothing has been saved yet.
4. Check the confidence value. A value below 0.75 means extra caution.
5. Check the total cost. A PO above $1,000 must be approved by a Manager.

### Approve or reject a proposal

1. Press Approve to create the PO in `PENDING_APPROVAL`, or press Reject.
2. Add a decision note. A note is required when rejecting.
3. Approve the PO itself from Purchase Orders (`PENDING_APPROVAL` → `APPROVED`) if the total is $1,000 or less. If it is higher, pass it to a Manager.
4. A rejected PO returns to `DRAFT`.

### Create and manage POs manually

1. Choose New Purchase Order, select the supplier, and add lines with quantity and price. The PO starts as `DRAFT`.
2. Press Submit for Approval to move it to `PENDING_APPROVAL`.
3. After goods are received, review variances and press Close (`RECEIVED` → `CLOSED`). To close a PO that is only partly received, use Short-Close and add a note.
4. To approve a PO line amendment (for over-receipts, Option B), open the request in the Approval Queue and approve it.

## Manager Guide

### Review anomaly alerts

1. Alerts appear when the system sees a stock pattern that needs checking, for example three negative stock adjustments between 2:00 AM and 3:30 AM with no purchase order or damage record.
2. Open the alert. It lists the timeline, the affected SKUs, and the actor ids. It describes facts only and does not accuse anyone.
3. Follow the reconciliation steps: count the stock physically, compare with the system, check for damage or system errors, and then submit an adjustment with a reason code if there is a real difference.
4. Approve or reject adjustments in the Approval Queue.
5. Record the outcome in the case notes.

### Approve higher-risk actions

Managers approve purchase orders above $1,000, stock adjustments, reorder-level changes, data corrections, discounts above 10%, and AI answers with confidence below 0.75.

### Inspect agent decision traces

1. Open the Live Trace Viewer and enter a case id (shown on each proposal or alert).
2. Each line shows time, sender, receiver, intent, tool used, model, tokens, cost, latency, confidence, whether approval was required, whether a fallback was used, and any error.
3. The same data is stored in the append-only file `logs/traces.jsonl`.
4. Use it to check why an agent proposed something and to confirm no write happened without approval.

## Admin Guide

### Manage user roles

1. Open the User Management area (Admin role only).
2. To add a user, enter a username, a temporary password, and a role (`Cashier`, `Storekeeper`, `Purchasing_Officer`, `Manager`, or `Admin`).
3. To change a role, select the user and choose the new role. The change applies at the next sign-in.
4. Give each person the lowest role that lets them do their job.
5. Passwords are stored as hashes and cannot be viewed by anyone, including Admins.

### Admin responsibilities

- Admins can do everything a Manager can, including approvals and trace inspection.
- Admins cannot make an AI agent skip the approval queue: agent writes always need a human decision.
- Review `logs/traces.jsonl` regularly for errors and fallbacks (see the FAQ on agent timeouts).

## Troubleshooting Quick Links

- GRN will not save → see faqs.md "Why can't I save this GRN?".
- PO stuck → see faqs.md "Why is a Purchase Order still in PENDING_APPROVAL?".
- Discount blocked → see faqs.md "Why was my POS discount blocked or flagged?".
- Permission Denied → see faqs.md "Why did I get a Permission Denied error?".
