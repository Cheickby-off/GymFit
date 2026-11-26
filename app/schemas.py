from datetime import datetime
from pydantic import BaseModel, EmailStr, Field


class RegisterIn(BaseModel):
    nom: str
    prenom: str
    email: EmailStr
    mot_de_passe: str = Field(min_length=6)
    telephone: str | None = None


class LoginIn(BaseModel):
    email: EmailStr
    mot_de_passe: str


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str
    prenom: str


class SubscriptionIn(BaseModel):
    type: str


class CoursIn(BaseModel):
    titre: str
    description: str | None = None
    coach_id: int
    salle: str
    date_heure_debut: datetime
    duree_minutes: int = Field(gt=0)
    capacite_max: int = Field(gt=0)


class ReservationIn(BaseModel):
    cours_id: int


class PresenceIn(BaseModel):
    statut: str
