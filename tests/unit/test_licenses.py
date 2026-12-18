"""The CI gate catches SPDX identifiers and full-name AGPL variants."""

import importlib.util
from pathlib import Path


def license_gate():
    path = Path(__file__).resolve().parents[2] / "deploy/scripts/check_licenses.py"
    spec = importlib.util.spec_from_file_location("license_gate", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_agpl_rejection():
    module = license_gate()
    for license_name in ("AGPL-3.0", "AGPLv3", "GNU Affero General Public License v3"):
        assert module.forbidden_license(license_name)
    for license_name in ("Apache-2.0", "BSD-3-Clause", "MIT", "MPL-2.0", "LGPL-3.0"):
        assert not module.forbidden_license(license_name)


def test_web_licenses_check_nested_and_optional_production_packages():
    check = license_gate().check_web
    packages = {
        "": {},
        "apps/web": {},
        "node_modules/web": {"link": True},
        "node_modules/build-tool": {"dev": True},
    }
    lock = {"packages": packages}
    assert check(lock) == 1
    packages["node_modules/ui"] = {"license": "MIT"}
    assert check(lock) == 0
    nested = "apps/web/node_modules/ui/node_modules/native"
    packages[nested] = {"optional": True}
    assert check(lock) == 1
    for value in ("MIT OR AGPL-3.0-only", "GNU Affero GPL", "UNLICENSED", "SEE LICENSE IN file"):
        packages[nested]["license"] = value
        assert check(lock) == 1
    packages[nested]["license"] = "Apache-2.0 AND LGPL-3.0-or-later"
    assert check(lock) == 0
