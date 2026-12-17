from http.client import HTTPMessage
import io
import os
from pathlib import Path
import unittest
from unittest.mock import patch

import sandbox_assets as assets


class SandboxAssetsTest(unittest.TestCase):
    def test_legacy_dual_and_cutover(self):
        legacy = "s3://hk-sandbox-assets/data/"
        city = "s3://city-models/hk/hong-kong/data/"
        for old, new, expected in [
            ("hk-sandbox-assets", "", [legacy]),
            ("hk-sandbox-assets", "city-models", [legacy, city]),
            ("", "city-models", [city]),
        ]:
            env = {
                "GITHUB_REF": "refs/heads/main",
                "GITHUB_REPOSITORY": assets.REPOSITORY,
                "R2_ACCOUNT_ID": "a" * 32,
                "R2_BUCKET": old,
                "R2_CITY_ASSETS": new,
            }
            with self.subTest(old=old, new=new), patch.dict(os.environ, env, clear=True), \
                    patch.object(assets.subprocess, "run") as run:
                assets.publish()
                self.assertEqual([c.args[0][4] for c in run.call_args_list], expected)
                for call in run.call_args_list:
                    cmd = call.args[0]
                    self.assertEqual(cmd[:4], ["aws", "s3", "cp", "3d-viewer/data"])
                    self.assertIn("--no-follow-symlinks", cmd)
                    self.assertNotIn("--delete", cmd)
                    self.assertNotIn("--size-only", cmd)
                    self.assertTrue(call.kwargs["check"])

    def test_bad_or_missing_destination_fails_closed(self):
        for old, new in [("", ""), ("city-models", ""), ("unexpected", "city-models"),
                         ("hk-sandbox-assets", "other"), ("", "city-models/../")]:
            with self.subTest(old=old, new=new), self.assertRaises(ValueError):
                assets.destinations(assets.REPOSITORY, old, new)

    def test_nonmain_dispatch_cannot_publish(self):
        with patch.dict(os.environ, {"GITHUB_REF": "refs/heads/dev"}, clear=True), \
                self.assertRaisesRegex(ValueError, "main"):
            assets.publish()

    def test_fork_has_only_its_own_legacy_path(self):
        self.assertEqual(assets.destinations("fork/repo", "my-bucket", ""), ["s3://my-bucket/data/"])
        for old, new in [("city-models", ""), ("", "city-models"), ("my-bucket/path", "")]:
            with self.assertRaises(ValueError):
                assets.destinations("fork/repo", old, new)

    def test_reader_and_worker_use_the_same_origin(self):
        for file in ["index.html", "sw.js"]:
            code = (Path("3d-viewer") / file).read_text()
            self.assertIn(assets.ORIGIN, code)
            self.assertIn(assets.APP.removeprefix("https://"), code)

    def verify_file(self, cors, *, body=None, redirect=False):
        file = assets.DATA / "hk-georef.json"
        response = io.BytesIO(file.read_bytes() if body is None else body)
        response.headers = HTTPMessage()
        for value in cors:
            response.headers.add_header("Access-Control-Allow-Origin", value)
        response.status = 200
        response.url = assets.ORIGIN + ("/bad" if redirect else "/data/hk-georef.json")
        with patch.object(Path, "rglob", return_value=[file]), \
                patch.object(assets, "urlopen", return_value=response):
            assets.verify(assets.ORIGIN)

    def test_signed_redirect_must_match_exact_object(self):
        key = "hk-georef.json"
        url = "https://" + "a" * 32 + ".r2.cloudflarestorage.com/city-models/hk/hong-kong/data/" + key
        signed = url + "?X-Amz-Signature=test"
        for target in [signed, url, signed.replace("hk-georef", "other"), signed.replace("https:", "http:"),
                       signed.replace("cloudflarestorage.com", "example.org"), signed.replace("data/", "sources/")]:
            headers = HTTPMessage()
            headers.add_header("Access-Control-Allow-Origin", "*")
            headers.add_header("Location", target)
            with patch.object(assets, "build_opener") as opener:
                opener.return_value.open.side_effect = assets.HTTPError("https://test", 307, "", headers, io.BytesIO())
                if target == signed:
                    self.assertEqual(assets.signed_location(None, key), signed)
                else:
                    with self.assertRaises(ValueError):
                        assets.signed_location(None, key)

    def test_verify_requires_one_valid_cors_field(self):
        for cors in [[], ["https://other.example"], ["*", "*"], [assets.APP, assets.APP],
                     [assets.APP, "*"], ["*, *"]]:
            with self.subTest(cors=cors), self.assertRaisesRegex(ValueError, "CORS"):
                self.verify_file(cors)
        for cors in [[assets.APP], ["*"]]:
            with self.subTest(cors=cors), patch("builtins.print"):
                self.verify_file(cors)

    def test_verify_rejects_wrong_bytes_or_redirect(self):
        with self.assertRaisesRegex(ValueError, "SHA-256"):
            self.verify_file([assets.APP], body=b"wrong")
        with self.assertRaisesRegex(ValueError, "redirect"):
            self.verify_file([assets.APP], redirect=True)


if __name__ == "__main__":
    unittest.main()
