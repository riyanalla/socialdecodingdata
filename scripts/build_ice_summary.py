import csv
import json
import zipfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
ARCHIVE_PATH = ROOT / "archive (9).zip"
OUTPUT_PATH = ROOT / "ice-summary.json"
CSV_ENTRY = "arrests/csv/arrests-latest.csv"


def parse_date(value):
    value = (value or "").strip()
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        for date_format in ("%m/%d/%Y", "%m/%d/%Y %H:%M:%S"):
            try:
                parsed = datetime.strptime(value, date_format)
                break
            except ValueError:
                continue
        else:
            return None

    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc).date()


def main():
    if not ARCHIVE_PATH.is_file():
        raise FileNotFoundError(f"Required source archive not found: {ARCHIVE_PATH}")

    yearly = Counter()
    citizenships = Counter()
    row_count = 0
    first_date = None
    last_date = None

    with zipfile.ZipFile(ARCHIVE_PATH) as archive:
        with archive.open(CSV_ENTRY) as csv_file:
            rows = csv.DictReader(line.decode("utf-8-sig") for line in csv_file)
            required = {"apprehension_date", "citizenship_country"}
            if not rows.fieldnames or not required.issubset(rows.fieldnames):
                raise ValueError(f"{CSV_ENTRY} is missing required columns: {', '.join(sorted(required))}")

            for row in rows:
                row_count += 1
                date = parse_date(row.get("apprehension_date"))
                if date:
                    yearly[date.year] += 1
                    first_date = date if first_date is None else min(first_date, date)
                    last_date = date if last_date is None else max(last_date, date)

                country = (row.get("citizenship_country") or "").strip()
                if country:
                    citizenships[country] += 1

    if not yearly or first_date is None or last_date is None:
        raise ValueError("The ICE archive contains no valid apprehension dates.")

    summary = {
        "source_entry": CSV_ENTRY,
        "record_count": row_count,
        "first_date": first_date.isoformat(),
        "last_date": last_date.isoformat(),
        "yearly": [
            {"year": year, "count": yearly[year]}
            for year in sorted(yearly)
        ],
        "top_citizenships": [
            {"country": country, "count": count}
            for country, count in sorted(
                citizenships.items(),
                key=lambda item: (-item[1], item[0]),
            )[:10]
        ],
    }

    with OUTPUT_PATH.open("w", encoding="utf-8", newline="\n") as output:
        json.dump(summary, output, ensure_ascii=False, indent=2)
        output.write("\n")

    print(f"Wrote {OUTPUT_PATH} from {row_count:,} source rows.")


if __name__ == "__main__":
    main()
