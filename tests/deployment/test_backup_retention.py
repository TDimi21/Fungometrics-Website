"""Local fixture tests only; no live application or database is touched."""
import contextlib
import datetime
import gzip
import io
import os
from pathlib import Path
import stat
import sys
import tarfile
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import zipfile

from test_deploy import deploy


class RetentionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.home = Path(self.temp.name).resolve()
        self.backups = self.home / 'fmtrx-deploy-backups'
        self.backups.mkdir()

    def backup(self, day, success=True):
        name = '202612{:02d}T120000Z-{}'.format(day, 'a' * 12)
        directory = self.backups / name
        directory.mkdir()
        with tarfile.open(str(directory / 'application.tar.gz'), 'w:gz') as bundle:
            entry = tarfile.TarInfo('app/example.php')
            data = b'<?php echo "fixture";'
            entry.size = len(data)
            bundle.addfile(entry, io.BytesIO(data))
        with zipfile.ZipFile(str(directory / 'frontend.zip'), 'w') as bundle:
            bundle.writestr('manifest.json', '{}')
        (directory / 'database.sql.gz').write_bytes(gzip.compress(b'database rows'))
        (directory / 'database-backup.json').write_text('{"verification":"preserve exactly"}')
        (directory / 'custom.sql').write_bytes(b'INSERT INTO private_data VALUES (1);')
        (directory / 'verification.txt').write_text('keep me')
        if success:
            (directory / 'success.txt').write_text('a' * 40 + '\n')
        return directory

    def snapshot(self):
        return {str(p.relative_to(self.backups)): (p.read_bytes(), p.stat().st_mtime_ns, stat.S_IMODE(p.stat().st_mode))
                for p in self.backups.rglob('*') if p.is_file() and not p.is_symlink() and p.name != '.deployment.lock'}

    def cleanup(self, dry_run=False):
        with deploy.deployment_lock(self.backups):
            return deploy.prune_application_backups(self.backups, dry_run=dry_run)

    def test_only_old_application_pairs_removed_all_database_and_unknown_files_unchanged(self):
        directories = [self.backup(day) for day in range(1, 9)]
        # Sorting must use timestamps in names, not filesystem mtime.
        os.utime(str(directories[0]), (2000000000, 2000000000))
        before = self.snapshot()
        report = self.cleanup()
        self.assertEqual((5, 6), (report['retained'], report['removed']))
        after = self.snapshot()
        for name, state in before.items():
            old_archive = any(name == str(d.relative_to(self.backups) / archive)
                              for d in directories[:3] for archive in deploy.APPLICATION_ARCHIVES)
            if old_archive:
                self.assertNotIn(name, after)
            else:
                self.assertEqual(state, after[name])
        self.assertTrue(all(d.is_dir() for d in directories))
        self.assertGreater(report['recovered'], 0)
        self.assertEqual(0, self.cleanup()['removed'])
        self.assertEqual(after, self.snapshot())

    def test_incomplete_failed_partial_and_unexpected_names_are_preserved(self):
        failed = self.backup(1, success=False)
        partial = self.backup(2)
        (partial / 'database.sql.partial').write_bytes(b'partial database -- never touch')
        pending = self.backup(3)
        (pending / 'application.tar.gz.part').write_bytes(b'partial archive')
        unknown = self.backup(4)
        unknown.rename(self.backups / 'plesk-backup-do-not-touch')
        for day in range(5, 12):
            self.backup(day)
        before = self.snapshot()
        self.cleanup()
        after = self.snapshot()
        for name, value in before.items():
            if name.startswith((failed.name, partial.name, pending.name, 'plesk-backup')):
                self.assertEqual(value, after[name])

    def test_links_nested_directories_and_nonregular_files_are_not_followed(self):
        for day in range(1, 10):
            self.backup(day)
        outside = self.home / 'outside.sql'
        outside.write_bytes(b'protected data')
        first = self.backups / ('20261201T120000Z-' + 'a' * 12)
        (first / 'application.tar.gz').unlink()
        (first / 'application.tar.gz').symlink_to(outside)
        second = self.backups / ('20261202T120000Z-' + 'a' * 12)
        os.mkfifo(str(second / 'frontend.pipe'))
        third = self.backups / ('20261203T120000Z-' + 'a' * 12)
        (third / 'nested').mkdir()
        (third / 'nested/database.sql.partial').write_bytes(b'partial')
        link = self.backups / ('20261230T120000Z-' + 'b' * 12)
        link.symlink_to(first, target_is_directory=True)
        report = self.cleanup()
        self.assertEqual(2, report['removed'])
        self.assertEqual(b'protected data', outside.read_bytes())
        self.assertTrue((first / 'application.tar.gz').is_symlink())
        self.assertTrue(link.is_symlink())
        self.assertTrue((second / 'frontend.zip').exists())
        self.assertEqual(b'partial', (third / 'nested/database.sql.partial').read_bytes())

    def test_missing_or_corrupt_retained_archive_prevents_all_deletion(self):
        for kind in ['missing-tar', 'missing-zip', 'corrupt-tar', 'corrupt-zip', 'not-a-tar', 'truncated-tar', 'bad-crc-zip']:
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as sub:
                self.backups = Path(sub).resolve()
                directories = [self.backup(day) for day in range(1, 8)]
                archive = directories[-1] / ('frontend.zip' if kind.endswith('zip') else 'application.tar.gz')
                if kind.startswith('missing'):
                    archive.unlink()
                elif kind == 'truncated-tar':
                    archive.write_bytes(archive.read_bytes()[:-8])
                elif kind == 'bad-crc-zip':
                    archive.write_bytes(archive.read_bytes().replace(b'{}', b'X}', 1))
                elif kind == 'not-a-tar':
                    archive.write_bytes(gzip.compress(b'not tar data'))
                else:
                    archive.write_bytes(b'corrupt bytes')
                before = self.snapshot()
                with self.assertRaises((deploy.Stop, OSError, EOFError, tarfile.TarError, zipfile.BadZipFile)):
                    self.cleanup()
                self.assertEqual(before, self.snapshot())

    def test_dry_run_and_fewer_than_five_never_delete(self):
        for day in range(1, 5):
            self.backup(day)
        self.assertEqual(0, self.cleanup()['removed'])
        for day in range(5, 9):
            self.backup(day)
        before = self.snapshot()
        report = self.cleanup(dry_run=True)
        self.assertEqual(6, report['planned'])
        self.assertEqual(0, report['removed'])
        self.assertEqual(before, self.snapshot())

    def test_malformed_timestamp_marker_and_hard_links_preserved(self):
        for day in range(1, 9):
            self.backup(day)
        first = self.backups / ('20261201T120000Z-' + 'a' * 12)
        first.rename(self.backups / ('20261301T120000Z-' + 'a' * 12))
        second = self.backups / ('20261202T120000Z-' + 'a' * 12)
        (second / 'success.txt').write_text('not a success SHA')
        third = self.backups / ('20261203T120000Z-' + 'a' * 12)
        os.link(str(third / 'frontend.zip'), str(self.home / 'linked.zip'))
        before = self.snapshot()
        self.cleanup()
        self.assertEqual(before, self.snapshot())

    def test_root_or_lock_symlink_rejected(self):
        outside = self.home / 'outside'
        outside.mkdir()
        linked = self.home / 'linked'
        linked.symlink_to(outside, target_is_directory=True)
        with self.assertRaises(deploy.Stop), deploy.deployment_lock(linked):
            self.fail('must not enter lock')
        target = outside / 'do-not-touch'
        target.write_text('preserve')
        (self.backups / '.deployment.lock').symlink_to(target)
        with self.assertRaises(OSError), deploy.deployment_lock(self.backups):
            self.fail('must not enter lock')
        self.assertEqual('preserve', target.read_text())

    def test_manual_cleanup_uses_lock_and_does_not_deploy_or_need_credentials(self):
        for day in range(1, 8):
            self.backup(day)
        before = self.snapshot()
        argv = ['deploy.py', '--cleanup-backups', '--dry-run']
        with patch.object(Path, 'home', return_value=self.home), patch.object(sys, 'argv', argv), \
                patch.object(deploy, 'deploy') as deployment, patch.object(deploy, 'read_token') as token, \
                contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(0, deploy.main())
            deployment.assert_not_called()
            token.assert_not_called()
            with deploy.deployment_lock(self.backups):
                with contextlib.redirect_stderr(io.StringIO()):
                    self.assertEqual(1, deploy.main())
        self.assertEqual(before, self.snapshot())

    def test_dry_run_alone_or_combined_with_deployment_rejected(self):
        for flags in [['--dry-run'], ['--cleanup-backups', '--migrate'], ['--cleanup-backups', '--check']]:
            with patch.object(sys, 'argv', ['deploy.py'] + flags), contextlib.redirect_stderr(io.StringIO()):
                with self.assertRaises(SystemExit) as result:
                    deploy.main()
                self.assertEqual(2, result.exception.code)

    def test_cleanup_failure_is_warning_and_storage_report_is_still_printed(self):
        self.backup(1)
        output, errors = io.StringIO(), io.StringIO()
        usage = SimpleNamespace(total=100 * deploy.GIB, used=90 * deploy.GIB, free=10 * deploy.GIB)
        with patch.object(deploy, 'prune_application_backups', side_effect=OSError('fixture error')), \
                patch.object(deploy.shutil, 'disk_usage', return_value=usage), \
                contextlib.redirect_stdout(output), contextlib.redirect_stderr(errors):
            deploy.finish_retention(self.backups, 'SUCCESS')
        for label in ['Deployment status: SUCCESS', 'Application backups retained:', 'Application archives removed:',
                      'Database backups preserved: ALL', 'Storage recovered:', 'Available disk space:', 'disk usage:']:
            self.assertIn(label, output.getvalue())
        self.assertIn('WARNING: Application backup cleanup stopped', errors.getvalue())
        self.assertIn('exceeds 85%', errors.getvalue())


class DiskSpaceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.home = Path(self.temp.name).resolve()
        self.root = self.home / 'app'
        self.root.mkdir()
        self.backups = self.home / 'fmtrx-deploy-backups'
        self.backups.mkdir()

    def usage(self, free):
        return SimpleNamespace(total=100 * deploy.GIB, used=100 * deploy.GIB - free, free=free)

    def test_low_space_stops_before_preflight_download_maintenance_or_database(self):
        args = SimpleNamespace(app_dir=str(self.root), migrate=True)
        with patch.object(Path, 'home', return_value=self.home), \
                patch.object(deploy, 'run', return_value=str(self.root)) as command, \
                patch.object(deploy.shutil, 'disk_usage', return_value=self.usage(9 * deploy.GIB)), \
                patch.object(deploy, 'preflight') as preflight, patch.object(deploy, 'backup_database') as database:
            with self.assertRaisesRegex(deploy.Stop, 'available 9.00 GiB; required'):
                deploy.deploy(args)
            preflight.assert_not_called()
            database.assert_not_called()
            self.assertEqual(1, command.call_count)

    def test_large_application_and_sql_estimates_exceed_minimum(self):
        with patch.object(deploy, 'tree_bytes', side_effect=[12 * deploy.GIB, deploy.GIB]), \
                patch.object(deploy.shutil, 'disk_usage', return_value=self.usage(11 * deploy.GIB)):
            with self.assertRaises(deploy.Stop):
                deploy.require_deployment_space(self.root, self.backups, migrate=True)
        folder = self.backups / ('20261201T120000Z-' + 'a' * 12)
        folder.mkdir()
        # Sparse fixture avoids allocating gigabytes while exercising actual estimates.
        with open(str(folder / 'database.sql.partial'), 'wb') as stream:
            stream.truncate(8 * deploy.GIB)
        with patch.object(deploy.shutil, 'disk_usage', return_value=self.usage(12 * deploy.GIB)):
            with self.assertRaises(deploy.Stop):
                deploy.require_deployment_space(self.root, self.backups, migrate=True)
        self.assertEqual(8 * deploy.GIB, (folder / 'database.sql.partial').stat().st_size)

    def test_ten_gib_floor_allows_small_nonmigration_and_large_space_allows_migration(self):
        with patch.object(deploy.shutil, 'disk_usage', return_value=self.usage(10 * deploy.GIB)):
            deploy.require_deployment_space(self.root, self.backups)
        with patch.object(deploy.shutil, 'disk_usage', return_value=self.usage(30 * deploy.GIB)):
            deploy.require_deployment_space(self.root, self.backups, migrate=True)

    def test_separate_application_filesystem_is_checked(self):
        original_stat = Path.stat
        def device(path, *args, **kwargs):
            if not args and not kwargs and path in [self.root, self.backups]:
                return SimpleNamespace(st_dev=1 if path == self.root else 2)
            return original_stat(path, *args, **kwargs)
        def usage(path):
            return self.usage((5 if Path(path) == self.root else 50) * deploy.GIB)
        with patch.object(deploy, 'tree_bytes', return_value=0), \
                patch.object(Path, 'stat', device), patch.object(deploy.shutil, 'disk_usage', side_effect=usage):
            with self.assertRaisesRegex(deploy.Stop, 'available 5.00 GiB'):
                deploy.require_deployment_space(self.root, self.backups)

    def test_unreadable_application_tree_blocks_estimate(self):
        def unreadable(*args, **kwargs):
            kwargs['onerror'](PermissionError('fixture unreadable directory'))
            return iter([])
        with patch.object(deploy.os, 'walk', side_effect=unreadable):
            with self.assertRaisesRegex(deploy.Stop, 'Cannot estimate deployment space'):
                deploy.require_deployment_space(self.root, self.backups)
