## Summary

<!-- Describe what this PR changes and why. -->

## Type of Change

- [ ] Bug fix (non-breaking change fixing an issue)
- [ ] New feature (non-breaking change adding functionality)
- [ ] Documentation update
- [ ] CI/CD or infrastructure change
- [ ] Refactor / test improvement

## Related Issues / Context

<!-- Link related issues or workflow runs if applicable. -->

## Verification Checklist

- [ ] `python -m pytest project/tests -q -p no:cacheprovider` passes with 0 failures
- [ ] `npm --prefix project/web run build` succeeds (if `project/web/` was modified)
- [ ] Locked 90-case benchmark cases (`project/benchmarks/cases/*.json`) were NOT altered
- [ ] Multi-tenant (`tenant_id`) scoping and RBAC boundaries are preserved
- [ ] Zero secrets, `.env` files, `.db` binaries, or runtime `logs/` are included in the diff
