from fastapi import APIRouter, HTTPException, status
from app.auth_schemas import AuthResponse, LoginRequest, SignupRequest
from app.auth_service import create_user, login_user

router = APIRouter(prefix="/auth", tags=["authentication"])


@router.post("/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
async def signup(payload: SignupRequest) -> AuthResponse:
    try:
        username = payload.username.strip()
        password = payload.password

        created, message = create_user(username, password)
        if not created:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=message)

        return AuthResponse(success=True, message=message)
    except HTTPException:
        raise

    except Exception:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Signup failed due to server error.",
        )


@router.post("/login", response_model=AuthResponse)
async def login(payload: LoginRequest) -> AuthResponse:
    try:
        username = payload.username.strip()
        password = payload.password

        result = login_user(username, password)

        return AuthResponse(
            success=result.success,
            message=result.message,
            token=result.token,
            suspicious_activity=result.suspicious_activity,
            failed_login_attempts=result.failed_login_attempts,
        )
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Login failed due to server error.",
        )