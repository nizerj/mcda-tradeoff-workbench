"""Weighted-sum baseline scorer with vectorized NumPy min-max normalization."""

from __future__ import annotations

from dataclasses import dataclass
import numpy as np

from .schema import DecisionProblem


@dataclass(frozen=True)
class AlternativeScore:
    """Ranked evaluation output for a single alternative."""

    alternative_id: str
    alternative_name: str
    rank: int
    total_score: float
    normalized_scores: dict[str, float]
    weighted_contributions: dict[str, float]


@dataclass(frozen=True)
class WeightedSumResult:
    """Full weighted-sum evaluation across all alternatives and criteria."""

    normalized_weights: dict[str, float]
    rankings: tuple[AlternativeScore, ...]


def compute_minmax_matrix(problem: DecisionProblem) -> np.ndarray:
    """Compute min-max normalized decision matrix of shape (m, n) respecting criterion directions."""
    criteria = problem.criteria
    alternatives = problem.alternatives

    matrix = np.array(
        [[alt.scores[c.id] for c in criteria] for alt in alternatives],
        dtype=np.float64,
    )

    col_min = matrix.min(axis=0)
    col_max = matrix.max(axis=0)
    col_span = col_max - col_min

    normalized = np.ones_like(matrix, dtype=np.float64)
    nonzero_mask = col_span > 0.0

    for j, criterion in enumerate(criteria):
        if not nonzero_mask[j]:
            normalized[:, j] = 1.0
        elif criterion.direction == "benefit":
            normalized[:, j] = (matrix[:, j] - col_min[j]) / col_span[j]
        else:
            normalized[:, j] = (col_max[j] - matrix[:, j]) / col_span[j]

    return normalized


def score_weighted_sum(problem: DecisionProblem) -> WeightedSumResult:
    """Normalize criterion columns via min-max scaling and compute weighted sum scores."""
    criteria = problem.criteria
    alternatives = problem.alternatives

    raw_weights = np.array([c.weight for c in criteria], dtype=np.float64)
    norm_weights = raw_weights / raw_weights.sum()

    normalized = compute_minmax_matrix(problem)

    contributions = normalized * norm_weights[np.newaxis, :]
    totals = contributions.sum(axis=1)

    order = np.argsort(-totals, kind="mergesort")
    rankings: list[AlternativeScore] = []
    for rank_idx, row_idx in enumerate(order, start=1):
        alt = alternatives[int(row_idx)]
        rankings.append(
            AlternativeScore(
                alternative_id=alt.id,
                alternative_name=alt.name,
                rank=rank_idx,
                total_score=float(totals[row_idx]),
                normalized_scores={
                    criteria[j].id: float(normalized[row_idx, j])
                    for j in range(len(criteria))
                },
                weighted_contributions={
                    criteria[j].id: float(contributions[row_idx, j])
                    for j in range(len(criteria))
                },
            )
        )

    return WeightedSumResult(
        normalized_weights={
            criteria[j].id: float(norm_weights[j]) for j in range(len(criteria))
        },
        rankings=tuple(rankings),
    )
