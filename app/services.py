from datetime import datetime, timedelta, timezone
import jwt
import secrets
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from passlib.context import CryptContext
from sqlalchemy import func, or_
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import (
    Abonnement, AbonnementStatus, AccesLog, Badge, BadgeStatus, Cours,
    CoursStatus, Notification, Personne, Reservation, ReservationStatus, RoleEnum,
)

SECRET = "gym-demo-secret-a-changer"
ALGORITHM = "HS256"
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
security = HTTPBearer()
PLANS = {
    "MENSUEL": (30, 15000),
    "ANNUEL": (365, 150000),
    "PREMIUM": (30, 25000),
}


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(password: str, hashed: str) -> bool:
    return pwd_context.verify(password, hashed)


def create_token(personne: Personne) -> str:
    payload = {"sub": str(personne.id), "role": personne.role.value, "exp": datetime.now(timezone.utc) + timedelta(hours=12)}
    return jwt.encode(payload, SECRET, algorithm=ALGORITHM)


def current_user(credentials: HTTPAuthorizationCredentials = Depends(security), db: Session = Depends(get_db)) -> Personne:
    try:
        payload = jwt.decode(credentials.credentials, SECRET, algorithms=[ALGORITHM])
        user = db.get(Personne, int(payload["sub"]))
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Jeton invalide ou expiré")
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Utilisateur introuvable")
    return user


def require_role(*roles: RoleEnum):
    def guard(user: Personne = Depends(current_user)):
        if user.role not in roles:
            raise HTTPException(status_code=403, detail="Accès réservé à ce rôle")
        return user
    return guard


def notify(db: Session, membre_id: int, message: str, type_: str):
    db.add(Notification(destinataire_id=membre_id, message=message, type=type_, date_envoi=datetime.utcnow()))


def active_subscription(db: Session, membre_id: int) -> Abonnement | None:
    now = datetime.utcnow()
    return db.query(Abonnement).filter(
        Abonnement.membre_id == membre_id,
        Abonnement.statut == AbonnementStatus.ACTIF,
        Abonnement.date_fin >= now,
    ).order_by(Abonnement.date_fin.desc()).first()


def next_badge_number(db: Session) -> str:
    while True:
        number = f"RF-{secrets.randbelow(900000) + 100000}"
        if not db.query(Badge).filter(Badge.numero_rfid == number).first():
            return number


def subscribe(db: Session, membre: Personne, plan_type: str) -> Abonnement:
    plan_type = plan_type.upper()
    if plan_type not in PLANS:
        raise HTTPException(400, "Formule inconnue")
    if active_subscription(db, membre.id):
        raise HTTPException(409, "Vous avez déjà un abonnement actif")
    update_expirations(db)
    days, price = PLANS[plan_type]
    now = datetime.utcnow()
    abonnement = Abonnement(membre_id=membre.id, type=plan_type, date_debut=now,
                            date_fin=now + timedelta(days=days), statut=AbonnementStatus.ACTIF, prix=price)
    db.add(abonnement)
    badge = db.query(Badge).filter(Badge.membre_id == membre.id).first()
    if badge:
        badge.statut = BadgeStatus.ACTIF
    else:
        db.add(Badge(membre_id=membre.id, numero_rfid=next_badge_number(db),
                     statut=BadgeStatus.ACTIF, date_emission=now))
    notify(db, membre.id, f"Votre abonnement {plan_type} a été créé et payé avec succès.", "ABONNEMENT")
    db.commit()
    db.refresh(abonnement)
    return abonnement


def reserve(db: Session, membre: Personne, cours_id: int) -> Reservation:
    abonnement = active_subscription(db, membre.id)
    if not abonnement:
        raise HTTPException(403, "Abonnement actif requis pour réserver un cours")
    cours = db.get(Cours, cours_id)
    if not cours:
        raise HTTPException(404, "Cours introuvable")
    if cours.statut != CoursStatus.PLANIFIE:
        raise HTTPException(400, "Ce cours n'est pas réservable")
    now = datetime.utcnow()
    if cours.date_heure_debut <= now:
        raise HTTPException(400, "Le cours a déjà commencé")
    window = 14 if abonnement.type == "PREMIUM" else 7
    if cours.date_heure_debut > now + timedelta(days=window):
        raise HTTPException(400, f"Ce cours dépasse la fenêtre de réservation de {window} jours")
    existing = db.query(Reservation).filter(
        Reservation.membre_id == membre.id, Reservation.cours_id == cours_id,
        Reservation.statut.in_([ReservationStatus.CONFIRMEE, ReservationStatus.EN_ATTENTE, ReservationStatus.PRESENT])
    ).first()
    if existing:
        raise HTTPException(409, "Vous êtes déjà inscrit ou en liste d'attente pour ce cours")
    course_end = cours.date_heure_debut + timedelta(minutes=cours.duree_minutes)
    overlap = db.query(Reservation).join(Cours).filter(
        Reservation.membre_id == membre.id,
        Reservation.statut.in_([ReservationStatus.CONFIRMEE, ReservationStatus.EN_ATTENTE]),
        Cours.statut == CoursStatus.PLANIFIE,
        Cours.date_heure_debut < course_end,
    ).all()
    for res in overlap:
        other_end = res.cours.date_heure_debut + timedelta(minutes=res.cours.duree_minutes)
        if other_end > cours.date_heure_debut:
            raise HTTPException(409, "Ce cours chevauche une autre réservation")
    confirmed_count = db.query(Reservation).filter(
        Reservation.cours_id == cours_id,
        Reservation.statut == ReservationStatus.CONFIRMEE,
    ).count()
    if confirmed_count < cours.capacite_max:
        reservation = Reservation(membre_id=membre.id, cours_id=cours_id, statut=ReservationStatus.CONFIRMEE)
        notify(db, membre.id, f"Réservation confirmée pour « {cours.titre} ».", "RÉSERVATION")
    else:
        waiting = db.query(Reservation).filter(
            Reservation.cours_id == cours_id, Reservation.statut == ReservationStatus.EN_ATTENTE
        ).order_by(Reservation.date_reservation).count()
        reservation = Reservation(membre_id=membre.id, cours_id=cours_id, statut=ReservationStatus.EN_ATTENTE)
        notify(db, membre.id, f"Vous êtes en liste d'attente (position {waiting + 1}) pour « {cours.titre} ».", "LISTE_ATTENTE")
    db.add(reservation)
    db.commit()
    db.refresh(reservation)
    return reservation


def cancel_reservation(db: Session, reservation_id: int, actor: Personne) -> dict:
    reservation = db.get(Reservation, reservation_id)
    if not reservation:
        raise HTTPException(404, "Réservation introuvable")
    if actor.role == RoleEnum.MEMBRE and reservation.membre_id != actor.id:
        raise HTTPException(403, "Vous ne pouvez annuler que votre propre réservation")
    if reservation.statut in [ReservationStatus.ANNULEE, ReservationStatus.PRESENT, ReservationStatus.ABSENT_NON_EXCUSE]:
        raise HTTPException(400, "Cette réservation ne peut plus être annulée")
    cours = reservation.cours
    now = datetime.utcnow()
    if cours.date_heure_debut <= now:
        raise HTTPException(400, "Impossible d'annuler après le début du cours")
    promoted = None
    if reservation.statut == ReservationStatus.CONFIRMEE:
        reservation.statut = ReservationStatus.ANNULEE
        reservation.date_annulation = now
        if cours.date_heure_debut - now >= timedelta(hours=2):
            notify(db, reservation.membre_id, f"Votre réservation pour « {cours.titre} » a été annulée.", "ANNULATION")
            waiting = db.query(Reservation).filter(
                Reservation.cours_id == cours.id,
                Reservation.statut == ReservationStatus.EN_ATTENTE,
            ).order_by(Reservation.date_reservation).first()
            if waiting:
                waiting.statut = ReservationStatus.CONFIRMEE
                promoted = waiting
                notify(db, waiting.membre_id, f"Bonne nouvelle : vous avez été promu(e) en confirmé(e) pour « {cours.titre} ». ", "PROMOTION")
        else:
            notify(db, reservation.membre_id, f"Annulation effectuée moins de 2 heures avant « {cours.titre} » : la place reste perdue.", "ANNULATION")
    else:
        reservation.statut = ReservationStatus.ANNULEE
        reservation.date_annulation = now
        notify(db, reservation.membre_id, f"Votre place en liste d'attente pour « {cours.titre} » a été annulée.", "ANNULATION")
    db.commit()
    return {"detail": "Réservation annulée", "promu": promoted.membre_id if promoted else None}


def validate_access(db: Session, numero_rfid: str) -> dict:
    badge = db.query(Badge).filter(Badge.numero_rfid == numero_rfid).first()
    if not badge:
        db.add(AccesLog(badge_id=None, resultat="REFUSÉ", motif="Badge inconnu"))
        db.commit()
        return {"autorise": False, "motif": "Badge inconnu"}
    if badge.statut != BadgeStatus.ACTIF:
        db.add(AccesLog(badge_id=badge.id, resultat="REFUSÉ", motif="Badge désactivé"))
        db.commit()
        return {"autorise": False, "motif": "Badge désactivé"}
    abonnement = active_subscription(db, badge.membre_id)
    if not abonnement:
        suspended = db.query(Abonnement).filter(Abonnement.membre_id == badge.membre_id).order_by(Abonnement.id.desc()).first()
        motif = "Abonnement suspendu" if suspended and suspended.statut == AbonnementStatus.SUSPENDU else "Abonnement expiré"
        db.add(AccesLog(badge_id=badge.id, resultat="REFUSÉ", motif=motif))
        notify(db, badge.membre_id, f"Accès refusé : {motif.lower()}.", "ACCÈS")
        db.commit()
        return {"autorise": False, "motif": motif}
    db.add(AccesLog(badge_id=badge.id, resultat="AUTORISÉ", motif="Accès autorisé"))
    db.commit()
    return {"autorise": True, "motif": "Accès autorisé"}


def update_expirations(db: Session) -> int:
    now = datetime.utcnow()
    soon = now + timedelta(days=3)
    count = 0
    for abonnement in db.query(Abonnement).filter(Abonnement.statut == AbonnementStatus.ACTIF).all():
        if abonnement.date_fin <= now:
            abonnement.statut = AbonnementStatus.EXPIRE
            notify(db, abonnement.membre_id, "Votre abonnement a expiré. Vous pouvez souscrire à une nouvelle formule.", "EXPIRATION")
            count += 1
        elif abonnement.date_fin <= soon:
            existing = db.query(Notification).filter(
                Notification.destinataire_id == abonnement.membre_id,
                Notification.type == "EXPIRATION_PROCHE",
                Notification.date_envoi >= now - timedelta(days=1),
            ).first()
            if not existing:
                notify(db, abonnement.membre_id, f"Votre abonnement expire le {abonnement.date_fin.strftime('%d/%m/%Y')}.", "EXPIRATION_PROCHE")
    db.commit()
    return count
