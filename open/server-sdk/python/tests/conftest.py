import base64
import json
from pathlib import Path

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

FIXTURE_LISTS = Path(__file__).parent / "fixtures" / "lists"


def b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


class Key:
    def __init__(self) -> None:
        self.private = Ed25519PrivateKey.generate()
        raw = self.private.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        self.x = b64(raw)
        self.raw = raw

    def sign(self, payload: dict) -> str:
        """Sign the way the FormGuard API signs verdict tokens (spec §6)."""
        body = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode()
        return b64(body) + "." + b64(self.private.sign(body))


@pytest.fixture(scope="session")
def key() -> Key:
    return Key()


@pytest.fixture
def new_key():
    return Key
