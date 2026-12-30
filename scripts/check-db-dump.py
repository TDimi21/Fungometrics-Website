#!/usr/bin/env python3
"""Read-only dump diagnostic. No deployment, migrations, or maintenance changes."""
import importlib.util
import os
from pathlib import Path
import shutil
import subprocess
import tempfile


def main():
    root = Path.cwd()
    spec = importlib.util.spec_from_file_location('fmtrx_deploy', str(root / 'scripts/deploy.py'))
    deploy = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(deploy)
    php = '/opt/plesk/php/8.2/bin/php' if Path('/opt/plesk/php/8.2/bin/php').exists() else shutil.which('php')
    binary = shutil.which('mariadb-dump') or shutil.which('mysqldump')
    if not php or not binary:
        print('PHP and a database dump client are required.')
        return 1
    cfg = deploy.database_settings(root, php)
    options = {'user': cfg['username'], 'password': cfg.get('password') or '', 'default-character-set': cfg.get('charset') or 'utf8mb4'}
    if cfg.get('unix_socket'):
        options['socket'] = cfg['unix_socket']
    else:
        options.update(host=cfg.get('host') or '127.0.0.1', port=cfg.get('port') or 3306)
    with tempfile.TemporaryDirectory(prefix='fmtrx-dump-check-') as temporary:
        path = Path(temporary) / 'client.cnf'
        with open(str(path), 'x') as stream:
            os.fchmod(stream.fileno(), 0o600)
            stream.write('[client]\n' + ''.join(key + '=' + deploy.mysql_option(value) + '\n' for key, value in options.items()))
        result = subprocess.run([binary, '--defaults-extra-file=' + str(path), '--single-transaction', '--quick', '--skip-lock-tables', '--routines', '--events', '--triggers', '--hex-blob', '--databases', cfg['database']], cwd=str(root), stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    message = result.stderr.decode('utf-8', errors='replace')
    for secret in sorted({str(cfg.get(key) or '') for key in ['password', 'username', 'database', 'host', 'unix_socket']}, key=len, reverse=True):
        if secret:
            message = message.replace(secret, '[redacted]')
    print('Dump check exit code:', result.returncode)
    print(message.strip() or 'No dump-client error reported.')
    print('This was a read-only diagnostic; no usable backup was saved and no deployment ran.')
    return int(result.returncode != 0)


if __name__ == '__main__':
    raise SystemExit(main())
