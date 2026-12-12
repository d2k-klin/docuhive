"""Optional authenticator enrollment. Callers hold the user row lock through commit."""

import base64
import hashlib
import hmac
import secrets
import time
from urllib.parse import quote

import segno
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives.hashes import SHA1
from cryptography.hazmat.primitives.twofactor.hotp import HOTP
from fastapi import HTTPException
from pydantic import BaseModel

from docuhive.auth import token_hash
from docuhive.config.settings import get_settings
from docuhive.db.models import User


class Setup(BaseModel):
    secret: str
    qr: str
    recovery_codes: list[str]


class Factor(BaseModel):
    secret: str
    used_step: int = -1
    recovery: list[str]


def available() -> bool:
    key = get_settings().secret_key
    return bool(key and len(key.get_secret_value().encode()) >= 32)


def cipher(user: User, purpose: str) -> Fernet:
    key = get_settings().secret_key
    if not key or not available():
        raise HTTPException(503, "Ask your administrator to configure the server secret key.")
    context = f"docuhive:totp:v1:{user.id}:{purpose}".encode()
    derived = hmac.digest(key.get_secret_value().encode(), context, hashlib.sha256)
    return Fernet(base64.urlsafe_b64encode(derived))


def begin(user: User, session_id: str) -> Setup:
    secret = base64.b32encode(secrets.token_bytes(20)).decode()
    codes = [secrets.token_hex(10) for _ in range(8)]
    state = Factor(secret=secret, recovery=[token_hash(c) for c in codes])
    user.totp_setup = cipher(user, session_id).encrypt(state.model_dump_json().encode()).decode()
    label = quote(user.username, safe="")
    uri = f"otpauth://totp/DocuHive:{label}?secret={secret}&issuer=DocuHive"
    qr = segno.make_qr(uri).png_data_uri(scale=5)
    return Setup(secret=secret, qr=qr, recovery_codes=codes)


def load(user: User) -> Factor:
    try:
        raw = cipher(user, "active").decrypt(user.totp or "")
    except InvalidToken as exc:
        raise HTTPException(
            503, "Ask your administrator to restore the server secret key."
        ) from exc
    return Factor.model_validate_json(raw)


def verify(user: User, code: str, *, enrolling: str | None = None) -> bool:
    if enrolling is not None:
        try:
            raw = cipher(user, enrolling).decrypt(user.totp_setup or "", ttl=600)
        except InvalidToken as exc:
            raise HTTPException(409, "Start setup again in this browser.") from exc
        state = Factor.model_validate_json(raw)
    else:
        state = load(user)
    code = code.strip()
    if len(code) == 6 and code.isascii() and code.isdigit():
        hotp = HOTP(base64.b32decode(state.secret), 6, SHA1())
        current = int(time.time()) // 30
        for step in (current, current - 1, current + 1):
            if step > state.used_step and hmac.compare_digest(hotp.generate(step), code.encode()):
                state.used_step = step
                break
        else:
            return False
    elif enrolling is None and token_hash(code.lower()) in state.recovery:
        state.recovery.remove(token_hash(code.lower()))
    else:
        return False
    user.totp = cipher(user, "active").encrypt(state.model_dump_json().encode()).decode()
    user.totp_setup = None
    return True
