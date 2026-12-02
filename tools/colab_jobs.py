"""Plan and serialize explicitly approved Colab jobs against the included CU allowance."""

import argparse
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory
from uuid import uuid4

from validate_assets import file_record, inspect_asset


ROOT = Path(__file__).resolve().parents[1]
PROCESSING = ROOT / 'assets' / 'processing'
CEILINGS = {'stadium': 50, 'characters': 50, 'materials': 30, 'animation': 30, 'validation': 20, 'reserve': 20}
MONTH_LIMIT = 200
SUPPORTED_CLI = '0.8.0'
ACCELERATORS = ('T4', 'L4', 'G4', 'H100', 'A100')
BUSY = ('preflight', 'running', 'needs_reconciliation')


class Blocked(ValueError):
    """The project or provider state does not authorize dispatch."""


def cents(value):
    try:
        units = Decimal(value)
        scaled = units * 100
        if not scaled.is_finite() or scaled < 0 or scaled != scaled.to_integral_value():
            raise InvalidOperation
        return int(scaled)
    except (TypeError, InvalidOperation) as error:
        raise Blocked('CU must be a nonnegative decimal with at most two fractional digits') from error


def month_key():
    return datetime.now(timezone.utc).strftime('%Y-%m')


def parse_usage(output):
    """Read labelled values printed by official google-colab-cli 0.8.0."""
    fields = (
        r'^Current balance: ([0-9]+\.[0-9]{2}) compute units$',
        r'^Usage rate: ([0-9]+\.[0-9]{2})/hr$',
        r'^Active assignments: ([0-9]+)$',
    )
    matches = [re.findall(pattern, output, re.MULTILINE) for pattern in fields]
    if any(len(values) != 1 for values in matches):
        raise Blocked('Official Colab balance or active assignment count is unknown')
    balance, rate, active = (values[0] for values in matches)
    if cents(rate) or int(active):
        raise Blocked('The account has active consumption or assignments')
    return cents(balance)


def connect(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=15)
    db.row_factory = sqlite3.Row
    db.executescript('''
        CREATE TABLE IF NOT EXISTS jobs (
            id TEXT PRIMARY KEY, month TEXT NOT NULL, category TEXT NOT NULL, accelerator TEXT NOT NULL,
            script TEXT NOT NULL, script_sha256 TEXT NOT NULL, justification TEXT NOT NULL,
            estimate INTEGER NOT NULL, max_seconds INTEGER NOT NULL, state TEXT NOT NULL,
            remote_output TEXT, local_output TEXT, balance_before INTEGER, balance_after INTEGER,
            observed_delta INTEGER, owner_pid INTEGER, note TEXT
        );
        CREATE UNIQUE INDEX IF NOT EXISTS single_claim ON jobs ((1))
            WHERE state IN ('preflight', 'running', 'needs_reconciliation');
    ''')
    return db


def prepare_job(arguments):
    script = arguments.script.resolve()
    if not script.is_relative_to(ROOT) or not script.is_file() or script.suffix != '.py':
        raise Blocked('Choose a project-local Python workload')
    if not arguments.justification.strip():
        raise Blocked('Explain why the workload requires a GPU')
    estimate = cents(arguments.estimate)
    if not 0 < estimate <= CEILINGS[arguments.category] * 100:
        raise Blocked('The planning estimate must be positive and within the workload ceiling')
    if not 1 <= arguments.max_seconds <= 900:
        raise Blocked('Choose a job wall-time limit from 1 to 900 seconds')
    remote = local = None
    if arguments.output:
        remote, local_path = arguments.output
        remote_path = PurePosixPath(remote)
        if not remote_path.is_relative_to('/content') or remote_path == PurePosixPath('/content') or '..' in remote_path.parts:
            raise Blocked('Choose a remote output file under /content')
        output = Path(local_path).resolve()
        if not output.is_relative_to(PROCESSING) or output == PROCESSING or output.exists():
            raise Blocked('Choose a new local output under assets/processing')
        local = output.relative_to(ROOT).as_posix()
    record = file_record(script, ROOT)
    return {
        'id': uuid4().hex[:12], 'month': month_key(), 'category': arguments.category,
        'accelerator': arguments.accelerator, 'script': record['path'], 'script_sha256': record['sha256'],
        'justification': arguments.justification.strip(), 'estimate': estimate, 'max_seconds': arguments.max_seconds,
        'state': 'queued', 'remote_output': remote, 'local_output': local,
    }


def check_budget(db, month, category, additional=0):
    month_total, category_total = db.execute('''
        SELECT COALESCE(SUM(COALESCE(observed_delta, estimate)), 0),
               COALESCE(SUM(CASE WHEN category = ? THEN COALESCE(observed_delta, estimate) ELSE 0 END), 0)
        FROM jobs WHERE month = ?
    ''', (category, month)).fetchone()
    if month_total + additional > MONTH_LIMIT * 100 or category_total + additional > CEILINGS[category] * 100:
        raise Blocked('The monthly or workload CU ceiling has been reserved or reached')


def enqueue(db, job):
    with db:
        db.execute('BEGIN IMMEDIATE')
        check_budget(db, job['month'], job['category'], job['estimate'])
        fields = ', '.join(job)
        bindings = ', '.join(f':{field}' for field in job)
        db.execute(f'INSERT INTO jobs ({fields}) VALUES ({bindings})', job)


def claim(db):
    with db:
        db.execute('BEGIN IMMEDIATE')
        if db.execute('SELECT id FROM jobs WHERE state IN (?, ?, ?)', BUSY).fetchone():
            raise Blocked('An existing job must finish or be reconciled')
        job = db.execute("SELECT * FROM jobs WHERE state = 'queued' AND month = ? ORDER BY rowid LIMIT 1", (month_key(),)).fetchone()
        if job is None:
            raise Blocked('There is no queued job for the current UTC month')
        check_budget(db, job['month'], job['category'])
        db.execute("UPDATE jobs SET state = 'preflight', owner_pid = ? WHERE id = ?", (os.getpid(), job['id']))
        return dict(job)


def update(db, job, state, note, *, before=None, after=None):
    observed = before - after if before is not None and after is not None and after <= before else None
    with db:
        db.execute('''UPDATE jobs SET state = ?, note = ?, balance_before = ?, balance_after = ?,
                      observed_delta = ?, owner_pid = ? WHERE id = ?''',
                   (state, note, before, after, observed, os.getpid() if state == 'running' else None, job['id']))


def session_name(job):
    return 'crease-' + job['id']


class Colab:
    def command(self, *arguments, timeout=45):
        try:
            result = subprocess.run(['colab', '--auth', 'adc', *arguments], check=True, timeout=timeout,
                                    capture_output=True, text=True, encoding='utf-8', errors='replace')
        except (OSError, subprocess.SubprocessError) as error:
            raise Blocked(f'Colab {arguments[0]} did not complete successfully') from error
        return result.stdout

    def ensure_supported(self):
        if not (sys.platform.startswith('linux') or sys.platform == 'darwin'):
            raise Blocked('Colab CLI 0.8.0 lists Linux and macOS as supported platforms')
        if self.command('version').strip() != f'Version: {SUPPORTED_CLI}':
            raise Blocked('Verify the installed Colab CLI commands and usage format first')

    def balance(self):
        return parse_usage(self.command('usage'))


def receive_output(client, job, session):
    if not job['remote_output']:
        return
    local = (ROOT / job['local_output']).resolve()
    if local.exists() or not local.is_relative_to(PROCESSING):
        raise Blocked('The queued output path is unavailable')
    local.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=local.parent) as directory:
        candidate = Path(directory) / local.name
        client.command('download', '-s', session, job['remote_output'], str(candidate))
        if not candidate.is_file() or not candidate.stat().st_size:
            raise Blocked('Colab returned no output file')
        if local.suffix.lower() in ('.glb', '.gltf'):
            inspect_asset(candidate)
        os.link(candidate, local)


def checked_stop(client, job, before):
    try:
        client.command('stop', '-s', session_name(job))
    except Blocked:
        # A session that never provisioned can also return a stop error.
        pass
    try:
        after = client.balance()
        if before is not None and after <= before:
            return after
    except Blocked:
        pass
    return None


def dispatch(db, client):
    client.ensure_supported()
    job = claim(db)
    try:
        script = (ROOT / job['script']).resolve()
        if not script.is_relative_to(ROOT):
            raise Blocked('The queued workload has left the project')
        source = script.read_bytes()
        if hashlib.sha256(source).hexdigest() != job['script_sha256']:
            raise Blocked('The queued workload has changed since planning')
        before = client.balance()
        if before < job['estimate']:
            raise Blocked('The confirmed Colab balance is below the job estimate')
        PROCESSING.mkdir(parents=True, exist_ok=True)
    except (OSError, ValueError, KeyboardInterrupt) as error:
        update(db, job, 'queued', str(error) or 'Preflight interrupted')
        raise

    update(db, job, 'running', 'Confirmed an idle account and sufficient balance', before=before)
    session = session_name(job)
    failure = None
    try:
        with TemporaryDirectory(dir=PROCESSING) as directory:
            staged = Path(directory) / script.name
            staged.write_bytes(source)
            client.command('new', '-s', session, '--gpu', job['accelerator'])
            output = client.command('exec', '-s', session, '-f', str(staged), timeout=job['max_seconds'])
            (PROCESSING / f'{session}.log').write_text(output, encoding='utf-8')
            receive_output(client, job, session)
    except (OSError, ValueError, KeyboardInterrupt) as error:
        failure = error
    finally:
        after = checked_stop(client, job, before)
        if after is None:
            update(db, job, 'needs_reconciliation', 'Idle account or post-run balance could not be confirmed', before=before)
        else:
            state = 'failed' if failure else 'complete'
            note = str(failure) if failure else 'Runtime released and post-run balance confirmed'
            if before - after > job['estimate']:
                state, note = 'needs_reconciliation', 'Observed account delta exceeded the job estimate'
            update(db, job, state, note, before=before, after=after)
    if failure:
        raise failure
    row = db.execute('SELECT * FROM jobs WHERE id = ?', (job['id'],)).fetchone()
    if row['state'] != 'complete':
        raise Blocked(row['note'])
    return dict(row)


def process_alive(pid):
    if pid is None:
        return False
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def reconcile(db, client):
    client.ensure_supported()
    with db:
        db.execute('BEGIN IMMEDIATE')
        row = db.execute('SELECT * FROM jobs WHERE state IN (?, ?, ?)', BUSY).fetchone()
        if row is None:
            raise Blocked('There is no job to reconcile')
        if process_alive(row['owner_pid']):
            raise Blocked('The existing scheduler process is still active')
        job = dict(row)
        db.execute("UPDATE jobs SET state = 'needs_reconciliation', owner_pid = ? WHERE id = ?", (os.getpid(), job['id']))

    before = job['balance_before']
    if before is None:
        update(db, job, 'queued', 'Recovered a preflight interruption before provisioning')
    else:
        after = checked_stop(client, job, before)
        if after is None:
            update(db, job, 'needs_reconciliation', 'Idle account or post-run balance remains unknown', before=before)
            raise Blocked('Idle account or post-run balance remains unknown')
        update(db, job, 'failed', 'Reconciled an interrupted job with the observed account delta', before=before, after=after)
    return dict(db.execute('SELECT * FROM jobs WHERE id = ?', (job['id'],)).fetchone())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--db', type=Path, default=PROCESSING / 'colab-jobs.sqlite3')
    subcommands = parser.add_subparsers(dest='command', required=True)
    subcommands.add_parser('status')
    for name in ('dry-run', 'queue'):
        command = subcommands.add_parser(name)
        command.add_argument('category', choices=CEILINGS)
        command.add_argument('script', type=Path)
        command.add_argument('--estimate', required=True, help='Planning estimate in CU')
        command.add_argument('--justification', required=True)
        command.add_argument('--accelerator', choices=ACCELERATORS, default='T4')
        command.add_argument('--max-seconds', type=int, default=300)
        command.add_argument('--output', nargs=2, metavar=('REMOTE', 'LOCAL'))
    for name in ('dispatch', 'reconcile'):
        subcommands.add_parser(name).add_argument('--execute', action='store_true')
    arguments = parser.parse_args()
    try:
        if arguments.command in ('dry-run', 'queue'):
            job = prepare_job(arguments)
            if arguments.command == 'queue':
                with connect(arguments.db) as db:
                    enqueue(db, job)
            response = {'mode': arguments.command, 'estimated_cu': job['estimate'] / 100,
                        'account_balance_cu': None, 'job': job}
        elif arguments.command in ('dispatch', 'reconcile'):
            if not arguments.execute:
                raise Blocked('The live operation requires explicit execution approval')
            with connect(arguments.db) as db:
                operation = dispatch if arguments.command == 'dispatch' else reconcile
                response = operation(db, Colab())
        else:
            with connect(arguments.db) as db:
                response = {'account_balance_cu': None, 'ceilings_cu': CEILINGS,
                            'jobs': [dict(row) for row in db.execute('SELECT * FROM jobs ORDER BY rowid')]}
        print(json.dumps(response, indent=2))
    except (OSError, ValueError, sqlite3.Error) as error:
        parser.exit(1, f'Colab scheduler blocked: {error}\n')


if __name__ == '__main__':
    main()
