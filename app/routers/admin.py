from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import (
    AccesLog, Abonnement, AbonnementStatus, Badge, BadgeStatus, Cours,
    Personne, Reservation, ReservationStatus, RoleEnum,
)
from app.services import require_role, update_expirations

router = APIRouter(prefix="/admin", tags=["gestionnaire"])

guard = require_role(RoleEnum.GESTIONNAIRE)


@router.get("/stats")
def stats(user: Personne = Depends(guard), db: Session = Depends(get_db)):
    members = db.query(Personne).filter(Personne.role == RoleEnum.MEMBRE).all()
    active = sum(1 for m in members if db.query(Abonnement).filter(
        Abonnement.membre_id == m.id, Abonnement.statut == AbonnementStatus.ACTIF,
        Abonnement.date_fin >= datetime.utcnow()).first())
    types = {t: db.query(Abonnement).filter(Abonnement.type == t,
            Abonnement.statut == AbonnementStatus.ACTIF).count()
             for t in ["MENSUEL", "ANNUEL", "PREMIUM"]}
    total_capacity = db.query(func.sum(Cours.capacite_max)).scalar() or 0
    total_confirmed = db.query(Reservation).filter(
        Reservation.statut == ReservationStatus.CONFIRMEE).count()
    revenues = db.query(func.sum(Abonnement.prix)).filter(
        Abonnement.date_debut >= datetime.utcnow().replace(day=1)).scalar() or 0
    accesses = db.query(AccesLog).order_by(AccesLog.date_heure.desc()).limit(10).all()
    month_start = datetime.utcnow().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    alerts = []
    for member in members:
        absent = db.query(Reservation).join(Cours).filter(
            Reservation.membre_id == member.id,
            Reservation.statut == ReservationStatus.ABSENT_NON_EXCUSE,
            Cours.date_heure_debut >= month_start,
        ).count()
        if absent >= 3:
            alerts.append({"membre_id": member.id, "nom": f"{member.prenom} {member.nom}", "absences": absent})
    return {"membres_actifs": active, "abonnements_par_type": types,
            "taux_remplissage": round(total_confirmed / total_capacity * 100, 1) if total_capacity else 0,
            "revenus": revenues, "derniers_acces": [
                {"id": a.id, "resultat": a.resultat, "motif": a.motif,
                 "date_heure": a.date_heure.isoformat()} for a in accesses],
            "alertes_absences": alerts}


@router.get("/membres")
def members(search: str | None = None, user: Personne = Depends(guard), db: Session = Depends(get_db)):
    query = db.query(Personne).filter(Personne.role == RoleEnum.MEMBRE)
    if search:
        query = query.filter(func.lower(Personne.nom).contains(search.lower()) |
                             func.lower(Personne.prenom).contains(search.lower()) |
                             func.lower(Personne.email).contains(search.lower()))
    rows = query.all()
    result = []
    for member in rows:
        abonnement = db.query(Abonnement).filter(Abonnement.membre_id == member.id).order_by(Abonnement.id.desc()).first()
        badge = db.query(Badge).filter(Badge.membre_id == member.id).first()
        result.append({"id": member.id, "nom": member.nom, "prenom": member.prenom, "email": member.email,
                       "abonnement": {"statut": abonnement.statut.value, "type": abonnement.type,
                                      "date_fin": abonnement.date_fin.isoformat()} if abonnement else None,
                       "badge": {"numero_rfid": badge.numero_rfid, "statut": badge.statut.value} if badge else None})
    return result


@router.put("/membres/{membre_id}/abonnement")
def subscription_status(membre_id: int, statut: str, user: Personne = Depends(guard), db: Session = Depends(get_db)):
    abonnement = db.query(Abonnement).filter(Abonnement.membre_id == membre_id).order_by(Abonnement.id.desc()).first()
    if not abonnement:
        raise HTTPException(404, "Abonnement introuvable")
    if statut not in ["ACTIF", "SUSPENDU", "EXPIRÉ"]:
        raise HTTPException(400, "Statut invalide")
    abonnement.statut = AbonnementStatus(statut)
    db.commit()
    return {"detail": "Abonnement mis à jour"}


@router.put("/membres/{membre_id}/badge")
def badge_status(membre_id: int, statut: str, user: Personne = Depends(guard), db: Session = Depends(get_db)):
    badge = db.query(Badge).filter(Badge.membre_id == membre_id).first()
    if not badge:
        raise HTTPException(404, "Badge introuvable")
    if statut not in ["ACTIF", "DÉSACTIVÉ"]:
        raise HTTPException(400, "Statut invalide")
    badge.statut = BadgeStatus(statut)
    db.commit()
    return {"detail": "Badge mis à jour"}


@router.get("/coachs")
def coaches(user: Personne = Depends(guard), db: Session = Depends(get_db)):
    return [{"id": c.id, "nom": c.nom, "prenom": c.prenom, "email": c.email,
             "specialite": c.specialite} for c in db.query(Personne).filter(Personne.role == RoleEnum.COACH).all()]


@router.post("/expirations")
def expirations(user: Personne = Depends(guard), db: Session = Depends(get_db)):
    count = update_expirations(db)
    return {"expire": count}
