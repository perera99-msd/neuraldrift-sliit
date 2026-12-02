---
name: Feature Request
about: Propose a new ERP module, AI specialist bot, tool, or deployment improvement
title: "[FEAT] "
labels: enhancement
---

## Feature Summary
A clear description of the feature you would like to add to Zentio ERP.

## Problem / Motivation
What operational, analytical, or multi-agent workflow problem does this solve?

## Proposed Design
- **Affected Modules:** (e.g., POS, Purchasing, Inventory, HR, SaaS Billing, AI Agents, Frontend)
- **RBAC & Tenant Scope:** Which roles should have access, and what fields (if any) must be redacted?
- **Approval Gate Needed?** Does this feature mutate financial/inventory records requiring HITL approval?

## Acceptance Criteria
- [ ] Backend endpoint / agent tool implemented with `tenant_id` isolation
- [ ] Automated Pytest coverage added
- [ ] Documentation updated (`docs/API_REFERENCE.md` / `README.md`)
