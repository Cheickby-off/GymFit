from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import Personne, RoleEnum
from app.schemas import LoginIn, RegisterIn, TokenOut
from app.services import create_token, hash_password, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register")
def register(data: RegisterIn, db: Session = Depends(get_db)):
    if db.query(Personne).filter(Personne.email == str(data.email).lower()).first():
        raise HTTPException(409, "Cet e-mail est déjà utilisé")
    user = Personne(nom=data.nom.strip(), prenom=data.prenom.strip(), email=str(data.email).lower(),
                    mot_de_passe_hash=hash_password(data.mot_de_passe), telephone=data.telephone,
                    role=RoleEnum.MEMBRE)
    db.add(user)
    db.commit()
    db.refresh(user)
    return {"id": user.id, "detail": "Compte membre créé"}


@router.post("/login", response_model=TokenOut)
def login(data: LoginIn, db: Session = Depends(get_db)):
    user = db.query(Personne).filter(Personne.email == str(data.email).lower()).first()
    if not user or not verify_password(data.mot_de_passe, user.mot_de_passe_hash):
        raise HTTPException(401, "E-mail ou mot de passe incorrect")
    return TokenOut(access_token=create_token(user), role=user.role.value, prenom=user.prenom)
