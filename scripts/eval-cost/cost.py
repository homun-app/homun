"""Deterministic offline cost accounting for one isolated snapshot cohort."""
import json
import sys
from decimal import Decimal, localcontext
class CostError(Exception):
    pass
def _pairs(pairs):
    if len(dict(pairs)) != len(pairs):
        raise CostError("duplicate JSON key")
    return dict(pairs)
def _constant(_): raise CostError("non-finite JSON number")
def load(path):
    try:
        with open(path, "r", encoding="utf-8") as handle:
            return json.load(handle, parse_float=Decimal, parse_constant=_constant, object_pairs_hook=_pairs)
    except (OSError, ValueError) as exc:
        raise CostError("invalid JSON file: " + type(exc).__name__) from None
def _positive(value, what):
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise CostError(what + " must be a positive integer")
    return value
def _money(value):
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, Decimal)):
        raise CostError("cost_usd must be numeric or null")
    number = value if isinstance(value, Decimal) else Decimal(value)
    if not number.is_finite() or not Decimal(0) <= number <= Decimal("1e15"):
        raise CostError("cost_usd out of supported range")
    if number != 0 and number.as_tuple().exponent < -18:
        raise CostError("cost_usd has too many decimal places")
    return Decimal(0) if number == 0 else number
def _canonical(value):
    # Keep container types and compare Decimal values without context rounding.
    if isinstance(value, dict):
        return dict, tuple(sorted((k, _canonical(v)) for k, v in value.items()))
    if isinstance(value, list):
        return list, tuple(map(_canonical, value))
    return type(value), value


def _ledger_of(snapshot):
    if isinstance(snapshot, list):
        arrays = [snapshot]
    elif isinstance(snapshot, dict):
        arrays = [v for k, v in snapshot.items() if k not in ("charges", "rows") and isinstance(v, list)]
    else:
        raise CostError("snapshot must be an object or array")
    if len(arrays) != 1:
        raise CostError("snapshot must hold exactly one ledger array")
    ledger, marks, duplicates = {}, {}, 0
    for row in arrays[0]:
        if not isinstance(row, dict) or "cost_usd" not in row or "root" not in row:
            raise CostError("ledger row requires id, root and cost_usd")
        rid, root = _positive(row.get("id"), "row id"), row["root"]
        if root is not None: _positive(root, "row root")
        cost, mark = _money(row["cost_usd"]), _canonical(row)
        if rid in ledger:
            if marks[rid] != mark:
                raise CostError("conflicting duplicate rows")
            duplicates += 1
        else:
            ledger[rid], marks[rid] = (root, cost), mark
    return ledger, duplicates
def _plan_of(manifest, ledger):
    if not isinstance(manifest, list) or not manifest:
        raise CostError("manifest must be a nonempty array")
    names, assigned, plan = set(), set(), []
    for item in manifest:
        if not isinstance(item, dict) or set(item) != {"result", "accepted", "stages"}:
            raise CostError("manifest result malformed")
        name, acc, stages = item["result"], item["accepted"], item["stages"]
        if not isinstance(name, str) or not name or name in names:
            raise CostError("result must be a unique nonempty string")
        names.add(name)
        if not isinstance(acc, bool) or not isinstance(stages, list) or not stages:
            raise CostError("accepted must be boolean and stages a nonempty array")
        entries = []
        for stage in stages:
            if not isinstance(stage, dict) or set(stage) != {"kind", "root", "ids"}:
                raise CostError("stage malformed")
            if stage["kind"] not in ("attempt", "retry", "correction"):
                raise CostError("stage kind invalid")
            root, ids = stage["root"], stage["ids"]
            if root is not None: _positive(root, "stage root")
            if not isinstance(ids, list) or not ids:
                raise CostError("stage ids must be a nonempty array")
            for rid in ids:
                _positive(rid, "receipt id")
                if rid not in ledger or ledger[rid][0] != root:
                    raise CostError("unknown receipt id or root mismatch")
                if rid in assigned:
                    raise CostError("receipt id assigned twice")
                assigned.add(rid)
            entries.append((stage["kind"], root, list(ids)))
        plan.append((name, acc, entries))
    if set(ledger) - assigned:
        raise CostError("receipt ids omitted from manifest")
    return plan
def _stats(costs):
    known = [c for c in costs if c is not None]
    with localcontext() as ctx:
        ctx.prec = 200
        subtotal = sum(known, Decimal(0)) if known else None
    return {"calls": len(costs), "unknown": len(costs) - len(known),
            "zeros": sum(1 for c in costs if c == 0),
            "known_usd": None if subtotal is None else format(subtotal, "f"),
            "total_usd": None if subtotal is None or len(known) != len(costs) else format(subtotal, "f")}
def evaluate(snapshot, manifest):
    ledger, duplicates = _ledger_of(snapshot)
    results, every, accepted = [], [], 0
    for name, is_accepted, stages in sorted(_plan_of(manifest, ledger), key=lambda r: r[0]):
        costs, stage_stats = [], []
        for kind, root, ids in stages:
            stage_costs = [ledger[rid][1] for rid in ids]
            costs.extend(stage_costs)
            stage_stats.append(dict(kind=kind, root=root, **_stats(stage_costs)))
        every.extend(costs)
        accepted += is_accepted
        results.append(dict(result=name, accepted=is_accepted, stages=stage_stats, **_stats(costs)))
    cohort = dict(_stats(every), duplicates=duplicates, accepted_count=accepted)
    cohort["reasons"] = (["no_acceptance"] if not accepted else []) + (["unknown_cost"] if cohort["unknown"] else [])
    per = None
    if accepted and cohort["total_usd"] is not None:
        with localcontext() as ctx:
            ctx.prec = 28
            per = format((Decimal(cohort["total_usd"]) / accepted).normalize(), "f")
    cohort["per_accepted_usd"] = per
    return {"results": results, "cohort": cohort}
def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 2:
        print("usage: cost.py snapshot.json manifest.json", file=sys.stderr)
        return 2
    try:
        output = evaluate(load(args[0]), load(args[1]))
    except CostError as exc:
        print("error: " + str(exc), file=sys.stderr)
        return 1
    print(json.dumps(output, indent=2, sort_keys=True))
    return 0
if __name__ == "__main__":
    sys.exit(main())
