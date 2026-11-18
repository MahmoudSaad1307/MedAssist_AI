from psycopg_pool import ConnectionPool

from .config import DATABASE_URL

# open=False: main.py opens it at startup and closes it at shutdown
pool = ConnectionPool(
    DATABASE_URL,
    min_size=1,
    max_size=5,
    open=False,
    kwargs={"options": "-c timezone=Africa/Cairo"},
)