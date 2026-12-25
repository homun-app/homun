import unittest
from compare import compare, CostError


def series(name):
    return dict(product=name, revision="fixture", restart_before=[3],
                conditions=dict(scenario="Alfa", data="v1", model="fixture",
                                tools="draft", permissions="local", pricing="v1",
                                rubric="exact", mode="synthetic"),
                snapshot=[dict(id=i, root=i, cost_usd=i, cache_read=42) for i in (1, 2, 3)],
                manifest=[dict(result=str(i), accepted=i != 2,
                               stages=[dict(kind="attempt", root=i, ids=[i])]) for i in (1, 2, 3)])


class CompareTests(unittest.TestCase):
    def setUp(self):
        self.a, self.b = series("A"), series("B")

    def test_failed_attempt_counts_and_cache_is_not_a_second_charge(self):
        self.a["snapshot"].append(self.a["snapshot"][0].copy())
        out = compare(self.a, self.b)
        self.assertFalse(out["comparable"])
        self.assertEqual(out["reasons"], ["synthetic"])
        self.assertEqual(out["series"][0]["per_accepted_usd"], "3")
        self.assertEqual(out["series"][0]["duplicates"], 1)

    def test_declared_real_requires_matching_conditions_and_order(self):
        for s in (self.a, self.b):
            s["conditions"]["mode"] = "real"
        self.assertTrue(compare(self.a, self.b)["comparable"])
        self.b["manifest"].reverse()
        self.b["conditions"]["pricing"] = "v2"
        self.b["restart_before"] = [2]
        out = compare(self.a, self.b)
        self.assertEqual(out["mismatches"], ["pricing", "trials", "restart_before"])
        self.assertFalse(out["comparable"])

    def test_partial_price_and_no_success(self):
        self.a["snapshot"][0]["cost_usd"] = None
        for item in self.b["manifest"]:
            item["accepted"] = False
        out = compare(self.a, self.b)
        self.assertEqual(out["reasons"], ["no_acceptance", "unknown_cost", "synthetic"])
        self.assertEqual(out["series"][0]["unknown_fraction"], 1 / 3)
        self.assertTrue(all(s["per_accepted_usd"] is None for s in out["series"]))

    def test_restart_required(self):
        for bad in ([], [1], [True], [4], [2, 2]):
            self.b["restart_before"] = bad
            with self.assertRaises(CostError):
                compare(self.a, self.b)
