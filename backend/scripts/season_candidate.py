"""Read-only verification helper. Prints coverage and fingerprints, never participant data."""
import concurrent.futures
import json
import importlib.util
from pathlib import Path
import sys
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
# Load the dependency-free verification policy directly; services/__init__
# would otherwise import every quote provider despite the read-only purpose.
spec = importlib.util.spec_from_file_location("season_candidate_policy", Path(__file__).resolve().parents[1] / "services" / "season.py")
season = importlib.util.module_from_spec(spec)
spec.loader.exec_module(season)
build_candidate, ORIGIN, CUTOFF = season.build_candidate, season.ORIGIN, season.CUTOFF

BASE = "https://sweep-the-board.vercel.app"

def get(path):
    request = urllib.request.Request(BASE + path, headers={"Cache-Control": "no-cache"})
    with urllib.request.urlopen(request, timeout=45) as response:
        return json.load(response)

def main():
    paths = ["/api/data/snapshot",
             f"/api/data/charts/all?start_date={ORIGIN}&end_date={CUTOFF}",
             f"/api/ranking?ranking_date={CUTOFF}"]
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        snapshot, chart, ranking = list(pool.map(get, paths))
    result = build_candidate(snapshot, chart, ranking)
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result["digest"] and result["chart_digest"] else 1

if __name__ == "__main__":
    raise SystemExit(main())
