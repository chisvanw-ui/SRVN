#!/usr/bin/env python3
"""
Builds clean, downloadable source-code handoff archives inside public/downloads/
for continuing Sunrise Business OS development in ChatGPT / local IDEs.

Produces:
  1. public/downloads/sunrise-business-os-code-only.zip
     Lightweight bundle (source, config, Firestore schema/rules, docs, PWA icons,
     logo, CHATGPT_HANDOFF.md) — ideal for direct upload to ChatGPT.
  2. public/downloads/sunrise-business-os-full-source.zip
     Full runnable source including src/assets/images/ and referenced files in
     public/assets/aistudio/.

Never includes build/test/emulator outputs, known credential/private-key files,
real .env files, symlinks, public/downloads recursively, or unreferenced media.
The public Firebase web config and package-lock.json remain in both archives.
"""

from __future__ import annotations

import json
import os
import posixpath
import re
import stat
import tempfile
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

EXCLUDE_DIRS = {
    "node_modules",
    "dist",
    "build",
    "coverage",
    ".git",
    ".aistudio",
    ".firebase",
    ".cache",
    "test-results",
    "playwright-report",
    "__pycache__",
    ".venv",
    "venv",
    ".ssh",
    ".aws",
    ".azure",
    ".docker",
    ".gnupg",
    ".gcloud",
    ".kube",
    ".secrets",
    "secrets",
    ".credentials",
    "credentials",
}

PUBLIC_ASSET_ALLOWLIST = json.loads((ROOT / "server/publicAssetAllowlist.json").read_text())
IMPORTED_PUBLIC_ASSET_ROOT = PUBLIC_ASSET_ALLOWLIST["namespace"]
if (IMPORTED_PUBLIC_ASSET_ROOT != "assets/aistudio"
        or not isinstance(PUBLIC_ASSET_ALLOWLIST.get("publicFiles"), list)
        or not PUBLIC_ASSET_ALLOWLIST["publicFiles"]
        or any(not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]*", name)
               for name in PUBLIC_ASSET_ALLOWLIST["publicFiles"])
        or len(set(PUBLIC_ASSET_ALLOWLIST["publicFiles"])) != len(PUBLIC_ASSET_ALLOWLIST["publicFiles"])
        or not isinstance(PUBLIC_ASSET_ALLOWLIST.get("codeOnlyFiles"), list)
        or any(name not in PUBLIC_ASSET_ALLOWLIST["publicFiles"] for name in PUBLIC_ASSET_ALLOWLIST["codeOnlyFiles"])):
    raise ValueError("Invalid imported public asset allowlist")
REFERENCED_AISTUDIO_FILES = {f"public/{IMPORTED_PUBLIC_ASSET_ROOT}/{name}" for name in PUBLIC_ASSET_ALLOWLIST["publicFiles"]}
CODE_ONLY_AISTUDIO_FILES = {f"public/{IMPORTED_PUBLIC_ASSET_ROOT}/{name}" for name in PUBLIC_ASSET_ALLOWLIST["codeOnlyFiles"]}


def is_imported_public_asset_path(value: str) -> bool:
    # Namespace classification matches the server, including Windows aliases.
    # It never constructs a filesystem lookup. Publication still needs an exact
    # canonical path from the shared allowlist.
    segments = [part.split(":")[0].rstrip(" .").lower()
                for part in posixpath.normpath(value.replace("\\", "/")).split("/") if part]
    def namespace_at(index: int) -> bool:
        return segments[index:index + 2] == ["assets", "aistudio"]
    if namespace_at(0) or (segments[:1] == ["public"] and namespace_at(1)):
        return True
    return segments[:1] == ["@fs"] and any(part == "public" and namespace_at(index + 1)
                                           for index, part in enumerate(segments))

EXCLUDE_FILE_NAMES = {
    ".ds_store", ".envrc", ".npmrc", ".netrc", ".pypirc",
    ".yarnrc", ".yarnrc.yml", ".git-credentials", ".htpasswd",
    "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519",
    "cloudflared.token",
}

PRIVATE_KEY_SUFFIXES = {".pem", ".key", ".p12", ".pfx", ".p8", ".der", ".jks", ".keystore", ".pkcs8", ".ppk", ".gpg", ".pgp"}
CREDENTIAL_CONFIG_SUFFIXES = {"", ".json", ".yaml", ".yml", ".toml", ".ini", ".conf", ".txt", ".xml", ".db", ".sqlite", ".sqlite3"}
PRIVATE_KEY_MARKER = re.compile(rb"-----BEGIN (?:(?:[A-Z0-9 ]+ )?PRIVATE KEY|PGP PRIVATE KEY BLOCK)-----")
CREDENTIAL_TYPES = {"service_account", "authorized_user", "external_account", "external_account_authorized_user", "impersonated_service_account"}
PRIVATE_ORIGINAL_NAME = re.compile(r"^fil_[a-f0-9]{64}(?:\.blob|\.[a-f0-9-]{36}\.part)$", re.IGNORECASE)
ARCHIVES = (
    ("sunrise-business-os-code-only.zip", True),
    ("sunrise-business-os-full-source.zip", False),
)

def assert_private_storage_outside(root: Path) -> None:
    """Builds never need data; reject an explicitly configured overlapping store."""
    configured = os.environ.get("SRVN_FILES_DIR")
    if not configured:
        return
    directory = Path(configured)
    if not directory.is_absolute():
        raise ValueError("SRVN_FILES_DIR must be absolute and outside the source/release tree before packaging")
    source = root.resolve()
    for candidate in (Path(os.path.abspath(directory)), directory.resolve()):
        if candidate == source or candidate.is_relative_to(source) or source.is_relative_to(candidate):
            raise ValueError("Refusing to package a source/release tree overlapping SRVN_FILES_DIR")


def is_private_original_path(rel_posix: str) -> bool:
    return bool(PRIVATE_ORIGINAL_NAME.fullmatch(Path(rel_posix).name))


def is_private_installation_metadata(rel_posix: str, data: bytes) -> bool:
    if Path(rel_posix).name.lower() != "installation.json":
        return False
    try:
        value = json.loads(data)
        return isinstance(value, dict) and {"ConfigDirectory", "RuntimeEnvPath", "FirebaseCredentialPath"}.issubset(value)
    except (ValueError, UnicodeDecodeError, RecursionError):
        return False


def is_secret_env(rel_posix: str) -> bool:
    name = os.path.basename(rel_posix).lower()
    if name == ".env.example":
        return False
    return name == ".env" or name.startswith(".env.") or name.endswith(".env")


def is_credential_path(rel_posix: str) -> bool:
    path = Path(rel_posix)
    name = path.name.lower()
    if name in EXCLUDE_FILE_NAMES or path.suffix.lower() in PRIVATE_KEY_SUFFIXES:
        return True
    compact_name = re.sub(r"[^a-z0-9]", "", path.stem.lower())
    if path.suffix.lower() in CREDENTIAL_CONFIG_SUFFIXES:
        return any(word in compact_name for word in ("serviceaccount", "credential", "privatekey", "secret"))
    return False


def contains_credentials(rel_posix: str, data: bytes) -> bool:
    # Detect recognizable credentials even if the file has been renamed.
    # This is a packaging safeguard, not a claim that arbitrary source is secret-free.
    if PRIVATE_KEY_MARKER.search(data):
        return True
    if not rel_posix.lower().endswith(".json"):
        return False
    try:
        value = json.loads(data)
    except (ValueError, UnicodeDecodeError, RecursionError):
        return False
    pending = [value]
    while pending:
        item = pending.pop()
        if isinstance(item, dict):
            if isinstance(item.get("type"), str) and item["type"] in CREDENTIAL_TYPES:
                return True
            if any(item.get(key) for key in ("private_key", "refresh_token", "client_secret")):
                return True
            pending.extend(item.values())
        elif isinstance(item, list):
            pending.extend(item)
    return False


def should_include(rel_posix: str, code_only: bool) -> bool:
    parts = rel_posix.split("/")
    if any(p.lower() in EXCLUDE_DIRS for p in parts):
        return False
    if is_credential_path(rel_posix) or parts[-1].lower().endswith(".log"):
        return False
    if is_secret_env(rel_posix):
        return False
    if rel_posix.startswith("public/downloads/"):
        return False
    if is_imported_public_asset_path(rel_posix):
        if rel_posix not in REFERENCED_AISTUDIO_FILES:
            return False
        if code_only and rel_posix not in CODE_ONLY_AISTUDIO_FILES:
            return False
    if code_only and rel_posix.startswith("src/assets/images/"):
        return False
    return True


def read_regular_file(path: Path) -> tuple[bytes, os.stat_result]:
    # os.walk does not follow directory symlinks; O_NOFOLLOW also protects the
    # final component while reading a file on platforms that provide it.
    if path.is_symlink() or not stat.S_ISREG(path.lstat().st_mode):
        raise ValueError(f"Expected a regular, non-symlink file: {path.name}")
    descriptor = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    with os.fdopen(descriptor, "rb") as source:
        info = os.fstat(source.fileno())
        if not stat.S_ISREG(info.st_mode):
            raise ValueError(f"Expected a regular file: {path.name}")
        return source.read(), info


def atomic_write(destination: Path, data: bytes) -> None:
    if destination.is_symlink():
        raise ValueError(f"Refusing a symlink output: {destination.name}")
    descriptor, temporary_name = tempfile.mkstemp(prefix=".handoff-", suffix=".tmp", dir=destination.parent)
    temporary = Path(temporary_name)
    try:
        with os.fdopen(descriptor, "wb") as output:
            output.write(data)
        temporary.chmod(0o644)
        os.replace(temporary, destination)
    finally:
        temporary.unlink(missing_ok=True)


def build_zip(root: Path, out_dir: Path, filename: str, code_only: bool) -> tuple[Path, int, float]:
    assert_private_storage_outside(root)
    out_path = out_dir / filename
    if out_path.is_symlink():
        raise ValueError(f"Refusing a symlink output: {filename}")
    descriptor, temporary_name = tempfile.mkstemp(prefix=".handoff-", suffix=".tmp", dir=out_dir)
    os.close(descriptor)
    temporary = Path(temporary_name)
    count = 0
    included: set[str] = set()
    try:
        with zipfile.ZipFile(temporary, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
            for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
                directory = Path(dirpath)
                dirnames[:] = [
                    name for name in sorted(dirnames)
                    if name.lower() not in EXCLUDE_DIRS
                    and not (directory / name).is_symlink()
                    and (directory / name).relative_to(root).as_posix() != "public/downloads"
                ]
                for fname in sorted(filenames):
                    full_path = directory / fname
                    rel_posix = full_path.relative_to(root).as_posix()
                    if not should_include(rel_posix, code_only) or full_path.is_symlink():
                        continue
                    if is_private_original_path(rel_posix):
                        raise ValueError("A private original/partial file is inside the source tree; move the data outside before packaging")
                    if not stat.S_ISREG(full_path.lstat().st_mode):
                        continue
                    data, info = read_regular_file(full_path)
                    if is_private_installation_metadata(rel_posix, data):
                        raise ValueError("Private installation metadata is inside the source tree; do not package a host configuration backup")
                    if contains_credentials(rel_posix, data):
                        continue
                    stamp = time.localtime(info.st_mtime)[:6]
                    if stamp[0] < 1980:
                        stamp = (1980, 1, 1, 0, 0, 0)
                    elif stamp[0] > 2107:
                        stamp = (2107, 12, 31, 23, 59, 58)
                    entry = zipfile.ZipInfo(f"sunrise-business-os/{rel_posix}", date_time=stamp)
                    entry.create_system = 3
                    entry.external_attr = (info.st_mode & 0xFFFF) << 16
                    entry.compress_type = zipfile.ZIP_DEFLATED
                    zf.writestr(entry, data)
                    count += 1
                    included.add(rel_posix)
        if not {"package.json", "package-lock.json", "CHATGPT_HANDOFF.md"}.issubset(included):
            raise ValueError("The source archive must include package.json, package-lock.json and CHATGPT_HANDOFF.md.")
        temporary.chmod(0o644)
        os.replace(temporary, out_path)
    finally:
        temporary.unlink(missing_ok=True)
    size_mb = out_path.stat().st_size / (1024 * 1024)
    return out_path, count, size_mb


def build_archives(root: Path) -> list[tuple[Path, int, float]]:
    root = root.absolute()
    if root.is_symlink() or not root.is_dir():
        raise ValueError("Source root must be a real directory.")
    assert_private_storage_outside(root)
    for relative in ("package.json", "package-lock.json", "CHATGPT_HANDOFF.md"):
        read_regular_file(root / relative)
    out_dir = root / "public" / "downloads"
    if (root / "public").is_symlink() or out_dir.is_symlink():
        raise ValueError("public/downloads must not resolve through a symlink.")
    out_dir.mkdir(parents=True, exist_ok=True)
    archives = [build_zip(root, out_dir, filename, code_only) for filename, code_only in ARCHIVES]
    handoff, _ = read_regular_file(root / "CHATGPT_HANDOFF.md")
    if contains_credentials("CHATGPT_HANDOFF.md", handoff):
        raise ValueError("Refusing to publish credential material in CHATGPT_HANDOFF.md.")
    atomic_write(out_dir / "CHATGPT_HANDOFF.md", handoff)
    return archives


def main() -> None:
    for out_path, count, size_mb in build_archives(ROOT):
        print(f"Created {out_path.relative_to(ROOT)} | files={count} | size={size_mb:.2f} MB")


if __name__ == "__main__":
    main()
