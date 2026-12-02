"""SQLite queue and durable control state."""

import json
import os
import sqlite3
import time
from contextlib import contextmanager

SCHEMA = """
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tasks(
    id TEXT PRIMARY KEY, spec TEXT NOT NULL, priority INTEGER NOT NULL,
    state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, updated REAL NOT NULL,
    retry_at REAL NOT NULL DEFAULT 0, detail TEXT, worktree TEXT, base TEXT, candidate TEXT
);
CREATE TABLE IF NOT EXISTS dependencies(
    task TEXT NOT NULL REFERENCES tasks(id), dependency TEXT NOT NULL REFERENCES tasks(id),
    PRIMARY KEY(task, dependency)
);
CREATE TABLE IF NOT EXISTS task_holds(
    task TEXT PRIMARY KEY REFERENCES tasks(id), requested REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS attempts(
    id INTEGER PRIMARY KEY, task TEXT NOT NULL REFERENCES tasks(id), number INTEGER NOT NULL,
    provider TEXT NOT NULL, model TEXT NOT NULL, effort TEXT NOT NULL,
    started REAL NOT NULL, finished REAL, status TEXT NOT NULL, detail TEXT, pid INTEGER,
    identity TEXT, session TEXT, exit_code INTEGER, prompt TEXT NOT NULL, log TEXT NOT NULL,
    UNIQUE(task, number)
);
CREATE TABLE IF NOT EXISTS providers(
    id TEXT PRIMARY KEY, info TEXT NOT NULL, checked REAL NOT NULL, cooldown REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS gates(
    id TEXT PRIMARY KEY, state TEXT NOT NULL, detail TEXT, log TEXT, checked REAL
);
CREATE TABLE IF NOT EXISTS integration_failures(
    task TEXT NOT NULL REFERENCES tasks(id), candidate TEXT NOT NULL, attempts INTEGER NOT NULL,
    base TEXT, preserved_ref TEXT, detail TEXT, updated REAL NOT NULL,
    PRIMARY KEY(task, candidate)
);
CREATE TABLE IF NOT EXISTS recoveries(
    signature TEXT PRIMARY KEY, task TEXT NOT NULL, kind TEXT NOT NULL, category TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL, detail TEXT, evidence TEXT,
    fingerprint TEXT, next_at REAL NOT NULL DEFAULT 0, created REAL NOT NULL, updated REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS controller_restarts(
    id INTEGER PRIMARY KEY, time REAL NOT NULL, reason TEXT NOT NULL, pid INTEGER
);
CREATE TABLE IF NOT EXISTS events(
    id INTEGER PRIMARY KEY, time REAL NOT NULL, message TEXT NOT NULL
);
"""


class BusyError(RuntimeError):
    """Another controller owns the workspace."""


@contextmanager
def exclusive(path):
    with path.open("a+b") as handle:
        if os.name == "nt":
            import msvcrt
            if path.stat().st_size == 0:
                handle.write(b"0")
                handle.flush()
            handle.seek(0)
            try:
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            except OSError as error:
                raise BusyError("Another controller owns this operation") from error
        else:
            import fcntl
            try:
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError as error:
                raise BusyError("Another controller owns this operation") from error
        yield


class State:
    def __init__(self, directory):
        self.directory = directory
        directory.mkdir(parents=True, exist_ok=True)
        self.path = directory / "state.sqlite3"
        with self.connect() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript(SCHEMA)
            db.execute("INSERT OR IGNORE INTO settings VALUES ('mode', 'paused')")
            db.executemany("INSERT OR IGNORE INTO gates(id, state, detail) VALUES (?, ?, ?)", [
                ("0", "pending", "Foundation asset and camera evidence"),
                ("1", "pending", "Lint, build, unit tests and browser tests"),
                ("2", "human-required", "Live webcam six-ball over and recovery evidence"),
                ("3", "deferred", "Gameplay footage, animation contact and real device performance"),
                ("4", "deferred", "Expansion depends on a validated local six-ball game"),
            ])

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        try:
            with db:
                yield db
        finally:
            db.close()

    def rows(self, query, parameters=()):
        with self.connect() as db:
            return [dict(row) for row in db.execute(query, parameters)]

    def event(self, message, db=None):
        if db is not None:
            db.execute("INSERT INTO events(time,message) VALUES (?,?)", (time.time(), message))
        else:
            with self.connect() as connection:
                self.event(message, connection)

    def mode(self):
        return self.rows("SELECT value FROM settings WHERE key='mode'")[0]["value"]

    def control(self, mode, origin="operator"):
        """Set the queue mode. Only the automation passes origin="automatic"; the supervisor resumes only those pauses."""
        if mode not in {"running", "paused", "stopped"}:
            raise ValueError("Unsupported control state")
        with self.connect() as db:
            db.execute("UPDATE settings SET value=? WHERE key='mode'", (mode,))
            db.execute("INSERT OR REPLACE INTO settings VALUES ('mode_origin', ?)", (origin,))
            self.event(f"Queue {mode}" + ("" if origin == "operator" else f" ({origin})"), db)

    def recovery(self, signature):
        rows = self.rows("SELECT * FROM recoveries WHERE signature=?", (signature,))
        return rows[0] if rows else None

    def recovery_save(self, signature, task, kind, category, state, detail, *, attempts=None, evidence=None,
                      fingerprint=None, next_at=0.0):
        now = time.time()
        with self.connect() as db:
            old = db.execute("SELECT attempts,created FROM recoveries WHERE signature=?", (signature,)).fetchone()
            count = attempts if attempts is not None else (old["attempts"] if old else 0)
            db.execute(
                """INSERT OR REPLACE INTO recoveries(signature,task,kind,category,attempts,state,detail,evidence,
                   fingerprint,next_at,created,updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
                (signature, task, kind, category, count, state, (detail or "")[:500], evidence, fingerprint,
                 next_at, old["created"] if old else now, now))

    def restart_recorded(self, reason, pid=None):
        with self.connect() as db:
            db.execute("INSERT INTO controller_restarts(time,reason,pid) VALUES (?,?,?)", (time.time(), reason, pid))
            self.event(f"Controller restarted by watchdog: {reason}", db)

    def setting(self, key):
        rows = self.rows("SELECT value FROM settings WHERE key=?", (key,))
        return rows[0]["value"] if rows else None

    def save_setting(self, key, value):
        with self.connect() as db:
            db.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", (key, value))

    def register(self, tasks):
        with self.connect() as db:
            for task in tasks.values():
                db.execute(
                    "INSERT OR IGNORE INTO tasks(id,spec,priority,state,updated) VALUES (?,?,?,'registered',?)",
                    (task["id"], json.dumps(task), task["priority"], time.time()),
                )
                db.execute(
                    "UPDATE tasks SET spec=?, priority=? WHERE id=? AND state='registered'",
                    (json.dumps(task), task["priority"], task["id"]),
                )
            for task in tasks.values():
                registered = db.execute("SELECT 1 FROM tasks WHERE id=? AND state='registered'", (task["id"],)).fetchone()
                if not registered:
                    continue
                db.execute("DELETE FROM dependencies WHERE task=?", (task["id"],))
                db.executemany(
                    "INSERT OR IGNORE INTO dependencies VALUES (?,?)",
                    [(task["id"], dependency) for dependency in task["dependencies"]],
                )

    def enqueue(self, task_id):
        with self.connect() as db:
            row = db.execute("SELECT id FROM tasks WHERE id=? AND state='registered'", (task_id,)).fetchone()
            if row is None:
                raise ValueError("Only registered tasks can be enqueued")
            db.execute(
                "UPDATE tasks SET state='queued',updated=?,detail=NULL WHERE id=?",
                (time.time(), task_id),
            )
            self.event(f"Queued {task_id}", db)

    def hold(self, task_id):
        with self.connect() as db:
            row = db.execute("SELECT state FROM tasks WHERE id=?", (task_id,)).fetchone()
            if not row or row["state"] not in {"queued", "blocked", "retry", "running"}:
                raise ValueError("Only a queued or running task can be stopped")
            now = time.time()
            db.execute("INSERT OR IGNORE INTO task_holds VALUES (?,?)", (task_id, now))
            if row["state"] != "running":
                db.execute("UPDATE tasks SET state='held',detail='Stopped individually',updated=? WHERE id=?",
                           (now, task_id))
            self.event(f"{task_id}: individual stop requested", db)

    def restart(self, task_id):
        with self.connect() as db:
            row = db.execute("SELECT state,attempts,spec FROM tasks WHERE id=?", (task_id,)).fetchone()
            if not row or row["state"] not in {"held", "retry", "blocked"}:
                raise ValueError("Only a stopped or waiting task can be restarted")
            if row["attempts"] >= json.loads(row["spec"])["max_attempts"]:
                raise ValueError("Task has used its bounded attempts")
            db.execute("DELETE FROM task_holds WHERE task=?", (task_id,))
            db.execute("UPDATE tasks SET state='queued',detail=NULL,retry_at=0,updated=? WHERE id=?",
                       (time.time(), task_id))
            self.event(f"{task_id}: restarted", db)

    def reopen(self, task_id, reason):
        """Operator grant of one more attempt after attempts were consumed by infrastructure faults."""
        with self.connect() as db:
            row = db.execute("SELECT state,attempts,spec FROM tasks WHERE id=?", (task_id,)).fetchone()
            if not row or row["state"] != "failed":
                raise ValueError("Only a failed task can be reopened")
            spec = json.loads(row["spec"])
            spec["max_attempts"] = row["attempts"] + 1
            db.execute("UPDATE tasks SET state='queued',detail=NULL,retry_at=0,spec=?,updated=? WHERE id=?",
                       (json.dumps(spec), time.time(), task_id))
            self.event(f"{task_id}: reopened with one extra attempt · {reason}", db)

    def requeue_conflict(self, task_id, reason):
        """Rebuild a conflicted task from the current head. The conflicting candidate stays preserved under its ref."""
        with self.connect() as db:
            row = db.execute("SELECT state,attempts,spec FROM tasks WHERE id=?", (task_id,)).fetchone()
            if not row or row["state"] != "conflict":
                raise ValueError("Only a conflicted task can be rebuilt")
            spec = json.loads(row["spec"])
            spec["max_attempts"] = max(spec["max_attempts"], row["attempts"] + 1)
            db.execute("UPDATE tasks SET state='queued',detail=?,retry_at=0,spec=?,worktree=NULL,base=NULL,"
                       "candidate=NULL,updated=? WHERE id=?", (reason, json.dumps(spec), time.time(), task_id))
            self.event(f"{task_id}: rebuilding from the current head · {reason}", db)

    def held(self, task_id):
        return bool(self.rows("SELECT 1 FROM task_holds WHERE task=?", (task_id,)))

    def eligible(self):
        return self.rows(
            """SELECT tasks.* FROM tasks WHERE tasks.state IN ('queued','retry','blocked')
               AND retry_at <= ? AND NOT EXISTS (
                 SELECT 1 FROM dependencies JOIN tasks AS predecessor ON predecessor.id=dependencies.dependency
                 WHERE dependencies.task=tasks.id AND predecessor.state != 'complete'
               ) AND NOT EXISTS (SELECT 1 FROM task_holds WHERE task_holds.task=tasks.id)
               ORDER BY priority DESC, updated, id""", (time.time(),),
        )

    def task(self, task_id):
        rows = self.rows("SELECT * FROM tasks WHERE id=?", (task_id,))
        if not rows:
            raise ValueError(f"Unknown task: {task_id}")
        return rows[0]

    def task_update(self, task_id, state, detail, **values):
        fields = {"state": state, "detail": detail, "updated": time.time(), **values}
        with self.connect() as db:
            db.execute(
                f"UPDATE tasks SET {', '.join(f'{name}=?' for name in fields)} WHERE id=?",
                (*fields.values(), task_id),
            )
            self.event(f"{task_id}: {state} · {detail}", db)

    def integration_attempts(self, task_id, candidate):
        rows = self.rows("SELECT attempts FROM integration_failures WHERE task=? AND candidate=?", (task_id, candidate))
        return rows[0]["attempts"] if rows else 0

    def integration_failed(self, task_id, candidate, base, ref, detail):
        """Count one failed integration of this exact candidate and return the new total."""
        with self.connect() as db:
            db.execute(
                """INSERT INTO integration_failures(task,candidate,attempts,base,preserved_ref,detail,updated)
                   VALUES (?,?,1,?,?,?,?) ON CONFLICT(task,candidate) DO UPDATE SET attempts=attempts+1,
                   base=excluded.base, preserved_ref=excluded.preserved_ref, detail=excluded.detail,
                   updated=excluded.updated""",
                (task_id, candidate, base, ref, detail[:500], time.time()),
            )
            return db.execute("SELECT attempts FROM integration_failures WHERE task=? AND candidate=?",
                              (task_id, candidate)).fetchone()["attempts"]

    def release_conflict(self, task_id, reason):
        """Operator grant of a fresh bounded integration budget after the candidate was reconciled by hand."""
        with self.connect() as db:
            row = db.execute("SELECT state,candidate FROM tasks WHERE id=?", (task_id,)).fetchone()
            if not row or row["state"] != "conflict":
                raise ValueError("Only a conflicted candidate can be released")
            db.execute("DELETE FROM integration_failures WHERE task=? AND candidate=?", (task_id, row["candidate"]))
            db.execute("UPDATE tasks SET state='review',detail=?,retry_at=0,updated=? WHERE id=?",
                       ("Released for bounded integration retry", time.time(), task_id))
            self.event(f"{task_id}: conflict released · {reason}", db)

    def save_provider(self, info):
        with self.connect() as db:
            db.execute(
                """INSERT INTO providers(id,info,checked) VALUES (?,?,?) ON CONFLICT(id)
                   DO UPDATE SET info=excluded.info, checked=excluded.checked""",
                (info["provider"], json.dumps(info), time.time()),
            )

    def providers(self):
        now = time.time()
        found = {}
        for row in self.rows("SELECT * FROM providers"):
            info = {**json.loads(row["info"]), "checked": row["checked"], "cooldown": row["cooldown"]}
            if row["cooldown"] > now and info.get("status") == "ready":
                # A provider inside its quota window is never reported or routed as ready.
                info["status"] = "quota-limited"
                info["detail"] = "Quota exhausted until " + time.strftime("%Y-%m-%d %H:%M", time.localtime(row["cooldown"]))
            found[row["id"]] = info
        return found

    def cooldown(self, provider, until):
        with self.connect() as db:
            db.execute("UPDATE providers SET cooldown=MAX(cooldown,?) WHERE id=?", (until, provider))
            self.event(f"{provider}: shared provider cooldown until {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(until))}", db)

    def start_attempt(self, task, provider, model, effort, prompt, log):
        number = task["attempts"] + 1
        now = time.time()
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            held = db.execute("SELECT 1 FROM task_holds WHERE task=?", (task["id"],)).fetchone()
            mode = db.execute("SELECT value FROM settings WHERE key='mode'").fetchone()["value"]
            if held or mode != "running":
                return None
            cursor = db.execute(
                """INSERT INTO attempts(task,number,provider,model,effort,started,status,prompt,log)
                   VALUES (?,?,?,?,?,?,'running',?,?)""",
                (task["id"], number, provider, model, effort, now, prompt, str(log)),
            )
            db.execute("UPDATE tasks SET attempts=?, state='running', updated=? WHERE id=?", (number, now, task["id"]))
            self.event(f"{task['id']}: attempt {number} using {provider} / {model} / {effort}", db)
            return cursor.lastrowid

    def process(self, attempt, pid, identity):
        with self.connect() as db:
            db.execute("UPDATE attempts SET pid=?,identity=? WHERE id=?", (pid, identity, attempt))

    def end_attempt(self, attempt, status, detail, code=None, session=None):
        with self.connect() as db:
            db.execute(
                "UPDATE attempts SET status=?,detail=?,exit_code=?,session=?,finished=? WHERE id=?",
                (status, detail, code, session, time.time(), attempt),
            )

    def gate(self, gate, state, detail, log):
        with self.connect() as db:
            db.execute("UPDATE gates SET state=?,detail=?,log=?,checked=? WHERE id=?",
                       (state, detail, str(log), time.time(), gate))
            self.event(f"Gate {gate}: {state} · {detail}", db)
