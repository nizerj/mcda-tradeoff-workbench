import json
from pathlib import Path
import pytest

from mcda_workbench.schema import SchemaError, parse_decision_problem
from mcda_workbench.weighted_sum import score_weighted_sum


def test_parse_valid_and_invalid_schemas():
    with pytest.raises(SchemaError):
        parse_decision_problem({"criteria": [], "alternatives": []})

    with pytest.raises(SchemaError):
        parse_decision_problem({
            "criteria": [{"id": "c1", "weight": 1.0, "direction": "maximize"}],
            "alternatives": [{"id": "a1", "scores": {"c1": 10}}],
        })

    with pytest.raises(SchemaError):
        parse_decision_problem({
            "criteria": [{"id": "c1", "weight": 1.0, "direction": "benefit"}],
            "alternatives": [{"id": "a1", "scores": {}}],
        })


def test_weighted_sum_benefit_cost_and_constant_column():
    problem = parse_decision_problem({
        "name": "Laptop Selection",
        "criteria": [
            {"id": "price", "weight": 0.6, "direction": "cost"},
            {"id": "battery", "weight": 0.4, "direction": "benefit"},
            {"id": "warranty", "weight": 0.0, "direction": "benefit"},
        ],
        "alternatives": [
            {"id": "budget", "name": "Budget", "scores": {"price": 1000, "battery": 8, "warranty": 2}},
            {"id": "pro", "name": "Pro", "scores": {"price": 2000, "battery": 16, "warranty": 2}},
            {"id": "mid", "name": "Mid", "scores": {"price": 1500, "battery": 12, "warranty": 2}},
        ],
    })
    res = score_weighted_sum(problem)
    assert pytest.approx(sum(res.normalized_weights.values()), abs=1e-12) == 1.0

    by_id = {r.alternative_id: r for r in res.rankings}
    # Budget: price norm = 1.0, battery norm = 0.0 => 0.6
    # Pro:    price norm = 0.0, battery norm = 1.0 => 0.4
    # Mid:    price norm = 0.5, battery norm = 0.5 => 0.5
    assert by_id["budget"].total_score == pytest.approx(0.6)
    assert by_id["mid"].total_score == pytest.approx(0.5)
    assert by_id["pro"].total_score == pytest.approx(0.4)
    assert [r.alternative_id for r in res.rankings] == ["budget", "mid", "pro"]
    assert by_id["pro"].normalized_scores["warranty"] == 1.0

    for item in res.rankings:
        assert sum(item.weighted_contributions.values()) == pytest.approx(item.total_score)


def test_synthetic_fixtures_evaluate_cleanly():
    fixtures_dir = Path(__file__).resolve().parents[1] / "fixtures"
    for name in ("apartment_hunt.json", "equipment_selection.json"):
        raw = json.loads((fixtures_dir / name).read_text(encoding="utf-8"))
        problem = parse_decision_problem(raw)
        res = score_weighted_sum(problem)
        assert len(res.rankings) == len(problem.alternatives)
        assert res.rankings[0].rank == 1
        assert res.rankings[0].total_score >= res.rankings[-1].total_score
