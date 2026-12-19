"""Change only the Y table via genuine inbox delivery and check the saved XY page."""
from pathlib import Path
import json
import subprocess
import tempfile
import time

from report_integration import APP, push


def run():
    assert b"--print-test-workspace" in APP.read_bytes(), "请先构建调试版"
    base = dict(version=1, createProject=True, project="配对示例", mode="create", autoChart=False)
    x = dict(base, dataset="宽表", requestId="xy_many", columns=["编号"] +
             [f"通道 {i} (V)" for i in range(1, 22)],
             rows=[[label] + [no * 10 + i for i in range(21)]
                   for no, label in enumerate(["甲", "乙", "丙", "丁", "戊", "己"])])
    y = dict(base, dataset="对照表", requestId="xy_y_first", columns=["编号", "温度 (°C)", "气压 (Pa)"],
             rows=[["戊", -7, None], ["乙", 1, 22], ["甲", 2, None], ["乙", 9, 25],
                   ["丙", None, None], ["己", 0, None]])
    refresh = dict(y, requestId="xy_y_new", mode="replace",
                   rows=[["己", 3, 11], ["丁", 4, 12], ["甲", 0, 13], ["乙", 6, 14],
                         ["戊", -5, 15], ["丙", 8, 16]])
    script = Path(__file__).with_name("xy-refresh.js")
    with tempfile.TemporaryDirectory() as tmp:
        with subprocess.Popen([APP, "--smoke-test", Path(tmp) / "xy.png", script,
                               "--small-window", "--print-test-workspace"],
                              stdout=subprocess.PIPE, text=True) as proc:
            folder = Path(proc.stdout.readline().strip())
            assert folder.is_absolute() and folder.parent.samefile(tempfile.gettempdir())

            def send(req):
                receipt = push(req, root=folder / "自动导入", wait=8)
                assert receipt["status"] == "imported", receipt
                return receipt["projectId"]

            pid = send(x)
            assert send(y) == pid
            path = folder / "页面" / (pid.lower() + ".json")
            for _ in range(240):
                if proc.poll() is not None:
                    break
                if path.exists() and json.loads(path.read_bytes()).get("published"):
                    send(refresh)
                    break
                time.sleep(.05)
            out = proc.communicate(timeout=42)[0]
            assert proc.returncode == 0 and "xy-refresh-ok" in out, out
            print("宽表搜索、跨表乱序匹配、歧义和缺测、更新 Y 轴、持久化通过。")


if __name__ == "__main__":
    run()
