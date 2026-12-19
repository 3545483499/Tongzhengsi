"""从源码目录运行 python3 -B -m unittest Tests.test_push。使用隔离的临时收件箱。"""

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

from Examples.tzs_push import csv_request, push


EXAMPLES = Path(__file__).resolve().parents[1] / "Examples"
SAMPLE = (EXAMPLES / "自动导入示例.json").read_bytes()


class SenderTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "自动导入"

    def test_retry_preserves_bytes_but_never_reuses_filename(self):
        first = push(SAMPLE, root=self.root)
        second = push(SAMPLE.decode("utf-8"), wait=0.01, root=self.root)
        self.assertEqual(first["status"], "queued")
        self.assertEqual(second["status"], "timeout")
        self.assertNotEqual(first["name"], second["name"])
        self.assertEqual([p.read_bytes() for p in (self.root / "收件箱").iterdir()], [SAMPLE, SAMPLE])

    def test_stdin_and_received_receipt(self):
        args = [sys.executable, "-B", str(EXAMPLES / "tzs_push.py"), "-",
                "--root", str(self.root), "--wait", "4"]
        with subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as process:
            process.stdin.write(SAMPLE)
            process.stdin.close()
            for _ in range(200):
                file = next((self.root / "收件箱").glob("*.json"), None)
                if file:
                    break
                time.sleep(0.01)
            self.assertIsNotNone(file)
            self.assertEqual(file.read_bytes(), SAMPLE)
            path = self.root / "回执" / (file.name + ".result.json")
            path.parent.mkdir()
            result = dict(status="imported", name=file.name)
            path.write_text(json.dumps(result), encoding="utf-8")
            self.assertEqual(json.load(process.stdout), result)
            self.assertEqual(process.wait(), 0)

    def test_csv_preserves_labels_and_missing_cells(self):
        body = csv_request("编号,电压 (V),电流 (A)\r\n001,3.2,\r\n002,2.9,1e-3".encode(),
                           request_id="demo_1", dataset="测试", project="示例", create_project=True)
        result = push(body, root=self.root)
        data = (self.root / "收件箱" / result["name"]).read_text(encoding="utf-8")
        self.assertEqual(json.loads(data)["rows"], [["001", 3.2, None], ["002", 2.9, 0.001]])

    def test_invalid_input_not_published(self):
        for request in [{"requestId": "invalid/id"}, {}, b'{"requestId":"a","rows":[NaN]}']:
            with self.assertRaises(ValueError):
                push(request, root=self.root)
        with self.assertRaises(ValueError):
            csv_request(b"x,y\n1,1e400", request_id="a", dataset="D", project="P")
        self.assertFalse(self.root.exists())


if __name__ == "__main__":
    unittest.main()
