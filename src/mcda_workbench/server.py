"""Stdlib HTTP server exposing the MCDA API and interactive Chrome workbench."""

from __future__ import annotations

import argparse
from dataclasses import asdict, replace
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from .analysis import analyze_weight_sensitivity, extract_pareto_frontier
from .pairwise import load_pairwise_matrix
from .schema import DecisionProblem, SchemaError, parse_decision_problem
from .topsis import score_topsis
from .weighted_sum import score_weighted_sum

WEB_DIR = Path(__file__).resolve().parent / "web"
DEFAULT_FIXTURES_DIR = Path(__file__).resolve().parents[2] / "fixtures"


def _build_ahp_problem(problem: DecisionProblem, ahp_weights: tuple[float, ...]) -> DecisionProblem:
    updated_criteria = tuple(
        replace(criterion, weight=float(ahp_weights[idx]))
        for idx, criterion in enumerate(problem.criteria)
    )
    return replace(problem, criteria=updated_criteria)


def _build_comparison_payload(
    ws_rankings: list[dict[str, Any]],
    topsis_rankings: list[dict[str, Any]],
    ahp_rankings: list[dict[str, Any]],
    ahp_from_pairwise: bool,
    consistency_ratio: float | None,
) -> dict[str, Any]:
    topsis_map = {item["alternative_id"]: item for item in topsis_rankings}
    ahp_map = {item["alternative_id"]: item for item in ahp_rankings}

    rows: list[dict[str, Any]] = []
    for ws_item in ws_rankings:
        aid = ws_item["alternative_id"]
        t_item = topsis_map[aid]
        a_item = ahp_map[aid]
        ranks = (ws_item["rank"], t_item["rank"], a_item["rank"])
        rows.append(
            {
                "alternative_id": aid,
                "alternative_name": ws_item["alternative_name"],
                "weighted_sum_rank": ws_item["rank"],
                "weighted_sum_score": ws_item["total_score"],
                "topsis_rank": t_item["rank"],
                "topsis_score": t_item["closeness_coefficient"],
                "ahp_rank": a_item["rank"],
                "ahp_score": a_item["total_score"],
                "rank_spread": max(ranks) - min(ranks),
                "rank_differs": len(set(ranks)) > 1,
            }
        )

    return {
        "methods": ["weighted_sum", "topsis", "ahp"],
        "ahp_from_pairwise": ahp_from_pairwise,
        "ahp_consistency_ratio": consistency_ratio,
        "weighted_sum": ws_rankings,
        "topsis": topsis_rankings,
        "ahp": ahp_rankings,
        "rows": rows,
        "any_rank_difference": any(row["rank_differs"] for row in rows),
    }


def evaluate_problem_payload(raw_payload: dict[str, Any]) -> dict[str, Any]:
    """Validate, score, and compute AHP, TOPSIS, Pareto, sensitivity, and method comparison outputs."""
    problem = parse_decision_problem(raw_payload)
    ws_result = score_weighted_sum(problem)
    topsis_result = score_topsis(problem)
    pareto_result = extract_pareto_frontier(problem)
    sensitivity_result = analyze_weight_sensitivity(problem)

    pairwise_payload = None
    if problem.pairwise_matrix is not None:
        pw = load_pairwise_matrix(problem.pairwise_matrix)
        ahp_weights_map = {
            problem.criteria[i].id: pw.ahp_weights[i]
            for i in range(len(problem.criteria))
        }
        pairwise_payload = {
            "matrix": [list(r) for r in pw.matrix],
            "geometric_mean_weights": {
                problem.criteria[i].id: pw.geometric_mean_weights[i]
                for i in range(len(problem.criteria))
            },
            "ahp_weights": ahp_weights_map,
            "max_reciprocity_error": pw.max_reciprocity_error,
            "lambda_max": pw.lambda_max,
            "consistency_index": pw.consistency_index,
            "random_index": pw.random_index,
            "consistency_ratio": pw.consistency_ratio,
            "is_consistent": pw.is_consistent,
        }
        ahp_problem = _build_ahp_problem(problem, pw.ahp_weights)
        ahp_ws_result = score_weighted_sum(ahp_problem)
        ahp_rankings = [asdict(item) for item in ahp_ws_result.rankings]
        ahp_payload = {
            "available": True,
            "weights": ahp_weights_map,
            "consistency_ratio": pw.consistency_ratio,
            "is_consistent": pw.is_consistent,
            "rankings": ahp_rankings,
        }
    else:
        ahp_rankings = [asdict(item) for item in ws_result.rankings]
        ahp_payload = {
            "available": False,
            "weights": ws_result.normalized_weights,
            "consistency_ratio": None,
            "is_consistent": True,
            "rankings": ahp_rankings,
        }

    ws_rankings = [asdict(item) for item in ws_result.rankings]
    topsis_rankings = [asdict(item) for item in topsis_result.rankings]

    topsis_payload = {
        "normalized_weights": topsis_result.normalized_weights,
        "ideal_best": topsis_result.ideal_best,
        "ideal_worst": topsis_result.ideal_worst,
        "rankings": topsis_rankings,
    }

    comparison_payload = _build_comparison_payload(
        ws_rankings=ws_rankings,
        topsis_rankings=topsis_rankings,
        ahp_rankings=ahp_rankings,
        ahp_from_pairwise=problem.pairwise_matrix is not None,
        consistency_ratio=ahp_payload["consistency_ratio"],
    )

    pareto_payload = {
        "frontier_ids": list(pareto_result.frontier_ids),
        "dominated_ids": list(pareto_result.dominated_ids),
        "alternatives": [
            {
                "alternative_id": item.alternative_id,
                "alternative_name": item.alternative_name,
                "is_pareto_optimal": item.is_pareto_optimal,
                "dominated_by": list(item.dominated_by),
                "dominates": list(item.dominates),
            }
            for item in pareto_result.alternatives
        ],
    }

    sensitivity_payload = {
        "method": sensitivity_result.method,
        "steps": sensitivity_result.steps,
        "criteria": {
            cid: {
                "criterion_id": sweep.criterion_id,
                "criterion_name": sweep.criterion_name,
                "baseline_weight": sweep.baseline_weight,
                "weights": list(sweep.weights),
                "scores_by_alternative": {
                    aid: list(vals) for aid, vals in sweep.scores_by_alternative.items()
                },
                "ranks_by_alternative": {
                    aid: list(vals) for aid, vals in sweep.ranks_by_alternative.items()
                },
                "thresholds": [
                    {
                        "criterion_id": t.criterion_id,
                        "weight": t.weight,
                        "before_ranking": list(t.before_ranking),
                        "after_ranking": list(t.after_ranking),
                        "swapped_pairs": [list(pair) for pair in t.swapped_pairs],
                        "winner_changed": t.winner_changed,
                        "before_winner": t.before_winner,
                        "after_winner": t.after_winner,
                    }
                    for t in sweep.thresholds
                ],
                "winner_reversal_weights": list(sweep.winner_reversal_weights),
                "nearest_winner_reversal_weight": sweep.nearest_winner_reversal_weight,
            }
            for cid, sweep in sensitivity_result.criteria_sweeps.items()
        },
    }

    return {
        "problem": raw_payload,
        "normalized_weights": ws_result.normalized_weights,
        "rankings": ws_rankings,
        "pairwise": pairwise_payload,
        "ahp": ahp_payload,
        "topsis": topsis_payload,
        "comparison": comparison_payload,
        "pareto": pareto_payload,
        "sensitivity": sensitivity_payload,
    }


def create_handler(fixtures_dir: Path):
    """Create HTTP handler bound to a fixtures directory."""

    class McdaHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:
            return

        def _send_json(self, status: int, payload: dict[str, Any]) -> None:
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _send_static(self, file_path: Path, content_type: str) -> None:
            if not file_path.is_file():
                self.send_error(HTTPStatus.NOT_FOUND, "File not found")
                return
            data = file_path.read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _load_fixture_json(self, fixture_name: str) -> dict[str, Any] | None:
            name = Path(fixture_name).name
            target = fixtures_dir / name
            if not target.is_file():
                self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Fixture '{name}' not found."})
                return None
            return json.loads(target.read_text(encoding="utf-8"))

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path
            query = parse_qs(parsed.query)

            if path == "/" or path == "/index.html":
                self._send_static(WEB_DIR / "index.html", "text/html; charset=utf-8")
                return
            if path == "/app.js":
                self._send_static(WEB_DIR / "app.js", "application/javascript; charset=utf-8")
                return
            if path == "/styles.css":
                self._send_static(WEB_DIR / "styles.css", "text/css; charset=utf-8")
                return

            if path == "/api/fixtures":
                files = sorted(p.name for p in fixtures_dir.glob("*.json"))
                self._send_json(HTTPStatus.OK, {"fixtures": files})
                return

            if path in {"/api/evaluate", "/api/compare"}:
                raw = self._load_fixture_json(query.get("fixture", ["apartment_hunt.json"])[0])
                if raw is None:
                    return
                try:
                    evaluated = evaluate_problem_payload(raw)
                    if path == "/api/compare":
                        self._send_json(
                            HTTPStatus.OK,
                            {
                                "problem_name": raw.get("name", ""),
                                "comparison": evaluated["comparison"],
                                "pairwise": evaluated["pairwise"],
                            },
                        )
                    else:
                        self._send_json(HTTPStatus.OK, evaluated)
                except SchemaError as exc:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return

            self.send_error(HTTPStatus.NOT_FOUND, "Not found")

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            if parsed.path not in {"/api/evaluate", "/api/compare"}:
                self.send_error(HTTPStatus.NOT_FOUND, "Not found")
                return
            length = int(self.headers.get("Content-Length", "0"))
            raw_bytes = self.rfile.read(length)
            try:
                raw_payload = json.loads(raw_bytes.decode("utf-8"))
                result = evaluate_problem_payload(raw_payload)
                if parsed.path == "/api/compare":
                    self._send_json(
                        HTTPStatus.OK,
                        {
                            "problem_name": raw_payload.get("name", ""),
                            "comparison": result["comparison"],
                            "pairwise": result["pairwise"],
                        },
                    )
                else:
                    self._send_json(HTTPStatus.OK, result)
            except (UnicodeDecodeError, json.JSONDecodeError, SchemaError) as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})

    return McdaHandler


def create_server(
    host: str = "127.0.0.1",
    port: int = 8003,
    fixtures_dir: Path | None = None,
) -> ThreadingHTTPServer:
    """Create a configured ThreadingHTTPServer instance."""
    return ThreadingHTTPServer((host, port), create_handler(fixtures_dir or DEFAULT_FIXTURES_DIR))


def main() -> None:
    parser = argparse.ArgumentParser(description="MCDA Tradeoff Workbench web server")
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8003, help="Port to listen on (default: 8003)")
    parser.add_argument("--fixtures", type=Path, default=DEFAULT_FIXTURES_DIR, help="Fixtures directory")
    args = parser.parse_args()

    server = create_server(host=args.host, port=args.port, fixtures_dir=args.fixtures)
    print(f"MCDA Tradeoff Workbench listening on http://{args.host}:{args.port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
