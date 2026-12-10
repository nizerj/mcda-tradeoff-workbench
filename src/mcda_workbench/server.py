"""Stdlib HTTP server exposing the MCDA API and interactive Chrome workbench."""

from __future__ import annotations

import argparse
from dataclasses import asdict
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from .pairwise import load_pairwise_matrix
from .schema import SchemaError, parse_decision_problem
from .weighted_sum import score_weighted_sum

WEB_DIR = Path(__file__).resolve().parent / "web"
DEFAULT_FIXTURES_DIR = Path(__file__).resolve().parents[2] / "fixtures"


def evaluate_problem_payload(raw_payload: dict[str, Any]) -> dict[str, Any]:
    """Validate, score, and optionally extract baseline pairwise weights for a decision problem."""
    problem = parse_decision_problem(raw_payload)
    ws_result = score_weighted_sum(problem)

    pairwise_payload = None
    if problem.pairwise_matrix is not None:
        pw = load_pairwise_matrix(problem.pairwise_matrix)
        pairwise_payload = {
            "matrix": [list(r) for r in pw.matrix],
            "geometric_mean_weights": {
                problem.criteria[i].id: pw.geometric_mean_weights[i]
                for i in range(len(problem.criteria))
            },
            "max_reciprocity_error": pw.max_reciprocity_error,
        }

    return {
        "problem": raw_payload,
        "normalized_weights": ws_result.normalized_weights,
        "rankings": [asdict(item) for item in ws_result.rankings],
        "pairwise": pairwise_payload,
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

            if path == "/api/evaluate":
                name = Path(query.get("fixture", ["apartment_hunt.json"])[0]).name
                target = fixtures_dir / name
                if not target.is_file():
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Fixture '{name}' not found."})
                    return
                try:
                    raw = json.loads(target.read_text(encoding="utf-8"))
                    self._send_json(HTTPStatus.OK, evaluate_problem_payload(raw))
                except SchemaError as exc:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return

            self.send_error(HTTPStatus.NOT_FOUND, "Not found")

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            if parsed.path != "/api/evaluate":
                self.send_error(HTTPStatus.NOT_FOUND, "Not found")
                return
            length = int(self.headers.get("Content-Length", "0"))
            raw_bytes = self.rfile.read(length)
            try:
                raw_payload = json.loads(raw_bytes.decode("utf-8"))
                result = evaluate_problem_payload(raw_payload)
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
