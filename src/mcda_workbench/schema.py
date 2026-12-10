"""Decision-matrix schema models and validation."""

from __future__ import annotations

from dataclasses import dataclass
import math
from typing import Any

VALID_DIRECTIONS = {"benefit", "cost"}


class SchemaError(ValueError):
    """Raised when a decision problem payload fails schema validation."""


@dataclass(frozen=True)
class Criterion:
    """Single evaluation criterion with weight and optimization direction."""

    id: str
    name: str
    weight: float
    direction: str
    unit: str = ""


@dataclass(frozen=True)
class Alternative:
    """Candidate option with numeric scores across all criteria."""

    id: str
    name: str
    scores: dict[str, float]


@dataclass(frozen=True)
class DecisionProblem:
    """Validated multi-criteria decision problem."""

    name: str
    description: str
    criteria: tuple[Criterion, ...]
    alternatives: tuple[Alternative, ...]
    pairwise_matrix: tuple[tuple[float, ...], ...] | None = None


def parse_decision_problem(raw: dict[str, Any]) -> DecisionProblem:
    """Parse and strictly validate a decision problem dictionary."""
    if not isinstance(raw, dict):
        raise SchemaError("Decision problem must be a JSON object.")

    name = str(raw.get("name") or "Untitled Decision").strip()
    description = str(raw.get("description") or "").strip()

    raw_criteria = raw.get("criteria")
    if not isinstance(raw_criteria, list) or len(raw_criteria) == 0:
        raise SchemaError("'criteria' must be a non-empty list.")

    criteria: list[Criterion] = []
    criterion_ids: set[str] = set()
    weight_total = 0.0

    for idx, item in enumerate(raw_criteria):
        if not isinstance(item, dict):
            raise SchemaError(f"Criterion at index {idx} must be an object.")
        cid = str(item.get("id") or "").strip()
        if not cid:
            raise SchemaError(f"Criterion at index {idx} is missing 'id'.")
        if cid in criterion_ids:
            raise SchemaError(f"Duplicate criterion id '{cid}'.")
        criterion_ids.add(cid)

        direction = str(item.get("direction") or "").lower().strip()
        if direction not in VALID_DIRECTIONS:
            raise SchemaError(
                f"Criterion '{cid}' direction must be 'benefit' or 'cost'; got '{direction}'."
            )

        try:
            weight = float(item["weight"])
        except (KeyError, TypeError, ValueError) as exc:
            raise SchemaError(f"Criterion '{cid}' has invalid weight.") from exc

        if not math.isfinite(weight) or weight < 0:
            raise SchemaError(f"Criterion '{cid}' weight must be finite and non-negative.")

        weight_total += weight
        criteria.append(
            Criterion(
                id=cid,
                name=str(item.get("name") or cid).strip(),
                weight=weight,
                direction=direction,
                unit=str(item.get("unit") or "").strip(),
            )
        )

    if weight_total <= 0:
        raise SchemaError("Sum of criterion weights must be strictly positive.")

    raw_alternatives = raw.get("alternatives")
    if not isinstance(raw_alternatives, list) or len(raw_alternatives) == 0:
        raise SchemaError("'alternatives' must be a non-empty list.")

    alternatives: list[Alternative] = []
    alt_ids: set[str] = set()
    for idx, item in enumerate(raw_alternatives):
        if not isinstance(item, dict):
            raise SchemaError(f"Alternative at index {idx} must be an object.")
        aid = str(item.get("id") or "").strip()
        if not aid:
            raise SchemaError(f"Alternative at index {idx} is missing 'id'.")
        if aid in alt_ids:
            raise SchemaError(f"Duplicate alternative id '{aid}'.")
        alt_ids.add(aid)

        raw_scores = item.get("scores")
        if not isinstance(raw_scores, dict):
            raise SchemaError(f"Alternative '{aid}' is missing 'scores' mapping.")

        parsed_scores: dict[str, float] = {}
        for c in criteria:
            if c.id not in raw_scores:
                raise SchemaError(f"Alternative '{aid}' is missing score for criterion '{c.id}'.")
            try:
                val = float(raw_scores[c.id])
            except (TypeError, ValueError) as exc:
                raise SchemaError(
                    f"Alternative '{aid}' score for '{c.id}' must be numeric."
                ) from exc
            if not math.isfinite(val):
                raise SchemaError(f"Alternative '{aid}' score for '{c.id}' must be finite.")
            parsed_scores[c.id] = val

        alternatives.append(
            Alternative(
                id=aid,
                name=str(item.get("name") or aid).strip(),
                scores=parsed_scores,
            )
        )

    pairwise = raw.get("pairwise_matrix")
    parsed_pairwise: tuple[tuple[float, ...], ...] | None = None
    if pairwise is not None:
        if not isinstance(pairwise, list) or len(pairwise) != len(criteria):
            raise SchemaError(
                f"'pairwise_matrix' must be {len(criteria)}x{len(criteria)} matching criteria count."
            )
        rows = []
        for r_idx, row in enumerate(pairwise):
            if not isinstance(row, list) or len(row) != len(criteria):
                raise SchemaError(f"Row {r_idx} of 'pairwise_matrix' must have length {len(criteria)}.")
            try:
                rows.append(tuple(float(v) for v in row))
            except (TypeError, ValueError) as exc:
                raise SchemaError(f"Non-numeric entry in 'pairwise_matrix' row {r_idx}.") from exc
        parsed_pairwise = tuple(rows)

    return DecisionProblem(
        name=name,
        description=description,
        criteria=tuple(criteria),
        alternatives=tuple(alternatives),
        pairwise_matrix=parsed_pairwise,
    )
