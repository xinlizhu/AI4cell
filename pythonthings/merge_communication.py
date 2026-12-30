"""Import an external set of per-node exports, replacing both L4 tables."""

import argparse
import csv
from pathlib import Path
from tempfile import TemporaryDirectory


COMPONENTS = Path(__file__).resolve().parents[1] / "js" / "components"
DATA = COMPONENTS / "pathSelection" / "Every_cell_info_withKJL4"
TABLES = {"total.csv": "_total.csv", "top100.csv": "_every_top_100.csv"}
# Accept the original per-node exports or their English equivalents in the same order.
COLUMNS = {
    "_every_top_100.csv": {
        "邻居细胞": "neighbor",
        "方向": "direction",
        "排名": "rank",
        "通道": "interaction",
        "目标细胞": "target_type",
        "目标细胞基因": "target_gene",
        "邻居细胞基因": "neighbor_gene",
        "强度": "strength",
        "显著性": "p_value",
    },
    "_total.csv": {
        "邻居细胞": "neighbor",
        "发送通道数": "sent_count",
        "接收通道数": "received_count",
        "总通道数": "total_count",
        "发送总强度": "sent_sum",
        "接收总强度": "received_sum",
        "通讯总强度": "total_sum",
        "发送平均强度": "sent_mean",
        "接收平均强度": "received_mean",
        "总平均强度": "total_mean",
        "细胞接收平均强度": "received_per_cell",
        "细胞发送平均强度": "sent_per_cell",
        "平均发送通道数": "sent_count_per_cell",
        "平均接收通道数": "received_count_per_cell",
        "总平均通道数": "total_count_per_cell",
    },
}


def merge_table(source_dir, names, suffix, output):
    fields = COLUMNS[suffix]
    header = list(fields.values())
    count = 0
    with output.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow(["node_name", *header])
        for name in names:
            source = source_dir / name / f"{name}{suffix}"
            with source.open(encoding="utf-8-sig", newline="") as file:
                reader = csv.reader(file, strict=True)
                columns = next(reader, None)
                if columns != list(fields) and columns != header:
                    raise ValueError(f"Column mismatch in {source}")
                start = count
                for row in reader:
                    if len(row) != len(header):
                        raise ValueError(f"Invalid row in {source} at line {reader.line_num}")
                    writer.writerow([name, *row])
                    count += 1
                if count == start:
                    raise ValueError(f"No records in {source}")
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", type=Path, required=True,
                        help="Folder containing the new per-node exports")
    source_dir = parser.parse_args().source_dir
    with (COMPONENTS / "KJ" / "embedding_level4_names_only.csv").open(encoding="utf-8-sig") as file:
        names = [row["embedding_name"] for row in csv.DictReader(file)]
    if not names or len(names) != len(set(names)):
        raise ValueError("Expected a nonempty list of distinct L4 nodes")
    # Validate both input sets before replacing either table.
    with TemporaryDirectory(dir=DATA) as temp:
        for filename, suffix in TABLES.items():
            count = merge_table(source_dir, names, suffix, Path(temp) / filename)
            print(f"{filename}: {count} records from {len(names)} nodes")
        for filename in TABLES:
            (Path(temp) / filename).replace(DATA / filename)


if __name__ == "__main__":
    main()
