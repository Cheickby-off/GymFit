from datetime import datetime, timedelta
from sqlalchemy.orm import Session
from app.database import SessionLocal, engine
from app.models import Base, Personne, RoleEnum, Abonnement, AbonnementStatus, AccesLog, Badge, BadgeStatus, Cours, CoursStatus, Reservation, ReservationStatus
from app.services import hash_password


def seed(db: Session):
    if db.query(Personne).count():
        return
    admin = Personne(nom="Diallo", prenom="Fatou", email="gestionnaire@gym.ml",
                     mot_de_passe_hash=hash_password("Admin123!"), telephone="+223 70 00 00 01",
                     role=RoleEnum.GESTIONNAIRE, date_inscription=datetime.utcnow())
    db.add(admin)
    coaches = [
        Personne(nom="Traoré", prenom="Moussa", email="moussa@gym.ml", mot_de_passe_hash=hash_password("Coach123!"),
                 telephone="+223 70 00 00 10", role=RoleEnum.COACH, specialite="Musculation/Cross-training"),
        Personne(nom="Keïta", prenom="Awa", email="awa@gym.ml", mot_de_passe_hash=hash_password("Coach123!"),
                 telephone="+223 70 00 00 11", role=RoleEnum.COACH, specialite="Yoga/Pilates"),
        Personne(nom="Coulibaly", prenom="Ibrahim", email="ibrahim@gym.ml", mot_de_passe_hash=hash_password("Coach123!"),
                 telephone="+223 70 00 00 12", role=RoleEnum.COACH, specialite="Zumba/Boxing"),
    ]
    db.add_all(coaches)
    db.flush()
    now = datetime.utcnow()
    members = []
    for i in range(12):
        if i == 0:
            email, nom, prenom = "membre@gym.ml", "Sanogo", "Kadi"
        else:
            email = f"membre{i+1}@gym.ml"
            nom = ["Koné", "Dembélé", "Touré", "Sidibé", "Cissé", "Maïga", "Diarra", "Camara", "Sissoko", "Ballo", "Fofana"][i-1]
            prenom = ["Aminata", "Seydou", "Mariam", "Bakary", "Fatoumata", "Ibrahima", "Aïssata", "Modibo", "Hawa", "Cheick", "Adama"][i-1]
        member = Personne(nom=nom, prenom=prenom, email=email, mot_de_passe_hash=hash_password("Membre123!"),
                          telephone=f"+223 70 00 {i+20:02d}", role=RoleEnum.MEMBRE,
                          date_inscription=now - timedelta(days=30-i))
        db.add(member)
        db.flush()
        members.append(member)
    plan_types = ["MENSUEL", "ANNUEL", "PREMIUM", "MENSUEL", "ANNUEL", "PREMIUM",
                  "MENSUEL", "ANNUEL", "MENSUEL", "PREMIUM", "MENSUEL", "ANNUEL"]
    prices = {"MENSUEL": 15000, "ANNUEL": 150000, "PREMIUM": 25000}
    days = {"MENSUEL": 30, "ANNUEL": 365, "PREMIUM": 30}
    for i, member in enumerate(members):
        if i == 10:
            status = AbonnementStatus.EXPIRE
            fin = now - timedelta(days=2)
        elif i == 11:
            status = AbonnementStatus.SUSPENDU
            fin = now + timedelta(days=15)
        else:
            status = AbonnementStatus.ACTIF
            fin = now + timedelta(days=days[plan_types[i]])
        db.add(Abonnement(membre_id=member.id, type=plan_types[i], date_debut=now-timedelta(days=10),
                          date_fin=fin, statut=status, prix=prices[plan_types[i]]))
        db.add(Badge(membre_id=member.id, numero_rfid=f"RF-{i+1:06d}",
                     statut=BadgeStatus.ACTIF, date_emission=now-timedelta(days=30-i)))
    db.flush()
    class_info = {
        "Yoga": (coaches[1], "Salle A"),
        "Pilates": (coaches[1], "Salle A"),
        "Zumba": (coaches[2], "Salle B"),
        "Boxing": (coaches[2], "Salle B"),
        "Musculation": (coaches[0], "Plateau"),
        "Cross-training": (coaches[0], "Salle Cross"),
    }
    weekly_titles = [
        "Yoga", "Musculation", "Zumba",
        "Pilates", "Cross-training", "Boxing",
        "Musculation", "Yoga", "Zumba",
        "Cross-training", "Pilates", "Boxing",
        "Yoga", "Musculation", "Zumba",
        "Pilates", "Cross-training", "Boxing",
        "Musculation", "Yoga", "Zumba",
    ]
    courses = []
    tomorrow = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    slots = [(8, 0), (12, 30), (18, 0)]
    for i, title in enumerate(weekly_titles):
        day_index, slot_index = divmod(i, 3)
        hour, minute = slots[slot_index]
        start = tomorrow + timedelta(days=day_index, hours=hour, minutes=minute)
        class_coach, room = class_info[title]
        cours = Cours(titre=title, description=f"Séance de {title} encadrée par un coach certifié.",
                      coach_id=class_coach.id, salle=room, date_heure_debut=start,
                      duree_minutes=60, capacite_max=3 if i == 0 else 10,
                      statut=CoursStatus.PLANIFIE)
        db.add(cours)
        db.flush()
        courses.append(cours)

    # Deux cours à heure relative facilitent les scénarios d'annulation en démonstration.
    demo_specs = [
        ("Pilates", 1.5),
        ("Zumba", 5),
    ]
    for title, hours in demo_specs:
        target = now + timedelta(hours=hours)
        rounded_minutes = round(target.minute / 30) * 30
        start = target.replace(minute=0, second=0, microsecond=0) + timedelta(minutes=rounded_minutes)
        class_coach, room = class_info[title]
        cours = Cours(titre=title, description=f"Séance de {title} encadrée.",
                      coach_id=class_coach.id,
                      salle=room, date_heure_debut=start, duree_minutes=60,
                      capacite_max=1, statut=CoursStatus.PLANIFIE)
        db.add(cours)
        db.flush()
        courses.append(cours)
    attendance_course = Cours(
        titre="Musculation", description="Séance de Musculation encadrée.",
        coach_id=coaches[0].id, salle="Plateau",
        date_heure_debut=now - timedelta(minutes=30), duree_minutes=60,
        capacite_max=10, statut=CoursStatus.TERMINE,
    )
    db.add(attendance_course)
    db.flush()
    db.flush()
    # Premier cours complet avec deux personnes en attente.
    full = courses[0]
    for member in members[:3]:
        db.add(Reservation(membre_id=member.id, cours_id=full.id,
                           date_reservation=now-timedelta(hours=2),
                           statut=ReservationStatus.CONFIRMEE))
    for member in members[3:5]:
        db.add(Reservation(membre_id=member.id, cours_id=full.id,
                           date_reservation=now-timedelta(minutes=30),
                           statut=ReservationStatus.EN_ATTENTE))
    # Réservations utiles pour les scénarios d'annulation.
    db.add(Reservation(membre_id=members[0].id, cours_id=courses[-2].id,
                       date_reservation=now-timedelta(hours=3), statut=ReservationStatus.CONFIRMEE))
    db.add(Reservation(membre_id=members[1].id, cours_id=courses[-1].id,
                       date_reservation=now-timedelta(hours=4), statut=ReservationStatus.CONFIRMEE))
    for member, cours in ((members[2], courses[-2]), (members[3], courses[-1])):
        db.add(Reservation(membre_id=member.id, cours_id=cours.id,
                           date_reservation=now-timedelta(minutes=20),
                           statut=ReservationStatus.EN_ATTENTE))
    for i in range(5):
        db.add(Reservation(membre_id=members[5+i].id, cours_id=courses[3+i].id,
                           date_reservation=now-timedelta(days=1), statut=ReservationStatus.CONFIRMEE))
    for member in members[8:10]:
        db.add(Reservation(membre_id=member.id, cours_id=attendance_course.id,
                           date_reservation=now-timedelta(hours=1),
                           statut=ReservationStatus.CONFIRMEE))
    for index, result, reason in [
        (0, "AUTORISÉ", "Accès autorisé"),
        (1, "AUTORISÉ", "Accès autorisé"),
        (10, "REFUSÉ", "Abonnement expiré"),
        (11, "REFUSÉ", "Abonnement suspendu"),
    ]:
        badge = db.query(Badge).filter(Badge.membre_id == members[index].id).first()
        db.add(AccesLog(badge_id=badge.id, date_heure=now-timedelta(hours=index + 1),
                        resultat=result, motif=reason))
    db.commit()


def reset_database():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    db = SessionLocal()
    seed(db)
    db.close()
