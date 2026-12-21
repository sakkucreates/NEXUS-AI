
import os
from pathlib import Path
from dotenv import load_dotenv

# Locate backend/.env file
ENV_FILE = Path(__file__).resolve().parents[2] / ".env"

# Load environment variables
load_dotenv(dotenv_path=ENV_FILE)

# Groq API Configuration
GROQ_API_KEY = os.getenv("GROQ_API_KEY")
