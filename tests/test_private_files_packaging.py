"""Offline packaging regression; all data is synthetic and outside the repo."""
import importlib.util
import contextlib
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

REPOSITORY = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("handoff", REPOSITORY / "scripts/package-handoff.py")
handoff = importlib.util.module_from_spec(spec)
spec.loader.exec_module(handoff)
runtime_spec = importlib.util.spec_from_file_location("pc_runtime", REPOSITORY / "scripts/package-pc.py")
runtime = importlib.util.module_from_spec(runtime_spec)
runtime_spec.loader.exec_module(runtime)


class PrivateFilesPackaging(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="srvn-packaging-")
        self.addCleanup(self.temporary.cleanup)
        self.parent = Path(self.temporary.name)
        self.root = self.parent / "source"
        self.root.mkdir()
        for filename, text in (("package.json", '{"version":"0.0.0"}'), ("package-lock.json", "{}"), ("CHATGPT_HANDOFF.md", "# Synthetic")):
            (self.root / filename).write_text(text)
        self.env = patch.dict(os.environ, {"SRVN_FILES_DIR": ""})
        self.env.start()
        self.addCleanup(self.env.stop)

    def test_overlap_and_relative_config_fail_before_creating_archives(self):
        for configured in ("relative/files", str(self.root / "files"), str(self.parent)):
            with self.subTest(configured=configured), patch.dict(os.environ, {"SRVN_FILES_DIR": configured}):
                with self.assertRaises(ValueError):
                    handoff.build_archives(self.root)
                self.assertFalse((self.root / "public/downloads").exists())

    def test_external_originals_are_not_read_and_legitimate_source_files_folder_survives(self):
        originals = self.parent / "originals"
        originals.mkdir()
        (originals / ("fil_" + "a" * 64 + ".blob")).write_bytes(b"PRIVATE-ORIGINAL-FIXTURE")
        component = self.root / "src/components/files"
        component.mkdir(parents=True)
        (component / "Picker.tsx").write_text("export const picker = true;")
        with patch.dict(os.environ, {"SRVN_FILES_DIR": str(originals)}):
            archives = handoff.build_archives(self.root)
        for archive, _, _ in archives:
            with zipfile.ZipFile(archive) as result:
                self.assertIn("sunrise-business-os/src/components/files/Picker.tsx", result.namelist())
                self.assertNotIn(b"PRIVATE-ORIGINAL-FIXTURE", b"".join(result.read(name) for name in result.namelist()))

    def test_known_original_or_unfinished_object_footprints_fail_closed(self):
        for suffix in (".blob", ".12345678-1234-1234-1234-123456789012.part"):
            filename = self.root / ("fil_" + "b" * 64 + suffix)
            filename.write_bytes(b"PRIVATE-FIXTURE")
            with self.subTest(suffix=suffix), self.assertRaises(ValueError):
                handoff.build_archives(self.root)
            filename.unlink()

    def test_copied_private_installation_metadata_is_not_a_source_artifact(self):
        (self.root / "installation.json").write_text(json.dumps({
            "SchemaVersion": 2, "ConfigDirectory": "private", "RuntimeEnvPath": "private/runtime.env",
            "FirebaseCredentialPath": "private/credential.json", "FilesDirectory": "private/files",
        }))
        with self.assertRaises(ValueError):
            handoff.build_archives(self.root)

    def test_runtime_packager_uses_the_same_external_data_boundary(self):
        with patch.object(runtime, "ROOT", self.root), patch.dict(os.environ, {"SRVN_FILES_DIR": str(self.root / "files")}):
            with self.assertRaisesRegex(ValueError, "overlapping"):
                runtime.package_runtime()

    def test_runtime_includes_new_backend_files_and_describes_external_originals(self):
        (self.root / "dist").mkdir()
        (self.root / "dist/index.html").write_text("<!doctype html><title>Fixture</title>")
        (self.root / "server/new-backend").mkdir(parents=True)
        (self.root / "server/new-backend/store.ts").write_text("export const fixture = true;")
        originals = self.parent / "originals"
        originals.mkdir()
        (originals / ("fil_" + "a" * 64 + ".blob")).write_bytes(b"PRIVATE-RUNTIME-FIXTURE")
        with patch.object(runtime, "ROOT", self.root), patch.object(runtime, "INPUTS", ("package.json", "dist", "server")), patch.dict(os.environ, {"SRVN_FILES_DIR": str(originals)}), contextlib.redirect_stdout(io.StringIO()):
            archive = runtime.package_runtime()
        with zipfile.ZipFile(archive) as result:
            self.assertIn("SunriseBusinessOS/server/new-backend/store.ts", result.namelist())
            manifest = json.loads(result.read("SunriseBusinessOS/RUNTIME_MANIFEST.json"))
            self.assertEqual(manifest["originalsStorage"]["environment"], "SRVN_FILES_DIR")
            self.assertTrue(manifest["originalsStorage"]["required"])
            self.assertFalse(manifest["originalsStorage"]["included"])
            self.assertIn("server/new-backend/store.ts", manifest["filesSha256"])
            self.assertNotIn(b"PRIVATE-RUNTIME-FIXTURE", b"".join(result.read(name) for name in result.namelist()))

    def test_runtime_refuses_private_originals_and_metadata_copied_into_backend(self):
        (self.root / "dist").mkdir()
        (self.root / "dist/index.html").write_text("<!doctype html>")
        (self.root / "server").mkdir()
        inputs = (
            ("fil_" + "c" * 64 + ".blob", b"PRIVATE-FIXTURE"),
            ("installation.json", b'{"ConfigDirectory":"private","RuntimeEnvPath":"private/runtime.env","FirebaseCredentialPath":"private/adc.json"}'),
        )
        for name, contents in inputs:
            file = self.root / "server" / name
            file.write_bytes(contents)
            with self.subTest(name=name), patch.object(runtime, "ROOT", self.root), patch.object(runtime, "INPUTS", ("dist", "server")):
                with self.assertRaises(ValueError):
                    runtime.package_runtime()
                self.assertFalse((self.root / "public/downloads/SRVN_WINDOWS_HOST.zip").exists())
            file.unlink()

    @unittest.skipIf(os.name == "nt", "Symlink privilege is not assumed on Windows")
    def test_source_alias_to_external_data_is_refused_not_packaged(self):
        originals = self.parent / "originals"
        originals.mkdir()
        alias = self.root / "alias"
        alias.symlink_to(originals, target_is_directory=True)
        with patch.dict(os.environ, {"SRVN_FILES_DIR": str(alias)}):
            with self.assertRaises(ValueError):
                handoff.build_archives(self.root)


if __name__ == "__main__":
    unittest.main()
