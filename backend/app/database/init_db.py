
from app.database.connection import engine, Base
from app.database import models

def init_database():
    Base.metadata.create_all(bind=engine)
    print("NEXUS AI database tables created successfully!")

if __name__ == "__main__":
    init_database()
