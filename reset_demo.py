"""Remet la base de démonstration à zéro."""
from app.seed import reset_database

if __name__ == "__main__":
    reset_database()
    print("Base de démonstration réinitialisée.")
