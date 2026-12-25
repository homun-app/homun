"""Compare two normalized single-scenario ledgers, never mixed or partial prices.

One JSON object per product: product, revision, conditions (see FIELDS),
snapshot and manifest per cost.py, restart_before (one-based run ordinals).
Manifest order is execution order. Each result names the same trial on both
sides. Use globally unique receipt integers within a product across restarts.
Acceptance must come from the same independent rubric on both sides.
"""
import json
import sys
from cost import CostError, evaluate, load

FIELDS = {"scenario", "data", "model", "tools", "permissions", "pricing", "rubric", "mode"}


def label(value):
    return isinstance(value, str) and bool(value.strip())


def summarize(series):
    if not isinstance(series, dict) or not all(label(series.get(k)) for k in ("revision", "product")):
        raise CostError("missing product or revision")
    conditions = series.get("conditions")
    if (not isinstance(conditions, dict) or conditions.keys() != FIELDS
            or not all(map(label, conditions.values()))
            or conditions["mode"] not in ("real", "synthetic")):
        raise CostError("incomplete conditions")
    manifest = series.get("manifest")
    summary = evaluate(series.get("snapshot"), manifest)["cohort"]
    restarts = series.get("restart_before")
    if (len(manifest) < 3 or not isinstance(restarts, list) or not restarts
            or any(type(i) is not int or not 2 <= i <= len(manifest) for i in restarts)
            or restarts != sorted(set(restarts))):
        raise CostError("need three or more trials with a restart")
    trials = [item["result"] for item in manifest]
    if not all(map(label, trials)):
        raise CostError("missing trial label")
    return dict(product=series["product"], revision=series["revision"],
                conditions=conditions, trials=trials, restart_before=restarts,
                unknown_fraction=summary["unknown"] / summary["calls"], **summary)


def compare(left, right):
    a, b = summarize(left), summarize(right)
    if a["product"] == b["product"]:
        raise CostError("expected distinct products")
    mismatches = [k for k in sorted(FIELDS) if a["conditions"][k] != b["conditions"][k]]
    mismatches.extend(k for k in ("trials", "restart_before") if a[k] != b[k])
    reasons = sorted(set(a["reasons"] + b["reasons"]))
    if any(s["conditions"]["mode"] != "real" for s in (a, b)):
        reasons.append("synthetic")
    return dict(series=[a, b], mismatches=mismatches, reasons=reasons,
                comparable=not mismatches and not reasons)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("usage: compare.py left.json right.json")
    try:
        print(json.dumps(compare(load(sys.argv[1]), load(sys.argv[2])), indent=2))
    except CostError as error:
        sys.exit(str(error))
