#!/usr/bin/env python3
"""Exercise a built image with isolated Docker volumes. Never touches the user's household."""
import http.cookiejar
import json
import os
from pathlib import Path
import secrets
import subprocess
import time
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parent.parent
NAME = 'ladno-check-' + secrets.token_hex(4)
PORT = int(os.environ.get('VERIFY_PORT', '18082'))
ORIGIN = f'http://127.0.0.1:{PORT}'
BOOTSTRAP = secrets.token_urlsafe(48)
PASSWORD = secrets.token_urlsafe(24)
IMAGE = os.environ.get('VERIFY_IMAGE', 'ladno:local')

def docker(*args, capture=True):
    return subprocess.run(['docker', *args], check=True, text=True, capture_output=capture).stdout.strip()

def start(name, volume):
    docker('run', '-d', '--name', name, '-p', f'127.0.0.1:{PORT}:8000', '-v', f'{volume}:/data',
           '-e', 'APP_ENV=development', '-e', f'PUBLIC_URL={ORIGIN}', '-e', f'BOOTSTRAP_TOKEN={BOOTSTRAP}', IMAGE)
    for _ in range(90):
        try:
            with urllib.request.urlopen(ORIGIN + '/api/health', timeout=2) as response:
                if response.status == 200:
                    return
        except Exception:
            time.sleep(1)
    raise RuntimeError('Container did not become healthy')

class Client:
    def __init__(self):
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.csrf = ''
    def call(self, path, body=None, method=None):
        headers = {'Origin': ORIGIN, 'Content-Type': 'application/json'}
        if self.csrf:
            headers['X-CSRF-Token'] = self.csrf
        req = urllib.request.Request(ORIGIN + '/api' + path, data=None if body is None else json.dumps(body).encode(),
                                     method=method or ('GET' if body is None else 'POST'), headers=headers)
        with self.opener.open(req) as response:
            raw = response.read()
            return json.loads(raw) if raw else None
    def me(self):
        me = self.call('/auth/me')
        self.csrf = me['csrf_token']
        return me


def main():
    source_volume, restored_volume = NAME + '-data', NAME + '-restored'
    containers = [NAME, NAME + '-restored']
    try:
        docker('volume', 'create', source_volume)
        docker('volume', 'create', restored_volume)
        start(NAME, source_volume)
        a, b = Client(), Client()
        assert a.call('/setup/status')['setup_required'] is True
        a.call('/setup', {'bootstrap_token': BOOTSTRAP, 'household_name': 'Проверка сохранности', 'name': 'Аня', 'login': 'check_a', 'password': PASSWORD})
        ma = a.me()
        invitation = a.call('/invitations', {})
        token = invitation.get('token') or invitation['url'].split('token=')[1]
        b.call('/invitations/accept', {'token': token, 'name': 'Борис', 'login': 'check_b', 'password': PASSWORD})
        b.me()
        categories = a.call('/categories')
        if isinstance(categories, dict):
            categories = categories['items']
        preset = a.call('/presets', {'title': 'Проверка резервной копии', 'unit': 'одна проверка', 'category_id': categories[0]['id'], 'mode': 'base'})
        pid = preset['id']
        proposal = a.call(f'/presets/{pid}/weight-proposals', {'value': 3, 'expected_version': preset['version'], 'scope': 'future_and_selected', 'target_definition_revision': 1, 'backfill_event_ids': []})
        b.call(f"/weight-proposals/{proposal['id']}/accept", {'expected_version': proposal['version']})
        preset = a.call(f'/presets/{pid}')
        event = a.call('/events', {'preset_id': pid, 'expected_preset_version': preset['version'], 'use_defaults': True, 'intent': 'quick', 'idempotency_key': str(uuid.uuid4())})
        before = a.call('/reports/contribution?from=2000-01-01&to=2100-01-01&view=agreed')
        assert before['coverage'] == {'included': 1, 'total': 1}
        assert sum(x['score_units'] for x in before['members']) == 30000
        docker('restart', NAME)
        for _ in range(30):
            try:
                if a.call('/health'):
                    break
            except Exception:
                time.sleep(1)
        assert a.call(f"/events/{event['id']}")['id'] == event['id']
        assert a.call('/reports/contribution?from=2000-01-01&to=2100-01-01&view=agreed') == before
        docker('exec', NAME, 'python', '-m', 'app.cli', 'backup', '/data/check-backup.sqlite3')
        try:
            docker('exec', NAME, 'python', '-m', 'app.cli', 'restore', '/data/check-backup.sqlite3', '--confirm')
        except subprocess.CalledProcessError as exc:
            assert 'running' in (exc.stderr + exc.stdout)
        else:
            raise AssertionError('Restore was allowed while the HTTP application was running')
        try:
            docker('exec', NAME, 'python', '-m', 'app.cli', 'demo')
        except subprocess.CalledProcessError:
            pass
        else:
            raise AssertionError('Demo seed was allowed outside demo mode')
        backup = ROOT / '.data' / f'{NAME}.sqlite3'
        backup.parent.mkdir(exist_ok=True)
        docker('cp', f'{NAME}:/data/check-backup.sqlite3', str(backup))
        docker('stop', NAME)
        docker('run', '--rm', '--entrypoint', 'python', '-v', f'{restored_volume}:/data', '-v', f'{backup}:/tmp/backup.sqlite3:ro',
               '-e', 'APP_ENV=development', '-e', f'PUBLIC_URL={ORIGIN}', IMAGE, '-m', 'app.cli', 'restore', '/tmp/backup.sqlite3', '--confirm')
        start(NAME + '-restored', restored_volume)
        # Restore must revoke the old authenticated session.
        try:
            a.call('/auth/me')
        except urllib.error.HTTPError as exc:
            assert exc.code == 401
        else:
            raise AssertionError('Restore did not revoke sessions')
        a.call('/auth/login', {'login': 'check_a', 'password': PASSWORD})
        a.me()
        assert a.call('/reports/contribution?from=2000-01-01&to=2100-01-01&view=agreed') == before
        assert a.call(f"/events/{event['id']}")['id'] == event['id']
        print('PASS: clean volume, two accounts, event and agreement, container restart, online backup, restore into separate volume, identical totals, session revocation, restore lock, demo isolation guard.')
        backup.unlink()
    finally:
        for name in containers:
            subprocess.run(['docker', 'rm', '-f', name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for volume in (source_volume, restored_volume):
            subprocess.run(['docker', 'volume', 'rm', volume], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

if __name__ == '__main__':
    main()
