"""Analytical and API tests for AHP, TOPSIS, Pareto frontier, and sensitivity analysis."""

from __future__ import annotations

import json
import math
from pathlib import Path
import threading
import urllib.request

import pytest

from mcda_workbench.analysis import (
    analyze_weight_sensitivity,
    extract_pareto_frontier,
    sweep_criterion_weight,
)
from mcda_workbench.pairwise import load_pairwise_matrix, saaty_random_index
from mcda_workbench.schema import parse_decision_problem
from mcda_workbench.server import create_server, evaluate_problem_payload
from mcda_workbench.topsis import score_topsis

FIXTURES_DIR = Path(__file__).resolve().parents[1] / "fixtures"


def test_ahp_consistent_matrix_exact() -> None:
    target_weights = (0.4, 0.3, 0.2, 0.1)
    matrix = [[w_i / w_j for w_j in target_weights] for w_i in target_weights]

    result = load_pairwise_matrix(matrix)

    assert result.lambda_max == pytest.approx(4.0, abs=1e-10)
    assert result.consistency_index == pytest.approx(0.0, abs=1e-10)
    assert result.random_index == pytest.approx(0.90, abs=1e-12)
    assert result.consistency_ratio == pytest.approx(0.0, abs=1e-10)
    assert result.is_consistent is True
    for computed, expected in zip(result.ahp_weights, target_weights):
        assert computed == pytest.approx(expected, abs=1e-10)
    for computed, expected in zip(result.geometric_mean_weights, target_weights):
        assert computed == pytest.approx(expected, abs=1e-10)


def test_ahp_closed_form_inconsistent_3x3_matrices() -> None:
    # For [[1, a, b], [1/a, 1, c], [1/b, 1/c, 1]] with a=2.5, c=2.5, b=3.2:
    # r = (a*c)/b = 125/64 => r^(1/3) = 1.25, lambda_max = 1 + 1.25 + 0.8 = 3.05
    # Exact eigenvector proportional to (4, 2, 1) => (4/7, 2/7, 1/7).
    mildly_inconsistent = [
        [1.0, 2.5, 3.2],
        [0.4, 1.0, 2.5],
        [0.3125, 0.4, 1.0],
    ]
    res_mild = load_pairwise_matrix(mildly_inconsistent)
    assert res_mild.lambda_max == pytest.approx(3.05, abs=1e-10)
    assert res_mild.consistency_index == pytest.approx(0.025, abs=1e-10)
    assert res_mild.random_index == pytest.approx(0.58, abs=1e-12)
    assert res_mild.consistency_ratio == pytest.approx(0.025 / 0.58, abs=1e-10)
    assert res_mild.is_consistent is True
    for computed, expected in zip(res_mild.ahp_weights, (4.0 / 7.0, 2.0 / 7.0, 1.0 / 7.0)):
        assert computed == pytest.approx(expected, abs=1e-10)

    # Cyclic matrix with k=5 has row sums 1 + 5 + 0.2 = 6.2, so lambda_max = 6.2 and uniform weights.
    strongly_inconsistent = [
        [1.0, 5.0, 0.2],
        [0.2, 1.0, 5.0],
        [5.0, 0.2, 1.0],
    ]
    res_bad = load_pairwise_matrix(strongly_inconsistent)
    assert res_bad.lambda_max == pytest.approx(6.2, abs=1e-10)
    assert res_bad.consistency_index == pytest.approx(1.6, abs=1e-10)
    assert res_bad.consistency_ratio == pytest.approx(1.6 / 0.58, abs=1e-10)
    assert res_bad.is_consistent is False
    for w in res_bad.ahp_weights:
        assert w == pytest.approx(1.0 / 3.0, abs=1e-10)


def test_ahp_small_dimensions_and_saaty_ri() -> None:
    res_1 = load_pairwise_matrix([[1.0]])
    assert res_1.lambda_max == pytest.approx(1.0, abs=1e-12)
    assert res_1.consistency_index == pytest.approx(0.0, abs=1e-12)
    assert res_1.consistency_ratio == pytest.approx(0.0, abs=1e-12)
    assert res_1.is_consistent is True
    assert res_1.ahp_weights == pytest.approx((1.0,), abs=1e-12)

    res_2 = load_pairwise_matrix([[1.0, 3.0], [1.0 / 3.0, 1.0]])
    assert res_2.lambda_max == pytest.approx(2.0, abs=1e-10)
    assert res_2.consistency_index == pytest.approx(0.0, abs=1e-10)
    assert res_2.random_index == pytest.approx(0.0, abs=1e-12)
    assert res_2.consistency_ratio == pytest.approx(0.0, abs=1e-12)
    assert res_2.is_consistent is True
    assert res_2.ahp_weights[0] == pytest.approx(0.75, abs=1e-10)
    assert res_2.ahp_weights[1] == pytest.approx(0.25, abs=1e-10)

    assert saaty_random_index(3) == pytest.approx(0.58, abs=1e-12)
    assert saaty_random_index(5) == pytest.approx(1.12, abs=1e-12)
    assert saaty_random_index(10) == pytest.approx(1.49, abs=1e-12)
    with pytest.raises(ValueError):
        saaty_random_index(0)


def test_topsis_analytical_pythagorean_solution() -> None:
    problem = parse_decision_problem(
        {
            "name": "Analytical TOPSIS",
            "criteria": [
                {"id": "c1", "name": "Benefit", "weight": 0.6, "direction": "benefit"},
                {"id": "c2", "name": "Cost", "weight": 0.4, "direction": "cost"},
            ],
            "alternatives": [
                {"id": "a1", "name": "A1", "scores": {"c1": 3.0, "c2": 12.0}},
                {"id": "a2", "name": "A2", "scores": {"c1": 4.0, "c2": 4.0}},
                {"id": "a3", "name": "A3", "scores": {"c1": 12.0, "c2": 3.0}},
            ],
        }
    )

    result = score_topsis(problem)
    assert result.ideal_best["c1"] == pytest.approx(0.6 * 12.0 / 13.0, abs=1e-10)
    assert result.ideal_best["c2"] == pytest.approx(0.4 * 3.0 / 13.0, abs=1e-10)
    assert result.ideal_worst["c1"] == pytest.approx(0.6 * 3.0 / 13.0, abs=1e-10)
    assert result.ideal_worst["c2"] == pytest.approx(0.4 * 12.0 / 13.0, abs=1e-10)

    r1, r2, r3 = result.rankings
    assert r1.alternative_id == "a3"
    assert r1.rank == 1
    assert r1.distance_to_ideal == pytest.approx(0.0, abs=1e-10)
    assert r1.closeness_coefficient == pytest.approx(1.0, abs=1e-10)

    expected_d_pos_a2 = math.sqrt(23.2) / 13.0
    expected_d_neg_a2 = math.sqrt(10.6) / 13.0
    expected_c_a2 = expected_d_neg_a2 / (expected_d_pos_a2 + expected_d_neg_a2)
    assert r2.alternative_id == "a2"
    assert r2.rank == 2
    assert r2.distance_to_ideal == pytest.approx(expected_d_pos_a2, abs=1e-10)
    assert r2.distance_to_anti_ideal == pytest.approx(expected_d_neg_a2, abs=1e-10)
    assert r2.closeness_coefficient == pytest.approx(expected_c_a2, abs=1e-10)

    assert r3.alternative_id == "a1"
    assert r3.rank == 3
    assert r3.distance_to_anti_ideal == pytest.approx(0.0, abs=1e-10)
    assert r3.closeness_coefficient == pytest.approx(0.0, abs=1e-10)


def test_topsis_handles_zero_and_identical_columns() -> None:
    problem = parse_decision_problem(
        {
            "name": "Degenerate TOPSIS",
            "criteria": [
                {"id": "c1", "name": "Zero", "weight": 0.5, "direction": "benefit"},
                {"id": "c2", "name": "Flat", "weight": 0.5, "direction": "cost"},
            ],
            "alternatives": [
                {"id": "x1", "name": "X1", "scores": {"c1": 0.0, "c2": 10.0}},
                {"id": "x2", "name": "X2", "scores": {"c1": 0.0, "c2": 10.0}},
            ],
        }
    )

    result = score_topsis(problem)
    assert [item.alternative_id for item in result.rankings] == ["x1", "x2"]
    for item in result.rankings:
        assert math.isfinite(item.closeness_coefficient)
        assert item.closeness_coefficient == pytest.approx(1.0, abs=1e-12)


def test_pareto_frontier_respects_directions_and_ties() -> None:
    problem = parse_decision_problem(
        {
            "name": "Pareto Test",
            "criteria": [
                {"id": "perf", "name": "Performance", "weight": 0.5, "direction": "benefit"},
                {"id": "cost", "name": "Cost", "weight": 0.5, "direction": "cost"},
            ],
            "alternatives": [
                {"id": "a", "name": "A", "scores": {"perf": 90.0, "cost": 100.0}},
                {"id": "b", "name": "B", "scores": {"perf": 70.0, "cost": 60.0}},
                {"id": "c", "name": "C", "scores": {"perf": 50.0, "cost": 40.0}},
                {"id": "d", "name": "D", "scores": {"perf": 65.0, "cost": 65.0}},
                {"id": "e", "name": "E", "scores": {"perf": 70.0, "cost": 80.0}},
                {"id": "f", "name": "F", "scores": {"perf": 70.0, "cost": 60.0}},
            ],
        }
    )

    pareto = extract_pareto_frontier(problem)
    assert pareto.frontier_ids == ("a", "b", "c", "f")
    assert pareto.dominated_ids == ("d", "e")

    by_id = {item.alternative_id: item for item in pareto.alternatives}
    assert by_id["d"].dominated_by == ("b", "f")
    assert by_id["e"].dominated_by == ("b", "f")
    assert by_id["b"].dominates == ("d", "e")
    assert by_id["b"].is_pareto_optimal is True
    assert by_id["f"].is_pareto_optimal is True


def test_sensitivity_sweep_exact_rank_reversal_thresholds() -> None:
    problem = parse_decision_problem(
        {
            "name": "Sensitivity Test",
            "criteria": [
                {"id": "c1", "name": "C1", "weight": 0.5, "direction": "benefit"},
                {"id": "c2", "name": "C2", "weight": 0.5, "direction": "benefit"},
            ],
            "alternatives": [
                {"id": "A", "name": "A", "scores": {"c1": 100.0, "c2": 0.0}},
                {"id": "B", "name": "B", "scores": {"c1": 60.0, "c2": 50.0}},
                {"id": "C", "name": "C", "scores": {"c1": 0.0, "c2": 100.0}},
            ],
        }
    )

    sweep = sweep_criterion_weight(problem, criterion_id="c1", steps=101, method="weighted_sum")
    assert len(sweep.weights) == 101
    assert sweep.weights[0] == pytest.approx(0.0, abs=1e-12)
    assert sweep.weights[-1] == pytest.approx(1.0, abs=1e-12)
    assert sweep.scores_by_alternative["A"][0] == pytest.approx(0.0, abs=1e-12)
    assert sweep.scores_by_alternative["A"][-1] == pytest.approx(1.0, abs=1e-12)
    assert sweep.ranks_by_alternative["C"][0] == 1
    assert sweep.ranks_by_alternative["A"][-1] == 1

    assert len(sweep.thresholds) == 3
    t1, t2, t3 = sweep.thresholds
    assert t1.weight == pytest.approx(5.0 / 11.0, abs=1e-10)
    assert t1.swapped_pairs == (("C", "B"),)
    assert t1.winner_changed is True
    assert t1.before_winner == "C"
    assert t1.after_winner == "B"

    assert t2.weight == pytest.approx(0.5, abs=1e-10)
    assert t2.swapped_pairs == (("C", "A"),)
    assert t2.winner_changed is False

    assert t3.weight == pytest.approx(5.0 / 9.0, abs=1e-10)
    assert t3.swapped_pairs == (("B", "A"),)
    assert t3.winner_changed is True
    assert t3.before_winner == "B"
    assert t3.after_winner == "A"

    assert len(sweep.winner_reversal_weights) == 2
    assert sweep.winner_reversal_weights[0] == pytest.approx(5.0 / 11.0, abs=1e-10)
    assert sweep.winner_reversal_weights[1] == pytest.approx(5.0 / 9.0, abs=1e-10)

    topsis_analysis = analyze_weight_sensitivity(problem, steps=51, method="topsis")
    c1_topsis = topsis_analysis.criteria_sweeps["c1"]
    assert all(0.0 <= s <= 1.0 for s in c1_topsis.scores_by_alternative["A"])
    assert len(c1_topsis.winner_reversal_weights) >= 1


def test_evaluate_payload_and_http_api_with_fixtures() -> None:
    for fixture_name in ("apartment_hunt.json", "equipment_selection.json"):
        raw = json.loads((FIXTURES_DIR / fixture_name).read_text(encoding="utf-8"))
        payload = evaluate_problem_payload(raw)

        assert payload["pairwise"] is not None
        assert payload["pairwise"]["consistency_ratio"] <= 0.10
        assert payload["pairwise"]["is_consistent"] is True
        assert math.isclose(sum(payload["pairwise"]["ahp_weights"].values()), 1.0, rel_tol=1e-9)

        topsis = payload["topsis"]
        assert len(topsis["rankings"]) == len(raw["alternatives"])
        for entry in topsis["rankings"]:
            assert 0.0 <= entry["closeness_coefficient"] <= 1.0

        pareto = payload["pareto"]
        assert len(pareto["frontier_ids"]) >= 1
        assert set(pareto["frontier_ids"]).isdisjoint(set(pareto["dominated_ids"]))

        sensitivity = payload["sensitivity"]
        assert sensitivity["steps"] == 101
        assert set(sensitivity["criteria"].keys()) == {c["id"] for c in raw["criteria"]}

    server = create_server(host="127.0.0.1", port=0, fixtures_dir=FIXTURES_DIR)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with urllib.request.urlopen(
            f"http://127.0.0.1:{port}/api/evaluate?fixture=apartment_hunt.json",
            timeout=5,
        ) as resp:
            assert resp.status == 200
            body = json.loads(resp.read().decode("utf-8"))
            assert "pairwise" in body and "consistency_ratio" in body["pairwise"]
            assert "topsis" in body and "rankings" in body["topsis"]
            assert "pareto" in body and "frontier_ids" in body["pareto"]
            assert "sensitivity" in body and "criteria" in body["sensitivity"]
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)
