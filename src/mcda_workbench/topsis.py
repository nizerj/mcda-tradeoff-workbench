"""TOPSIS (Technique for Order of Preference by Similarity to Ideal Solution) scorer."""

from __future__ import annotations

from dataclasses import dataclass
import numpy as np

from .schema import DecisionProblem


@dataclass(frozen=True)
class TopsisAlternativeScore:
    """Ranked TOPSIS evaluation output for a single alternative."""

    alternative_id: str
    alternative_name: str
    rank: int
    closeness_coefficient: float
    distance_to_ideal: float
    distance_to_anti_ideal: float
    normalized_scores: dict[str, float]
    weighted_scores: dict[str, float]


@dataclass(frozen=True)
class TopsisResult:
    """Full TOPSIS evaluation across all alternatives and criteria."""

    normalized_weights: dict[str, float]
    ideal_best: dict[str, float]
    ideal_worst: dict[str, float]
    rankings: tuple[TopsisAlternativeScore, ...]


def compute_vector_normalized_matrix(problem: DecisionProblem) -> np.ndarray:
    """Compute Euclidean (L2) vector-normalized decision matrix of shape (m, n)."""
    criteria = problem.criteria
    alternatives = problem.alternatives
    matrix = np.array(
        [[alt.scores[c.id] for c in criteria] for alt in alternatives],
        dtype=np.float64,
    )
    col_norms = np.linalg.norm(matrix, axis=0)
    return np.divide(
        matrix,
        col_norms[np.newaxis, :],
        out=np.zeros_like(matrix, dtype=np.float64),
        where=col_norms[np.newaxis, :] > 0.0,
    )


def _compute_topsis_batch(
    norm_matrix: np.ndarray,
    is_benefit: np.ndarray,
    weights_batch: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Compute weighted matrices, ideals, distances, and closeness for a batch of weight vectors."""
    weighted = weights_batch[:, np.newaxis, :] * norm_matrix[np.newaxis, :, :]
    col_max = weighted.max(axis=1)
    col_min = weighted.min(axis=1)
    ideal_best = np.where(is_benefit[np.newaxis, :], col_max, col_min)
    ideal_worst = np.where(is_benefit[np.newaxis, :], col_min, col_max)

    dist_pos = np.sqrt(np.sum((weighted - ideal_best[:, np.newaxis, :]) ** 2, axis=2))
    dist_neg = np.sqrt(np.sum((weighted - ideal_worst[:, np.newaxis, :]) ** 2, axis=2))
    denom = dist_pos + dist_neg
    closeness = np.divide(
        dist_neg,
        denom,
        out=np.ones_like(denom, dtype=np.float64),
        where=denom > 0.0,
    )
    return weighted, ideal_best, ideal_worst, dist_pos, dist_neg, closeness


def compute_topsis_closeness_batch(
    norm_matrix: np.ndarray,
    is_benefit: np.ndarray,
    weights_batch: np.ndarray,
) -> np.ndarray:
    """Vectorized TOPSIS closeness coefficients for a batch of weight vectors (S, n) -> (S, m)."""
    return _compute_topsis_batch(norm_matrix, is_benefit, weights_batch)[5]


def score_topsis(problem: DecisionProblem) -> TopsisResult:
    """Score and rank alternatives using TOPSIS with Euclidean vector normalization."""
    criteria = problem.criteria
    alternatives = problem.alternatives

    raw_weights = np.array([c.weight for c in criteria], dtype=np.float64)
    norm_weights = raw_weights / raw_weights.sum()
    is_benefit = np.array([c.direction == "benefit" for c in criteria], dtype=bool)

    normalized = compute_vector_normalized_matrix(problem)
    weighted_b, ideal_best_b, ideal_worst_b, dist_pos_b, dist_neg_b, closeness_b = (
        _compute_topsis_batch(normalized, is_benefit, norm_weights[np.newaxis, :])
    )
    weighted = weighted_b[0]
    ideal_best_arr = ideal_best_b[0]
    ideal_worst_arr = ideal_worst_b[0]
    dist_pos = dist_pos_b[0]
    dist_neg = dist_neg_b[0]
    closeness = closeness_b[0]

    order = np.argsort(-closeness, kind="mergesort")
    rankings: list[TopsisAlternativeScore] = []
    for rank_idx, row_idx in enumerate(order, start=1):
        idx = int(row_idx)
        alt = alternatives[idx]
        rankings.append(
            TopsisAlternativeScore(
                alternative_id=alt.id,
                alternative_name=alt.name,
                rank=rank_idx,
                closeness_coefficient=float(closeness[idx]),
                distance_to_ideal=float(dist_pos[idx]),
                distance_to_anti_ideal=float(dist_neg[idx]),
                normalized_scores={
                    criteria[j].id: float(normalized[idx, j])
                    for j in range(len(criteria))
                },
                weighted_scores={
                    criteria[j].id: float(weighted[idx, j])
                    for j in range(len(criteria))
                },
            )
        )

    return TopsisResult(
        normalized_weights={
            criteria[j].id: float(norm_weights[j]) for j in range(len(criteria))
        },
        ideal_best={
            criteria[j].id: float(ideal_best_arr[j]) for j in range(len(criteria))
        },
        ideal_worst={
            criteria[j].id: float(ideal_worst_arr[j]) for j in range(len(criteria))
        },
        rankings=tuple(rankings),
    )
