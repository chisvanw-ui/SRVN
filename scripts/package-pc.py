#!/usr/bin/env python3
"""Package the built Windows-host runtime; dependencies are installed on the PC.

Run after source packaging and npm run build. Never includes node_modules or
private configuration. This does not certify Windows startup or live providers.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
from pathlib import Path
import stat
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("handoff_packaging", ROOT / "scripts/package-handoff.py")
assert spec and spec.loader
handoff = importlib.util.module_from_spec(spec)
spec.loader.exec_module(handoff)

INPUTS = (
    "package.json", "package-lock.json", "firebase-applet-config.json", "server.ts",
    "server", "src/domain", "dist", "deploy/pc",
    "scripts/check-production-env.mjs", "scripts/check-production-data.ts",
    "docs/PC_SELF_HOST.md", "docs/PC_HOST_VERIFICATION.md",
    "docs/CI_RECOVERY.md", "docs/PRIVATE_FILES_STORAGE.md", "docs/PRIVATE_FILES_VERIFICATION.md",
    "docs/RELIABILITY_REVIEW.md", "docs/BACKEND_READINESS.md",
    "docs/CHANGES_CANDIDATE.md", "docs/CRM_FEATURE_GUIDE.md",
    "docs/QUOTATION_PDF_EMAIL.md", "docs/TEAM_ONBOARDING.md",
    "docs/FIRESTORE_V2_ROLLOUT.md", "docs/CRM_IDENTITY_ROLLOUT.md",
    "docs/PRODUCTION_PREPARATION.md", "docs/QA_CANDIDATE.md",
    "docs/SHIPMENT_FINANCE_CORRECTIONS.md", "docs/RUNTIME_VERIFICATION.md",
    "CHATGPT_HANDOFF.md",
)
EXCLUDED = (handoff.EXCLUDE_DIRS - {"dist"}) | {"__tests__"}


def package_runtime() -> Path:
    handoff.assert_private_storage_outside(ROOT)
    handoff.read_regular_file(ROOT / "dist/index.html")
    output_directory = ROOT / "public/downloads"
    if (ROOT / "public").is_symlink() or output_directory.is_symlink():
        raise ValueError("Refusing symlinked output directory")
    output_directory.mkdir(parents=True, exist_ok=True)
    destination = output_directory / "SRVN_WINDOWS_HOST.zip"
    if destination.is_symlink():
        raise ValueError("Refusing a symlinked output file")
    descriptor, temporary_name = tempfile.mkstemp(prefix=".pc-runtime-", suffix=".tmp", dir=output_directory)
    os.close(descriptor)
    temporary = Path(temporary_name)
    hashes: dict[str, str] = {}
    try:
        with zipfile.ZipFile(temporary, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
            for relative in INPUTS:
                source = ROOT / relative
                if not source.exists() or source.is_symlink():
                    raise ValueError(f"Missing or linked runtime input: {relative}")
                files = [source]
                if source.is_dir():
                    files = []
                    for directory, folders, names in os.walk(source, followlinks=False):
                        current = Path(directory)
                        for name in folders + names:
                            if (current / name).is_symlink():
                                raise ValueError("Runtime inputs must not contain symlinks")
                        folders[:] = sorted(name for name in folders if name.lower() not in EXCLUDED)
                        files.extend(current / name for name in sorted(names))
                for filename in files:
                    rel = filename.relative_to(ROOT).as_posix()
                    if rel.startswith("dist/") and handoff.is_imported_public_asset_path(rel[len("dist/"):]):
                        source_asset = "public/" + rel[len("dist/"):]
                        if source_asset not in handoff.REFERENCED_AISTUDIO_FILES:
                            raise ValueError("Unreviewed imported media remains in dist; rebuild before packaging")
                    if any(part.lower() in EXCLUDED for part in filename.relative_to(ROOT).parts):
                        continue
                    if handoff.is_secret_env(rel) or handoff.is_credential_path(rel) or rel.lower().endswith(".log"):
                        raise ValueError("A private file was found in runtime inputs; remove it before packaging")
                    if handoff.is_private_original_path(rel):
                        raise ValueError("Private original/partial bytes must remain outside runtime inputs")
                    data, info = handoff.read_regular_file(filename)
                    if handoff.is_private_installation_metadata(rel, data):
                        raise ValueError("Private host installation metadata must remain outside runtime inputs")
                    if not stat.S_ISREG(info.st_mode) or handoff.contains_credentials(rel, data):
                        raise ValueError("An unsafe runtime input was found")
                    # Do not nest earlier Windows-host distributions or old patches.
                    if rel.startswith("dist/downloads/") and filename.name not in {
                        "sunrise-business-os-code-only.zip", "sunrise-business-os-full-source.zip", "CHATGPT_HANDOFF.md"
                    }:
                        continue
                    hashes[rel] = hashlib.sha256(data).hexdigest()
                    archive.writestr(f"SunriseBusinessOS/{rel}", data)
            manifest = {
                "format": "srvn-windows-host-v1", "packageVersion": json.loads((ROOT / "package.json").read_text())["version"],
                "requires": {"node": "24.x", "npm": ">=11", "cloudflared": ">=2025.4.0"},
                "dependenciesIncluded": False, "windowsStartupVerified": False, "liveDeploymentVerified": False,
                "originalsStorage": {"environment": "SRVN_FILES_DIR", "required": True, "included": False,
                                     "windowsFilesystem": "NTFS", "metadata": "Firestore/private_files",
                                     "backupTogether": ["Firestore metadata", "private originals directory"]},
                "installDependencies": "npm ci --omit=dev --ignore-scripts", "filesSha256": hashes,
            }
            archive.writestr("SunriseBusinessOS/RUNTIME_MANIFEST.json", json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
        os.replace(temporary, destination)
    finally:
        temporary.unlink(missing_ok=True)
    print(json.dumps({"file": str(destination), "files": len(hashes) + 1, "bytes": destination.stat().st_size,
                      "sha256": hashlib.sha256(destination.read_bytes()).hexdigest()}, ensure_ascii=False))
    return destination


if __name__ == "__main__":
    package_runtime()
