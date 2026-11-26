from datetime import datetime, timedelta
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool
from sqlalchemy.orm import sessionmaker

from app.models import (
    Base, Personne, RoleEnum, Abonnement, AbonnementStatus, Badge, BadgeStatus,
    Cours, CoursStatus, Notification, Reservation, ReservationStatus,
)
from app.services import subscribe, reserve, cancel_reservation, validate_access, hash_password
from app.database import engine as app_engine


@pytest.fixture
def db():
    test_engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(test_engine)
    Session = sessionmaker(bind=test_engine)
    session = Session()
    yield session
    session.close()


def member(db, name="Test"):
    user = Personne(nom=name, prenom="Membre", email=f"{name}@test.ml",
                    mot_de_passe_hash=hash_password("Membre123!"), role=RoleEnum.MEMBRE)
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def coach(db):
    user = Personne(nom="Coach", prenom="Test", email="coach@test.ml",
                    mot_de_passe_hash="x", role=RoleEnum.COACH)
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def course(db, hours=24, capacity=10):
    c = Cours(titre="Yoga", description="Test", coach_id=coach(db).id, salle="A",
              date_heure_debut=datetime.utcnow()+timedelta(hours=hours),
              duree_minutes=60, capacite_max=capacity, statut=CoursStatus.PLANIFIE)
    db.add(c)
    db.commit()
    db.refresh(c)
    return c


def test_reservation_with_place(db):
    u, c = member(db), course(db)
    subscribe(db, u, "MENSUEL")
    r = reserve(db, u, c.id)
    assert r.statut == ReservationStatus.CONFIRMEE


def test_waiting_list(db):
    u1, u2, u3 = member(db, "A"), member(db, "B"), member(db, "C")
    for u in (u1, u2, u3):
        subscribe(db, u, "MENSUEL")
    c = course(db, capacity=1)
    assert reserve(db, u1, c.id).statut == ReservationStatus.CONFIRMEE
    assert reserve(db, u2, c.id).statut == ReservationStatus.EN_ATTENTE
    assert reserve(db, u3, c.id).statut == ReservationStatus.EN_ATTENTE


def test_cancel_5h_promotes_waiting(db):
    u1, u2 = member(db, "D"), member(db, "E")
    subscribe(db, u1, "MENSUEL")
    subscribe(db, u2, "MENSUEL")
    c = course(db, hours=5, capacity=1)
    r1 = reserve(db, u1, c.id)
    r2 = reserve(db, u2, c.id)
    assert r2.statut == ReservationStatus.EN_ATTENTE
    result = cancel_reservation(db, r1.id, u1)
    db.refresh(r2)
    assert result["promu"] == u2.id
    assert r2.statut == ReservationStatus.CONFIRMEE
    assert db.query(Notification).filter(
        Notification.destinataire_id == u1.id, Notification.type == "ANNULATION"
    ).count() == 1
    assert db.query(Notification).filter(
        Notification.destinataire_id == u2.id, Notification.type == "PROMOTION"
    ).count() == 1


def test_cancel_90m_without_promotion(db):
    u1, u2 = member(db, "F"), member(db, "G")
    subscribe(db, u1, "MENSUEL")
    subscribe(db, u2, "MENSUEL")
    c = course(db, hours=1.5, capacity=1)
    r1 = reserve(db, u1, c.id)
    r2 = reserve(db, u2, c.id)
    cancel_reservation(db, r1.id, u1)
    db.refresh(r2)
    assert r2.statut == ReservationStatus.EN_ATTENTE
    assert db.query(Notification).filter(
        Notification.destinataire_id == u2.id, Notification.type == "PROMOTION"
    ).count() == 0


def test_access_authorized_disabled_expired(db):
    u = member(db, "H")
    subscribe(db, u, "MENSUEL")
    badge = db.query(Badge).filter(Badge.membre_id == u.id).first()
    assert validate_access(db, badge.numero_rfid)["autorise"] is True
    badge.statut = BadgeStatus.DESACTIVE
    db.commit()
    assert validate_access(db, badge.numero_rfid)["motif"] == "Badge désactivé"
    badge.statut = BadgeStatus.ACTIF
    abonnement = db.query(Abonnement).filter(Abonnement.membre_id == u.id).first()
    abonnement.date_fin = datetime.utcnow()-timedelta(days=1)
    db.commit()
    assert validate_access(db, badge.numero_rfid)["motif"] == "Abonnement expiré"
    assert validate_access(db, "RF-INCONNU")["motif"] == "Badge inconnu"


def test_one_active_subscription(db):
    u = member(db, "I")
    subscribe(db, u, "MENSUEL")
    with pytest.raises(Exception):
        subscribe(db, u, "PREMIUM")
