import hashlib
import importlib.util
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

DEPLOY = Path(__file__).resolve().parents[2] / 'deploy'


def load(file):
    spec = importlib.util.spec_from_file_location(file, DEPLOY / f'{file}.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


compatibility = load('check-mrms-compatibility')
nginx = load('prepare-mrms-nginx')
SITE = """server {
    listen 8444 ssl;
    listen [::]:8444 ssl;
    ssl_certificate /etc/ssl/certs/mrms.pem;
    ssl_certificate_key /etc/ssl/private/mrms.key;
    satisfy all;
    allow 192.168.128.0/24;
    deny all;
    auth_basic "Office";
    auth_basic_user_file /etc/nginx/mrms.htpasswd;
    location / {
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_pass http://127.0.0.1:3200;
    }
}
"""


class CompatibilityTest(unittest.TestCase):
    def setUp(self):
        workspace = tempfile.TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        self.root = Path(workspace.name)
        self.installed = self.root / 'installed'
        self.release = self.root / 'release'
        self.installed.mkdir()
        for route in compatibility.OFFICE_ROUTES:
            path = self.release / 'src/app' / route
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text('// reviewed route\n')

    def test_standalone_directory_and_matching_office_review(self):
        path = 'src/app/adm-order/page.tsx'
        office_file = self.installed / path
        office_file.parent.mkdir(parents=True)
        office_file.write_text('// installed route\n')
        manifest = self.release / 'deploy/mrms-office-review.json'
        manifest.parent.mkdir()
        manifest.write_text(json.dumps({'files': {path: {
            'installed_sha256': hashlib.sha256(office_file.read_bytes()).hexdigest(),
            'release_sha256': hashlib.sha256((self.release / path).read_bytes()).hexdigest(),
        }}}))

        compatibility.check(self.installed, self.release)
        office_file.write_text('// unexpected office edit\n')
        with self.assertRaisesRegex(SystemExit, 'No reviewed merge'):
            compatibility.check(self.installed, self.release)

    def test_only_the_verified_login_field_can_replace_a_withheld_file(self):
        path = 'src/app/login/password-input.tsx'
        local = self.installed / path
        updated = self.release / path
        for target in (local, updated):
            target.parent.mkdir(parents=True)
        local.write_text('withheld office login field')
        updated.write_text('verified release login field')
        manifest = self.release / 'deploy/mrms-office-review.json'
        manifest.parent.mkdir()
        manifest.write_text(json.dumps({'files': {path: {
            'release_sha256': hashlib.sha256(updated.read_bytes()).hexdigest(),
            'verified_replacement': True,
        }}}))

        compatibility.check(self.installed, self.release)
        updated.write_text('unreviewed change')
        with self.assertRaisesRegex(SystemExit, 'No reviewed merge'):
            compatibility.check(self.installed, self.release)

    def test_missing_route_and_untracked_download_are_blocked(self):
        missing = 'src/app/api/adm-order/pdf/route.ts'
        (self.release / missing).unlink()
        unexpected = self.installed / 'public/local-report.xlsx'
        unexpected.parent.mkdir()
        unexpected.write_bytes(b'test fixture')

        with self.assertRaises(SystemExit) as failure:
            compatibility.check(self.installed, self.release)
        self.assertIn(f'Missing required office route: {missing}', str(failure.exception))
        self.assertIn('No reviewed merge for installed file: public/local-report.xlsx', str(failure.exception))

    def test_guest_probes_include_file_downloads_and_pages(self):
        output = subprocess.check_output(['python3', str(DEPLOY / 'check-mrms-compatibility.py'), 'probes'], text=True)
        self.assertEqual(len(output.splitlines()), 22)
        self.assertIn('401 /api/reports/downloader/123/zip\n', output)
        self.assertIn('303 /adm-order/history\n', output)


class NginxTest(unittest.TestCase):
    def test_conf_keeps_auth_tls_and_acl_and_overwrites_client_headers(self):
        output = nginx.prepare(SITE)
        for line in ('auth_basic "Office";', 'auth_basic_user_file /etc/nginx/mrms.htpasswd;',
                     'ssl_certificate /etc/ssl/certs/mrms.pem;', 'satisfy all;', 'allow 192.168.128.0/24;', 'deny all;',
                     'proxy_pass http://127.0.0.1:3200;', 'proxy_set_header Authorization "";',
                     'proxy_set_header X-Forwarded-For $realip_remote_addr;'):
            self.assertIn(line, output)
        self.assertEqual(output.count('proxy_set_header Host '), 1)
        self.assertNotIn('$proxy_add_x_forwarded_for', output)
        self.assertEqual(nginx.prepare(output), output)

    def test_satisfy_any_and_unreviewed_request_policies_are_blocked(self):
        for changed in (
            SITE.replace('satisfy all;', 'satisfy any;'),
            SITE.replace('location / {', 'location / {\n        satisfy any;'),
            SITE.replace('location / {', 'location / {\n        include /etc/nginx/private.conf;'),
        ):
            with self.subTest(config=changed), self.assertRaises(ValueError):
                nginx.prepare(changed)

    def test_original_upstream_second_listener_and_basic_off_are_blocked(self):
        for changed in (
            SITE.replace('3200', '3100'),
            SITE.replace('listen [::]:8444 ssl;', 'listen [::]:8443 ssl;'),
            SITE.replace('auth_basic "Office";', 'auth_basic off;'),
        ):
            with self.subTest(config=changed), self.assertRaises(ValueError):
                nginx.prepare(changed)


class ExportTest(unittest.TestCase):
    def test_exports_changed_source_and_withholds_sensitive_files(self):
        provision = (DEPLOY / 'Export-MRMS-OfficeCompatibility.ps1').read_text()
        python = provision.split("$Python = @'\n", 1)[1].split("\n'@", 1)[0]
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            app, release = root / 'installed', root / 'verified'
            app.mkdir()
            release.mkdir()
            (release / 'package.json').write_text('{}')
            subprocess.run(['git', 'init', '-q', str(release)], check=True)
            subprocess.run(['git', '-C', str(release), 'add', 'package.json'], check=True)
            subprocess.run(['git', '-C', str(release), '-c', 'user.name=MRMS Test',
                            '-c', 'user.email=mrms@example.test', 'commit', '-qm', 'fixture'], check=True)
            commit = subprocess.check_output(['git', '-C', str(release), 'rev-parse', 'HEAD'], text=True).strip()
            for name, contents in {
                'package.json': '{}',
                'src/app/data-quality/example.ts': 'export const officeModule = true;',
                'src/services/example.ts': 'export const folder = process.env.REPORT_ARCHIVE;',
                'src/exposed.ts': 'const password = "example-private-value";',
                'src/db/current.sql': 'INSERT INTO test VALUES (123);',
                '.env': 'PASSWORD=example-private-value',
                'src/session.json': '{"cookie":"example-session"}',
                'automation/config.local.json': '{"password":"example-private-value"}',
                'src/uploads/sample.csv': 'example,business,data',
            }.items():
                source = app / name
                source.parent.mkdir(parents=True, exist_ok=True)
                source.write_text(contents)
            (app / 'src/link.ts').symlink_to(app / '.env')
            python = (python.replace('/home/backend/mieszko-mrms-v2', str(app))
                      .replace('/home/backend/mrms-auth-release-20261203-164900', str(release))
                      .replace('2a2c97e8f2e72618c65f4094a661d018cc74fbf9', commit))
            zip_path = root / 'export.zip'
            subprocess.run(['python3', '-', str(zip_path)], input=python, text=True, check=True, capture_output=True)
            with ZipFile(zip_path) as archive:
                self.assertEqual(set(archive.namelist()), {
                    'manifest.json', 'office-source/src/app/data-quality/example.ts',
                    'office-source/src/services/example.ts',
                })
                manifest = json.loads(archive.read('manifest.json'))
                self.assertEqual(sum('omitted' in item for item in manifest['files']), 3)


class RollbackTest(unittest.TestCase):
    def test_activation_failure_restores_only_mrms(self):
        script = (DEPLOY / 'deploy-mrms-authentication.sh').read_text()
        rollback = script.split('\nrollback() {', 1)[1].split("\ntrap rollback EXIT", 1)[0]
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'app').mkdir()
            (root / 'backup/application').mkdir(parents=True)
            (root / 'app/version').write_text('failed')
            (root / 'backup/application/version').write_text('previous')
            for file in ('nginx.conf', 'unit.conf', 'auth.env'):
                (root / 'backup' / file).write_text('original ' + file)
                (root / file).write_text('staged ' + file)

            harness = """
set -Eeuo pipefail
cd "$1"
phase='Verify HTTPS'
backup="$PWD/backup"
stage="$PWD/stage"
app="$PWD/app"
previous="$backup/application"
config_path="$PWD/nginx.conf"
drop="$PWD/unit.conf"
runtime_env="$PWD/auth.env"
service=mieszko-mrms-web.service
smoke_pid=
swapped=1
nginx_changed=1
drop_changed=1
sudo() {
  case "$1" in
    systemctl|nginx) printf '%s\\n' "$*" >> actions;;
    *) "$@";;
  esac
}
rollback() {""" + rollback + """
trap rollback EXIT
exit 7
"""
            result = subprocess.run(['bash', '-c', harness, 'test', str(root)], text=True, capture_output=True)
            self.assertEqual(result.returncode, 7, result.stderr)
            self.assertIn('Verify HTTPS', result.stderr)
            self.assertEqual((root / 'app/version').read_text(), 'previous')
            self.assertEqual((root / 'backup/failed-release/version').read_text(), 'failed')
            self.assertEqual((root / 'nginx.conf').read_text(), 'original nginx.conf')
            self.assertEqual((root / 'unit.conf').read_text(), 'original unit.conf')
            self.assertEqual((root / 'auth.env').read_text(), 'original auth.env')
            self.assertEqual((root / 'actions').read_text().splitlines(), [
                'systemctl daemon-reload', 'systemctl restart mieszko-mrms-web.service',
                'nginx -t', 'systemctl reload nginx',
            ])


if __name__ == '__main__':
    unittest.main()
