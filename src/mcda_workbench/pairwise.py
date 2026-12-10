"""Pairwise comparison matrix loader, geometric-mean weights, and exact AHP eigensolver."""

from __future__ import annotations

from dataclasses import dataclass
import numpy as np

from .schema import SchemaError

# Saaty's Random Consistency Index (RI) for matrix dimensions n = 1..15.
SAATY_RANDOM_INDEX: dict[int, float] = {
    1: 0.0,
    2: 0.0,
    3: 0.58,
    4: 0.90,
    5: 1.12,
    6: 1.24,
    7: 1.32,
    8: 1.41,
    9: 1.45,
    10: 1.49,
    11: 1.51,
    12: 1.48,
    13: 1.56,
    14: 1.57,
    15: 1.59,
}


def saaty_random_index(n: int) -> float:
    """Return Saaty's Random Index (RI) for an n x n reciprocal matrix."""
    if n < 1:
        raise ValueError(f"Matrix dimension n must be >= 1; got {n}.")
    if n in SAATY_RANDOM_INDEX:
        return SAATY_RANDOM_INDEX[n]
    # Alonso & Lamata (2006) asymptotic linear fit for n > 15.
    return (1.7699 * n - 4.3513) / (n - 1)


@dataclass(frozen=True)
class PairwiseMatrixResult:
    """Validated reciprocal comparison matrix with geometric-mean and exact AHP weights."""

    matrix: tuple[tuple[float, ...], ...]
    geometric_mean_weights: tuple[float, ...]
    max_reciprocity_error: float
    ahp_weights: tuple[float, ...] = ()
    lambda_max: float = 0.0
    consistency_index: float = 0.0
    random_index: float = 0.0
    consistency_ratio: float = 0.0
    is_consistent: bool = True


def _solve_principal_eigenpair(arr: np.ndarray) -> tuple[float, np.ndarray]:
    """Compute the Perron-Frobenius principal eigenvalue and normalized right eigenvector."""
    n = arr.shape[0]
    if n == 1:
        return 1.0, np.array([1.0], dtype=np.float64)

    eigenvalues, eigenvectors = np.linalg.eig(arr)
    real_mask = np.abs(eigenvalues.imag) <= 1e-8
    if np.any(real_mask):
        real_indices = np.flatnonzero(real_mask)
        best_idx = int(real_indices[int(np.argmax(eigenvalues.real[real_indices]))])
    else:
        best_idx = int(np.argmax(eigenvalues.real))

    lambda_max = float(eigenvalues[best_idx].real)
    principal_vec = eigenvectors[:, best_idx].real.astype(np.float64)
    if principal_vec.sum() < 0.0:
        principal_vec = -principal_vec
    principal_vec = np.abs(principal_vec)
    weight_sum = float(principal_vec.sum())
    if weight_sum <= 0.0:
        raise SchemaError("Principal eigenvector collapsed to zero.")
    return lambda_max, principal_vec / weight_sum


def load_pairwise_matrix(
    raw_matrix: list[list[float]] | tuple[tuple[float, ...], ...],
    reciprocity_tol: float = 1e-3,
    consistency_threshold: float = 0.10,
) -> PairwiseMatrixResult:
    """Validate an NxN reciprocal pairwise matrix and compute geometric-mean and AHP weights."""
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
    gmean_weights = row_gmeans / row_gmeans.sum()

    # Exact AHP principal eigenvalue and right eigenvector
    lambda_max, ahp_weights = _solve_principal_eigenpair(arr)
    ci = max(0.0, (lambda_max - n) / (n - 1)) if n > 1 else 0.0
    ri = saaty_random_index(n)
    cr = (ci / ri) if ri > 0.0 else 0.0
    is_consistent = cr <= consistency_threshold

    return PairwiseMatrixResult(
        matrix=tuple(tuple(float(v) for v in row) for row in arr),
        geometric_mean_weights=tuple(float(w) for w in gmean_weights),
        max_reciprocity_error=max_err,
        ahp_weights=tuple(float(w) for w in ahp_weights),
        lambda_max=lambda_max,
        consistency_index=ci,
        random_index=ri,
        consistency_ratio=cr,
        is_consistent=is_consistent,
    )
