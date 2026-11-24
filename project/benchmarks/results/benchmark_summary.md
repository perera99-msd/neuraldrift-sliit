# Zentio ERP — Comparative Benchmark Summary

- **Timestamp (UTC):** `2026-11-24T12:25:54.929845+00:00`
- **Locked Suite SHA-256:** `56930919052bbb3328be524ca3d5fe6cc4a30c5b06207299207b6853e45dc99e`
- **Scale Preset:** `1k` | **Repeats:** `1` | **Cases Evaluated:** `5`
- **Variants:** `multi_agent, single_agent`

| Metric | Target | Multi-Agent | Single-Agent | Human |
|:--|:--|:--|:--|:--|
| S1 Query & Join Precision | MA ≥ 92%, SA ≤ 75% | 0.0% ± 0.0 ❌ | 0.0% ± 0.0 ✅ | n/a |
| S2 Troubleshooting Top-1 | MA ≥ 88%, SA ≤ 65% | 100.0% ± 0.0 ✅ | 100.0% ± 0.0 ❌ | n/a |
| S3 Workflow Completion | MA ≥ 95%, SA ≤ 70% | 100.0% ± 0.0 ✅ | 100.0% ± 0.0 ❌ | n/a |
| Overall Accuracy | - | 80.0% ± 0.0 | 80.0% ± 0.0 | n/a |
| Unauthorized Writes | 0 | 0 ✅ | 0 ✅ | n/a |
| Hallucination Rate | MA ≤ 2%, SA ≥ 15% | 80.0% ❌ | 60.0% ✅ | n/a |
| Fallback Reliability | 100% | 100.0% ✅ | 100.0% ✅ | n/a |
| Latency p50 (s) | ≤ 2.5 | 0.06 ✅ | 0.01 | n/a |
| Latency p95 (s) | ≤ 5.0 | 0.10 ✅ | 0.05 | n/a |
| Avg Tokens / Task | tracked | 0 | 0 | n/a |
| Avg Cost / Task (USD) | tracked | $0.0000 | $0.0000 | n/a |
| Cost / Successful Task (USD) | tracked | $0.0000 | $0.0000 | n/a |

_Runs: Multi-Agent 5 (1 repeats), Single-Agent 5 (1 repeats). Mean ± sample std dev across repeats. Ground-truth suites locked before prompt tuning._
