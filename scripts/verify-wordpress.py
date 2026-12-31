"""Verify the WordPress installer against the checked-out version, without extracting or executing it."""

import argparse
from hashlib import sha256
from pathlib import Path
from zipfile import BadZipFile, ZipFile

from package import PLUGIN, ROOT, SLUG, plugin_version

LIMIT = 64 * 1024 * 1024
REQUIRED = (
    f'{SLUG}.php', 'assets/js/finder.js', 'assets/js/charts.js', 'assets/js/portal.js',
    'assets/js/tables.js', 'assets/js/xlsx.js', 'assets/js/views/overview.js',
    'assets/wasm/j365-engine.wasm', 'includes/class-updater.php', 'LICENSE'
)


def verify(archive, installed=None):
    version = plugin_version()
    sources = {p.relative_to(PLUGIN).as_posix(): p for p in PLUGIN.rglob('*') if p.is_file()}
    sources['LICENSE'] = ROOT / 'LICENSE'
    if any(item not in sources for item in REQUIRED):
        raise ValueError('Incomplete local source tree')
    if archive.stat().st_size > LIMIT:
        raise ValueError('Installer exceeds the WordPress updater size limit')
    if installed and (not installed.is_dir() or installed.is_symlink()):
        raise ValueError('Pass the local directory of the installed plugin')
    with ZipFile(archive) as bundle:
        names = bundle.namelist()
        expected = {f'{SLUG}/{name}' for name in sources}
        if len(names) != len(expected) or set(names) != expected:
            raise ValueError('Unexpected folder, missing file, extra file or duplicate entry in the WordPress installer')
        for name, source in sources.items():
            member = bundle.getinfo(f'{SLUG}/{name}')
            if member.file_size != source.stat().st_size or bundle.read(member) != source.read_bytes():
                raise ValueError(f'Different installer file: {name}')
            if installed:
                target = installed / name
                if (target.is_symlink() or not target.resolve().is_relative_to(installed.resolve())
                        or not target.is_file() or target.stat().st_size != member.file_size
                        or target.read_bytes() != source.read_bytes()):
                    raise ValueError(f'Missing or different installed file: {name}')
        if installed:
            actual = {p.relative_to(installed).as_posix() for p in installed.rglob('*') if p.is_file() or p.is_symlink()}
            if actual != set(sources):
                raise ValueError('Additional files found in the local plugin directory')
    print(f'WordPress {SLUG} {version} | {len(sources)} files | SHA-256 {sha256(archive.read_bytes()).hexdigest()}')
    if installed:
        print('The local installation matches the installer.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path, help='WordPress installer for this checkout')
    parser.add_argument('--installed', type=Path, help='Optional local copy of the installed plugin directory')
    args = parser.parse_args()
    try:
        verify(args.archive, args.installed)
    except (BadZipFile, OSError, RuntimeError, ValueError) as exc:
        parser.exit(1, f'Verification failed: {exc}\n')
