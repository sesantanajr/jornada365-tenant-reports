"""Package the standalone service with its own web root. Run from a clean checkout after npm ci and dotnet restore."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile
import xml.etree.ElementTree as et

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'standalone'
ASSETS = ROOT / 'wordpress' / 'jornada365-tenant-portal' / 'assets'
VERSION = et.parse(SRC / 'Jornada365.csproj').findtext('.//Version')
SLUG = 'jornada365-standalone'
if not VERSION or f"define( 'J365TP_VERSION', '{VERSION}' );" not in (ASSETS.parent / 'jornada365-tenant-portal.php').read_text(encoding='utf8'):
    raise SystemExit('The standalone and plugin versions must match.')


def package():
    target = ROOT / 'dist' / f'{SLUG}-{VERSION}.zip'
    target.parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='j365-build-') as tmp:
        release = Path(tmp) / SLUG
        subprocess.run(['dotnet', 'publish', 'Jornada365.csproj', '--no-restore', '-c', 'Release', '--no-self-contained',
                        '-p:UseAppHost=false', '-p:DebugType=None', '-o', str(release)], cwd=SRC, check=True)
        web = release / 'wwwroot'
        shutil.copytree(SRC / 'UI' / 'dist', web)
        for item in ['img/tenant.svg', 'img/strata-1984.webp', 'fonts/inter-var.woff2', 'fonts/OFL-Inter.txt', 'wasm/j365-engine.wasm']:
            shutil.copy2(ASSETS / item, web / 'assets' / Path(item).name)
        shutil.copy2(ROOT / 'docs' / 'independente.md', release / 'LEIA-ME.md')
        shutil.copy2(ROOT / 'LICENSE', release / 'LICENSE')
        shutil.copy2(SRC / 'NOTICE.md', release / 'NOTICE.md')
        for file in ['index.html', 'assets/j365-engine.wasm', 'assets/tenant.svg', 'assets/inter-var.woff2']:
            if not (web / file).is_file():
                raise SystemExit('Incomplete UI: ' + file)
        if not list((web / 'assets').glob('*.js')) or not list((web / 'assets').glob('*.css')):
            raise SystemExit('Missing compiled UI')
        if any(f.suffix.lower() in {'.map', '.ts', '.tsx', '.cs', '.php', '.env', '.pdb', '.key', '.pem', '.pfx'} or
               f.name.startswith(('appsettings', '.env')) or f.is_symlink() for f in release.rglob('*')):
            raise SystemExit('Unexpected deployment file')
        catalog = subprocess.check_output(['dotnet', 'Jornada365.dll', '--catalog'], cwd=release)
        (release / 'catalog.json').write_text(json.dumps(json.loads(catalog), ensure_ascii=False, indent=2) + '\n', encoding='utf8', newline='\n')
        files = sorted(f for f in release.rglob('*') if f.is_file())
        manifest = release / 'SHA256SUMS'
        manifest.write_text(''.join(hashlib.sha256(f.read_bytes()).hexdigest() + '  ' + f.relative_to(release).as_posix() + '\n'
                                    for f in files), encoding='ascii', newline='\n')
        with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
            for file in files + [manifest]:
                name = file.relative_to(release.parent).as_posix()
                z.writestr(zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0)), file.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
        print(target)


if __name__ == '__main__':
    package()
