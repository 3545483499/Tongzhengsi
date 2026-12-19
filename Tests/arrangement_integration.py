"""A seven-group project, two independent pages and a real producer in a temporary Mac workspace."""
import json
from pathlib import Path
import subprocess
import tempfile
import time

from report_integration import APP, push
from observatory import snapshots


def run(destination=None, script=None, refresh=True, flags=()):
    assert b"--print-test-workspace" in APP.read_bytes(), "请先运行 ./build.sh --debug"
    script = script or Path(__file__).with_name("arrangement.js")
    with tempfile.TemporaryDirectory() as tmp:
        target = destination or Path(tmp) / "arrangement.png"
        with subprocess.Popen([APP, "--smoke-test", target, script, "--print-test-workspace", *flags],
                              stdout=subprocess.PIPE, text=True) as proc:
            folder = Path(proc.stdout.readline().strip())
            assert folder.is_absolute() and folder.parent.samefile(tempfile.gettempdir())

            def send(req):
                result = push(req, root=folder / "自动导入", wait=7)
                assert result["status"] == "imported", result
                return result["projectId"]

            first, second = snapshots()
            pid = send(first)
            assert send(second) == pid
            layout = folder / "页面" / (pid.lower() + ".json")
            if refresh:
                for _ in range(400):
                    if proc.poll() is not None:
                        break
                    if layout.exists():
                        doc = json.loads(layout.read_bytes())
                        pages = (doc.get("published") or {}).get("pages", [])
                        if len(pages) == 2 and pages[-1]["name"] == "观测日报" and not doc.get("draft"):
                            break
                    time.sleep(.05)
                if proc.poll() is None:
                    for req in snapshots(days=19, extra=True):
                        send(req)
            result = proc.communicate(timeout=42)[0]
            assert proc.returncode == 0 and "arrangement-ok" in result, result
            print("对比组件、独立页面与只读验证通过。")


if __name__ == "__main__":
    run()
