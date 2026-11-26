from datetime import datetime
from enum import Enum
from sqlalchemy import Boolean, DateTime, Enum as SQLEnum, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class RoleEnum(str, Enum):
    MEMBRE = "MEMBRE"
    COACH = "COACH"
    GESTIONNAIRE = "GESTIONNAIRE"


class Personne(Base):
    __tablename__ = "personnes"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    nom: Mapped[str] = mapped_column(String(100))
    prenom: Mapped[str] = mapped_column(String(100))
    email: Mapped[str] = mapped_column(String(180), unique=True, index=True)
    mot_de_passe_hash: Mapped[str] = mapped_column(String(255))
    telephone: Mapped[str] = mapped_column(String(30), nullable=True)
    role: Mapped[RoleEnum] = mapped_column(SQLEnum(RoleEnum), nullable=False)
    specialite: Mapped[str] = mapped_column(String(100), nullable=True)
    date_inscription: Mapped[datetime] = mapped_column(DateTime, nullable=True)


class AbonnementStatus(str, Enum):
    ACTIF = "ACTIF"
    EXPIRE = "EXPIRÉ"
    SUSPENDU = "SUSPENDU"


class Abonnement(Base):
    __tablename__ = "abonnements"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    membre_id: Mapped[int] = mapped_column(ForeignKey("personnes.id"))
    type: Mapped[str] = mapped_column(String(20))
    date_debut: Mapped[datetime] = mapped_column(DateTime)
    date_fin: Mapped[datetime] = mapped_column(DateTime)
    statut: Mapped[AbonnementStatus] = mapped_column(SQLEnum(AbonnementStatus))
    prix: Mapped[float] = mapped_column(Float)
    membre = relationship("Personne", foreign_keys=[membre_id])


class BadgeStatus(str, Enum):
    ACTIF = "ACTIF"
    DESACTIVE = "DÉSACTIVÉ"


class Badge(Base):
    __tablename__ = "badges"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    membre_id: Mapped[int] = mapped_column(ForeignKey("personnes.id"), unique=True)
    numero_rfid: Mapped[str] = mapped_column(String(30), unique=True)
    statut: Mapped[BadgeStatus] = mapped_column(SQLEnum(BadgeStatus))
    date_emission: Mapped[datetime] = mapped_column(DateTime)
    membre = relationship("Personne", foreign_keys=[membre_id])


class CoursStatus(str, Enum):
    PLANIFIE = "PLANIFIÉ"
    ANNULE = "ANNULÉ"
    TERMINE = "TERMINÉ"


class Cours(Base):
    __tablename__ = "cours"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    titre: Mapped[str] = mapped_column(String(100))
    description: Mapped[str] = mapped_column(Text, nullable=True)
    coach_id: Mapped[int] = mapped_column(ForeignKey("personnes.id"))
    salle: Mapped[str] = mapped_column(String(50))
    date_heure_debut: Mapped[datetime] = mapped_column(DateTime)
    duree_minutes: Mapped[int] = mapped_column(Integer)
    capacite_max: Mapped[int] = mapped_column(Integer)
    statut: Mapped[CoursStatus] = mapped_column(SQLEnum(CoursStatus))
    coach = relationship("Personne", foreign_keys=[coach_id])


class ReservationStatus(str, Enum):
    EN_ATTENTE = "EN_ATTENTE"
    CONFIRMEE = "CONFIRMÉE"
    PRESENT = "PRÉSENT"
    ABSENT_NON_EXCUSE = "ABSENT_NON_EXCUSÉ"
    ANNULEE = "ANNULÉE"


class Reservation(Base):
    __tablename__ = "reservations"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    membre_id: Mapped[int] = mapped_column(ForeignKey("personnes.id"))
    cours_id: Mapped[int] = mapped_column(ForeignKey("cours.id"))
    date_reservation: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    date_annulation: Mapped[datetime] = mapped_column(DateTime, nullable=True)
    statut: Mapped[ReservationStatus] = mapped_column(SQLEnum(ReservationStatus))
    membre = relationship("Personne", foreign_keys=[membre_id])
    cours = relationship("Cours", foreign_keys=[cours_id])


class Notification(Base):
    __tablename__ = "notifications"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    destinataire_id: Mapped[int] = mapped_column(ForeignKey("personnes.id"))
    message: Mapped[str] = mapped_column(Text)
    type: Mapped[str] = mapped_column(String(50))
    date_envoi: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    lue: Mapped[bool] = mapped_column(Boolean, default=False)


class AccesLog(Base):
    __tablename__ = "acces_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    badge_id: Mapped[int] = mapped_column(ForeignKey("badges.id"), nullable=True)
    date_heure: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    resultat: Mapped[str] = mapped_column(String(20))
    motif: Mapped[str] = mapped_column(String(100))
