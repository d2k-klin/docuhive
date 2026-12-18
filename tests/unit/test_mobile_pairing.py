"""Verify the mobile profile exporter without reading any local certificates."""

import json
import ssl
import subprocess
import sys
from pathlib import Path

import pytest

EXPORTER = Path(__file__).resolve().parents[2] / "apps/mobile/pair.py"
ADDRESS = "192.168.1.20"


@pytest.mark.parametrize("port", [None, 443, 8443])
def test_pairing_profile(tmp_path: Path, port: int | None) -> None:
    certificate = tmp_path / "synthetic.pem"
    certificate.write_text(ssl.DER_cert_to_PEM_cert(b"test"))
    args = [sys.executable, str(EXPORTER), ADDRESS, str(certificate)]
    if port is not None:
        args.extend(["--port", str(port)])
    qr = tmp_path / "profile.png"
    output = subprocess.check_output([*args, "--qr", str(qr)])
    expected = {"address": ADDRESS, "root": "dGVzdA=="}
    if port == 8443:
        expected["port"] = port
    assert json.loads(output) == expected
    assert qr.read_bytes().startswith(b"\x89PNG\r\n\x1a\n")


def test_pairing_rejects_unexpected_port_before_export(tmp_path: Path) -> None:
    qr = tmp_path / "profile.png"
    result = subprocess.run(
        [sys.executable, str(EXPORTER), ADDRESS, "unused", "--port", "80", "--qr", str(qr)],
        capture_output=True,
    )
    assert result.returncode == 2 and b"--port" in result.stderr
    assert not result.stdout and not qr.exists()
