import os
from dotenv import load_dotenv

load_dotenv()

DATABASE_URL = os.environ["DATABASE_URL"]
MEDASSIST_KEY = os.environ["MEDASSIST_KEY"]