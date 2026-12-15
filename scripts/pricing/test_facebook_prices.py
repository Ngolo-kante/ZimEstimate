"""Parser tests on sample posts. Run: python3 -m unittest discover -s scripts/pricing -p 'test_*.py'"""
import csv
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import facebook_prices as fb  # noqa: E402

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "facebook"


def by_product(candidates):
    return {c.product: c for c in candidates}


class SamplePosts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.matcher = fb.Matcher.from_repo()
        cls.posts = fb.load_posts([FIXTURES])
        cls.found = by_product(fb.dedupe([c for p in cls.posts for c in fb.extract_from_post(p, cls.matcher)]))

    def test_reads_every_post_with_its_page_and_date(self):
        self.assertEqual(len(self.posts), 6)
        tank = self.found["Slimline tank 1000L"]
        self.assertEqual(tank.page, "Sample Hardware Harare")
        self.assertEqual(tank.post_date, "2026-12-01")
        self.assertEqual(tank.post_url, "https://www.facebook.com/example/posts/1")
        self.assertEqual(self.found["PPC Cement 42.5R"].post_date, "2026-12-03")  # "3 Dec 2026"
        self.assertEqual(self.found["500L vertical tank"].post_date, "2026-12-05")  # day-first 05/12/2026

    def test_matches_each_tank_type_and_size(self):
        expected = {
            "Slimline tank 1000L": ("tank-slimline-1000", 165.0),
            "2500L underground tank": ("tank-underground-2500", 420.0),
            "Cone bottom tank 5000 litres": ("tank-cone-bottom-5000", 690.0),
            "JoJo 5000L": ("tank-vertical-5000", 380.0),
            "500L vertical tank": ("tank-vertical-500", 95.0),
            "Slimline 2500L tank": ("tank-slimline-2500", 310.0),
        }
        for product, (material_id, price) in expected.items():
            with self.subTest(product):
                self.assertEqual(self.found[product].material_id, material_id)
                self.assertEqual(self.found[product].price, price)
                self.assertEqual(self.found[product].currency, "USD")

    def test_assumes_vertical_only_with_low_confidence(self):
        tank = self.found["10 000L tank"]
        self.assertEqual((tank.material_id, tank.price, tank.confidence), ("tank-vertical-10000", 720.0, 0.5))
        self.assertIn("tank type not stated: assumed vertical", tank.notes)

    def test_leaves_other_tanks_and_unknown_sizes_unmatched(self):
        for product in ["Septic tank 3000L", "Fuel tank 1000L", "Underground tank 750L"]:
            with self.subTest(product):
                self.assertIsNone(self.found[product].material_id)

    def test_reads_zig_unit_and_price_on_the_next_line(self):
        cement = self.found["Cement 32.5"]
        self.assertEqual((cement.price, cement.currency, cement.unit), (330.0, "ZiG", "bag"))
        ppc = self.found["PPC Cement 42.5R"]
        self.assertEqual((ppc.price, ppc.unit, ppc.material_id), (13.5, "bag", "cement-425"))
        self.assertIn("product taken from the line above the price", ppc.notes)

    def test_ranges_keep_the_lower_figure_and_say_so(self):
        rebar = self.found["Y12 rebar 6m"]
        self.assertEqual(rebar.price, 8.2)
        self.assertTrue(any("range" in n for n in rebar.notes))
        self.assertNotIn(8.9, [c.price for c in self.found.values()])

    def test_ignores_phone_numbers_and_script_text(self):
        prices = [c.price for c in self.found.values()]
        self.assertNotIn(999.0, prices)
        self.assertFalse(any("0772" in c.product for c in self.found.values()))

    def test_unknown_dates_are_flagged(self):
        sand = self.found["River sand 20t"]
        self.assertIsNone(sand.post_date)
        self.assertIn("post date unknown: check before using", sand.notes)

    def test_pending_matches_file_has_usd_rows_only(self):
        with tempfile.TemporaryDirectory() as out:
            paths = fb.write_outputs(list(self.found.values()), Path(out))
            with paths["pending"].open(newline="") as f:
                rows = list(csv.DictReader(f))
        self.assertEqual(list(rows[0].keys()), fb.PENDING_FIELDS)
        self.assertEqual(len(rows), sum(1 for c in self.found.values() if c.currency == "USD"))
        self.assertFalse(any("Cement 32.5" in r["scraped_name"] for r in rows))


class PriceFormats(unittest.TestCase):
    def test_currency_forms(self):
        cases = {
            "Tank $120": (120.0, "USD"),
            "Tank US$ 1,250.50": (1250.5, "USD"),
            "Tank USD120": (120.0, "USD"),
            "Tank 120usd": (120.0, "USD"),
            "Tank ZWG 3 500": (3500.0, "ZiG"),
            "Tank 3500 ZiG": (3500.0, "ZiG"),
        }
        for line, (amount, currency) in cases.items():
            with self.subTest(line):
                (_, _, value, cur), = fb.find_prices(line)
                self.assertEqual((value, cur), (amount, currency))

    def test_numbers_without_currency_are_not_prices(self):
        self.assertEqual(fb.find_prices("Call 0772123456, 5000L tank, 32.5 cement"), [])

    def test_dates(self):
        self.assertEqual(fb.parse_date("1 December 2026"), "2026-12-01")
        self.assertEqual(fb.parse_date("Dec 9, 2026"), "2026-12-09")
        self.assertEqual(fb.parse_date("09/12/2026"), "2026-12-09")
        self.assertIsNone(fb.parse_date("yesterday"))


if __name__ == "__main__":
    unittest.main()
