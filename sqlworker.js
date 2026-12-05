// Runs SQL practice problems in SQLite, inside the browser, off the main thread.
// SQLite itself (sql.js) comes from a pinned address the first time and is then kept by the service worker.
const LIB = "https://cdn.jsdelivr.net/npm/sql.js@1.17.0/dist/";
let ready = null;
function engine() {
  if (!ready) {
    ready = new Promise((ok, fail) => {
      try {
        importScripts(LIB + "sql-wasm.js");
        initSqlJs({ locateFile: (file) => LIB + file }).then(ok, fail);
      } catch (e) { fail(e); }
    });
    ready.catch(() => { ready = null; });
  }
  return ready;
}

// every run starts from a new database built by the problem's set-up script
function lastResult(SQL, setup, query) {
  const db = new SQL.Database();
  try {
    db.exec(setup);
    const sets = db.exec(query);
    return sets.length ? sets[sets.length - 1] : null;
  } finally { db.close(); }
}

function sameValue(a, b) {
  if (typeof a === "number" && typeof b === "number") {
    return Math.abs(a - b) <= 1e-6 + 1e-6 * Math.abs(b);
  }
  return a === b;
}
function show(v) { return v === null ? "NULL" : String(v); }
function sortRows(rows) {
  return rows.slice().sort((x, y) => {
    const a = JSON.stringify(x.map((v) => (typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v)));
    const b = JSON.stringify(y.map((v) => (typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v)));
    return a < b ? -1 : a > b ? 1 : 0;
  });
}
// null when the two results match, otherwise one sentence about the first difference
function difference(got, want, ordered) {
  if (!got) return "The query returned no result. End with a SELECT.";
  if (got.columns.length !== want.columns.length) {
    return "The result has " + got.columns.length + " columns, expected " + want.columns.length +
      " (" + want.columns.join(", ") + ").";
  }
  if (got.values.length !== want.values.length) {
    return "The result has " + got.values.length + " rows, expected " + want.values.length + ".";
  }
  const a = ordered ? got.values : sortRows(got.values);
  const b = ordered ? want.values : sortRows(want.values);
  for (let r = 0; r < b.length; r += 1) {
    for (let c = 0; c < b[r].length; c += 1) {
      if (!sameValue(a[r][c], b[r][c])) {
        return (ordered ? "Row " + (r + 1) : "A row") + ", column " + want.columns[c] + ": got " + show(a[r][c]) +
          ", expected " + show(b[r][c]) + "." + (ordered ? "" : " (Rows compared in sorted order.)");
      }
    }
  }
  return null;
}
function trim(result) {
  if (!result) return null;
  return { columns: result.columns, values: result.values.slice(0, 50), rows: result.values.length };
}

self.onmessage = (event) => {
  const job = event.data;
  engine().then((SQL) => {
    const reply = { id: job.id, table: null, error: null };
    try {
      const got = lastResult(SQL, job.setup, job.code);
      reply.table = trim(got);
      if (job.type === "check") {
        const want = lastResult(SQL, job.setup, job.solution);
        const why = difference(got, want, job.ordered);
        reply.ok = why === null;
        reply.results = [{ ok: why === null, why: why }];
      }
    } catch (e) {
      reply.error = String((e && e.message) || e);
      if (job.type === "check") { reply.ok = false; reply.results = []; }
    }
    self.postMessage(reply);
  }, (e) => {
    self.postMessage({ id: job.id, failed: "SQLite could not be loaded. Connect to the internet and try again. (" +
      String((e && e.message) || e) + ")" });
  });
};
