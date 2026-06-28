from typing import Optional

from pydantic import BaseModel, Field


class SignupRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=50)
    password: str = Field(..., min_length=1, max_length=72)  # ✅ 72 max for bcrypt


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=50)
    password: str = Field(..., min_length=1, max_length=72)  # ✅ 72 max


class AuthResponse(BaseModel):
    success: bool
    message: str
    token: Optional[str] = None
    suspicious_activity: bool = False
    failed_login_attempts: int = 0
