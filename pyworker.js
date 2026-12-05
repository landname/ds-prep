// Runs Python practice problems in Pyodide (CPython compiled for the browser), off the main thread.
// Pyodide comes from a pinned address the first time and is then kept by the service worker.
// This file is loaded as a module worker.
const LIB = "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/";
const JUDGE = "\"\"\"Runs and marks Python practice problems.\n\nThe same file runs in the browser (inside Pyodide) and in the build's checks, so a\nproblem is marked the same way in both places. A problem has set-up code, a reference\nsolution and one or more check expressions. The learner's code and the reference each\nrun in a fresh namespace after the set-up; every check expression is then evaluated in\nboth and the two values are compared.\n\"\"\"\nimport ast\nimport contextlib\nimport io\nimport math\nimport sys\nimport traceback\n\nNAME = \"<your code>\"\n\n\ndef _fresh(setup):\n    ns = {\"__name__\": \"__main__\"}\n    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):\n        exec(compile(setup, \"<setup>\", \"exec\"), ns)\n    pd = sys.modules.get(\"pandas\")\n    if pd is not None:\n        pd.set_option(\"display.width\", 120, \"display.max_columns\", 12, \"display.max_rows\", 30)\n    return ns\n\n\ndef _error():\n    \"\"\"The error, with the line numbers that fall in the learner's code.\"\"\"\n    kind, err, tb = sys.exc_info()\n    lines = [f\"line {f.lineno}\" for f in traceback.extract_tb(tb) if f.filename == NAME]\n    if isinstance(err, SyntaxError) and err.filename == NAME:\n        lines = [f\"line {err.lineno}\"]\n    where = (lines[-1] + \": \") if lines else \"\"\n    text = str(err) if not isinstance(err, SyntaxError) else (err.msg or \"\")\n    return f\"{where}{kind.__name__}: {text}\".rstrip(\": \")\n\n\ndef _run(code, ns):\n    \"\"\"Run the code; show the value of a last bare expression, as a notebook does.\"\"\"\n    tree = ast.parse(code, NAME)\n    last = tree.body[-1] if tree.body else None\n    if isinstance(last, ast.Expr):\n        tree.body.pop()\n        exec(compile(tree, NAME, \"exec\"), ns)\n        value = eval(compile(ast.Expression(last.value), NAME, \"eval\"), ns)\n        if value is not None:\n            print(repr(value))\n    else:\n        exec(compile(tree, NAME, \"exec\"), ns)\n\n\ndef run(setup, code):\n    out = io.StringIO()\n    ns = _fresh(setup)\n    error = None\n    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):\n        try:\n            _run(code, ns)\n        except BaseException:\n            error = _error()\n    return ns, {\"printed\": out.getvalue()[-6000:], \"error\": error}\n\n\ndef canon(x):\n    \"\"\"A plain structure that stands for the value, so two answers can be compared.\"\"\"\n    pd, np = sys.modules.get(\"pandas\"), sys.modules.get(\"numpy\")\n    if pd is not None:\n        if isinstance(x, pd.DataFrame):\n            return {\"kind\": \"DataFrame\", \"columns\": [str(c) for c in x.columns],\n                    \"rows\": [[canon(v) for v in row] for row in x.itertuples(index=False, name=None)]}\n        if isinstance(x, pd.Series):\n            return {\"kind\": \"Series\", \"index\": [canon(i) for i in x.index], \"values\": [canon(v) for v in x.tolist()]}\n        if isinstance(x, pd.Index):\n            return [canon(v) for v in x.tolist()]\n        if isinstance(x, (pd.Timestamp, pd.Timedelta, pd.Period, pd.Interval)):\n            return str(x)\n        if x is pd.NaT or x is pd.NA:\n            return None\n    if np is not None:\n        if isinstance(x, np.ndarray):\n            return [canon(v) for v in x.tolist()]\n        if isinstance(x, np.generic):\n            x = x.item()\n    if x is None or isinstance(x, (bool, int, str)):\n        return x\n    if isinstance(x, float):\n        return None if math.isnan(x) else x\n    if isinstance(x, (list, tuple)):\n        return [canon(v) for v in x]\n    if isinstance(x, (set, frozenset)):\n        return {\"kind\": \"set\", \"values\": sorted((canon(v) for v in x), key=repr)}\n    if isinstance(x, dict):\n        return {\"kind\": \"dict\", \"items\": {str(k): canon(v) for k, v in x.items()}}\n    return {\"kind\": type(x).__name__, \"text\": repr(x)[:200]}\n\n\ndef _kind(c):\n    if isinstance(c, dict):\n        return c[\"kind\"]\n    if isinstance(c, bool):\n        return \"True/False value\"\n    if isinstance(c, (int, float)):\n        return \"number\"\n    return {list: \"list\", str: \"text value\", type(None): \"None\"}[type(c)]\n\n\ndef _a(kind):\n    if kind == \"None\":\n        return \"None (nothing was returned or assigned)\"\n    return (\"an \" if kind[0].lower() in \"aeiou\" else \"a \") + kind\n\n\ndef _show(c):\n    text = repr(c) if not isinstance(c, float) else f\"{c:.6g}\"\n    return text if len(text) <= 60 else text[:57] + \"...\"\n\n\ndef diff(got, want, where=\"the result\"):\n    \"\"\"None when the two match, otherwise one sentence about the first difference.\"\"\"\n    number = (int, float)\n    if isinstance(want, number) and not isinstance(want, bool) and isinstance(got, number) and not isinstance(got, bool):\n        close = math.isclose(got, want, rel_tol=1e-6, abs_tol=1e-6)\n        return None if close else f\"{where} is {_show(got)}, expected {_show(want)}\"\n    if _kind(got) != _kind(want):\n        return f\"{where} is {_a(_kind(got))}, expected {_a(_kind(want))}\"\n    if isinstance(want, list):\n        if len(got) != len(want):\n            return f\"{where} has {len(got)} items, expected {len(want)}\"\n        for i, (g, w) in enumerate(zip(got, want)):\n            d = diff(g, w, f\"{where}[{i}]\")\n            if d:\n                return d\n        return None\n    if isinstance(want, dict):\n        if want[\"kind\"] == \"DataFrame\":\n            if got[\"columns\"] != want[\"columns\"]:\n                return f\"columns are {got['columns']}, expected {want['columns']}\"\n            if len(got[\"rows\"]) != len(want[\"rows\"]):\n                return f\"{len(got['rows'])} rows, expected {len(want['rows'])}\"\n            for r, (g_row, w_row) in enumerate(zip(got[\"rows\"], want[\"rows\"])):\n                for name, g, w in zip(want[\"columns\"], g_row, w_row):\n                    d = diff(g, w, f\"row {r + 1}, column {name}\")\n                    if d:\n                        return d\n            return None\n        if want[\"kind\"] == \"Series\":\n            return (diff(got[\"index\"], want[\"index\"], \"the index\") or\n                    diff(got[\"values\"], want[\"values\"], \"the values\"))\n        if want[\"kind\"] == \"set\":\n            return diff(got[\"values\"], want[\"values\"], where)\n        if want[\"kind\"] == \"dict\":\n            if sorted(got[\"items\"]) != sorted(want[\"items\"]):\n                return f\"keys are {sorted(got['items'])}, expected {sorted(want['items'])}\"\n            for k in want[\"items\"]:\n                d = diff(got[\"items\"][k], want[\"items\"][k], f\"{where}[{k!r}]\")\n                if d:\n                    return d\n            return None\n        return None if got == want else f\"{where} is {got['text']}, expected {want['text']}\"\n    return None if got == want else f\"{where} is {_show(got)}, expected {_show(want)}\"\n\n\ndef check(setup, code, solution, checks):\n    \"\"\"Mark the learner's code against the reference. Returns printed text, any error, and one line per check.\"\"\"\n    ref = _fresh(setup)\n    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):\n        exec(compile(solution, \"<solution>\", \"exec\"), ref)\n        wanted = [canon(eval(expr, ref)) for expr in checks]\n    ns, report = run(setup, code)\n    results = []\n    if report[\"error\"] is None:\n        for expr, want in zip(checks, wanted):\n            try:\n                with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):\n                    got = canon(eval(compile(expr, \"<check>\", \"eval\"), ns))\n            except BaseException:\n                kind, err, tb = sys.exc_info()\n                lines = [f.lineno for f in traceback.extract_tb(tb) if f.filename == NAME]\n                if kind is NameError and not lines:\n                    why = f\"{err}. Define it as the task asks.\"\n                else:\n                    why = f\"{kind.__name__}: {err}\" + (f\" (line {lines[-1]} of your code)\" if lines else \"\")\n                results.append({\"expr\": expr, \"ok\": False, \"why\": why})\n                continue\n            why = diff(got, want)\n            results.append({\"expr\": expr, \"ok\": why is None, \"why\": why})\n    report[\"results\"] = results\n    report[\"ok\"] = report[\"error\"] is None and all(r[\"ok\"] for r in results)\n    return report\n";
let ready = null;
function say(id, text) { self.postMessage({ id: id, progress: text }); }

function engine(id) {
  if (!ready) {
    say(id, "Loading Python. The first time is a download of up to 13 MB; after that it is kept on this device.");
    ready = import(LIB + "pyodide.mjs")
      .then((mod) => mod.loadPyodide({ indexURL: LIB }))
      .then((py) => {
        py.FS.mkdirTree("/work");
        py.FS.chdir("/work");
        py.runPython(JUDGE, { globals: py.globals, filename: "judge.py" });
        return py;
      });
    ready.catch(() => { ready = null; });
  }
  return ready;
}

// sizes as stored, measured from the files themselves; the transfer is smaller
const BIG = { numpy: "NumPy (3 MB)", pandas: "pandas (8 MB)", scipy: "SciPy (13 MB)", sklearn: "scikit-learn (18 MB)" };
const loaded = {};
async function packagesFor(py, id, code, mustWork) {
  try {
    py.globals.set("_src", code);
    const names = py.runPython("from pyodide.code import find_imports\nlist(find_imports(_src))").toJs();
    const fresh = names.filter((n) => BIG[n] && !loaded[n]);
    if (fresh.length) {
      const biggest = ["sklearn", "scipy", "pandas", "numpy"].find((n) => fresh.indexOf(n) >= 0);
      say(id, "Loading " + BIG[biggest] + ". Downloaded the first time, then kept on this device.");
    }
    await py.loadPackagesFromImports(code);
    fresh.forEach((n) => { loaded[n] = true; });
  } catch (e) {
    if (mustWork) throw e;
  }
}

self.onmessage = (event) => {
  const job = event.data;
  engine(job.id).then(async (py) => {
    await packagesFor(py, job.id, job.setup + "\n" + (job.solution || ""), true);
    await packagesFor(py, job.id, job.code, false);
    say(job.id, "Running…");
    const g = py.globals;
    g.set("_setup", job.setup);
    g.set("_code", job.code);
    let out;
    if (job.type === "check") {
      g.set("_solution", job.solution);
      g.set("_checks", py.toPy(job.checks));
      out = py.runPython("import json\njson.dumps(check(_setup, _code, _solution, list(_checks)))");
    } else {
      out = py.runPython("import json\njson.dumps(run(_setup, _code)[1])");
    }
    const reply = JSON.parse(out);
    reply.id = job.id;
    self.postMessage(reply);
  }).catch((e) => {
    const text = String((e && e.message) || e);
    self.postMessage({ id: job.id, failed: ready ? "Python stopped with an error. " + text.slice(-400)
      : "Python could not be loaded. Connect to the internet and try again. (" + text.slice(0, 200) + ")" });
  });
};
