#!/usr/bin/env python3
"""FMTRX artifact deployment. Python 3.6+; no Node, GitHub CLI, or sudo required."""
import argparse
from contextlib import contextmanager
import datetime
import fcntl
import getpass
import gzip
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import tarfile
import urllib.error
import urllib.parse
import urllib.request
import zipfile

REPOSITORY = 'TDimi21/Fungometrics-Website'
API_ENDPOINT = 'https://app.fmtrx.com/api/'
SITE = 'https://app.fmtrx.com'
MAX_ARCHIVE = 100 * 1024 * 1024
MAX_EXPANDED = 300 * 1024 * 1024
TOKEN_FILE = Path.home() / '.config/fmtrx/deploy-token'


class Stop(Exception):
    pass


def run(args, cwd, capture=False):
    result = subprocess.run([str(arg) for arg in args], cwd=str(cwd),
                            stdout=subprocess.PIPE if capture else None,
                            universal_newlines=True)
    if result.returncode:
        raise Stop('Command failed: ' + str(args[0]) + ' ' + str(args[1]) + '. Review the output above.')
    return result.stdout.strip() if capture else None


def sha256(path):
    digest = hashlib.sha256()
    with open(str(path), 'rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def relative_file(name):
    path = PurePosixPath(name)
    if not name or path.is_absolute() or '\\' in name or '..' in path.parts or str(path) != name:
        raise Stop('Unsafe artifact path.')
    return path


def prepare_artifact(root, commit, repository):
    if not re.fullmatch('[0-9a-f]{40}', commit):
        raise Stop('A full commit SHA is required.')
    if (os.environ.get('API_ENDPOINT') != API_ENDPOINT
            or os.environ.get('VITE_API_ENDPOINT', API_ENDPOINT) != API_ENDPOINT):
        raise Stop('Production artifact must use the production API endpoint.')
    files = {}
    for path in sorted(root.rglob('*')):
        if path.is_symlink():
            raise Stop('Artifact cannot contain symbolic links.')
        if path.is_file() and path.name != 'release.json':
            files[path.relative_to(root).as_posix()] = sha256(path)
    if 'manifest.json' not in files:
        raise Stop('Frontend manifest is missing.')
    data = dict(schema=1, commit=commit, repository=repository,
                api_endpoint=API_ENDPOINT, files=files)
    (root / 'release.json').write_text(json.dumps(data, indent=2) + '\n')


class SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if urllib.parse.urlsplit(newurl).scheme != 'https':
            raise Stop('Refusing a non-HTTPS redirect.')
        redirected = super().redirect_request(req, fp, code, msg, headers, newurl)
        if urllib.parse.urlsplit(newurl).netloc != urllib.parse.urlsplit(req.full_url).netloc:
            redirected.remove_header('Authorization')
        return redirected


def request(url, token=None, binary=False):
    headers = {'User-Agent': 'FMTRX-deploy', 'Accept': 'application/vnd.github+json',
               'X-GitHub-Api-Version': '2022-11-28'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    try:
        opener = urllib.request.build_opener(SafeRedirect())
        with opener.open(urllib.request.Request(url, headers=headers), timeout=90) as response:
            data = response.read(MAX_ARCHIVE + 1)
        if len(data) > MAX_ARCHIVE:
            raise Stop('GitHub response exceeded the size limit.')
        return data if binary else json.loads(data.decode('utf-8'))
    except urllib.error.HTTPError as error:
        raise Stop('GitHub HTTP {}. Check repository access, token expiry, and Actions read permission.'.format(error.code))
    except urllib.error.URLError:
        raise Stop('Could not reach GitHub over HTTPS. No credentials were printed.')


def read_token():
    value = os.environ.get('FMTRX_GITHUB_TOKEN', '').strip()
    if value:
        return value
    if TOKEN_FILE.exists():
        if TOKEN_FILE.is_symlink() or TOKEN_FILE.stat().st_mode & 0o077:
            raise Stop('Token file must be a regular private file (chmod 600).')
        return TOKEN_FILE.read_text().strip()
    raise Stop('Run python3 scripts/deploy.py --configure-token once before deploying.')


def configure_token():
    if not sys.stdin.isatty():
        raise Stop('Configure the token in an interactive SSH terminal so input stays hidden.')
    token = getpass.getpass('GitHub token with Actions read access (hidden): ').strip()
    if not token:
        raise Stop('No token entered.')
    request('https://api.github.com/repos/' + REPOSITORY + '/actions/workflows/ci.yml', token)
    TOKEN_FILE.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    if TOKEN_FILE.is_symlink():
        raise Stop('Refusing to overwrite a symbolic link.')
    descriptor = os.open(str(TOKEN_FILE), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, 'w') as stream:
        os.fchmod(stream.fileno(), 0o600)
        stream.write(token + '\n')
    print('GitHub read access verified. Token saved outside the application, with mode 600.')


def successful_run(runs, commit):
    matches = [item for item in runs if item.get('head_sha') == commit
               and item.get('head_branch') == 'main' and item.get('event') == 'push'
               and (item.get('head_repository') or {}).get('full_name', '').lower() == REPOSITORY.lower()]
    if not matches:
        raise Stop('No main-branch CI run exists for this commit. Push it and wait for CI.')
    latest = max(matches, key=lambda item: item['id'])
    if latest.get('status') != 'completed' or latest.get('conclusion') != 'success':
        raise Stop('CI is not successful for the selected commit. Wait for or repair run {}.'.format(latest['id']))
    return latest


def download_artifact(commit, destination, token):
    base = 'https://api.github.com/repos/' + REPOSITORY
    query = urllib.parse.urlencode(dict(head_sha=commit, branch='main', event='push', per_page=100))
    data = request(base + '/actions/workflows/ci.yml/runs?' + query, token)
    workflow = successful_run(data['workflow_runs'], commit)
    data = request(base + '/actions/runs/{}/artifacts?per_page=100'.format(workflow['id']), token)
    artifacts = [item for item in data['artifacts'] if item['name'] == 'frontend-build' and not item['expired']]
    if len(artifacts) != 1:
        raise Stop('A unique, unexpired frontend-build artifact is required. Rerun CI if expired.')
    artifact = artifacts[0]
    if (artifact.get('workflow_run') or {}).get('head_sha', commit) != commit:
        raise Stop('Artifact commit does not match the selected release.')
    destination.write_bytes(request(base + '/actions/artifacts/{}/zip'.format(artifact['id']), token, binary=True))
    digest = artifact.get('digest')
    if not digest or digest != 'sha256:' + sha256(destination):
        raise Stop('Artifact SHA-256 digest is missing or does not match GitHub.')
    print('Verified GitHub artifact from successful CI run {}.'.format(workflow['id']))


def extract_artifact(archive, destination, commit):
    with zipfile.ZipFile(str(archive)) as bundle:
        files = {}
        expanded = 0
        for info in bundle.infolist():
            name = info.filename.rstrip('/') if info.is_dir() else info.filename
            relative_file(name)
            if stat.S_ISLNK(info.external_attr >> 16):
                raise Stop('Artifact contains a symbolic link.')
            expanded += info.file_size
            if expanded > MAX_EXPANDED:
                raise Stop('Artifact expands beyond the size limit.')
            if not info.is_dir():
                if name in files:
                    raise Stop('Duplicate artifact file.')
                files[name] = info
        if 'release.json' not in files:
            raise Stop('Artifact lacks release metadata. Use a CI run with the new deployment workflow.')
        metadata = json.loads(bundle.read('release.json').decode('utf-8'))
        if (metadata.get('schema') != 1 or metadata.get('commit') != commit
                or metadata.get('repository', '').lower() != REPOSITORY.lower()
                or metadata.get('api_endpoint') != API_ENDPOINT):
            raise Stop('Artifact release identity or API endpoint does not match production.')
        hashes = metadata.get('files', {})
        if set(hashes) != set(files) - {'release.json'} or 'manifest.json' not in hashes:
            raise Stop('Artifact inventory does not match its release metadata.')
        for name, expected in hashes.items():
            if name != 'manifest.json' and not name.startswith('assets/'):
                raise Stop('Unexpected frontend artifact file: ' + name)
            contents = bundle.read(files[name])
            if hashlib.sha256(contents).hexdigest() != expected:
                raise Stop('Frontend file checksum failed: ' + name)
            target = destination.joinpath(*relative_file(name).parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(contents)
            target.chmod(0o644)
        manifest = json.loads((destination / 'manifest.json').read_text())
        if 'resources/js/app.js' not in manifest:
            raise Stop('Application entry is missing from the manifest.')
        for item in manifest.values():
            for name in [item['file']] + item.get('css', []) + item.get('assets', []):
                relative_file(name)
                if name not in hashes:
                    raise Stop('Manifest references an absent asset: ' + name)
        return manifest


def database_settings(root, php):
    # Capture credentials in memory only. Never forward PHP stderr or this JSON.
    code = r"""require 'vendor/autoload.php';
$app = require 'bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
$c = Illuminate\Support\Facades\DB::connection();
$cfg = $c->getConfig();
if ($cfg['driver'] !== 'mysql') exit(2);
$tables = $c->select("SELECT ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'");
$cfg['_transactional'] = count($tables) > 0 && count(array_filter($tables, fn($t) => strtoupper($t->ENGINE ?? '') !== 'INNODB')) === 0;
echo json_encode($cfg);"""
    result = subprocess.run([php, '-r', code], cwd=str(root), stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, universal_newlines=True)
    try:
        config = json.loads(result.stdout) if result.returncode == 0 else {}
    except ValueError:
        config = {}
    if config.get('driver') != 'mysql' or not config.get('_transactional'):
        raise Stop('Automatic backup requires a reachable MySQL/MariaDB database with only InnoDB base tables. No migration was run.')
    if config.get('read') or config.get('write') or config.get('options'):
        raise Stop('Custom database topology/TLS options require a separately reviewed backup workflow. No migration was run.')
    for key in ['host', 'database', 'username', 'password', 'port', 'unix_socket']:
        if config.get(key) is not None and not isinstance(config[key], (str, int)):
            raise Stop('Unsupported database connection configuration. No migration was run.')
    if not config.get('database') or not config.get('username'):
        raise Stop('Database connection is incomplete. No migration was run.')
    return config


def mysql_option(value):
    # MySQL option-file quoting; credentials never enter process arguments.
    return '"' + str(value).replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n').replace('\r', '\\r') + '"'


def backup_database(root, php, backup, dump_binary):
    config = database_settings(root, php)
    sql = backup / 'database.sql.partial'
    with tempfile.TemporaryDirectory(prefix='fmtrx-db-') as temporary:
        credentials = Path(temporary) / 'client.cnf'
        options = {'user': config['username'], 'password': config.get('password') or '',
                   'default-character-set': config.get('charset') or 'utf8mb4'}
        if config.get('unix_socket'):
            options['socket'] = config['unix_socket']
        else:
            options.update({'host': config.get('host') or '127.0.0.1', 'port': config.get('port') or 3306})
        with open(str(credentials), 'x') as stream:
            os.fchmod(stream.fileno(), 0o600)
            stream.write('[client]\n' + ''.join(key + '=' + mysql_option(value) + '\n' for key, value in options.items()))
        with open(str(sql), 'xb') as output:
            os.fchmod(output.fileno(), 0o600)
            result = subprocess.run([dump_binary, '--defaults-extra-file=' + str(credentials),
                                     '--single-transaction', '--quick', '--skip-lock-tables',
                                     '--routines', '--events', '--triggers', '--hex-blob',
                                     '--databases', str(config['database'])], cwd=str(root),
                                    stdout=output, stderr=subprocess.PIPE)
        if result.returncode:
            raise Stop('Database dump failed. Check dump-client compatibility and backup privileges. No migration was run; partial backup retained privately.')
    # A normal successful mysqldump ends with this marker. Reject empty/truncated output.
    with open(str(sql), 'rb') as stream:
        stream.seek(max(0, sql.stat().st_size - 4096))
        if b'Dump completed on' not in stream.read():
            raise Stop('Database dump completion marker missing. No migration was run.')
    expected = sha256(sql)
    archive = backup / 'database.sql.gz'
    with open(str(archive), 'xb') as raw:
        os.fchmod(raw.fileno(), 0o600)
        with gzip.GzipFile(fileobj=raw, mode='wb') as compressed, open(str(sql), 'rb') as source:
            shutil.copyfileobj(source, compressed)
    digest = hashlib.sha256()
    with gzip.open(str(archive), 'rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    if digest.hexdigest() != expected:
        raise Stop('Database backup verification failed. No migration was run.')
    (backup / 'database-backup.json').write_text(json.dumps(dict(
        sql_sha256=expected, archive_sha256=sha256(archive), verified_at=datetime.datetime.utcnow().isoformat() + 'Z')) + '\n')
    sql.unlink()
    print('Database dump completed and compressed checksum verified: ' + str(archive), flush=True)


def preflight(root, migrate=False):
    if run(['git', 'symbolic-ref', '--short', 'HEAD'], root, True) != 'main':
        raise Stop('Deployment requires the existing main branch. No branches were switched.')
    remote = run(['git', 'remote', 'get-url', 'origin'], root, True)
    allowed = ['https://github.com/' + REPOSITORY, 'git@github.com:' + REPOSITORY]
    normalized = remote[:-4] if remote.endswith('.git') else remote
    if normalized.lower() not in [value.lower() for value in allowed]:
        raise Stop('Origin is not the expected FMTRX GitHub repository.')
    if run(['git', 'status', '--porcelain', '--untracked-files=no'], root, True):
        raise Stop('Tracked server changes exist. Preserve and review them before deploying; nothing was discarded.')
    if (root / 'storage/framework/down').exists() or (root / 'storage/framework/maintenance.php').exists():
        raise Stop('Application is already in maintenance mode. Resolve that deployment before starting another.')
    if (root / 'public/hot').exists():
        raise Stop('public/hot exists. Review the development-server marker before production deployment.')
    run(['git', 'fetch', 'origin', 'main'], root)
    current = run(['git', 'rev-parse', 'HEAD'], root, True)
    target = run(['git', 'rev-parse', 'origin/main'], root, True)
    run(['git', 'merge-base', '--is-ancestor', current, target], root)
    changes = run(['git', 'diff', '--name-only', current, target, '--', 'database/migrations'], root, True)
    if changes and not migrate:
        raise Stop('This release changes migrations. A database backup and reviewed migration deployment are required first:\n' + changes)
    tracked = set(run(['git', 'ls-files'], root, True).splitlines())
    incoming = run(['git', 'ls-tree', '-r', '--name-only', target], root, True).splitlines()
    for name in incoming:
        if name not in tracked and os.path.lexists(str(root / name)):
            raise Stop('An existing untracked server file conflicts with the release: ' + name)
    return current, target


def copy_assets(stage, build):
    for source in (stage / 'assets').rglob('*'):
        if source.is_file():
            target = build / source.relative_to(stage)
            # Never follow a pre-existing symlink inside the live build.
            if any(parent.is_symlink() for parent in [target] + list(target.parents)):
                raise Stop('Symbolic link in live build path; review before deployment.')
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(str(source), str(target))
            target.chmod(0o644)
    next_manifest = build / 'manifest.json.next'
    if next_manifest.is_symlink() or (build / 'manifest.json').is_symlink():
        raise Stop('Symbolic link in manifest path; review before deployment.')
    shutil.copyfile(str(stage / 'manifest.json'), str(next_manifest))
    next_manifest.chmod(0o644)
    os.replace(str(next_manifest), str(build / 'manifest.json'))


def verify_http(manifest, commit):
    entry = manifest['resources/js/app.js']['file']
    url = SITE + '/login/player?deployment=' + commit
    headers = {'User-Agent': 'FMTRX-deploy', 'Cache-Control': 'no-cache'}
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=30) as response:
        if response.status != 200 or entry not in response.read(2 * 1024 * 1024).decode('utf-8'):
            raise Stop('Login page did not serve the new frontend. Check web/PHP caches and document root.')
    with urllib.request.urlopen(SITE + '/build/' + entry, timeout=30) as response:
        if response.status != 200 or 'javascript' not in response.headers.get('Content-Type', '').lower():
            raise Stop('The new JavaScript asset is not being served correctly.')


# Retention deliberately has no generic delete or recursive removal operation.
APPLICATION_ARCHIVES = ('application.tar.gz', 'frontend.zip')
BACKUP_NAME = re.compile(r'^(\d{8}T\d{6}Z)-([0-9a-f]{12})$')
GIB = 1024 ** 3
MIN_FREE_BYTES = 10 * GIB
RETAIN_APPLICATION_BACKUPS = 5


def plain_directory(path):
    return stat.S_ISDIR(path.lstat().st_mode) and not any(p.is_symlink() for p in [path] + list(path.parents))


def plain_file(path):
    info = path.lstat()
    return stat.S_ISREG(info.st_mode) and info.st_nlink == 1


@contextmanager
def deployment_lock(backups):
    if any(p.is_symlink() for p in [backups] + list(backups.parents)):
        raise Stop('Backup directory must not be a symbolic link.')
    backups.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not plain_directory(backups):
        raise Stop('Backup path must be a regular directory.')
    descriptor = os.open(str(backups / '.deployment.lock'), os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    with os.fdopen(descriptor, 'a') as lock:
        info = os.fstat(lock.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise Stop('Deployment lock must be a regular, unlinked file.')
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise Stop('Another deployment/check/cleanup is already running.')
        yield


def backup_candidates(backups):
    candidates = []
    skipped = 0
    for directory in backups.iterdir():
        match = BACKUP_NAME.fullmatch(directory.name)
        if not match:
            continue
        try:
            datetime.datetime.strptime(match.group(1), '%Y%m%dT%H%M%SZ')
            if not plain_directory(directory):
                skipped += 1
                continue
            entries = list(directory.iterdir())
            # All normal backups are flat. Unknown regular files stay untouched;
            # nested directories, partials, links and special files make this ineligible.
            if any(('.partial' in p.name.lower() or p.name.lower().endswith(('.part', '.tmp', '.incomplete', '.next'))) or not plain_file(p) for p in entries):
                skipped += 1
                continue
            marker = directory / 'success.txt'
            if not marker.exists() or marker.stat().st_size > 128:
                skipped += 1
                continue
            commit = marker.read_text().strip()
            if not re.fullmatch('[0-9a-f]{40}', commit) or not commit.startswith(match.group(2)):
                skipped += 1
                continue
            candidates.append(directory)
        except (OSError, ValueError, UnicodeError):
            skipped += 1
    return sorted(candidates, key=lambda p: p.name, reverse=True), skipped


def verify_application_archives(directory):
    for name in APPLICATION_ARCHIVES:
        path = directory / name
        if not plain_file(path) or path.stat().st_size == 0:
            raise Stop('Retained application archive is missing or unsafe: ' + str(path))
    archive = directory / 'application.tar.gz'
    # Drain gzip to verify its CRC/trailer, then validate the tar structure without
    # extracting anything (archives may legitimately contain application symlinks).
    with gzip.open(str(archive), 'rb') as stream:
        while stream.read(1024 * 1024):
            pass
    with tarfile.open(str(archive), 'r|gz') as bundle:
        count = 0
        for member in bundle:
            count += 1
            if member.isfile():
                with bundle.extractfile(member) as stream:
                    while stream.read(1024 * 1024):
                        pass
        if not count:
            raise Stop('Retained application tar is empty: ' + str(archive))
    with zipfile.ZipFile(str(directory / 'frontend.zip')) as bundle:
        if not bundle.namelist() or bundle.testzip() is not None:
            raise Stop('Retained frontend ZIP is empty or corrupt: ' + str(directory))


def prune_application_backups(backups, dry_run=False, report=None):
    # Caller holds deployment_lock. Every deletion below is explicitly allowlisted.
    report = report if report is not None else {}
    report.update(retained=0, removed=0, recovered=0, skipped=0, planned=0, planned_bytes=0)
    if not plain_directory(backups):
        raise Stop('Unsafe backup directory; cleanup stopped.')
    candidates, report['skipped'] = backup_candidates(backups)
    retained = candidates[:RETAIN_APPLICATION_BACKUPS]
    report['retained'] = len(retained)
    # Never fall back to an older archive when a newest retained pair is missing.
    for directory in retained:
        verify_application_archives(directory)
    if len(retained) < RETAIN_APPLICATION_BACKUPS:
        return report
    for directory in candidates[RETAIN_APPLICATION_BACKUPS:]:
        # Recheck eligibility immediately before deletion under the same lock.
        eligible, _ = backup_candidates(backups)
        if directory not in eligible:
            report['skipped'] += 1
            continue
        descriptor = os.open(str(directory), os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            for name in APPLICATION_ARCHIVES:
                try:
                    info = os.stat(name, dir_fd=descriptor, follow_symlinks=False)
                except FileNotFoundError:
                    continue  # Already pruned: repeated cleanup is harmless.
                if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
                    raise Stop('Backup changed during cleanup; remaining files preserved.')
                report['planned'] += 1
                report['planned_bytes'] += info.st_size
                print(('Would remove: ' if dry_run else 'Removing: ') + str(directory / name))
                if not dry_run:
                    # Relative to the opened directory, never a symlink destination.
                    os.unlink(name, dir_fd=descriptor)
                    report['removed'] += 1
                    report['recovered'] += getattr(info, 'st_blocks', 0) * 512
        finally:
            os.close(descriptor)
    return report


def storage_report(backups, status, report, dry_run=False):
    usage = shutil.disk_usage(str(backups))
    percent = 100.0 * usage.used / usage.total if usage.total else 0
    print('Deployment status: ' + status)
    print('Application backups retained: {} newest eligible successful deployments; {} ineligible directories skipped.'.format(report.get('retained', 0), report.get('skipped', 0)))
    print('Application archives removed: {}'.format(report.get('removed', 0)))
    print('Database backups preserved: ALL (cleanup never targets database files or verification metadata).')
    print('Storage recovered: {:.2f} GiB'.format(report.get('recovered', 0) / GIB))
    if dry_run:
        print('Dry run: would remove {} application archives ({:.2f} GiB file bytes); nothing deleted.'.format(report.get('planned', 0), report.get('planned_bytes', 0) / GIB))
    print('Available disk space: {:.2f} GiB; disk usage: {:.1f}%'.format(usage.free / GIB, percent))
    if percent > 85:
        print('WARNING: Disk usage exceeds 85%. Review storage before the next deployment.', file=sys.stderr)


def finish_retention(backups, status, dry_run=False):
    report = {}
    completed = True
    try:
        prune_application_backups(backups, dry_run=dry_run, report=report)
    except (Exception, KeyboardInterrupt) as error:
        # Post-success cleanup cannot turn a verified deployment into a failure.
        completed = False
        print('WARNING: Application backup cleanup stopped; remaining backups preserved. ' + str(error), file=sys.stderr)
    try:
        storage_report(backups, status, report, dry_run=dry_run)
    except Exception as error:
        completed = False
        print('WARNING: Storage reporting unavailable: ' + str(error), file=sys.stderr)
    return completed


def tree_bytes(root, excludes=()):
    total = 0
    if not root.exists():
        return 0
    if root.is_symlink():
        raise Stop('Cannot safely estimate a symbolic-linked application tree: ' + str(root))
    def scan_error(error):
        raise Stop('Cannot estimate deployment space: ' + str(error))
    for parent, directories, files in os.walk(str(root), followlinks=False, onerror=scan_error):
        parent = Path(parent)
        directories[:] = [name for name in directories if not (parent / name).is_symlink()
                          and (parent / name).relative_to(root).as_posix() not in excludes]
        for name in files:
            path = parent / name
            info = path.lstat()
            if stat.S_ISREG(info.st_mode):
                total += info.st_size
    return total


def require_deployment_space(root, backups, migrate=False):
    # Conservative estimates: tar can be incompressible, vendor is replaced by
    # Composer, and SQL + compressed SQL coexist during verification. Historical
    # compressed dumps use a 4x expansion allowance; never assume <4 GiB SQL.
    application = tree_bytes(root, ('node_modules', 'vendor', '.git', 'storage/logs',
                                   'storage/framework/cache', 'storage/framework/sessions', 'storage/framework/views'))
    sql = 4 * GIB
    if migrate:
        for directory in backups.iterdir():
            if not BACKUP_NAME.fullmatch(directory.name) or not plain_directory(directory):
                continue
            for name, multiplier in [('database.sql.partial', 1), ('database.sql.gz', 4)]:
                path = directory / name
                if path.exists() and plain_file(path):
                    sql = max(sql, path.stat().st_size * multiplier)
    backup_need = int(application * 1.1) + 2 * MAX_ARCHIVE + MAX_EXPANDED + (int(sql * 2.1) if migrate else 0)
    workspace_need = 2 * tree_bytes(root / 'vendor') + MAX_EXPANDED + 2 * GIB
    devices = {}
    for path, estimate in [(backups, backup_need), (root, workspace_need)]:
        device = path.stat().st_dev
        previous = devices.get(device, (path, 0))
        devices[device] = (previous[0], previous[1] + estimate)
    for path, estimate in devices.values():
        required = max(MIN_FREE_BYTES, estimate)
        available = shutil.disk_usage(str(path)).free
        if available < required:
            raise Stop('Insufficient disk space on {}: available {:.2f} GiB; required {:.2f} GiB. '
                       'Free storage or expand the disk, then retry. Preview eligible application cleanup with '
                       '--cleanup-backups --dry-run. Never remove database backups. No production code, maintenance mode, or migrations were changed.'.format(path, available / GIB, required / GIB))


def deploy(args):
    root = Path(args.app_dir).resolve()
    if run(['git', 'rev-parse', '--show-toplevel'], root, True) != str(root):
        raise Stop('--app-dir must point to the application repository root.')
    backups = Path.home() / 'fmtrx-deploy-backups'
    if root == backups.resolve() or root in backups.resolve().parents:
        raise Stop('Backups must be outside the application directory.')
    with deployment_lock(backups):
        migrate = getattr(args, 'migrate', False)
        require_deployment_space(root, backups, migrate=migrate)
        current, target = preflight(root, migrate=migrate)
        php = args.php or ('/opt/plesk/php/8.2/bin/php' if Path('/opt/plesk/php/8.2/bin/php').exists() else shutil.which('php'))
        composer = args.composer or ('/usr/local/psa/var/modules/composer/composer.phar' if Path('/usr/local/psa/var/modules/composer/composer.phar').exists() else shutil.which('composer'))
        if not php or not composer:
            raise Stop('PHP and Composer are required. Node is not required.')
        php = str(Path(php).resolve())
        composer = str(Path(composer).resolve())
        if int(run([php, '-r', 'echo PHP_VERSION_ID;'], root, True)) < 80200:
            raise Stop('This release requires PHP 8.2 or newer.')
        dump_binary = None
        if migrate:
            dump_binary = shutil.which('mariadb-dump') or shutil.which('mysqldump')
            if not dump_binary:
                raise Stop('Migration deployment requires mariadb-dump or mysqldump. Nothing changed.')
            database_settings(root, php)
        composer_version = run([php, composer, '--version', '--no-plugins'], root, True)
        if not re.search(r'Composer version 2\.', composer_version):
            raise Stop('Composer 2 PHP script/PHAR required; a shell shim or Composer 1 cannot be used. Pass --composer with the real PHAR path.')
        token = read_token()
        with tempfile.TemporaryDirectory(prefix='fmtrx-preflight-', dir=str(backups)) as temporary:
            temporary = Path(temporary)
            archive = temporary / 'frontend.zip'
            download_artifact(target, archive, token)
            stage = temporary / 'frontend'
            manifest = extract_artifact(archive, stage, target)
            # Validate the target lockfile on this server before maintenance/code changes.
            for name in ['composer.json', 'composer.lock']:
                (temporary / name).write_text(run(['git', 'show', target + ':' + name], root, True) + '\n')
            run([php, composer, 'install', '--dry-run', '--no-dev', '--no-scripts', '--no-plugins', '--no-interaction'], temporary)
            print('Preflight passed for {}. {} No npm build will run.'.format(target, 'Database backup and migrations requested.' if migrate else 'No migrations will run.'), flush=True)
            if args.check:
                return
            require_deployment_space(root, backups, migrate=migrate)
            backup = backups / (datetime.datetime.utcnow().strftime('%Y%m%dT%H%M%SZ') + '-' + target[:12])
            backup.mkdir(mode=0o700)
            (backup / 'deployed-commit.txt').write_text(current + '\n')
            (backup / 'target-commit.txt').write_text(target + '\n')
            print('Backing up to {}. This may take a few minutes.'.format(backup), flush=True)
            # Explicit private mode, including secrets inside .env; never place this in public/.
            with open(str(backup / 'application.tar.gz'), 'xb') as output:
                os.fchmod(output.fileno(), 0o600)
                result = subprocess.run(['tar', '--exclude=./node_modules', '--exclude=./vendor', '--exclude=./.git', '--exclude=./storage/logs', '--exclude=./storage/framework/cache', '--exclude=./storage/framework/sessions', '--exclude=./storage/framework/views', '-czf', '-', '.'], cwd=str(root), stdout=output)
            if result.returncode:
                raise Stop('Application backup failed. Live code has not changed.')
            run(['gzip', '-t', str(backup / 'application.tar.gz')], root)
            shutil.copyfile(str(archive), str(backup / 'frontend.zip'))
            # Recheck local edits after the potentially lengthy build download/backup.
            if run(['git', 'rev-parse', 'HEAD'], root, True) != current or run(['git', 'status', '--porcelain', '--untracked-files=no'], root, True):
                raise Stop('Working tree changed during preparation. No live update performed.')
            maintenance_started = False
            try:
                run([php, 'artisan', 'down'], root)
                maintenance_started = True
                if migrate:
                    backup_database(root, php, backup, dump_binary)
                run(['git', 'merge', '--ff-only', target], root)
                run([php, composer, 'install', '--no-dev', '--prefer-dist', '--no-interaction', '--optimize-autoloader'], root)
                run([php, composer, 'check-platform-reqs', '--no-dev'], root)
                if migrate:
                    run([php, 'artisan', 'config:clear'], root)
                    run([php, 'artisan', 'migrate', '--force', '--no-interaction'], root)
                copy_assets(stage, root / 'public/build')
                for command in ['route:clear', 'config:cache', 'view:cache', 'queue:restart', 'up']:
                    run([php, 'artisan', command], root)
                verify_http(manifest, target)
            except (Exception, KeyboardInterrupt):
                if maintenance_started:
                    subprocess.run([php, 'artisan', 'down'], cwd=str(root))
                    print('STOP: deployment failed. Maintenance mode requested. Backup: {}. Previous commit: {}. Do not reset/delete server files.'.format(backup, current), file=sys.stderr)
                raise
            (backup / 'success.txt').write_text(target + '\n')
            finish_retention(backups, 'SUCCESS')
            print('Deployment verified: {}. Login page and new JavaScript return HTTP 200. Test authenticated coach/player flows in your browser.'.format(target))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--app-dir', default=os.getcwd())
    parser.add_argument('--cleanup-backups', action='store_true', help='Prune only eligible older application archives under the deployment lock; no deployment.')
    parser.add_argument('--dry-run', action='store_true', help='With --cleanup-backups, verify and preview without deleting files.')
    parser.add_argument('--migrate', action='store_true', help='Explicit migration release: back up the database and run pending migrations in maintenance mode. Pause external writers/workers first.')
    parser.add_argument('--check', action='store_true', help='Download/validate release and dependencies only; do not deploy.')
    parser.add_argument('--configure-token', action='store_true', help='Save a GitHub Actions read token outside the app (hidden prompt).')
    parser.add_argument('--prepare-artifact', metavar='BUILD_DIR', help='CI only: create release metadata.')
    parser.add_argument('--commit', default=os.environ.get('GITHUB_SHA', ''))
    parser.add_argument('--repository', default=os.environ.get('GITHUB_REPOSITORY', REPOSITORY))
    parser.add_argument('--php', help='Absolute PHP CLI binary path.')
    parser.add_argument('--composer', help='Absolute Composer PHP script/PHAR path.')
    args = parser.parse_args()
    if args.dry_run and not args.cleanup_backups:
        parser.error('--dry-run requires --cleanup-backups; use --check for deployment preflight.')
    if args.cleanup_backups and (args.migrate or args.check or args.configure_token or args.prepare_artifact):
        parser.error('--cleanup-backups cannot be combined with deployment, artifact, or token actions.')
    try:
        if args.cleanup_backups:
            backups = Path.home() / 'fmtrx-deploy-backups'
            with deployment_lock(backups):
                if not finish_retention(backups, 'NOT RUN (manual cleanup)', dry_run=args.dry_run):
                    return 1
        elif args.prepare_artifact:
            prepare_artifact(Path(args.prepare_artifact), args.commit, args.repository)
        elif args.configure_token:
            configure_token()
        else:
            deploy(args)
    except KeyboardInterrupt:
        print('STOP: interrupted. If deployment had started, check maintenance mode before reopening.', file=sys.stderr)
        return 130
    except (Stop, OSError, ValueError, KeyError, TypeError, zipfile.BadZipFile) as error:
        # URLError may contain signed storage URLs; do not echo them or credentials.
        if isinstance(error, urllib.error.URLError):
            print('STOP: HTTP verification failed. Check server connectivity and the live login page.', file=sys.stderr)
        else:
            print('STOP: ' + str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
