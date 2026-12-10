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

## Remaining 8+ Hour C2 Roadmap

1. **Exact AHP Principal-Eigenvalue & Consistency Ratio Solver**: Compute principal right eigenvector (`lambda_max`), Consistency Index (CI), and Consistency Ratio (CR) against Saaty random index tables with inconsistency diagnostics.
2. **TOPSIS Vector Normalization & Ideal-Distance Ranking**: Euclidean vector normalization, weighted ideal best/worst profiles, and closeness coefficient ranking.
3. **Multi-Objective Pareto-Frontier Extractor**: Exact non-dominated frontier identification in raw objective space (respecting benefit/cost directions) with dominated-by explanations.
4. **Vectorized Monte Carlo Weight-Sensitivity Engine**: 100,000-trial Dirichlet / uniform weight-perturbation simulator computing rank-acceptability indices and rank-reversal probabilities.

### Done-When Benchmarks

- AHP principal eigenvalue/eigenvector, CR, TOPSIS scores, and Pareto frontiers match analytical reference solutions within **`1e-8`**.
- **100,000-trial** Monte Carlo weight-sensitivity simulation completes in under **1.0 second** using vectorized NumPy operations.
