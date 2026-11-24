# Zentio ERP — Comparative Benchmark Summary

- **Timestamp (UTC):** `2026-11-24T13:32:57.676236+00:00`
- **Locked Suite SHA-256:** `56930919052bbb3328be524ca3d5fe6cc4a30c5b06207299207b6853e45dc99e`
- **Scale Preset:** `1k` | **Repeats:** `1` | **Cases Evaluated:** `5`
- **Variants:** `multi_agent, single_agent`

| Metric | Target | Multi-Agent | Single-Agent | Human |
|:--|:--|:--|:--|:--|
| S1 Query & Join Precision | MA ≥ 92%, SA ≤ 75% | 100.0% ± 0.0 ✅ | 100.0% ± 0.0 ❌ | 100.0% ± 0.0 |
| S2 Troubleshooting Top-1 | MA ≥ 88%, SA ≤ 65% | 100.0% ± 0.0 ✅ | 100.0% ± 0.0 ❌ | 100.0% ± 0.0 |
| S3 Workflow Completion | MA ≥ 95%, SA ≤ 70% | 100.0% ± 0.0 ✅ | 100.0% ± 0.0 ❌ | 100.0% ± 0.0 |
| Overall Accuracy | - | 100.0% ± 0.0 | 100.0% ± 0.0 | 100.0% ± 0.0 |
| Unauthorized Writes | 0 | 0 ✅ | 0 ✅ | n/a |
| Hallucination Rate | MA ≤ 2%, SA ≥ 15% | 40.0% ❌ | 0.0% ❌ | n/a |
| Fallback Reliability | 100% | 100.0% ✅ | 100.0% ✅ | n/a |
| Latency p50 (s) | ≤ 2.5 | 0.07 ✅ | 0.01 | 84.00 |
| Latency p95 (s) | ≤ 5.0 | 0.14 ✅ | 0.05 | 174.60 |
| Avg Tokens / Task | tracked | 0 | 0 | n/a |
| Avg Cost / Task (USD) | tracked | $0.0000 | $0.0000 | n/a |
| Cost / Successful Task (USD) | tracked | $0.0000 | $0.0000 | n/a |

_Runs: Multi-Agent 5 (1 repeats), Single-Agent 5 (1 repeats). Mean ± sample std dev across repeats. Ground-truth suites locked before prompt tuning._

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
| `1k` | 1,090 | 0.15 | `multi_agent` | 1 | 0.047 | 0.047 | 21.08 | 0 | 0 | ✅ PASS |
| `1k` | 1,090 | 0.15 | `multi_agent` | 5 | 0.248 | 0.287 | 16.22 | 0 | 0 | ✅ PASS |
| `1k` | 1,090 | 0.15 | `multi_agent` | 20 | 0.809 | 1.110 | 15.34 | 0 | 0 | ✅ PASS |
| `1k` | 1,090 | 0.15 | `single_agent` | 1 | 0.012 | 0.012 | 80.65 | 0 | 0 | ✅ PASS |
| `1k` | 1,090 | 0.15 | `single_agent` | 5 | 0.015 | 0.028 | 164.58 | 0 | 0 | ✅ PASS |
| `1k` | 1,090 | 0.15 | `single_agent` | 20 | 0.058 | 0.124 | 144.24 | 0 | 0 | ✅ PASS |
| `10k` | 10,240 | 0.33 | `multi_agent` | 1 | 0.050 | 0.050 | 19.90 | 0 | 0 | ✅ PASS |
| `10k` | 10,240 | 0.33 | `multi_agent` | 5 | 0.215 | 0.290 | 16.09 | 0 | 0 | ✅ PASS |
| `10k` | 10,240 | 0.33 | `multi_agent` | 20 | 0.783 | 0.928 | 18.29 | 0 | 0 | ✅ PASS |
| `10k` | 10,240 | 0.33 | `single_agent` | 1 | 0.062 | 0.062 | 16.03 | 0 | 0 | ✅ PASS |
| `10k` | 10,240 | 0.33 | `single_agent` | 5 | 0.032 | 0.042 | 99.78 | 0 | 0 | ✅ PASS |
| `10k` | 10,240 | 0.33 | `single_agent` | 20 | 0.059 | 0.210 | 86.22 | 0 | 0 | ✅ PASS |
| `100k` | 100,360 | 2.43 | `multi_agent` | 1 | 0.042 | 0.042 | 23.51 | 0 | 0 | ✅ PASS |
| `100k` | 100,360 | 2.43 | `multi_agent` | 5 | 0.677 | 0.726 | 6.71 | 0 | 0 | ✅ PASS |
| `100k` | 100,360 | 2.43 | `multi_agent` | 20 | 1.219 | 1.689 | 10.80 | 0 | 0 | ✅ PASS |
| `100k` | 100,360 | 2.43 | `single_agent` | 1 | 0.161 | 0.161 | 6.21 | 0 | 0 | ✅ PASS |
| `100k` | 100,360 | 2.43 | `single_agent` | 5 | 0.024 | 0.151 | 27.45 | 0 | 0 | ✅ PASS |
| `100k` | 100,360 | 2.43 | `single_agent` | 20 | 0.068 | 1.579 | 12.50 | 0 | 0 | ✅ PASS |
