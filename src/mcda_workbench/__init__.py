"""Multi-criteria decision analysis workbench engine."""

from .analysis import (
    CriterionSensitivitySweep,
    ParetoAlternative,
    ParetoResult,
    RankReversalThreshold,
    SensitivityAnalysisResult,
    analyze_weight_sensitivity,
    extract_pareto_frontier,
    sweep_criterion_weight,
)
from .pairwise import PairwiseMatrixResult, load_pairwise_matrix, saaty_random_index
from .schema import Alternative, Criterion, DecisionProblem, SchemaError, parse_decision_problem
from .topsis import TopsisAlternativeScore, TopsisResult, score_topsis
from .weighted_sum import AlternativeScore, WeightedSumResult, score_weighted_sum

__all__ = [
    "Alternative",
    "AlternativeScore",
    "Criterion",
    "CriterionSensitivitySweep",
    "DecisionProblem",
    "PairwiseMatrixResult",
    "ParetoAlternative",
    "ParetoResult",
    "RankReversalThreshold",
    "SchemaError",
    "SensitivityAnalysisResult",
    "TopsisAlternativeScore",
    "TopsisResult",
    "WeightedSumResult",
    "analyze_weight_sensitivity",
    "extract_pareto_frontier",
    "load_pairwise_matrix",
    "parse_decision_problem",
    "saaty_random_index",
    "score_topsis",
    "score_weighted_sum",
    "sweep_criterion_weight",
]
