"""Checks for fg_client.py against a local stand-in for the FanGraphs API: python3 scripts/test_fg_client.py"""
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlparse

import requests

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import fg_client as fg

N = 649
ROWS = [{"xMLBAMID": i, "IP": 200 - i / 5} for i in range(N)]
MODE = {}


class Api(BaseHTTPRequestHandler):
    def do_GET(self):
        q = parse_qs(urlparse(self.path).query)
        size = min(int(q["pageitems"][0]), MODE.get("cap", 10 ** 9))
        page = int(q.get(MODE.get("param"), ["1"])[0])
        rows = ROWS[:MODE.get("n", N)]
        body = {"data": rows[(page - 1) * size:page * size]}
        if MODE.get("total"):
            body["totalCount"] = len(rows)
        out = json.dumps(body).encode()
        self.send_response(MODE.get("status", 200))
        self.end_headers()
        self.wfile.write(out)

    def log_message(self, *a):
        pass


def fetch(**mode):
    MODE.clear()
    MODE.update(mode)
    try:
        return len(fg.fetch_all_pages(requests.Session(), URL, delay=0))
    except fg.IncompleteLeaderboard:
        return "incomplete"


def player(i, **cats):
    return {"player_id": i, "ip": 10, "categories": {k: {"value": v} for k, v in cats.items()}}


srv = HTTPServer(("127.0.0.1", 0), Api)
threading.Thread(target=srv.serve_forever, daemon=True).start()
os.environ["NO_PROXY"] = os.environ["no_proxy"] = "127.0.0.1"
URL = f"http://127.0.0.1:{srv.server_port}/api?stats=pit&pageitems=2000&page=1"

assert fetch() == N                                                     # no cap: one request, as before
for total in (True, False):
    for param in ("pagenum", "page"):
        assert fetch(cap=200, param=param, total=total) == N, (param, total)
        assert fetch(cap=200, param=param, total=total, n=400) == 400   # ends exactly on a page
    assert fetch(cap=200, param=None, total=total) == "incomplete"      # paging refused
assert fetch(cap=200, param="page", total=True, n=200) == 200
assert fetch(cap=200, n=150) == 150

old = [player(i, FIP=3.0, Whiff=20) for i in range(649)]
new = [player(i, FIP=4.0, Whiff=30) for i in range(200)]
assert fg.guard_records(new, old, "t") is old                           # the 2026-12-15 failure
assert len(fg.guard_records([dict(p, ip=None) for p in old], old, "t", need=("ip",))) == 649
half = [player(i, FIP=4.0 if i < 200 else None, Whiff=30) for i in range(640)]
got = fg.guard_records(half, old, "t")
assert len(got) == 640 and all(p["categories"]["FIP"]["value"] == 3.0 and p["categories"]["Whiff"]["value"] == 30 for p in got)
fine = [player(i, FIP=4.0, Whiff=30) for i in range(620)]
assert fg.guard_records(fine, old, "t") is fine                         # ordinary changes go through
assert fg.guard_records(fine, None, "t") is fine                        # first run of a season
assert fg.guard_count({1: 1}, {i: 1 for i in range(868)}, "t") != {1: 1}
assert fg.guard_count({}, None, "t") == {}
print("fg_client: all checks passed")
