"""Check the release archive as shipped, without WordPress, a real directory or network credentials."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import zipfile


def extract(archive, target):
    with zipfile.ZipFile(archive) as z:
        names = z.namelist()
        assert z.testzip() is None and len(names) == len(set(names))
        assert all(p.startswith('jornada365-standalone/') and '..' not in p and '\\' not in p for p in names)
        z.extractall(target)
    app = target / 'jornada365-standalone'
    seen = set()
    for item in (app / 'SHA256SUMS').read_text('ascii').splitlines():
        checksum, name = item.split('  ', 1)
        assert name and not name.startswith(('/', '\\')) and '..' not in name and ':' not in name
        assert checksum == hashlib.sha256((app / name).read_bytes()).hexdigest()
        seen.add(name)
    assert seen == {p.relative_to(app).as_posix() for p in app.rglob('*') if p.is_file() and p.name != 'SHA256SUMS'}
    return app


def run(app):
    with socket.socket() as available:
        available.bind(('127.0.0.1', 0))
        port = available.getsockname()[1]
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith(('J365_', 'ASPNETCORE_'))}
    env['J365_PORT'] = str(port)
    command = ['dotnet', 'Jornada365.dll']
    invalid = subprocess.run(command + ['--check'], cwd=app, env=env, capture_output=True)
    assert invalid.returncode == 2 and b'J365_TENANT_ID' in invalid.stderr
    assert b'Program.cs' not in invalid.stderr
    live = dict(env, J365_ORIGIN='https://reports.example.com', J365_ORGANIZATION='Northwind',
                J365_TENANT_ID='11111111-1111-4111-8111-111111111111', J365_CLIENT_ID='22222222-2222-4222-8222-222222222222',
                J365_CLIENT_SECRET='fixture', J365_READERS='33333333-3333-4333-8333-333333333333')
    assert subprocess.run(command + ['--check'], cwd=app, env=live, capture_output=True).returncode == 0

    def request(path, code, session=None, method='GET', extra=None):
        h = {} if session is None else {'Cookie': session, 'X-J365-Request': '1'}
        conn = http.client.HTTPConnection('127.0.0.1', port, timeout=8)
        try:
            conn.request(method, path, headers={**h, **(extra or {})})
            r = conn.getresponse()
            body = r.read()
            assert r.status == code, (path, r.status, code)
            if path.startswith('/api/') and code == 200:
                assert 'no-store' in str(r.getheader('Cache-Control'))
                assert b'access_token' not in body and b'client_secret' not in body
            return r.headers, body
        finally:
            conn.close()

    for demo in [False, True]:
        p = subprocess.Popen(command + (['--demo'] if demo else []), cwd=app, env=env if demo else live, stdout=subprocess.DEVNULL)
        try:
            for _ in range(100):
                if p.poll() is not None:
                    raise RuntimeError('Server did not start')
                try:
                    if demo:
                        request('/healthz', 200)
                    else:
                        request('/healthz', 400)
                    break
                except OSError:
                    time.sleep(.1)
            request('/api/reports/identity', 401 if demo else 400)
            if not demo:
                proxy = {'Host': 'reports.example.com', 'X-Forwarded-Proto': 'https'}
                _, body = request('/api/session', 200, extra=proxy)
                assert json.loads(body)['reports'] == [] and not json.loads(body)['demo']
                request('/api/reports/overview', 401, extra=proxy)
                continue
            headers, _ = request('/', 200)
            assert "frame-ancestors 'none'" in headers.get('Content-Security-Policy', '')
            request('/catalog.json', 404)
            headers, binary = request('/assets/j365-engine.wasm', 200)
            assert binary.startswith(b'\0asm') and headers.get('Content-Type') == 'application/wasm'
            headers, _ = request('/auth/login', 302)
            cookie = headers['Set-Cookie'].split(';')[0]
            request('/api/reports/overview', 403, extra={'Cookie': cookie})
            _, raw = request('/api/session', 200, cookie)
            data = json.loads(raw)
            assert data['authenticated'] and data['demo']
            assert data['reports'] == json.loads((app / 'catalog.json').read_bytes())
            for report in data['reports']:
                _, result = request('/api/reports/' + report['id'], 200, cookie)
                assert json.loads(result)['rows'] and json.loads(result)['columns']
            request('/api/reports/not_enabled', 404, cookie)
            request('/auth/logout', 403, None, 'POST')
            request('/auth/logout', 204, cookie, 'POST')
            print('HTTP checks passed for demo and Entra configuration,', len(data['reports']), 'reports')
        finally:
            p.terminate()
            p.wait(timeout=10)


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='j365-test-') as folder:
        run(extract(Path(sys.argv[1]), Path(folder)))
