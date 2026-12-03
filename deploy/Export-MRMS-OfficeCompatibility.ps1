[CmdletBinding()]
param(
    [ValidatePattern('^[a-zA-Z0-9_][a-zA-Z0-9_-]*@[a-zA-Z0-9.-]+$')]
    [string] $SshTarget = 'backend@192.168.128.139',
    [string] $OutputDirectory = $PWD.Path
)
$ErrorActionPreference = 'Stop'
$OutputDirectory = (Resolve-Path -LiteralPath $OutputDirectory).Path
$Zip = Join-Path $OutputDirectory ('MRMS-Office-Compatibility-{0}.zip' -f [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss'))
if (Test-Path -LiteralPath $Zip) { throw "The output archive already exists at $Zip" }
$Remote = (& ssh $SshTarget 'mktemp -d /tmp/mrms-office-export.XXXXXXXXXX' | Select-Object -Last 1)
if ($LASTEXITCODE -ne 0 -or $Remote -notmatch '^/tmp/mrms-office-export\.[a-zA-Z0-9]+$') {
    throw 'Could not create the private export directory over SSH.'
}

$Python = @'
import hashlib
import json
import os
import re
import stat
import subprocess
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

app = Path('/home/backend/mieszko-mrms-v2')
release = Path('/home/backend/mrms-auth-release-20261203-164900')
commit = '2a2c97e8f2e72618c65f4094a661d018cc74fbf9'
roots = ('src', 'migrations', 'sql', 'automation', 'scripts')
top = {'package.json', 'package-lock.json', 'next.config.ts', 'next.config.js',
       'next.config.mjs', 'tsconfig.json', 'drizzle.config.ts', 'schema.sql',
       'postcss.config.mjs', 'tailwind.config.ts'}
extensions = {'.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.css', '.scss',
              '.sql', '.py', '.sh', '.toml', '.json', '.yaml', '.yml'}
private = re.compile(
    r'(^|[._-])(?:credentials?|secrets?|passwords?|tokens?|sessions?|dumps?|backups?|'
    r'logs?|private|certificates?|certs?|keys?|customer[s]?|data|fixtures?|'
    r'archives?|runtime|storage|uploads?|exports?)([._-]|$)', re.I)
# Reject suspicious literals and SQL data dumps. Keep arbitrary data files out of the input set.
secret = re.compile(r"""(?ix)
    -----BEGIN\ [^-]*(?:PRIVATE\ KEY|CERTIFICATE)-----
    |\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|https?)://[^\s/@:'"]+:[^\s/@'"]+@
    |\b(?:gh[pousr]_[a-z0-9]{20,}|github_pat_[a-z0-9_]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16})
    |\beyJ[a-z0-9_-]+\.eyJ[a-z0-9_-]+\.[a-z0-9_-]+
    |\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|session[_-]?token|authorization)
      ["']?\s*[:=]\s*["'][^"'\r\n]{4,}["']
    |\b(?:bearer|basic)\s+[a-z0-9+/_.=-]{16,}
""")
sql_data = re.compile(r'(?i)\bCOPY\b[^;]+\bFROM\s+stdin\b|\bINSERT\s+INTO\b[^;]+\bVALUES\s*\(')
db_dump = re.compile(r'(?im)^\s*--.*(?:database dump|dumped (?:by|from))')

def excluded_directory(root, name):
    if name.startswith('.') or name in {'node_modules', '__pycache__', 'downloads', 'systemd.local'}:
        return True
    if root == 'src' and name not in {'fixtures', 'uploads', 'archives', 'customer-data', 'runtime'}:
        return False
    return bool(private.search(name))

def candidates():
    for name in sorted(top):
        path = app / name
        if path.exists() or path.is_symlink():
            yield path
    for root in roots:
        directory = app / root
        if directory.is_symlink():
            yield directory
            continue
        for current, dirs, files in os.walk(directory, followlinks=False):
            for name in sorted(dirs):
                path = Path(current) / name
                if not excluded_directory(root, name) and path.is_symlink():
                    yield path
            dirs[:] = sorted(name for name in dirs if not excluded_directory(root, name) and
                             not (Path(current) / name).is_symlink())
            for name in sorted(files):
                path = Path(current) / name
                if (name.startswith('.') or private.search(name)) and path.suffix in extensions:
                    # Distinguish known source such as session.ts from loose data files.
                    if not (root == 'src' and path.suffix in {'.ts', '.tsx', '.js', '.jsx'}
                            and not name.startswith('.')):
                        continue
                if path.suffix not in extensions:
                    continue
                if path.suffix in {'.json', '.toml', '.yml', '.yaml'}:
                    if root != 'migrations' or not (
                        re.fullmatch(r'[0-9]{4}_snapshot\.json', name) or name == '_journal.json'
                    ):
                        continue
                yield path

if not app.is_dir() or app.is_symlink() or not release.is_dir():
    raise SystemExit('The installed MRMS or tested release directory is unavailable.')
if subprocess.check_output(['git', '-C', str(release), 'rev-parse', 'HEAD'], text=True).strip() != commit:
    raise SystemExit('The verified release directory does not match the tested commit.')
tree = subprocess.check_output(['git', '-C', str(release), 'ls-tree', '-r', '-z', commit])
tracked = {}
for entry in tree.split(b'\0'):
    if entry:
        meta, name = entry.split(b'\t', 1)
        mode, kind, digest = meta.split()
        if kind == b'blob' and mode in (b'100644', b'100755'):
            tracked[os.fsdecode(name)] = digest.decode()

records = []
total = 0
with ZipFile(sys.argv[1], 'x', ZIP_DEFLATED, compresslevel=6) as archive:
    for path in candidates():
        name = path.relative_to(app).as_posix()
        mode = path.lstat().st_mode
        if not stat.S_ISREG(mode):
            records.append({'path': name, 'omitted': 'symlink or special file'})
            continue
        if path.stat().st_size > 8 * 1024 * 1024:
            records.append({'path': name, 'omitted': 'source exceeds size limit'})
            continue
        content = path.read_bytes()
        blob = hashlib.sha1(f'blob {len(content)}\0'.encode() + content).hexdigest()
        if tracked.get(name) == blob:
            continue
        try:
            source = content.decode('utf-8-sig')
        except UnicodeError:
            records.append({'path': name, 'omitted': 'non-UTF-8 content'})
            continue
        if (any(ord(ch) < 32 and ch not in '\r\n\t' for ch in source)
                or secret.search(source)
                or (path.suffix == '.sql' and (db_dump.search(source) or sql_data.search(source)))):
            records.append({'path': name, 'omitted': 'possible private data or credential'})
            continue
        total += len(content)
        if total > 60 * 1024 * 1024:
            raise SystemExit('Office source exceeded the export size limit.')
        archive.writestr('office-source/' + name, content)
        records.append({'path': name, 'sha256': hashlib.sha256(content).hexdigest(),
                        'change': 'modified' if name in tracked else 'office-only'})

    if not any('sha256' in record for record in records):
        raise SystemExit('No exportable differences were found. Verify the installed directory.')
    archive.writestr('manifest.json', json.dumps({'tested_commit': commit, 'files': records}, indent=2) + '\n')
print(f'Exported {sum("sha256" in rec for rec in records)} files; '
      f'{sum("omitted" in rec for rec in records)} candidates withheld. See manifest.json.')
'@

try {
    $Python | & ssh $SshTarget "umask 077 && python3 - '$Remote/office-source.zip'"
    if ($LASTEXITCODE -ne 0) { throw "Office source collection failed (SSH exit $LASTEXITCODE)." }

    & scp "${SshTarget}:${Remote}/office-source.zip" "$Zip.part"
    if ($LASTEXITCODE -ne 0) { throw "Office source download failed (SCP exit $LASTEXITCODE)." }
    Move-Item -LiteralPath "$Zip.part" -Destination $Zip
    Write-Host "Review the archive contents and attach $Zip to the MRMS conversation."
} finally {
    if (Test-Path -LiteralPath "$Zip.part") { Remove-Item -LiteralPath "$Zip.part" -Force }
    & ssh $SshTarget "rm -f -- '$Remote/office-source.zip' && rmdir -- '$Remote'" | Out-Null
}
