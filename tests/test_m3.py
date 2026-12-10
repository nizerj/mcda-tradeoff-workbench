"""Milestone 3 tests: cloud architecture fixture, 3x3 AHP reference weights, and comparison API."""

from __future__ import annotations

import json
from http.server import ThreadingHTTPServer
from pathlib import Path
import threading
from urllib.request import Request, urlopen

import pytest

from mcda_workbench.pairwise import load_pairwise_matrix
from mcda_workbench.schema import parse_decision_problem
from mcda_workbench.server import create_handler, evaluate_problem_payload

ROOT_DIR = Path(__file__).resolve().parents[1]
FIXTURES_DIR = ROOT_DIR / "fixtures"


def test_cloud_architecture_fixture_evaluates() -> None:
    fixture_path = FIXTURES_DIR / "cloud_architecture.json"
    assert fixture_path.is_file()

    raw = json.loads(fixture_path.read_text(encoding="utf-8"))
    problem = parse_decision_problem(raw)
    assert len(problem.alternatives) == 5
    assert [c.id for c in problem.criteria] == [
        "cost",
        "latency",
        "ops_effort",
        "scalability",
        "lock_in",
        "reliability",
    ]

    result = evaluate_problem_payload(raw)
    assert len(result["rankings"]) == 5
    assert len(result["topsis"]["rankings"]) == 5
    assert len(result["ahp"]["rankings"]) == 5
    assert result["pairwise"] is not None
    assert result["pairwise"]["is_consistent"] is True
    assert result["pairwise"]["consistency_ratio"] <= 0.10
    assert result["comparison"]["methods"] == ["weighted_sum", "topsis", "ahp"]
    assert result["comparison"]["any_rank_difference"] is True
    assert len(result["pareto"]["frontier_ids"]) >= 1
    assert set(result["sensitivity"]["criteria"].keys()) == {c.id for c in problem.criteria}


def test_ahp_known_3x3_matrices_within_1e6() -> None:
    consistent = [
        [1.0, 3.0, 9.0],
        [1.0 / 3.0, 1.0, 3.0],
        [1.0 / 9.0, 1.0 / 3.0, 1.0],
    ]
    res_consistent = load_pairwise_matrix(consistent)
    expected_consistent = (9.0 / 13.0, 3.0 / 13.0, 1.0 / 13.0)
    for actual, expected in zip(res_consistent.ahp_weights, expected_consistent):
        assert actual == pytest.approx(expected, abs=1e-6)
    assert res_consistent.lambda_max == pytest.approx(3.0, abs=1e-6)
    assert res_consistent.consistency_ratio == pytest.approx(0.0, abs=1e-6)
    assert res_consistent.is_consistent is True

    saaty_classic = [
        [1.0, 3.0, 5.0],
        [1.0 / 3.0, 1.0, 3.0],
        [1.0 / 5.0, 1.0 / 3.0, 1.0],
    ]
    res_classic = load_pairwise_matrix(saaty_classic)
    expected_classic = (0.63698557, 0.25828500, 0.10472943)
    for actual, expected in zip(res_classic.ahp_weights, expected_classic):
        assert actual == pytest.approx(expected, abs=1e-6)
    assert res_classic.lambda_max == pytest.approx(3.03851133, abs=1e-6)
    assert res_classic.consistency_ratio <= 0.10
    assert res_classic.is_consistent is True

    inconsistent = [
        [1.0, 5.0, 1.0 / 3.0],
        [1.0 / 5.0, 1.0, 5.0],
        [3.0, 1.0 / 5.0, 1.0],
    ]
    res_inconsistent = load_pairwise_matrix(inconsistent)
    assert res_inconsistent.consistency_ratio > 0.10
    assert res_inconsistent.is_consistent is False


def test_compare_endpoint_returns_all_three_methods() -> None:
    server = ThreadingHTTPServer(("127.0.0.1", 0), create_handler(FIXTURES_DIR))
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    try:
        with urlopen(f"http://127.0.0.1:{port}/api/fixtures", timeout=5) as resp:
            assert resp.status == 200
            fixtures_payload = json.loads(resp.read().decode("utf-8"))
        assert "cloud_architecture.json" in fixtures_payload["fixtures"]

        with urlopen(
            f"http://127.0.0.1:{port}/api/compare?fixture=cloud_architecture.json",
            timeout=5,
        ) as resp:
            assert resp.status == 200
            payload = json.loads(resp.read().decode("utf-8"))

        comparison = payload["comparison"]
        assert comparison["methods"] == ["weighted_sum", "topsis", "ahp"]
        assert len(comparison["weighted_sum"]) == 5
        assert len(comparison["topsis"]) == 5
        assert len(comparison["ahp"]) == 5
        assert len(comparison["rows"]) == 5
        assert comparison["any_rank_difference"] is True
        for row in comparison["rows"]:
            assert {"weighted_sum_rank", "topsis_rank", "ahp_rank", "rank_differs"} <= set(row.keys())

        raw = json.loads((FIXTURES_DIR / "cloud_architecture.json").read_text(encoding="utf-8"))
        raw["pairwise_matrix"][0][1] = 9.0
        raw["pairwise_matrix"][1][0] = 1.0 / 9.0
        raw["pairwise_matrix"][1][2] = 9.0
        raw["pairwise_matrix"][2][1] = 1.0 / 9.0
        raw["pairwise_matrix"][0][2] = 1.0 / 5.0
        raw["pairwise_matrix"][2][0] = 5.0

        req = Request(
            f"http://127.0.0.1:{port}/api/compare",
            data=json.dumps(raw).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urlopen(req, timeout=5) as resp:
            assert resp.status == 200
            post_payload = json.loads(resp.read().decode("utf-8"))

        assert post_payload["comparison"]["methods"] == ["weighted_sum", "topsis", "ahp"]
        assert post_payload["pairwise"]["is_consistent"] is False
        assert post_payload["comparison"]["ahp_consistency_ratio"] > 0.10
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)
