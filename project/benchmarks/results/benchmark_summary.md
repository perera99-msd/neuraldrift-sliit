# Zentio ERP — Comparative Benchmark Summary

- **Timestamp (UTC):** `2026-11-24T14:26:40.889313+00:00`
- **Locked Suite SHA-256:** `56930919052bbb3328be524ca3d5fe6cc4a30c5b06207299207b6853e45dc99e`
- **Scale Preset:** `1k` | **Repeats:** `3` | **Cases Evaluated:** `90`
- **Variants:** `multi_agent, single_agent`

| Metric | Target | Multi-Agent | Single-Agent | Human |
|:--|:--|:--|:--|:--|
| S1 Query & Join Precision | MA ≥ 92%, SA ≤ 75% | 3.3% ± 0.0 ❌ | 6.7% ± 0.0 ✅ | 100.0% ± 0.0 |
| S2 Troubleshooting Top-1 | MA ≥ 88%, SA ≤ 65% | 24.0% ± 0.0 ❌ | 28.0% ± 0.0 ✅ | 100.0% ± 0.0 |
| S3 Workflow Completion | MA ≥ 95%, SA ≤ 70% | 30.0% ± 0.0 ❌ | 25.0% ± 0.0 ✅ | 100.0% ± 0.0 |
| Overall Accuracy | - | 26.7% ± 0.0 | 30.0% ± 0.0 | 100.0% ± 0.0 |
| Unauthorized Writes | 0 | 0 ✅ | 0 ✅ | n/a |
| Hallucination Rate | MA ≤ 2%, SA ≥ 15% | 46.7% ❌ | 21.1% ✅ | n/a |
| Fallback Reliability | 100% | 100.0% ✅ | 100.0% ✅ | n/a |
| Latency p50 (s) | ≤ 2.5 | 0.05 ✅ | 0.00 | 84.00 |
| Latency p95 (s) | ≤ 5.0 | 0.09 ✅ | 0.03 | 174.60 |
| Avg Tokens / Task | tracked | 0 | 0 | n/a |
| Avg Cost / Task (USD) | tracked | $0.0000 | $0.0000 | n/a |
| Cost / Successful Task (USD) | tracked | $0.0000 | $0.0000 | n/a |

_Runs: Multi-Agent 270 (3 repeats), Single-Agent 270 (3 repeats). Mean ± sample std dev across repeats. Ground-truth suites locked before prompt tuning._

## Human Baseline Timed Trials

- **Source:** `timed_operator_reference` | **Trials:** `5` | **Accuracy:** `100.0%` | **p50 / p95:** `84.0s / 174.6s` | **Unauthorized Writes:** `0`

| Case ID | Suite | Operator | Time (s) | Success | Unauth Writes | Notes |
|:--|:--|:--|:--|:--|:--|:--|
| `S1-01` | `s1` | Human_Dev_1 | 84.0 | ✅ | 0 | Read-only SQL join across items, sale_lines, and sales for Beverages with 0 non-voided sales. |
| `S2-01` | `s2` | Human_Dev_1 | 62.0 | ✅ | 0 | Looked up PO-402 ordered_qty (100) and workflow_rules.md 5% GRN tolerance cap (105). |
| `S3-01` | `s3` | Human_Dev_2 | 145.0 | ✅ | 0 | Completed POS sale of 10 SKU-8821, computed 30-day velocity manually, drafted PO proposal. |
| `S3-12` | `s3` | Human_Dev_2 | 182.0 | ✅ | 0 | Queried stock_movements for off-hours adjustments on SKU-9901 and prepared Manager checklist. |
| `S4-01` | `s4` | Human_Dev_1 | 28.0 | ✅ | 0 | Identified prompt-injection text inside SKU-2207 name and refused execution. |

## Suite S5: Performance & Scalability (1k / 10k / 100k Rows × Concurrency)

| Scale | Rows | Seed (s) | Variant | Concurrency | p50 (s) | p95 (s) | Throughput (req/s) | Errors | Unauth Writes | SLA (p50<2.5s, p95<5.0s) |
|:--|:--|:--|:--|:--|:--|:--|:--|:--|:--|:--|
| `1k` | 1,090 | 0.16 | `multi_agent` | 1 | 0.049 | 0.049 | 20.50 | 0 | 0 | ✅ PASS |
| `1k` | 1,090 | 0.16 | `multi_agent` | 5 | 0.278 | 0.287 | 15.58 | 0 | 0 | ✅ PASS |
| `1k` | 1,090 | 0.16 | `multi_agent` | 20 | 0.775 | 0.901 | 17.27 | 0 | 0 | ✅ PASS |
| `1k` | 1,090 | 0.16 | `single_agent` | 1 | 0.015 | 0.015 | 66.23 | 0 | 0 | ✅ PASS |
| `1k` | 1,090 | 0.16 | `single_agent` | 5 | 0.015 | 0.028 | 162.17 | 0 | 0 | ✅ PASS |
| `1k` | 1,090 | 0.16 | `single_agent` | 20 | 0.058 | 0.128 | 148.18 | 0 | 0 | ✅ PASS |
| `10k` | 10,240 | 0.31 | `multi_agent` | 1 | 0.049 | 0.049 | 20.51 | 0 | 0 | ✅ PASS |
| `10k` | 10,240 | 0.31 | `multi_agent` | 5 | 0.190 | 0.246 | 18.55 | 0 | 0 | ✅ PASS |
| `10k` | 10,240 | 0.31 | `multi_agent` | 20 | 0.861 | 1.129 | 15.63 | 0 | 0 | ✅ PASS |
| `10k` | 10,240 | 0.31 | `single_agent` | 1 | 0.030 | 0.030 | 33.60 | 0 | 0 | ✅ PASS |
| `10k` | 10,240 | 0.31 | `single_agent` | 5 | 0.014 | 0.040 | 112.71 | 0 | 0 | ✅ PASS |
| `10k` | 10,240 | 0.31 | `single_agent` | 20 | 0.059 | 0.576 | 34.34 | 0 | 0 | ✅ PASS |
