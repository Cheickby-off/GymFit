from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import Personne, Abonnement, Badge, Reservation, Notification, RoleEnum
from app.schemas import SubscriptionIn, ReservationIn
from app.services import current_user, subscribe, reserve, cancel_reservation, active_subscription

router = APIRouter(tags=["membre"])


@router.get("/me")
def me(user: Personne = Depends(current_user), db: Session = Depends(get_db)):
    abonnement = active_subscription(db, user.id)
    badge = db.query(Badge).filter(Badge.membre_id == user.id).first()
    return {
        "id": user.id, "nom": user.nom, "prenom": user.prenom, "email": user.email,
        "role": user.role.value, "telephone": user.telephone,
        "abonnement": {
            "type": abonnement.type, "date_fin": abonnement.date_fin.isoformat(),
            "statut": abonnement.statut.value
        } if abonnement else None,
        "badge": {"numero_rfid": badge.numero_rfid, "statut": badge.statut.value} if badge else None,
    }


@router.get("/plans")
def plans():
    return [
        {"type": "MENSUEL", "prix": 15000, "duree": 30, "avantage": "Accès standard"},
        {"type": "ANNUEL", "prix": 150000, "duree": 365, "avantage": "Meilleur rapport annuel"},
        {"type": "PREMIUM", "prix": 25000, "duree": 30, "avantage": "Réservation jusqu'à 14 jours"},
    ]


@router.post("/abonnements")
def create_subscription(data: SubscriptionIn, user: Personne = Depends(current_user), db: Session = Depends(get_db)):
    if user.role != RoleEnum.MEMBRE:
        from fastapi import HTTPException
        raise HTTPException(403, "Réservé aux membres")
    abonnement = subscribe(db, user, data.type)
    return {"id": abonnement.id, "type": abonnement.type, "statut": abonnement.statut.value,
            "date_fin": abonnement.date_fin.isoformat(), "prix": abonnement.prix}


@router.post("/reservations")
def create_reservation(data: ReservationIn, user: Personne = Depends(current_user), db: Session = Depends(get_db)):
    return {"id": reserve(db, user, data.cours_id).id}


@router.delete("/reservations/{reservation_id}")
def delete_reservation(reservation_id: int, user: Personne = Depends(current_user), db: Session = Depends(get_db)):
    return cancel_reservation(db, reservation_id, user)


@router.get("/reservations/me")
def my_reservations(user: Personne = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.query(Reservation).filter(Reservation.membre_id == user.id).order_by(Reservation.date_reservation.desc()).all()
    return [{"id": r.id, "cours_id": r.cours_id, "titre": r.cours.titre,
             "date_heure": r.cours.date_heure_debut.isoformat(), "statut": r.statut.value,
             "date_annulation": r.date_annulation.isoformat() if r.date_annulation else None} for r in rows]


@router.get("/notifications")
def notifications(user: Personne = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.query(Notification).filter(Notification.destinataire_id == user.id).order_by(Notification.date_envoi.desc()).all()
    return [{"id": n.id, "message": n.message, "type": n.type,
             "date_envoi": n.date_envoi.isoformat(), "lue": n.lue} for n in rows]


@router.post("/notifications/{notification_id}/lue")
def mark_notification(notification_id: int, user: Personne = Depends(current_user), db: Session = Depends(get_db)):
    notification = db.get(Notification, notification_id)
    if not notification or notification.destinataire_id != user.id:
        from fastapi import HTTPException
        raise HTTPException(404, "Notification introuvable")
    notification.lue = True
    db.commit()
    return {"detail": "Notification lue"}
