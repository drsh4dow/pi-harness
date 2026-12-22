import sqlite3
from contextlib import closing


def query(name: str) -> int:
    with closing(sqlite3.connect("tallies.db")) as db, db:
        _ = db.execute("CREATE TABLE IF NOT EXISTS votes (name TEXT NOT NULL)")
        _ = db.execute("INSERT INTO votes VALUES (?)", (name,))
        counts = db.execute("SELECT COUNT(*) FROM votes WHERE name = ?", (name,))
        match counts.fetchmany(1):
            case [(int(count),)]:
                return count
            case _:
                message = "SQLite returned no vote count"
                raise ValueError(message)
