from ...core.module import Migration


def _001(c):
    # Kun det seneste print pr. husstand: det er det papir, der ligger i skuffen.
    c.execute("""CREATE TABLE IF NOT EXISTS printouts (
        household_id INTEGER PRIMARY KEY,
        printed_at   TEXT NOT NULL,
        username     TEXT,
        snapshot     TEXT NOT NULL)""")


MIGRATIONS = [Migration("printout.001", _001)]
