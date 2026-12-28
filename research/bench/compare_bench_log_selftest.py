#!/usr/bin/env python3
"""Fixture-driven self-test runner for compare_bench_log."""
import contextlib, io, json, sys
from pathlib import Path

def self_test(main, base):
    spec = json.loads((base / "selftest.json").read_text())
    allowed = {"name", "args", "exit", "contains", "not_contains", "setup", "cleanup", "file_contains", "twice"}
    assert spec.get("cases") and all({"name", "args", "exit"} <= set(c) <= allowed for c in spec["cases"]), "malformed selftest spec"
    checks = []
    for case in spec["cases"]:
        args = [x.replace("{testdata}", str(base)) for x in case["args"]]
        for path, text in case.get("setup", []):  # latin-1: \u00ff is written as raw 0xff
            Path(path.replace("{testdata}", str(base))).write_text(text, encoding="latin-1")
        try:
            outs = []
            for _ in range(2 if case.get("twice") else 1):
                buf = io.StringIO()
                with contextlib.redirect_stdout(buf):
                    try: code = main(args)
                    except SystemExit as e: code = e.code
                outs.append(buf.getvalue())
            text = outs[0]
            try: file_text = "".join(Path(f.replace("{testdata}", str(base))).read_text() for f in case.get("cleanup", [])) if case.get("file_contains") else ""
            except OSError: file_text = ""  # missing JSON output fails this one case, not the whole suite
        finally:
            for f in case.get("cleanup", []):
                Path(f.replace("{testdata}", str(base))).unlink(missing_ok=True)
        ok = (code == case["exit"] and all(x in text for x in case.get("contains", []))
              and all(x not in text for x in case.get("not_contains", [])) and all(x in file_text for x in case.get("file_contains", []))
              and (not case.get("twice") or outs[0] == outs[1]))
        checks.append(ok)
        print(f"self-test {case['name']}: {'ok' if ok else 'FAIL rc=' + str(code) + ' out=' + text[-300:]}")
    print(f"self-test: {sum(checks)}/{len(checks)} passed")
    return 0 if all(checks) else 1

if __name__ == "__main__":
    from compare_bench_log import main; sys.exit(self_test(main, Path(__file__).with_name("testdata")))
