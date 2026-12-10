"""Pareto-frontier extraction and 1-way criterion weight-sensitivity analysis."""

from __future__ import annotations

from dataclasses import dataclass
import numpy as np

from .schema import DecisionProblem, SchemaError
from .topsis import compute_topsis_closeness_batch, compute_vector_normalized_matrix
from .weighted_sum import compute_minmax_matrix

SUPPORTED_SENSITIVITY_METHODS = {"weighted_sum", "topsis"}


@dataclass(frozen=True)
class ParetoAlternative:
    """Pareto-dominance status and relationships for a single alternative."""

    alternative_id: str
    alternative_name: str
    is_pareto_optimal: bool
    dominated_by: tuple[str, ...]
    dominates: tuple[str, ...]


@dataclass(frozen=True)
class ParetoResult:
    """Multi-objective Pareto frontier extraction in raw criterion space."""

    frontier_ids: tuple[str, ...]
    dominated_ids: tuple[str, ...]
    alternatives: tuple[ParetoAlternative, ...]


@dataclass(frozen=True)
class RankReversalThreshold:
    """Threshold along a 1-way weight sweep where alternative rankings reverse."""

    criterion_id: str
    weight: float
    before_ranking: tuple[str, ...]
    after_ranking: tuple[str, ...]
    swapped_pairs: tuple[tuple[str, str], ...]
    winner_changed: bool
    before_winner: str
    after_winner: str


@dataclass(frozen=True)
class CriterionSensitivitySweep:
    """1-way weight sweep (0% to 100%) for a single criterion."""

    criterion_id: str
    criterion_name: str
    baseline_weight: float
    weights: tuple[float, ...]
    scores_by_alternative: dict[str, tuple[float, ...]]
    ranks_by_alternative: dict[str, tuple[int, ...]]
    thresholds: tuple[RankReversalThreshold, ...]
    winner_reversal_weights: tuple[float, ...]
    nearest_winner_reversal_weight: float | None


@dataclass(frozen=True)
class SensitivityAnalysisResult:
    """1-way criterion weight-sensitivity sweeps across all criteria."""

    method: str
    steps: int
    criteria_sweeps: dict[str, CriterionSensitivitySweep]


def extract_pareto_frontier(problem: DecisionProblem) -> ParetoResult:
    """Identify non-dominated alternatives in raw objective space respecting criterion directions."""
    criteria = problem.criteria
    alternatives = problem.alternatives
    m = len(alternatives)
    n = len(criteria)

    obj_matrix = np.empty((m, n), dtype=np.float64)
    for j, criterion in enumerate(criteria):
        col = np.array([alt.scores[criterion.id] for alt in alternatives], dtype=np.float64)
        obj_matrix[:, j] = col if criterion.direction == "benefit" else -col

    # Alternative i dominates k iff i >= k on all criteria and i > k on at least one.
    ge = obj_matrix[:, np.newaxis, :] >= obj_matrix[np.newaxis, :, :]
    gt = obj_matrix[:, np.newaxis, :] > obj_matrix[np.newaxis, :, :]
    dominates_matrix = np.all(ge, axis=2) & np.any(gt, axis=2)

    pareto_alts: list[ParetoAlternative] = []
    for k, alt in enumerate(alternatives):
        dom_by = tuple(alternatives[i].id for i in range(m) if dominates_matrix[i, k])
        dom_over = tuple(alternatives[j].id for j in range(m) if dominates_matrix[k, j])
        pareto_alts.append(
            ParetoAlternative(
                alternative_id=alt.id,
                alternative_name=alt.name,
                is_pareto_optimal=len(dom_by) == 0,
                dominated_by=dom_by,
                dominates=dom_over,
            )
        )

    return ParetoResult(
        frontier_ids=tuple(item.alternative_id for item in pareto_alts if item.is_pareto_optimal),
        dominated_ids=tuple(item.alternative_id for item in pareto_alts if not item.is_pareto_optimal),
        alternatives=tuple(pareto_alts),
    )


def _build_remainder_profile(norm_weights: np.ndarray, target_idx: int) -> np.ndarray:
    """Normalized weight proportions across criteria other than target_idx."""
    n = len(norm_weights)
    profile = np.zeros(n, dtype=np.float64)
    if n == 1:
        return profile
    other_sum = float(norm_weights.sum() - norm_weights[target_idx])
    if other_sum > 0.0:
        for j in range(n):
            if j != target_idx:
                profile[j] = norm_weights[j] / other_sum
    else:
        for j in range(n):
            if j != target_idx:
                profile[j] = 1.0 / (n - 1)
    return profile


def _weights_for_t(t_values: np.ndarray, remainder_profile: np.ndarray, target_idx: int) -> np.ndarray:
    """Construct weight vectors of shape (len(t_values), n) for target weight t in [0, 1]."""
    n = len(remainder_profile)
    if n == 1:
        return np.ones((len(t_values), 1), dtype=np.float64)
    weights = (1.0 - t_values[:, np.newaxis]) * remainder_profile[np.newaxis, :]
    weights[:, target_idx] = t_values
    return weights


def _ranking_tuple(scores: np.ndarray, alt_ids: tuple[str, ...]) -> tuple[str, ...]:
    order = np.argsort(-scores, kind="mergesort")
    return tuple(alt_ids[int(idx)] for idx in order)


def _swapped_pairs(before_order: tuple[str, ...], after_order: tuple[str, ...]) -> tuple[tuple[str, str], ...]:
    after_pos = {aid: pos for pos, aid in enumerate(after_order)}
    return tuple(
        (a_id, b_id)
        for pos_a, a_id in enumerate(before_order)
        for b_id in before_order[pos_a + 1 :]
        if after_pos[a_id] > after_pos[b_id]
    )


def _detect_weighted_sum_thresholds(
    criterion_id: str,
    alt_ids: tuple[str, ...],
    norm_matrix: np.ndarray,
    remainder_profile: np.ndarray,
    target_idx: int,
) -> tuple[RankReversalThreshold, ...]:
    """Analytically find all exact 1-way rank-reversal thresholds in (0, 1) for weighted sum."""
    m = len(alt_ids)
    if m <= 1 or norm_matrix.shape[1] <= 1:
        return ()

    b = norm_matrix @ remainder_profile
    a = norm_matrix[:, target_idx]
    slope = a - b

    raw_crossings: list[float] = []
    for i in range(m):
        for l_idx in range(i + 1, m):
            da = float(slope[i] - slope[l_idx])
            db = float(b[i] - b[l_idx])
            if abs(da) > 1e-12:
                t_star = -db / da
                if 1e-12 < t_star < 1.0 - 1e-12:
                    raw_crossings.append(t_star)

    if not raw_crossings:
        return ()

    raw_crossings.sort()
    clusters: list[list[float]] = [[raw_crossings[0]]]
    for val in raw_crossings[1:]:
        if val - clusters[-1][-1] <= 1e-10:
            clusters[-1].append(val)
        else:
            clusters.append([val])
    crossings = [sum(cluster) / len(cluster) for cluster in clusters]

    thresholds: list[RankReversalThreshold] = []
    for idx, t_star in enumerate(crossings):
        prev_pt = 0.0 if idx == 0 else crossings[idx - 1]
        next_pt = 1.0 if idx == len(crossings) - 1 else crossings[idx + 1]
        eps = min(1e-7, 0.25 * min(t_star - prev_pt, next_pt - t_star))
        before_order = _ranking_tuple(slope * (t_star - eps) + b, alt_ids)
        after_order = _ranking_tuple(slope * (t_star + eps) + b, alt_ids)
        swapped = _swapped_pairs(before_order, after_order)
        if swapped:
            thresholds.append(
                RankReversalThreshold(
                    criterion_id=criterion_id,
                    weight=float(t_star),
                    before_ranking=before_order,
                    after_ranking=after_order,
                    swapped_pairs=swapped,
                    winner_changed=before_order[0] != after_order[0],
                    before_winner=before_order[0],
                    after_winner=after_order[0],
                )
            )
    return tuple(thresholds)


def _detect_topsis_thresholds(
    criterion_id: str,
    alt_ids: tuple[str, ...],
    norm_matrix: np.ndarray,
    is_benefit: np.ndarray,
    remainder_profile: np.ndarray,
    target_idx: int,
    scan_steps: int = 1001,
) -> tuple[RankReversalThreshold, ...]:
    """Detect and bisect 1-way rank-reversal thresholds in (0, 1) for TOPSIS."""
    m = len(alt_ids)
    if m <= 1 or norm_matrix.shape[1] <= 1:
        return ()

    t_scan = np.linspace(0.0, 1.0, scan_steps, dtype=np.float64)
    w_scan = _weights_for_t(t_scan, remainder_profile, target_idx)
    scores_scan = compute_topsis_closeness_batch(norm_matrix, is_benefit, w_scan)

    orders = [_ranking_tuple(scores_scan[s], alt_ids) for s in range(scan_steps)]

    def eval_order(t_val: float) -> tuple[str, ...]:
        w_single = _weights_for_t(np.array([t_val], dtype=np.float64), remainder_profile, target_idx)
        scores_single = compute_topsis_closeness_batch(norm_matrix, is_benefit, w_single)[0]
        return _ranking_tuple(scores_single, alt_ids)

    thresholds: list[RankReversalThreshold] = []
    for s in range(scan_steps - 1):
        if orders[s] == orders[s + 1]:
            continue
        lo = float(t_scan[s])
        hi = float(t_scan[s + 1])
        order_lo = orders[s]
        for _ in range(50):
            mid = 0.5 * (lo + hi)
            if eval_order(mid) == order_lo:
                lo = mid
            else:
                hi = mid
        t_star = 0.5 * (lo + hi)
        if not (1e-12 < t_star < 1.0 - 1e-12):
            continue
        before_order = eval_order(lo)
        after_order = eval_order(hi)
        swapped = _swapped_pairs(before_order, after_order)
        if swapped:
            thresholds.append(
                RankReversalThreshold(
                    criterion_id=criterion_id,
                    weight=float(t_star),
                    before_ranking=before_order,
                    after_ranking=after_order,
                    swapped_pairs=swapped,
                    winner_changed=before_order[0] != after_order[0],
                    before_winner=before_order[0],
                    after_winner=after_order[0],
                )
            )
    return tuple(thresholds)


def sweep_criterion_weight(
    problem: DecisionProblem,
    criterion_id: str,
    steps: int = 101,
    method: str = "weighted_sum",
) -> CriterionSensitivitySweep:
    """Perform a 1-way weight sweep (0.0 to 1.0) for one criterion and detect rank reversals."""
    if steps < 2:
        raise ValueError(f"Sensitivity sweep steps must be >= 2; got {steps}.")
    if method not in SUPPORTED_SENSITIVITY_METHODS:
        raise ValueError(
            f"Unsupported sensitivity method '{method}'; expected one of {sorted(SUPPORTED_SENSITIVITY_METHODS)}."
        )

    criteria = problem.criteria
    alternatives = problem.alternatives
    alt_ids = tuple(alt.id for alt in alternatives)

    target_idx = next((idx for idx, c in enumerate(criteria) if c.id == criterion_id), None)
    if target_idx is None:
        raise SchemaError(f"Criterion '{criterion_id}' does not exist in decision problem.")

    raw_weights = np.array([c.weight for c in criteria], dtype=np.float64)
    norm_weights = raw_weights / raw_weights.sum()
    baseline_weight = float(norm_weights[target_idx])
    remainder_profile = _build_remainder_profile(norm_weights, target_idx)

    t_grid = np.linspace(0.0, 1.0, steps, dtype=np.float64)
    weights_grid = _weights_for_t(t_grid, remainder_profile, target_idx)

    if method == "weighted_sum":
        norm_matrix = compute_minmax_matrix(problem)
        scores_grid = weights_grid @ norm_matrix.T
        thresholds = _detect_weighted_sum_thresholds(
            criterion_id=criterion_id,
            alt_ids=alt_ids,
            norm_matrix=norm_matrix,
            remainder_profile=remainder_profile,
            target_idx=target_idx,
        )
    else:
        norm_matrix = compute_vector_normalized_matrix(problem)
        is_benefit = np.array([c.direction == "benefit" for c in criteria], dtype=bool)
        scores_grid = compute_topsis_closeness_batch(norm_matrix, is_benefit, weights_grid)
        thresholds = _detect_topsis_thresholds(
            criterion_id=criterion_id,
            alt_ids=alt_ids,
            norm_matrix=norm_matrix,
            is_benefit=is_benefit,
            remainder_profile=remainder_profile,
            target_idx=target_idx,
            scan_steps=max(steps, 1001),
        )

    m = len(alternatives)
    ranks_grid = np.empty((steps, m), dtype=int)
    for s in range(steps):
        order = np.argsort(-scores_grid[s], kind="mergesort")
        for rank_idx, alt_idx in enumerate(order, start=1):
            ranks_grid[s, int(alt_idx)] = rank_idx

    winner_reversals = tuple(t.weight for t in thresholds if t.winner_changed)
    nearest_winner_reversal = (
        min(winner_reversals, key=lambda w: abs(w - baseline_weight))
        if winner_reversals
        else None
    )

    return CriterionSensitivitySweep(
        criterion_id=criterion_id,
        criterion_name=criteria[target_idx].name,
        baseline_weight=baseline_weight,
        weights=tuple(float(v) for v in t_grid),
        scores_by_alternative={
            alt.id: tuple(float(scores_grid[s, idx]) for s in range(steps))
            for idx, alt in enumerate(alternatives)
        },
        ranks_by_alternative={
            alt.id: tuple(int(ranks_grid[s, idx]) for s in range(steps))
            for idx, alt in enumerate(alternatives)
        },
        thresholds=thresholds,
        winner_reversal_weights=winner_reversals,
        nearest_winner_reversal_weight=nearest_winner_reversal,
    )


def analyze_weight_sensitivity(
    problem: DecisionProblem,
    steps: int = 101,
    method: str = "weighted_sum",
) -> SensitivityAnalysisResult:
    """Run 1-way weight-sensitivity sweeps (0% to 100%) across every criterion."""
    sweeps = {
        criterion.id: sweep_criterion_weight(
            problem,
            criterion_id=criterion.id,
            steps=steps,
            method=method,
        )
        for criterion in problem.criteria
    }
    return SensitivityAnalysisResult(
        method=method,
        steps=steps,
        criteria_sweeps=sweeps,
    )
