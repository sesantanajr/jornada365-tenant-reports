#!/usr/bin/env python3
"""Build the analysis engine and place it where the plugin loads it.

    python scripts/engine.py           build and copy
    python scripts/engine.py --check   build and fail if the committed file differs

Needs Rust with the wasm32-unknown-unknown target: rustup target add wasm32-unknown-unknown
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENGINE = ROOT / "engine"
PLACE = ROOT / "wordpress" / "jornada365-tenant-portal" / "assets" / "wasm" / "j365-engine.wasm"
TARGET = "wasm32-unknown-unknown"


def main() -> int:
    target_dir = Path(os.environ.get("CARGO_TARGET_DIR", ENGINE / "target"))
    subprocess.run(
        ["cargo", "rustc", "--release", "--locked", "--target", TARGET, "--crate-type", "cdylib"],
        cwd=ENGINE,
        check=True,
    )
    built = target_dir / TARGET / "release" / "j365_engine.wasm"
    if "--check" in sys.argv:
        if not PLACE.exists() or PLACE.read_bytes() != built.read_bytes():
            print(f"{PLACE.relative_to(ROOT)} is not what engine/ builds. Run: python scripts/engine.py")
            return 1
        print("The committed engine matches the source.")
        return 0
    PLACE.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(built, PLACE)
    print(f"{PLACE.relative_to(ROOT)}: {PLACE.stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
