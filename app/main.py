from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from app.database import engine, SessionLocal
from app.models import Base
from app.seed import seed
from app.services import update_expirations
from app.routers.auth import router as auth_router
from app.routers.member import router as member_router
from app.routers.courses import router as courses_router
from app.routers.coach import router as coach_router
from app.routers.access import router as access_router
from app.routers.admin import router as admin_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(engine)
    db = SessionLocal()
    seed(db)
    update_expirations(db)
    db.close()
    yield


app = FastAPI(title="Gym Fit - Gestion de salle de sport", lifespan=lifespan)
app.include_router(auth_router)
app.include_router(member_router)
app.include_router(courses_router)
app.include_router(coach_router)
app.include_router(access_router)
app.include_router(admin_router)
app.mount("/", StaticFiles(directory="static", html=True), name="static")
