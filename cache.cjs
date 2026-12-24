const fs = require("node:fs"),
  assert = require("node:assert/strict");
process.chdir(__dirname);
const lines = require("node:zlib")
  .gunzipSync(fs.readFileSync("bcsstk18.mtx.gz"))
  .toString()
  .trim()
  .split(/\r?\n/)
  .filter((s) => !s.startsWith("%"));
assert.equal(lines.shift(), "11948 11948 80519");
assert.equal(lines.length, 80519);
const rows = Array.from({ length: 11948 }, () => []);
for (const line of lines) {
  const [i, j] = line.trim().split(/\s+/).map(Number);
  rows[i - 1].push(j - 1);
  if (i !== j) rows[j - 1].push(i - 1);
}
const csr = [];
let k = 0;
// Each entry encodes a cache line number and a synthetic load site.
for (const row of rows)
  for (const j of row.sort((a, b) => a - b)) {
    csr.push(
      (100000 + (k >> 3)) * 8 + 1,
      (200000 + (k >> 4)) * 8 + 2,
      (300000 + (j >> 3)) * 8 + 3,
    );
    k++;
  }
function run(trace, sets, policy, ways = 8, warm = 0) {
  const tags = new Int32Array(sets * ways).fill(-1),
    rank = new Int32Array(tags.length);
  const last = new Int32Array(8).fill(-2),
    streak = new Uint8Array(8);
  let misses = 0,
    bypass = 0;
  for (let t = 0; t < trace.length + warm; t++) {
    const e = trace[t % trace.length],
      pc = e % 8,
      a = Math.floor(e / 8),
      base = (a % sets) * ways;
    if (policy === "Guard" && last[pc] === a) streak[pc] = 0;
    if (last[pc] !== a) {
      streak[pc] = a === last[pc] + 1 ? Math.min(7, streak[pc] + 1) : 0;
      last[pc] = a;
    }
    let v = base,
      hit = false;
    for (let i = base; i < base + ways; i++) {
      if (tags[i] === a) {
        v = i;
        hit = true;
        break;
      }
      if (tags[i] === -1) {
        v = i;
        break;
      }
      if (policy === "LRU" ? rank[i] < rank[v] : rank[i] > rank[v]) v = i;
    }
    if (hit) {
      rank[v] = policy === "LRU" ? t : 0;
      continue;
    }
    if (t >= warm) misses++;
    const stream = streak[pc] >= 4;
    if (policy === "Bypass" && stream) {
      if (t >= warm) bypass++;
      continue;
    }
    if (policy !== "LRU" && tags[v] !== -1) {
      const d = 3 - rank[v];
      for (let i = base; i < base + ways; i++) rank[i] += d;
    }
    tags[v] = a;
    rank[v] =
      policy === "LRU"
        ? t
        : (policy === "Insert" || policy === "Guard") && stream
          ? 3
          : 2;
  }
  return [misses, bypass];
}
const policies = ["LRU", "SRRIP", "Insert", "Bypass", "Guard"];
for (const p of policies) {
  assert.equal(run([0, 8, 0, 8], 1, p, 2)[0], 2);
  assert.equal(run([0, 8, 0, 8], 1, p, 1)[0], 4);
}
assert.equal(run([0, 8, 16, 24, 32, 32], 1, "Bypass")[0], 6);
assert.equal(run([0, 8, 0, 16, 0], 1, "SRRIP", 2)[0], 3);
let csv = "KiB,workload,seed,policy,reads,misses,miss_pct,bypassed\n";
for (const sets of [64, 256, 512]) {
  const n = sets * 8;
  function bench(name, seed, tr) {
    let out = [];
    for (const p of policies) {
      const [m, b] = run(tr, sets, p, 8, tr.length);
      const rate = ((100 * m) / tr.length).toFixed(5);
      csv += [n / 16, name, seed, p, tr.length, m, rate, b].join(",") + "\n";
      out.push(rate);
    }
    if (seed <= 1) console.log(n / 16, name, ...out);
  }
  bench("SpMV", 0, csr);
  bench(
    "Loop",
    0,
    Array.from({ length: n * 32 }, (_, i) => 8 * (i % (n / 2))),
  );
  bench(
    "RepeatedScan",
    0,
    Array.from({ length: n * 32 }, (_, i) => 8 * i),
  );
  for (let seed = 1; seed <= 5; seed++) {
    let x = seed,
      tr = [];
    for (let i = 0; i < n * 32; i++) {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      tr.push(8 * Math.floor((x / 2 ** 32) * n * 0.75), 8 * (100000 + i) + 1);
    }
    bench("Mixed", seed, tr);
  }
}
fs.writeFileSync("results.csv", csv);
