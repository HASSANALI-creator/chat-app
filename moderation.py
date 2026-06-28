from __future__ import annotations

import re
from dataclasses import dataclass

# Keep this list simple and easy to edit for beginners.
BANNED_WORDS = {
    "abuse",
    "asshole",
    "bastard",
    "bitch",
    "fuck",
    "nude",
    "porn",
    "rape",
    "sex",
    "shit",
    "slut",
    "xxx",
}

# If too many words are flagged in one message, block the message entirely.
MAX_REPLACEMENTS_BEFORE_BLOCK = 4

_PATTERN = re.compile(
    r"\b(" + "|".join(sorted(re.escape(word) for word in BANNED_WORDS)) + r")\b",
    re.IGNORECASE,
)


@dataclass
class ModerationResult:
    clean_text: str
    flagged: bool
    blocked: bool
    replaced_count: int


def moderate_message(text: str) -> ModerationResult:
    source = text.strip()
    if not source:
        return ModerationResult(
            clean_text=source,
            flagged=False,
            blocked=False,
            replaced_count=0,
        )

    replaced_count = 0

    def _replace_match(match: re.Match[str]) -> str:
        nonlocal replaced_count
        replaced_count += 1
        return "***"

    sanitized = _PATTERN.sub(_replace_match, source)
    blocked = replaced_count >= MAX_REPLACEMENTS_BEFORE_BLOCK
    return ModerationResult(
        clean_text=sanitized if not blocked else "",
        flagged=replaced_count > 0,
        blocked=blocked,
        replaced_count=replaced_count,
    )
