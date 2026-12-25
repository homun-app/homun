import contextlib, io, json, os, tempfile, unittest
from decimal import Decimal
from cost import CostError, evaluate, load, main
def row(rid, root=None, cost="1", **meta):
    return dict({"id": rid, "root": root, "cost_usd": None if cost is None else Decimal(cost)}, **meta)
def stage(kind, root, ids):
    return {"kind": kind, "root": root, "ids": ids}
def result(name, accepted, stages):
    return {"result": name, "accepted": accepted, "stages": stages}
class CostTests(unittest.TestCase):
    def test_multiple_accepted(self):
        snap = [row(1, cost="2"), row(2, cost="3"), row(3, cost="5")]
        man = [result("b", True, [stage("attempt", None, [2])]), result("a", True, [stage("retry", None, [1])]),
               result("c", False, [stage("attempt", None, [3])])]
        out = evaluate(snap, man)
        cohort = out["cohort"]
        self.assertEqual([r["result"] for r in out["results"]], ["a", "b", "c"])
        self.assertEqual((cohort["accepted_count"], cohort["calls"], cohort["total_usd"], cohort["per_accepted_usd"],
                          cohort["reasons"]), (2, 3, "10", "5", []))
        self.assertEqual(out["results"][0]["stages"][0]["kind"], "retry")
    def test_zero_and_unknown(self):
        zero = evaluate([row(1, cost="0.00")], [result("z", True, [stage("attempt", None, [1])])])["cohort"]
        self.assertEqual((zero["zeros"], zero["total_usd"], zero["per_accepted_usd"]), (1, "0", "0"))
        unk = evaluate([row(1, cost=None)], [result("u", True, [stage("attempt", None, [1])])])["cohort"]
        self.assertEqual((unk["unknown"], unk["reasons"]), (1, ["unknown_cost"]))
        self.assertTrue(all(unk[k] is None for k in ("known_usd", "total_usd", "per_accepted_usd")))
    def test_combined_reasons(self):
        snap = [row(1, cost=None), row(2, cost="4")]
        man = [result("f", False, [stage("attempt", None, [1])]), result("g", False, [stage("retry", None, [2])])]
        cohort = evaluate(snap, man)["cohort"]
        self.assertEqual(cohort["reasons"], ["no_acceptance", "unknown_cost"])
        self.assertIsNone(cohort["per_accepted_usd"])
    def test_correction_duplicate_and_rejected(self):
        snap = [row(1, 7, "1.50"), row(1, 7, "1.50"), row(2, 7, "9"), row(3, None, "2")]
        man = [result("fixed", True, [stage("attempt", 7, [1]), stage("correction", 7, [2])]),
               result("rejected", False, [stage("attempt", None, [3])])]
        out = evaluate(snap, man)
        cohort, fixed, rejected = out["cohort"], out["results"][0], out["results"][1]
        self.assertEqual((cohort["duplicates"], cohort["calls"], cohort["total_usd"], cohort["per_accepted_usd"]),
                         (1, 3, "12.50", "12.5"))
        self.assertEqual((fixed["total_usd"], [s["kind"] for s in fixed["stages"]]), ("10.50", ["attempt", "correction"]))
        self.assertEqual((rejected["accepted"], rejected["total_usd"]), (False, "2"))
    def test_permutation_invariance(self):
        snap = [row(1, cost="1"), row(2, cost="2")]
        man = [result("a", True, [stage("attempt", None, [1])]), result("b", True, [stage("retry", None, [2])])]
        self.assertEqual(evaluate(snap, man), evaluate(snap[::-1], man[::-1]))
    def test_summary_ignored(self):
        snap = {"before": [row(1, cost="3")], "charges": 999, "rows": 1, "note": "x"}
        out = evaluate(snap, [result("s", True, [stage("attempt", None, [1])])])
        self.assertEqual(out["cohort"]["total_usd"], "3")
    def test_malformed(self):
        man = [result("r", True, [stage("attempt", None, [1])])]
        bad = [[row(1, cost="1"), dict(row(1, cost="1"), cost_usd=None)], [row(1, cost="1"), row(1, cost="2")],
               [row(1, cost="1"), dict(row(1, cost="1"), extra=2)], [{"id": 1, "root": None}], [row(True, cost="1")],
               [row(1, cost="123456789012345.123456789012345670"), row(1, cost="123456789012345.123456789012345671")],
               [dict(row(1, cost="1"), meta=[]), dict(row(1, cost="1"), meta={})],
               [row(1, cost="-1")], [{"id": 1, "root": None, "cost_usd": True}], [row(1, cost="1e20")], [row(1, cost="0.0000000000000000001")],
               [dict(row(1, cost="1"), root=-2)], {"a": [], "b": []}, {"charges": 5}, "text"]
        for snap in bad:
            with self.subTest(snap=snap), self.assertRaises(CostError):
                evaluate(snap, man)
        snap2, ok = [row(1, cost="1"), row(2, cost="1")], stage("attempt", None, [1])
        bad2 = [[], [result("r", True, [])], [result("r", 1, [ok])], [result("", True, [ok])],
                [result("r", True, [ok]), result("r", True, [stage("retry", None, [2])])],
                [result("r", True, [stage("nope", None, [1])])], [result("r", True, [stage("attempt", None, [])])],
                [result("r", True, [stage("attempt", None, [3])])], [result("r", True, [stage("attempt", None, [1, 1])])],
                [result("r", True, [stage("attempt", None, [True])])], [result("r", True, [ok])],
                [dict(result("r", True, [ok]), extra=1)], [dict(result("r", True, [ok]), accepted=None)], "text"]
        cases = [(snap2, m) for m in bad2] + [([row(1, 7, "1")], [result("r", True, [stage("attempt", None, [1])])]),
                                              ([row(1, cost="1")], [result("r", True, [stage("attempt", True, [1])])])]
        for snap, m in cases:
            with self.subTest(man=m), self.assertRaises(CostError):
                evaluate(snap, m)
    def test_json_and_cli(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "x.json")
            for text in ('{"a": 1, "a": 2}', '{"a": NaN}', '{"a": Infinity}', "{bad"):
                with open(path, "w") as handle: handle.write(text)
                with self.subTest(text=text), self.assertRaises(CostError):
                    load(path)
            snap_path, man_path = os.path.join(tmp, "s.json"), os.path.join(tmp, "m.json")
            with open(snap_path, "w") as handle: handle.write('{"ledger": [{"id": 1, "root": null, "cost_usd": 2.5}]}')
            with open(man_path, "w") as handle: handle.write('[{"result": "r", "accepted": true, "stages": [{"kind": "attempt", "root": null, "ids": [1]}]}]')
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                self.assertEqual(main([snap_path, man_path]), 0)
            data = json.loads(out.getvalue())
            self.assertEqual((data["cohort"]["total_usd"], data["cohort"]["per_accepted_usd"]), ("2.5", "2.5"))
            self.assertEqual(out.getvalue(), json.dumps(data, indent=2, sort_keys=True) + "\n")
            err = io.StringIO()
            with contextlib.redirect_stderr(err), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(main([man_path, snap_path]), 1)
            self.assertTrue(err.getvalue().startswith("error: "))
if __name__ == "__main__":
    unittest.main()
