"""Fail on AGPL Python and npm distributions; subprocess tools are listed separately."""

import json
import subprocess
import sys
from pathlib import Path


def forbidden_license(license_name: str) -> bool:
    value = license_name.casefold().replace("-", " ")
    return "agpl" in value or "affero" in value


def check_web(lock: dict) -> int:
    # npm ci enforces this lock. Include optional binaries for every supported platform.
    packages = {
        path: entry.get("license")
        for path, entry in lock["packages"].items()
        if "node_modules/" in path and not entry.get("dev") and not entry.get("link")
    }
    if not packages:
        print("No production packages in the npm lockfile")
        return 1
    rejected = [
        path
        for path, license_id in packages.items()
        if not isinstance(license_id, str)
        or not license_id.strip()
        or license_id.upper().startswith(("UNLICENSED", "SEE LICENSE"))
        or forbidden_license(license_id)
    ]
    if rejected:
        print("AGPL or missing npm license: " + ", ".join(sorted(rejected)))
        return 1
    print(f"Web license gate passed for {len(packages)} production packages")
    return 0


def main() -> int:
    if sys.argv[1:] == ["--web"]:
        lockfile = Path(__file__).resolve().parents[2] / "package-lock.json"
        return check_web(json.loads(lockfile.read_text()))
    result = subprocess.run(
        [sys.executable, "-m", "piplicenses", "--format=json"],
        check=True,
        capture_output=True,
        text=True,
    )
    forbidden = [
        row["Name"] for row in json.loads(result.stdout) if forbidden_license(row["License"])
    ]
    if forbidden:
        print("AGPL dependencies are not permitted: " + ", ".join(sorted(forbidden)))
        return 1
    print("Python license gate passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
