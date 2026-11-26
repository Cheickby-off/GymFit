from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import Cours, CoursStatus, Personne, Reservation, ReservationStatus, RoleEnum
from app.schemas import CoursIn, PresenceIn
from app.services import current_user, require_role, notify

router = APIRouter(tags=["cours"])


@router.get("/cours")
def list_courses(db: Session = Depends(get_db), jour: str | None = None,
                 titre: str | None = None, coach_id: int | None = None,
                 type: str | None = None):
    query = db.query(Cours)
    if jour:
        day = datetime.fromisoformat(jour)
        query = query.filter(Cours.date_heure_debut >= day,
                             Cours.date_heure_debut < day.replace(hour=0, minute=0, second=0) + timedelta(days=1))
    if type:
        query = query.filter(Cours.titre.ilike(f"%{type}%"))
    if titre:
        query = query.filter(Cours.titre.ilike(f"%{titre}%"))
    if coach_id:
        query = query.filter(Cours.coach_id == coach_id)
    rows = query.order_by(Cours.date_heure_debut).all()
    now = datetime.utcnow()
    return [{"id": c.id, "titre": c.titre, "description": c.description,
             "coach": f"{c.coach.prenom} {c.coach.nom}", "coach_id": c.coach_id,
             "salle": c.salle, "date_heure_debut": c.date_heure_debut.isoformat(),
             "duree_minutes": c.duree_minutes, "capacite_max": c.capacite_max,
             "places": db.query(Reservation).filter(Reservation.cours_id == c.id,
                    Reservation.statut == ReservationStatus.CONFIRMEE).count(),
             "en_attente": db.query(Reservation).filter(Reservation.cours_id == c.id,
                    Reservation.statut == ReservationStatus.EN_ATTENTE).count(),
             "statut": c.statut.value, "passe": c.date_heure_debut < now} for c in rows]


@router.post("/cours")
def create_course(data: CoursIn, user: Personne = Depends(require_role(RoleEnum.GESTIONNAIRE)), db: Session = Depends(get_db)):
    coach = db.get(Personne, data.coach_id)
    if not coach or coach.role != RoleEnum.COACH:
        raise HTTPException(400, "Coach invalide")
    cours = Cours(titre=data.titre, description=data.description, coach_id=data.coach_id,
                  salle=data.salle, date_heure_debut=data.date_heure_debut,
                  duree_minutes=data.duree_minutes, capacite_max=data.capacite_max,
                  statut=CoursStatus.PLANIFIE)
    db.add(cours)
    db.commit()
    db.refresh(cours)
    return {"id": cours.id}


@router.put("/cours/{cours_id}")
def update_course(cours_id: int, data: CoursIn, user: Personne = Depends(require_role(RoleEnum.GESTIONNAIRE)), db: Session = Depends(get_db)):
    cours = db.get(Cours, cours_id)
    if not cours:
        raise HTTPException(404, "Cours introuvable")
    for field in ("titre", "description", "coach_id", "salle", "date_heure_debut", "duree_minutes", "capacite_max"):
        setattr(cours, field, getattr(data, field))
    db.commit()
    return {"detail": "Cours modifié"}


@router.post("/cours/{cours_id}/annuler")
def cancel_course(cours_id: int, user: Personne = Depends(require_role(RoleEnum.GESTIONNAIRE)), db: Session = Depends(get_db)):
    cours = db.get(Cours, cours_id)
    if not cours:
        raise HTTPException(404, "Cours introuvable")
    cours.statut = CoursStatus.ANNULE
    reservations = db.query(Reservation).filter(
        Reservation.cours_id == cours_id,
        Reservation.statut.in_([ReservationStatus.CONFIRMEE, ReservationStatus.EN_ATTENTE])
    ).all()
    for reservation in reservations:
        reservation.statut = ReservationStatus.ANNULEE
        reservation.date_annulation = datetime.utcnow()
        notify(db, reservation.membre_id, f"Le cours « {cours.titre} » a été annulé.", "COURS_ANNULÉ")
    db.commit()
    return {"detail": "Cours annulé", "reservations_annulees": len(reservations)}
