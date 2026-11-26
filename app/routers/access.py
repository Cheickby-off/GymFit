from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import AccesLog
from app.services import validate_access


class BadgeInput(BaseModel):
    numero_rfid: str


router = APIRouter(tags=["tourniquet"])


@router.post("/acces/valider")
def validate(data: BadgeInput, db: Session = Depends(get_db)):
    return validate_access(db, data.numero_rfid.strip())


@router.get("/acces")
def access_journal(db: Session = Depends(get_db)):
    rows = db.query(AccesLog).order_by(AccesLog.date_heure.desc()).limit(100).all()
    result = []
    for r in rows:
        badge = r.badge_id
        numero = db.query(__import__("app.models", fromlist=["Badge"]).Badge).filter(
            __import__("app.models", fromlist=["Badge"]).Badge.id == r.badge_id
        ).first() if r.badge_id else None
        result.append({"id": r.id, "numero_rfid": numero.numero_rfid if numero else "Inconnu",
                       "date_heure": r.date_heure.isoformat(), "resultat": r.resultat, "motif": r.motif})
    return result
