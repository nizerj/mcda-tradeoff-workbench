"""Pairwise comparison matrix loader and baseline geometric-mean weight estimator."""

from __future__ import annotations

from dataclasses import dataclass
import numpy as np

from .schema import SchemaError


@dataclass(frozen=True)
class PairwiseMatrixResult:
    """Validated reciprocal comparison matrix with baseline geometric-mean weights."""

    matrix: tuple[tuple[float, ...], ...]
    geometric_mean_weights: tuple[float, ...]
    max_reciprocity_error: float


def load_pairwise_matrix(
    raw_matrix: list[list[float]] | tuple[tuple[float, ...], ...],
    reciprocity_tol: float = 1e-3,
) -> PairwiseMatrixResult:
    """Validate an NxN reciprocal pairwise matrix and estimate priority weights via geometric mean."""
    if not raw_matrix or not isinstance(raw_matrix, (list, tuple)):
        raise SchemaError("Pairwise matrix must be a non-empty 2D array.")

    n = len(raw_matrix)
    arr = np.empty((n, n), dtype=np.float64)
    for i, row in enumerate(raw_matrix):
        if not isinstance(row, (list, tuple)) or len(row) != n:
            raise SchemaError(f"Pairwise matrix must be square ({n}x{n}); row {i} has wrong length.")
        for j, val in enumerate(row):
            num = float(val)
            if not np.isfinite(num) or num <= 0.0:
                raise SchemaError(
                    f"Pairwise matrix entries must be finite and strictly positive; got {val} at ({i}, {j})."
                )
            arr[i, j] = num

    diag_errors = np.abs(np.diag(arr) - 1.0)
    if np.any(diag_errors > reciprocity_tol):
        raise SchemaError("Pairwise matrix diagonal entries must equal 1.0.")

    product_errors = np.abs(arr * arr.T - 1.0)
    max_err = float(product_errors.max())
    if max_err > reciprocity_tol:
        raise SchemaError(
            f"Pairwise matrix violates reciprocity a_ij * a_ji == 1 (max error {max_err:.6g})."
        )

    # Geometric mean of each row, normalized to sum to 1
    row_gmeans = np.exp(np.mean(np.log(arr), axis=1))
    weights = row_gmeans / row_gmeans.sum()

    return PairwiseMatrixResult(
        matrix=tuple(tuple(float(v) for v in row) for row in arr),
        geometric_mean_weights=tuple(float(w) for w in weights),
        max_reciprocity_error=max_err,
    )
