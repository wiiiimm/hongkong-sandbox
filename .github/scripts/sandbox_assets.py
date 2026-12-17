"""Publish sandbox data or verify the public /data/ route against this checkout."""

import argparse
import hashlib
import os
from pathlib import Path
import re
import subprocess
from urllib.parse import quote, urlsplit, parse_qs
from urllib.request import Request, urlopen, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError

REPOSITORY = "wiiiimm/hongkong-sandbox"
APP = "https://hongkong-sandbox.wiiiimm.codes"
ORIGIN = "https://assets.hongkong-sandbox.wiiiimm.codes"
DATA = Path("3d-viewer/data")
LEGACY = "hk-sandbox-assets"
CITY = "city-models"
CITY_PREFIX = "hk/hong-kong/data/"


def destinations(repo, legacy, city):
    if repo.lower() != REPOSITORY:
        # Forks may keep their own opt-in /data/ publisher.
        if city or not re.fullmatch(r"[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]", legacy) or legacy == CITY:
            raise ValueError("Forks must configure their own R2_BUCKET")
        return [f"s3://{legacy}/data/"]
    if legacy not in ("", LEGACY) or city not in ("", CITY):
        raise ValueError("Unexpected R2 destination. See docs/r2-sandbox-cutover.md")
    if not legacy and not city:
        raise ValueError("No sandbox publisher configured")
    targets = []
    if legacy:
        targets.append(f"s3://{LEGACY}/data/")
    if city:
        targets.append(f"s3://{CITY}/{CITY_PREFIX}")
    return targets


def publish():
    env = os.environ
    if env["GITHUB_REF"] != "refs/heads/main":
        raise ValueError("Publish only from main")
    targets = destinations(env["GITHUB_REPOSITORY"], env.get("R2_BUCKET", ""), env.get("R2_CITY_ASSETS", ""))
    account = env["R2_ACCOUNT_ID"]
    if not re.fullmatch(r"[a-fA-F0-9]{32}", account):
        raise ValueError("Invalid R2 account")
    if not (DATA / "hk-georef.json").is_file() or not (DATA / "hk-dtm5m.json").is_file():
        raise ValueError("Incomplete sandbox data checkout")
    for target in targets:
        # Re-copy this small tree so equal-length edits propagate. Removed files
        # need explicit review, as this namespace may also hold migrated objects.
        subprocess.run([
            "aws", "s3", "cp", str(DATA), target, "--recursive", "--no-follow-symlinks",
            "--endpoint-url", f"https://{account}.r2.cloudflarestorage.com",
            "--no-progress", "--cache-control", "public, max-age=3600",
        ], check=True)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def signed_location(request, key):
    try:
        with build_opener(NoRedirect).open(request, timeout=60):
            raise ValueError("Expected a direct R2 redirect")
    except HTTPError as response:
        with response:
            if response.code != 307 or response.headers.get_all("Access-Control-Allow-Origin") not in ([APP], ["*"]):
                raise ValueError(f"Unexpected redirect or CORS for {key}") from None
            location = response.headers.get("Location", "")
    target = urlsplit(location)
    if (target.scheme != "https" or not re.fullmatch(r"[a-f0-9]{32}\.r2\.cloudflarestorage\.com", target.netloc)
            or target.path != f"/{CITY}/{CITY_PREFIX}{quote(key)}" or target.fragment
            or "X-Amz-Signature" not in parse_qs(target.query)):
        raise ValueError(f"Unexpected R2 destination for {key}")
    return location


def verify(origin, direct_r2=False):
    files = sorted(p for p in DATA.rglob("*") if p.is_file() and not p.is_symlink())
    if not files:
        raise ValueError("Empty sandbox data checkout")
    for path in files:
        key = path.relative_to(DATA).as_posix()
        url = f"{origin.rstrip('/')}/data/{quote(key)}"
        request = Request(url, headers={"Origin": APP, "Cache-Control": "no-cache", "User-Agent": "hk-sandbox-asset-check/1.0"})
        if direct_r2:
            url = signed_location(request, key)
            # A cross-origin redirect can cause the browser to send a null Origin.
            request = Request(url, headers={"Origin": "null"})
        opener = build_opener(NoRedirect).open if direct_r2 else urlopen
        with opener(request, timeout=60) as response:
            cors = response.headers.get_all("Access-Control-Allow-Origin")
            if response.status != 200 or response.url != url or cors not in ((["*"],) if direct_r2 else ([APP], ["*"])):
                raise ValueError(f"Unexpected HTTP response, redirect or CORS for {key}")
            expected = hashlib.sha256(path.read_bytes()).digest()
            if hashlib.sha256(response.read()).digest() != expected:
                raise ValueError(f"SHA-256 mismatch for {key}")
    print(f"Verified {len(files)} files at {origin}/data/ against this checkout with CORS for {APP}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("publish")
    check = commands.add_parser("verify")
    check.add_argument("--origin", default=ORIGIN)
    check.add_argument("--direct-r2", action="store_true")
    args = parser.parse_args()
    if args.command == "verify":
        verify(args.origin, args.direct_r2)
    else:
        publish()
