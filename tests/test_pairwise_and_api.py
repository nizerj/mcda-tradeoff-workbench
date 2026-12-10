import json
from pathlib import Path
import threading
import urllib.request
import pytest

from mcda_workbench.pairwise import load_pairwise_matrix
from mcda_workbench.schema import SchemaError
from mcda_workbench.server import create_server


def test_pairwise_matrix_loader_and_geometric_mean():
    # Consistent reciprocal matrix for weights [0.6, 0.3, 0.1]
    matrix = [
        [1.0, 2.0, 6.0],
        [0.5, 1.0, 3.0],
        [1.0 / 6.0, 1.0 / 3.0, 1.0],
    ]
    res = load_pairwise_matrix(matrix)
    assert res.max_reciprocity_error < 1e-12
    assert res.geometric_mean_weights[0] == pytest.approx(0.6, abs=1e-6)
    assert res.geometric_mean_weights[1] == pytest.approx(0.3, abs=1e-6)
    assert res.geometric_mean_weights[2] == pytest.approx(0.1, abs=1e-6)


def test_pairwise_matrix_rejects_non_reciprocal_or_non_positive():
    with pytest.raises(SchemaError):
        load_pairwise_matrix([[1.0, 2.0], [2.0, 1.0]])

    with pytest.raises(SchemaError):
        load_pairwise_matrix([[1.0, 0.0], [1.0, 1.0]])

    with pytest.raises(SchemaError):
        load_pairwise_matrix([[2.0, 1.0], [1.0, 1.0]])


def test_http_server_serves_ui_and_evaluates_fixtures():
    fixtures_dir = Path(__file__).resolve().parents[1] / "fixtures"
    server = create_server(host="127.0.0.1", port=0, fixtures_dir=fixtures_dir)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/") as resp:
            assert resp.status == 200
            html = resp.read().decode("utf-8")
            assert "MCDA Tradeoff Workbench" in html

        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/evaluate?fixture=apartment_hunt.json") as resp:
            assert resp.status == 200
            data = json.loads(resp.read().decode("utf-8"))
            assert len(data["rankings"]) == 5
            assert data["pairwise"] is not None
    finally:
        server.shutdown()
        server.server_close()
