# MCDA Tradeoff Workbench

A multi-criteria decision analysis (MCDA) engine and interactive comparison workbench built on Python 3, NumPy, and a stdlib `http.server` Chrome UI.

## Implemented

- **Decision-Matrix Schema** (`mcda_workbench.schema`): Validates structured decision problems with alternatives, weighted benefit/cost criteria, units, and optional reciprocal pairwise comparison matrices.
- **Weighted-Sum Baseline Scorer** (`mcda_workbench.weighted_sum`): Vectorized NumPy min-max normalization respecting `benefit` and `cost` optimization directions, producing ranked total scores and per-criterion weighted contributions.
- **Pairwise Comparison & AHP Engine** (`mcda_workbench.pairwise`): Validates positive square reciprocal matrices (`a_ij * a_ji == 1`, unit diagonal), computes geometric-mean and principal-eigenvector AHP priority weights, and evaluates consistency ratios (`CR`) against Saaty random index values.
- **Method Comparison API & Table** (`mcda_workbench.server`, `web/`): Side-by-side Weighted Sum vs. TOPSIS vs. AHP ranking table (`GET`/`POST /api/compare` and `/api/evaluate`) highlighting alternatives where ranks diverge across methods.
- **Interactive AHP Pairwise Editor** (`web/`): Saaty 1–9 scale dropdown grid with automatic reciprocal synchronization, live consistency ratio readout, and a red warning banner whenever `CR > 0.10`.
- **Interactive Chrome Comparison UI & JSON Decision Report Export** (`mcda_workbench.server`, `web/`): Fixture selector, live criterion weight sliders, editable performance matrix, stacked SVG tradeoff bar chart, Pareto frontier & weight-sensitivity views, and structured JSON decision report export (inputs, weights, all rankings, and sensitivity thresholds).
- **Synthetic Decision Fixtures** (`fixtures/`): `apartment_hunt.json`, `equipment_selection.json`, and `cloud_architecture.json` (5 architectures × 6 criteria: cost, latency, ops effort, scalability, lock-in, reliability).

## Quickstart

Run the `pytest` suite:

```bash
pytest
```

Launch the local web UI (defaults to `http://127.0.0.1:8003`):

```bash
PYTHONPATH=src python3 -m mcda_workbench.server --port 8003
```
