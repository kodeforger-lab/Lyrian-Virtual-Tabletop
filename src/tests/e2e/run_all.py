#!/usr/bin/env python3
"""Run every Gremlin layer and write tests/e2e/out/summary.json (+ failures list) for the regression report.
Usage: python3 tests/e2e/run_all.py [--version 0.1] [--only L1,L2] [--baseline] [--fast]
Layers: L1 smoke | L2 authz matrix + security + publish (+ privacy/dice in 0.2) | L3 fuzz | L4 browser audit | L5 browser flows | L6 prototype baseline (--baseline)
Exit code 1 when any layer has failures."""
import argparse, json, re, subprocess, sys, time, os
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = HERE / "out"
OUT.mkdir(exist_ok=True)


def sh(cmd, env=None, timeout=1800):
    t0 = time.time()
    p = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True, env={**os.environ, **(env or {})}, timeout=timeout)
    return p.returncode, p.stdout + p.stderr, round(time.time() - t0, 1)


def node_layer(name, files, env):
    rc, out, secs = sh(["node", "--test", "--test-reporter=tap", "--test-concurrency=1", *files], env)
    (OUT / f"{name}.tap.txt").write_text(out)
    g = lambda k: int((re.findall(rf"^# {k} (\d+)", out, re.M) or ["0"])[-1])
    fails = [re.sub(r"^\s*not ok \d+ - ", "", l).strip() for l in out.splitlines() if re.match(r"^\s*not ok \d+ - ", l)]
    return {"layer": name, "pass": g("pass"), "fail": g("fail"), "skip": g("skipped"), "secs": secs, "failures": fails[:200]}


def py_layer(name, args, env=None):
    rc, out, secs = sh([sys.executable, "-m", "pytest", "-q", "--tb=line", "-p", "no:cacheprovider", *args], env)
    (OUT / f"{name}.pytest.txt").write_text(out)
    m = lambda k: int((re.findall(rf"(\d+) {k}", out.splitlines()[-1] if out.strip() else "") or ["0"])[0])
    fails = [l for l in out.splitlines() if l.startswith("FAILED") or re.match(r"^/.*: (Failed|AssertionError|E )", l)]
    return {"layer": name, "pass": m("passed"), "fail": m("failed") + m("error"), "skip": m("skipped"), "secs": secs, "failures": fails[:200]}


def script_layer(name, args):
    rc, out, secs = sh([sys.executable, *args])
    (OUT / f"{name}.txt").write_text(out)
    n = sum(int(x) for x in re.findall(r"^\s*(\d+)\s+\S+", out, re.M))
    return {"layer": name, "pass": 0 if rc else 1, "fail": 1 if rc else 0, "findings": n, "skip": 1 if out.startswith("SKIP") else 0, "secs": secs, "failures": [out.strip().splitlines()[-1]] if rc and out.strip() else []}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", default="0.1"); ap.add_argument("--only"); ap.add_argument("--baseline", action="store_true"); ap.add_argument("--fast", action="store_true")
    a = ap.parse_args()
    env = {"LVTT_QA_VERSION": a.version}
    if a.fast:
        env["LVTT_FUZZ_ROUNDS"] = "2"
    want = set(a.only.split(",")) if a.only else None
    ok = lambda k: not want or k in want
    qa = HERE.parents[0] / "qa"
    res = []
    if not (ROOT / "server" / "index.js").exists():
        print("server/index.js missing: only the prototype baseline can run"); a.baseline = True
    else:
        if ok("L1"): res.append(node_layer("L1-smoke", [str(qa / "smoke.test.mjs")], env))
        if ok("L2"):
            files = [str(qa / f) for f in ["authz.matrix.test.mjs", "security.test.mjs", "publish.test.mjs", "privacy.test.mjs", "dice.test.mjs", "gameplay.test.mjs"] if (qa / f).exists()]
            res.append(node_layer("L2-authz-security-publish", files, env))
        if ok("L3"): res.append(node_layer("L3-fuzz", [str(qa / "fuzz.test.mjs")], env))
        if ok("L4"): res.append(script_layer("L4-audit", [str(HERE / "audit.py")] + (["--notab"] if a.fast else [])))
        if ok("L5"): res.append(py_layer("L5-flows", [str(HERE / "flows")]))
        if ok("L7") and (ROOT / "docs/ux/tools/contrast.py").exists():
            rc, out, secs = sh([sys.executable, "docs/ux/tools/contrast.py"]); (OUT / "L7-contrast.txt").write_text(out)
            res.append({"layer": "L7-contrast-gate", "pass": 0 if rc else 1, "fail": 1 if rc else 0, "skip": 0, "secs": secs, "failures": out.strip().splitlines()[-1:] if rc else []})
    if a.baseline or ok("L6") and want:
        res.append(script_layer("L6-proto-site", [str(HERE / "prototype_baseline.py")]))
        res.append(script_layer("L6-proto-table", [str(HERE / "prototype_table_baseline.py")]))
    summary = {"version": a.version, "when": time.strftime("%Y-%m-%d %H:%M"), "layers": res,
               "pass": sum(r["pass"] for r in res), "fail": sum(r["fail"] for r in res), "skip": sum(r["skip"] for r in res)}
    (OUT / "summary.json").write_text(json.dumps(summary, indent=1))
    print(f"{'layer':32s} {'pass':>5s} {'fail':>5s} {'skip':>5s} {'secs':>7s}")
    for r in res:
        print(f"{r['layer']:32s} {r['pass']:5d} {r['fail']:5d} {r['skip']:5d} {r['secs']:7.1f}")
    print(f"{'TOTAL':32s} {summary['pass']:5d} {summary['fail']:5d} {summary['skip']:5d}")
    for r in res:
        for f in r["failures"][:8]:
            print(f"  FAIL [{r['layer']}] {f[:160]}")
    return 1 if summary["fail"] else 0


if __name__ == "__main__":
    sys.exit(main())
