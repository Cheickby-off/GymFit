from fastapi import APIRouter, Depends, HTTPException
from datetime import datetime
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import Cours, Personne, Reservation, ReservationStatus, RoleEnum
from app.schemas import PresenceIn
from app.services import require_role

router = APIRouter(tags=["coach"])


@router.get("/coach/cours")
def coach_courses(user: Personne = Depends(require_role(RoleEnum.COACH)), db: Session = Depends(get_db)):
    rows = db.query(Cours).filter(Cours.coach_id == user.id).order_by(Cours.date_heure_debut).all()
    return [{"id": c.id, "titre": c.titre, "date_heure_debut": c.date_heure_debut.isoformat(),
             "salle": c.salle, "statut": c.statut.value} for c in rows]


@router.get("/cours/{cours_id}/participants")
def participants(cours_id: int, user: Personne = Depends(require_role(RoleEnum.COACH, RoleEnum.GESTIONNAIRE)),
                 db: Session = Depends(get_db)):
    cours = db.get(Cours, cours_id)
    if not cours:
        raise HTTPException(404, "Cours introuvable")
    if user.role == RoleEnum.COACH and cours.coach_id != user.id:
        raise HTTPException(403, "Ce cours n'est pas animé par vous")
    rows = db.query(Reservation).filter(Reservation.cours_id == cours_id).order_by(Reservation.date_reservation).all()
    return [{"id": r.id, "membre_id": r.membre_id,
             "nom": f"{r.membre.prenom} {r.membre.nom}", "statut": r.statut.value} for r in rows]


@router.post("/reservations/{reservation_id}/presence")
def presence(reservation_id: int, data: PresenceIn,
             user: Personne = Depends(require_role(RoleEnum.COACH)), db: Session = Depends(get_db)):
    reservation = db.get(Reservation, reservation_id)
    if not reservation:
        raise HTTPException(404, "Réservation introuvable")
    cours = reservation.cours
    if cours.coach_id != user.id:
        raise HTTPException(403, "Ce cours n'est pas animé par vous")
    end = cours.date_heure_debut
    if cours.date_heure_debut > datetime.utcnow():
        raise HTTPException(400, "Le cours n'a pas commencé")
    if data.statut not in ["PRÉSENT", "ABSENT_NON_EXCUSÉ"]:
        raise HTTPException(400, "Statut de présence invalide")
    if reservation.statut not in [ReservationStatus.CONFIRMEE, ReservationStatus.PRESENT, ReservationStatus.ABSENT_NON_EXCUSE]:
        raise HTTPException(400, "Seules les réservations confirmées peuvent être évaluées")
    reservation.statut = ReservationStatus.PRESENT if data.statut == "PRÉSENT" else ReservationStatus.ABSENT_NON_EXCUSE
    db.commit()
    return {"detail": "Présence enregistrée"}
