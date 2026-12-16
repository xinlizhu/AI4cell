import tempfile
import unittest
from pathlib import Path

from pythonthings.build_cell_summary import full_channels, summarize


class CellSummaryTest(unittest.TestCase):
    def test_channels_and_neighbors_are_distinct_per_direction(self):
        key = "COL3A1_integrin_a1b1_complex"
        result = summarize([
            [("out", "Brain", key), ("out", "Brain", key), ("in", "Brain", key)],
            [("out", "Brain", key), ("out", "Heart", key),
             ("out", "Brain", "COL3A1_integrin_a2b1_complex"),
             ("in", "Neural crest_1_14_Target", "IGF2_IGF1R")],
        ])
        self.assertEqual(result, {"out": 2, "in": 1, "outtype": 2, "intype": 1})

    def test_full_source_includes_channels_beyond_rank_100(self):
        with tempfile.TemporaryDirectory() as root:
            folder = Path(root) / "Brain_1_1"
            folder.mkdir()
            (folder / "significant_means.txt").write_text(
                "interacting_pair\tBrain|Heart\tHeart|Brain\tBrain|Brain\n"
                + "".join(f"L{i}_R\t1\t0\t\n" for i in range(101))
                + "L_R\t\t1\t1\n", encoding="utf-8")
            result = summarize([full_channels(Path(root), folder.name)])
            self.assertEqual(result, {"out": 102, "in": 1, "outtype": 2, "intype": 2})
