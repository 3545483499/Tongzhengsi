#!/usr/bin/env python3
"""把 v1 表格、v2 报告 JSON 或带表头的 CSV 投递给本机「通政司」。只依赖 Python 3 标准库。"""

import argparse
import csv
import io
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile
import time
import uuid


DEFAULT_ROOT = Path.home() / "Library/Application Support/通政司/自动导入"
MAX_BYTES = 10 * 1024 * 1024
REQUEST_ID = re.compile(r"[A-Za-z0-9_-]{1,96}")
NUMBER = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")


def _number(value, line, column):
    if not value:
        return None
    if not NUMBER.fullmatch(value) or not math.isfinite(float(value)):
        raise ValueError(f"CSV 第 {line} 行、第 {column} 列应为有限数字或空值。")
    return float(value)


def _axis(value, line):
    if not value:
        raise ValueError(f"CSV 第 {line} 行的横轴不能为空。")
    if not NUMBER.fullmatch(value) or re.match(r"^[+-]?0[0-9]", value):
        return value
    number = _number(value, line, 1)
    # 超出 JavaScript 精确整数范围的编号作为文字标签传递。
    return value if abs(number) > 2**53 - 1 else number


def csv_request(data, *, request_id, dataset, project=None, project_id=None,
                mode="append", create_project=False):
    """将 UTF-8 CSV 字节串转换成 v1 请求。第一列是横轴，空读数转换为 null。"""
    if bool(project) == bool(project_id) or not request_id or not dataset:
        raise ValueError("CSV 需要 --project 或 --project-id，并提供 --dataset 和 --request-id。")
    if create_project and not project:
        raise ValueError("--create-project 仅适用于 --project。")
    reader = csv.reader(io.StringIO(data.decode("utf-8-sig"), newline=""), strict=True)
    columns = [name.strip() for name in next(reader, [])]
    if not 2 <= len(columns) <= 256 or not all(columns) or len(set(columns)) != len(columns):
        raise ValueError("CSV 表头需要 2 至 256 个非空且不重复的列名。")
    rows = []
    for row in reader:
        if not row:
            continue
        line = reader.line_num
        if len(row) != len(columns):
            raise ValueError(f"CSV 第 {line} 行与表头列数不一致。")
        if len(rows) >= min(100000, 1000000 // len(columns)):
            raise ValueError("CSV 超过 10 万行或 100 万个数据格。")
        rows.append([_axis(row[0].strip(), line)] +
                    [_number(v.strip(), line, i) for i, v in enumerate(row[1:], 2)])
    if not rows:
        raise ValueError("CSV 缺少数据行。")
    body = dict(version=1, requestId=request_id, dataset=dataset,
                mode=mode, columns=columns, rows=rows)
    if project:
        body["project"] = project
        if create_project:
            body["createProject"] = True
    else:
        body["projectId"] = project_id
    return body


def _bad_number(value):
    raise ValueError(f"{value} 不是有效的 JSON 数字。")


def push(request, *, wait=0, root=None):
    """投递 dict、UTF-8 JSON bytes 或 JSON str。返回应用回执或 queued / timeout 状态。

    同一 requestId 重试时须使用相同字节。传入原始 JSON 时不会重新格式化。
    wait 为等待回执的秒数，默认只完成投递。超时不取消请求。
    """
    if not math.isfinite(wait) or wait < 0:
        raise ValueError("等待时间应为非负的有限秒数。")
    if isinstance(request, dict):
        request = json.dumps(request, ensure_ascii=False, sort_keys=True,
                             separators=(",", ":"), allow_nan=False)
    data = request.encode("utf-8") if isinstance(request, str) else request
    if not isinstance(data, bytes) or len(data) > MAX_BYTES:
        raise ValueError("请求须为字典或 UTF-8 JSON，最大 10 MiB。")
    body = json.loads(data.decode("utf-8-sig"), parse_constant=_bad_number)
    request_id = body.get("requestId") if isinstance(body, dict) else None
    if not isinstance(request_id, str) or not REQUEST_ID.fullmatch(request_id):
        raise ValueError("requestId 应由 1 至 96 个英文字母、数字、下划线或短横线组成。")

    root = Path(root).expanduser() if root is not None else DEFAULT_ROOT
    if root == DEFAULT_ROOT:
        root.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    inbox = root / "收件箱"
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    inbox.mkdir(mode=0o700, exist_ok=True)
    name = f"{time.time_ns():020d}-{uuid.uuid4().hex}.json"
    receipt = root / "回执" / (name + ".result.json")
    temp = tempfile.NamedTemporaryFile(dir=inbox, prefix=".tzs-", delete=False)
    staging = Path(temp.name)
    try:
        with temp:
            temp.write(data)
            temp.flush()
            os.fsync(temp.fileno())
        staging.rename(inbox / name)
    except BaseException:
        staging.unlink(missing_ok=True)
        raise

    info = dict(name=name, requestId=request_id, receipt=str(receipt))
    if wait == 0:
        return dict(info, status="queued")
    deadline = time.monotonic() + wait
    while True:
        try:
            return json.loads(receipt.read_text(encoding="utf-8"))
        except FileNotFoundError:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                return dict(info, status="timeout")
            time.sleep(min(0.1, remaining))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", help="JSON 请求文件、带表头的 .csv 文件或 -（标准输入）")
    parser.add_argument("--root", type=Path, help="指定自动导入目录，例如测试目录")
    parser.add_argument("--wait", type=float, default=0, metavar="SECONDS",
                        help="等待回执的秒数，默认只投递。超时后请求仍有效。")
    group = parser.add_argument_group("CSV 参数（.csv 扩展名自动启用）")
    group.add_argument("--csv", action="store_true", help="把输入按 UTF-8 CSV 读取")
    selector = group.add_mutually_exclusive_group()
    selector.add_argument("--project", help="项目名称")
    selector.add_argument("--project-id", help="已有项目 ID")
    group.add_argument("--create-project", action="store_true", help="按名称定位时允许创建项目")
    group.add_argument("--dataset", help="数据集名称")
    group.add_argument("--mode", choices=["create", "append", "replace"], help="默认 append")
    group.add_argument("--request-id", help="唯一的批次 ID，重复投递同一批次时保持不变")
    args = parser.parse_args()
    try:
        if args.file == "-":
            data = sys.stdin.buffer.read(MAX_BYTES + 1)
        else:
            with open(args.file, "rb") as f:
                data = f.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise ValueError("输入超过 10 MiB，请分批投递。")
        if args.csv or args.file.lower().endswith(".csv"):
            data = csv_request(data, request_id=args.request_id, dataset=args.dataset,
                               project=args.project, project_id=args.project_id,
                               mode=args.mode or "append", create_project=args.create_project)
        elif any([args.request_id, args.dataset, args.project, args.project_id,
                  args.mode, args.create_project]):
            raise ValueError("JSON 输入须在请求内指定项目、批次和数据集。CSV 输入请加 --csv。")
        result = push(data, wait=args.wait, root=args.root)
    except (ValueError, OSError, csv.Error, RecursionError) as e:
        parser.error(str(e))
    print(json.dumps(result, ensure_ascii=False))
    return {"queued": 0, "imported": 0, "duplicate": 0, "rejected": 1,
            "timeout": 3}.get(result["status"], 2)


if __name__ == "__main__":
    sys.exit(main())
