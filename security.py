import bcrypt

# bcrypt only uses the first 72 bytes (UTF-8), not "72 characters"
MAX_BCRYPT_BYTES = 72


def _password_bytes(password: str) -> bytes:
    """Same bytes used for hashing and verification — never more than 72 bytes."""
    return password.encode("utf-8")[:MAX_BCRYPT_BYTES]


def hash_password(password: str) -> str:
    pw = _password_bytes(password)
    return bcrypt.hashpw(pw, bcrypt.gensalt()).decode("ascii")


def verify_password(plain_password: str, hashed_password: str | None) -> bool:
    if not hashed_password or not isinstance(hashed_password, str):
        return False
    try:
        return bcrypt.checkpw(
            _password_bytes(plain_password),
            hashed_password.encode("ascii"),
        )
    except Exception:
        return False
