"""Refresh Cell Distribution Summary from L4 channel identities."""

import argparse
import csv
from collections import defaultdict
from pathlib import Path


COMPONENTS = Path(__file__).resolve().parents[1] / "js" / "components"
PATH_SELECTION = COMPONENTS / "pathSelection"
SUMMARY = PATH_SELECTION / "Path" / "cellcount_KJ.csv"


def read_rows(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def exported_channels():
    by_node = defaultdict(list)
    directions = {"发送": "out", "接收": "in"}
    for row in read_rows(PATH_SELECTION / "Every_cell_info_withKJL4" / "top100.csv"):
        by_node[row["node_name"]].append(
            (directions[row["direction"].strip()], row["neighbor"].strip(), row["interaction"].strip())
        )
    return dict(by_node)


def full_channels(source_dir, name):
    """Read the same positive CellPhoneDB interactions as only_channel.py before ranking."""
    folder = source_dir / name
    files = [p for p in folder.glob("*.txt") if "significant_means" in p.name.lower()]
    if len(files) != 1:
        raise ValueError(f"Expected one significant_means file in {folder}, found {len(files)}")
    focal = name.rsplit("_", 2)[0]
    with files[0].open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.DictReader(stream, delimiter="\t")
        pairs = []
        for column in rows.fieldnames:
            if column.count("|") != 1:
                continue
            sender, receiver = column.split("|")
            if sender == focal:
                pairs.append((column, "out", receiver))
            if receiver == focal:
                pairs.append((column, "in", sender))
        if not pairs:
            raise ValueError(f"No columns for {focal} in {files[0]}")
        for row in rows:
            for column, direction, neighbor in pairs:
                score = row[column].strip()
                if score and score.upper() != "NA" and float(score) > 0:
                    yield direction, neighbor, row["interacting_pair"].strip()


def summarize(populations):
    channels = {"out": set(), "in": set()}
    types = {"out": set(), "in": set()}
    for rows in populations:
        for direction, neighbor, channel in rows:
            if not channel or not neighbor or neighbor.endswith("_Target"):
                continue
            # A channel can recur across both focal nodes and neighbor types.
            channels[direction].add(channel)
            types[direction].add(neighbor)
    return {"out": len(channels["out"]), "in": len(channels["in"]),
            "outtype": len(types["out"]), "intype": len(types["in"])}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", type=Path,
                        help="Use full CellPhoneDB results instead of the bundled top 100 per group")
    source_dir = parser.parse_args().source_dir
    cells = read_rows(SUMMARY)
    populations = {cell["annotation"]: [] for cell in cells}
    names = read_rows(COMPONENTS / "KJ" / "embedding_level4_names_only.csv")
    channels = None if source_dir else exported_channels()
    for name in sorted({row["embedding_name"] for row in names}):
        annotation = name.rsplit("_", 2)[0]
        rows = full_channels(source_dir, name) if source_dir else channels[name]
        populations[annotation].append(rows)

    for cell in cells:
        groups = populations[cell["annotation"]]
        cell["channel_limit"] = None if source_dir or not groups else 100
        if groups:
            cell.update(summarize(groups))
        else:
            # An absent focal population is different from zero observed channels.
            cell.update(dict.fromkeys(("out", "in", "outtype", "intype")))

    with SUMMARY.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=cells[0].keys(), lineterminator="\n")
        writer.writeheader()
        writer.writerows(cells)


if __name__ == "__main__":
    main()
