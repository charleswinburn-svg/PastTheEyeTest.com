"""Build src/baseball/headshotMap.json: MLBAM id -> player headshot.

Why: during the MLB lockout (from 2026-12-02) img.mlbstatic.com serves the same
placeholder for every player, so the site can't use MLB's own headshots.

Sources, in order:
  1. Baseball-Reference. Its player pages link a copy of the MLB (or MiLB) studio
     headshot. The image file name is a hash, so each player page is read once
     (MLBAM -> bbref id via the Chadwick register) and the result is cached.
  2. ESPN's image CDN, for players Baseball-Reference has no photo for. ESPN ids
     come from Wikidata (P3571) and the MLB Stats API's "espn" xref; each candidate
     is checked with a HEAD request because the xref is often a different number.
Players with neither get no entry and the site shows their initials.

Incremental: data/headshot_cache.json remembers every lookup, so a run only reads
pages for new players (and re-checks misses older than RECHECK_DAYS).
Sports Reference blocks clients that go over ~20 requests a minute, so pages are
read one at a time, PAGE_DELAY seconds apart, and the run stops on a 429.

Usage:
  python3 build_headshots.py              # everything that needs a lookup
  python3 build_headshots.py --max 200    # at most 200 page reads this run
"""
import argparse
import csv
import datetime as dt
import glob
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(ROOT, "public")
CACHE = os.path.join(ROOT, "data", "headshot_cache.json")
OUT = os.path.join(ROOT, "src", "baseball", "headshotMap.json")

PAGE_DELAY = 4.0          # seconds between Baseball-Reference page reads (~15/min)
RECHECK_DAYS = 30         # re-read a page that had no photo after this many days
UA = "Mozilla/5.0 (compatible; PastTheEyeTest headshot lookup; low rate)"
CHADWICK = "https://raw.githubusercontent.com/chadwickbureau/register/master/data/people-{}.csv"
BBREF = "https://www.baseball-reference.com"
IMG_RE = re.compile(r'<img src="https://www\.baseball-reference\.com/req/(\d+)/images/headshots/([0-9a-z])/([0-9a-f]+)_([A-Za-z0-9]+)\.jpg"')
ESPN_IMG = "https://a.espncdn.com/i/headshots/mlb/players/full/{}.png"
ID_KEYS = r'"(?:player_id|playerId|pid|mlbam|mlbam_id)"\s*:\s*"?(\d{6})"?'
TODAY = dt.date.today().isoformat()


class RateLimited(Exception):
    pass


def get(url, method="GET", timeout=40):
    req = urllib.request.Request(url, method=method, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, (r.read().decode("utf-8", "replace") if method == "GET" else "")


def site_player_ids():
    """Every MLBAM id the site's data files mention; current season files first."""
    files = sorted(glob.glob(os.path.join(PUBLIC, "*.json")), key=lambda f: (-int((re.findall(r"20\d\d", f) or ["0"])[-1]), f))
    ids, names = [], {}
    for f in files:
        txt = open(f, encoding="utf-8").read()
        for m in re.finditer(ID_KEYS, txt):
            ids.append(m.group(1))
        for m in re.finditer(r'"name"\s*:\s*"([^"]+)"\s*,\s*"player_id"\s*:\s*(\d+)', txt):
            names.setdefault(m.group(2), m.group(1))
    return list(dict.fromkeys(ids)), names


def load_chadwick(need):
    """MLBAM -> (bbref, bbref_minors) for the ids in `need`."""
    out = {}
    for x in "0123456789abcdef":
        _, txt = get(CHADWICK.format(x), timeout=120)
        for r in csv.DictReader(io.StringIO(txt)):
            if r["key_mlbam"] in need:
                out[r["key_mlbam"]] = (r["key_bbref"], r["key_bbref_minors"])
    return out


def bbref_lookup(bbref, minors):
    page = (f"{BBREF}/players/{bbref[0]}/{bbref}.shtml" if bbref
            else f"{BBREF}/register/player.fcgi?id={urllib.parse.quote(minors)}")
    try:
        _, html = get(page)
    except urllib.error.HTTPError as e:
        if e.code == 429:
            raise RateLimited()
        return None, f"http {e.code}", None
    imgs = IMG_RE.findall(html)
    if not imgs:
        return None, "no photo", None
    # prefer the MLB studio shot, then MiLB, then whatever else the page has
    imgs.sort(key=lambda m: {"mlbam": 0, "milb": 1}.get(m[3], 2))
    ver, d, h, suffix = imgs[0]
    return (h if d == h[0] else f"{d}/{h}") + ("" if suffix == "mlbam" else f"_{suffix}"), "ok", ver


def espn_candidates(ids):
    """MLBAM -> candidate ESPN ids (Wikidata first, then the Stats API xref)."""
    cand = {i: [] for i in ids}
    for k in range(0, len(ids), 200):
        chunk = ids[k:k + 200]
        q = ("SELECT ?mlb ?espn WHERE { VALUES ?mlb { %s } ?p wdt:P3541 ?mlb ; wdt:P3571 ?espn . }"
             % " ".join(f'"{i}"' for i in chunk))
        try:
            req = urllib.request.Request("https://query.wikidata.org/sparql",
                                         data=urllib.parse.urlencode({"query": q}).encode(),
                                         headers={"Accept": "application/sparql-results+json", "User-Agent": UA})
            for b in json.load(urllib.request.urlopen(req, timeout=120))["results"]["bindings"]:
                cand[b["mlb"]["value"]].append(b["espn"]["value"])
        except Exception as e:
            print(f"  wikidata lookup failed: {e}", flush=True)
    for k in range(0, len(ids), 150):
        url = f"https://statsapi.mlb.com/api/v1/people?hydrate=xrefId&personIds={','.join(ids[k:k + 150])}"
        try:
            _, txt = get(url, timeout=60)
            for p in json.loads(txt)["people"]:
                for x in p.get("xrefIds", []):
                    if x.get("xrefType") == "espn":
                        cand[str(p["id"])].append(str(x["xrefId"]))
        except Exception as e:
            print(f"  stats api xref lookup failed: {e}", flush=True)
    return {i: list(dict.fromkeys(c)) for i, c in cand.items()}


def espn_image_ok(espn_id):
    try:
        return get(ESPN_IMG.format(espn_id), method="HEAD", timeout=20)[0] == 200
    except Exception:
        return False


def stale(rec):
    if rec.get("status") == "ok":
        return False
    days = (dt.date.fromisoformat(TODAY) - dt.date.fromisoformat(rec.get("checked", "2000-01-01"))).days
    return days >= (1 if rec.get("status", "").startswith(("http", "error")) else RECHECK_DAYS)


def save(cache):
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    tmp = CACHE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(dict(sorted(cache.items())), f, ensure_ascii=False, indent=0, sort_keys=True)
    os.replace(tmp, CACHE)


def write_map(cache, ids):
    vers = [r["ver"] for r in cache.values() if r.get("ver")]
    out = {"v": max(vers) if vers else "1", "b": {}, "e": {}}
    for i in sorted(ids, key=int):
        r = cache.get(i, {})
        if r.get("bbref"):
            out["b"][i] = r["bbref"]
        elif r.get("espn"):
            out["e"][i] = r["espn"]
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max", type=int, default=None, help="max Baseball-Reference pages to read this run")
    args = ap.parse_args()

    cache = json.load(open(CACHE, encoding="utf-8")) if os.path.exists(CACHE) else {}
    ids, names = site_player_ids()
    todo = [i for i in ids if i not in cache or stale(cache[i])]
    print(f"{len(ids)} players on the site, {len(cache)} cached, {len(todo)} need a Baseball-Reference lookup", flush=True)

    if todo:
        chad = load_chadwick(set(todo))
        reads = 0
        try:
            for n, i in enumerate(todo, 1):
                rec = cache.get(i, {})
                rec.update(name=names.get(i, rec.get("name")), checked=TODAY)
                bb, mn = chad.get(i, ("", ""))
                if not (bb or mn):
                    rec.update(bbref=None, status="no bbref id")
                else:
                    if args.max is not None and reads >= args.max:
                        break
                    path, status, ver = bbref_lookup(bb, mn)
                    rec.update(bbref=path, status=status)
                    if ver:
                        rec["ver"] = ver
                    reads += 1
                    time.sleep(PAGE_DELAY)
                cache[i] = rec
                if n % 25 == 0:
                    save(cache)
                    print(f"  {n}/{len(todo)} looked up", flush=True)
        except RateLimited:
            print("Baseball-Reference answered 429 (rate limited): stopping; run again in an hour.", flush=True)
        save(cache)

    # ESPN for players Baseball-Reference has no photo for (checked once per RECHECK_DAYS)
    need = [i for i in ids if i in cache and not cache[i].get("bbref")
            and not cache[i].get("espn") and cache[i].get("espn_checked", "2000-01-01") <= (dt.date.fromisoformat(TODAY) - dt.timedelta(days=RECHECK_DAYS)).isoformat()]
    if need:
        print(f"Checking ESPN for {len(need)} players without a Baseball-Reference photo", flush=True)
        cand = espn_candidates(need)
        for i in need:
            cache[i]["espn"] = next((e for e in cand.get(i, []) if espn_image_ok(e)), None)
            cache[i]["espn_checked"] = TODAY
        save(cache)

    out = write_map(cache, ids)
    print(f"Wrote {os.path.relpath(OUT, ROOT)}: {len(out['b'])} Baseball-Reference, {len(out['e'])} ESPN, "
          f"{len(ids) - len(out['b']) - len(out['e'])} without a photo (of {len(ids)})", flush=True)


if __name__ == "__main__":
    sys.exit(main())
