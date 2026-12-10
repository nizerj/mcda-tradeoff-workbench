# MCDA Tradeoff Workbench

A multi-criteria decision analysis (MCDA) engine and interactive comparison workbench built on Python 3, NumPy, and a stdlib `http.server` Chrome UI.

## Implemented Baseline (v0.1)

- **Decision-Matrix Schema** (`mcda_workbench.schema`): Validates structured decision problems with alternatives, weighted benefit/cost criteria, units, and optional reciprocal pairwise comparison matrices.
- **Weighted-Sum Baseline Scorer** (`mcda_workbench.weighted_sum`): Vectorized NumPy min-max normalization respecting `benefit` and `cost` optimization directions, producing ranked total scores and per-criterion weighted contributions.
- **Pairwise Comparison Matrix Loader** (`mcda_workbench.pairwise`): Validates positive square reciprocal matrices (`a_ij * a_ji == 1`, unit diagonal) and computes baseline geometric-mean priority weights.
- **Interactive Chrome Comparison UI** (`mcda_workbench.server`, `web/`): Fixture selector, live criterion weight sliders, editable performance matrix, stacked SVG tradeoff bar chart, and pairwise comparison matrix inspector.
- **Synthetic Decision Fixtures** (`fixtures/`): `apartment_hunt.json` and `equipment_selection.json`.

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
