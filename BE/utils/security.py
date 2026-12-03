from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.ext.asyncio import AsyncSession
import asyncio
from sqlalchemy.future import select

from config import settings
from db import get_async_db
from models import User

# This tells FastAPI to read tokens from the "/auth/login" endpoint form data
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="auth/login")

async def get_current_user(
    token: str = Depends(oauth2_scheme), 
    db: AsyncSession = Depends(get_async_db)
) -> User:
    """
    Dependency that protects routes. Validates the JWT and returns the PostgreSQL User object.
    """
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    
    try:
        # Decode the token
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
        raw_user_id = payload.get("sub")
        if raw_user_id is None:
            raise credentials_exception
        user_id = int(raw_user_id)
    except (jwt.PyJWTError, ValueError, TypeError):
        raise credentials_exception
        
    # Fetch user from PostgreSQL asynchronously using the 'sub' ID
    query = select(User).where(User.id == user_id)
    result = await db.execute(query)
    user = result.scalars().first()
    
    if user is None or not user.is_active:
        raise credentials_exception
        
    return user  # Inject this user into the protected endpoints


async def get_password_hash(password: str) -> str:
    """Hashes a plain text password to store securely in PostgreSQL."""
    password_bytes = password.encode('utf-8')
    
    # Generate salt and compute hash
    salt = bcrypt.gensalt()
    hashed_bytes = await asyncio.to_thread(bcrypt.hashpw, password_bytes, salt)
    
    # Convert back to clean string format for PostgreSQL persistence
    return hashed_bytes.decode('utf-8')

async def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verifies a plain text password against the stored database hash."""
    plain_bytes = plain_password.encode('utf-8')
    hashed_bytes = hashed_password.encode('utf-8')
    return await asyncio.to_thread(bcrypt.checkpw, plain_bytes, hashed_bytes)  # Run in a thread to avoid blocking

def create_access_token(data: dict, expires_delta: timedelta | None = None) -> str:
    """Generates a secure, signed JWT access token."""
    to_encode = data.copy()
    
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    
    # The 'exp' claim is parsed automatically by JWT clients to check validity
    to_encode.update({"exp": expire})
    
    encoded_jwt = jwt.encode(
        to_encode, 
        settings.JWT_SECRET_KEY, 
        algorithm=settings.JWT_ALGORITHM
    )
    return encoded_jwt
