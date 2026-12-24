const fs = require("node:fs");
const assert = require("node:assert/strict");
process.chdir(__dirname);
const hashes = {
  17: "105425dc922f5aaa4f2a7b52d707e946cbc3cc309accea11f5365a30528f49a5",
  18: "05a1b09ab7fcd47e816c87aa374c23c6278bc50e7a2d3516ff5d7a868feaae5c",
};
async function matrix(id) {
  const file = "bcsstk" + id + ".mtx.gz";
  const url =
    "https://math.nist.gov/pub/MatrixMarket2/Harwell-Boeing/bcsstruc2/" + file;
  const bytes = fs.existsSync(file)
    ? fs.readFileSync(file)
    : Buffer.from(await (await fetch(url)).arrayBuffer());
  assert.equal(
    require("node:crypto").createHash("sha256").update(bytes).digest("hex"),
    hashes[id],
  );
  if (!fs.existsSync(file)) fs.writeFileSync(file, bytes, { flag: "wx" });
  const lines = require("node:zlib")
    .gunzipSync(bytes)
    .toString()
    .trim()
    .split(/\r?\n/)
    .filter((s) => !s.startsWith("%"));
  const [n, m, nnz] = lines.shift().split(/\s+/).map(Number);
  assert.equal(n, m);
  assert.equal(nnz, lines.length);
  const rows = Array.from({ length: n }, () => []);
  for (const line of lines) {
    const [i, j] = line.trim().split(/\s+/).map(Number);
    rows[i - 1].push(j - 1);
    if (i !== j) rows[j - 1].push(i - 1);
  }
  const trace = [];
  let k = 0;
  for (const row of rows)
    for (const j of row.sort((a, b) => a - b)) {
      trace.push(
        (100000 + (k >> 3)) * 8 + 1,
        (200000 + (k >> 4)) * 8 + 2,
        (300000 + (j >> 3)) * 8 + 3,
      );
      k++;
    }
  return trace;
}
function simulate(trace, sets, policy, warm = trace.length, ways = 8) {
  const n = sets * ways;
  const tags = new Int32Array(n).fill(-1),
    rank = new Int32Array(n);
  const last = new Int32Array(8).fill(-100),
    streak = new Uint8Array(8);
  const owner = new Uint8Array(n),
    kind = new Uint8Array(n),
    used = new Uint8Array(n);
  const w = new Int8Array(8 + 4 + 32);
  const learn = policy === "Perceptron" || policy === "Counter";
  // Three one-hot fields: load site, delta class and site/delta interaction.
  function score(p, d) {
    return w[p] + (policy === "Counter" ? 0 : w[8 + d] + w[12 + 4 * p + d]);
  }
  function train(p, d, label) {
    if (policy === "Perceptron" && label * score(p, d) > 4) return;
    const update = (i) => {
      w[i] = Math.max(-8, Math.min(7, w[i] + label));
    };
    update(p);
    if (policy === "Perceptron") {
      update(8 + d);
      update(12 + 4 * p + d);
    }
  }
  let misses = 0,
    low = 0;
  for (let t = 0; t < trace.length + warm; t++) {
    const e = trace[t % trace.length],
      p = e % 8,
      a = Math.floor(e / 8),
      base = (a % sets) * ways;
    const delta = a - last[p],
      d = delta === 0 ? 0 : delta === 1 ? 1 : Math.abs(delta) <= 8 ? 2 : 3;
    streak[p] = delta === 1 ? Math.min(7, streak[p] + 1) : 0;
    last[p] = a;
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
      used[v] = 1;
      continue;
    }
    if (t >= warm) misses++;
    // Predict before learning from the victim. No future accesses are consulted.
    const demote = learn
      ? score(p, d) < 0
      : policy === "Static3" || (policy === "Guard" && streak[p] >= 4);
    if (t >= warm && demote) low++;
    if (tags[v] !== -1) {
      if (learn) train(owner[v], kind[v], used[v] ? 1 : -1);
      if (policy !== "LRU") {
        const inc = 3 - rank[v];
        for (let i = base; i < base + ways; i++) rank[i] += inc;
      }
    }
    tags[v] = a;
    rank[v] = policy === "LRU" ? t : demote ? 3 : 2;
    owner[v] = p;
    kind[v] = d;
    used[v] = 0;
  }
  return [misses, low];
}
const policies = ["LRU", "SRRIP", "Guard", "Static3", "Counter", "Perceptron"];
for (const p of policies) {
  assert.equal(simulate([0, 8, 0, 8], 1, p, 0, 2)[0], 2);
  assert.equal(simulate([0, 8, 0, 8], 1, p, 0, 1)[0], 4);
  assert.equal(simulate([0, 8, 0, 8], 1, p, 4, 2)[0], 0);
}
assert.deepEqual(simulate([0, 8, 16, 24, 32], 1, "Guard", 0), [5, 1]);
assert.deepEqual(simulate([0, 8, 16], 1, "Perceptron", 0, 1), [3, 1]);
function mixed(n, seed, stride, shared) {
  let x = seed;
  const trace = [];
  for (let i = 0; i < n * 32; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    trace.push(
      8 * Math.floor((x / 2 ** 32) * n * 0.75),
      8 * (100000 + i * stride) + (shared ? 0 : 1),
    );
  }
  return trace;
}
async function main() {
  const matrices = [await matrix(17), await matrix(18)];
  const csv = [
    "KiB,workload,seed,policy,reads,misses,miss_pct,low_priority_fills",
  ];
  for (const sets of [64, 256, 512]) {
    const n = sets * 8;
    function test(name, traces) {
      let avg = [];
      for (const p of policies) {
        let total = 0;
        traces.forEach((tr, i) => {
          const [m, l] = simulate(tr, sets, p);
          const pct = (100 * m) / tr.length;
          total += pct;
          csv.push(
            [
              n / 16,
              name,
              traces.length === 1 ? 0 : i + 11,
              p,
              tr.length,
              m,
              pct.toFixed(5),
              l,
            ].join(","),
          );
        });
        avg.push((total / traces.length).toFixed(4));
      }
      console.log(n / 16, name, ...avg);
    }
    test("bcsstk17", [matrices[0]]);
    test("bcsstk18", [matrices[1]]);
    test("Loop", [Array.from({ length: n * 32 }, (_, i) => 8 * (i % (n / 2)))]);
    for (const [name, stride, shared] of [
      ["Mixed", 1, false],
      ["Stride3", 3, false],
      ["SharedSite", 3, true],
    ]) {
      test(
        name,
        Array.from({ length: 5 }, (_, i) => mixed(n, 11 + i, stride, shared)),
      );
    }
  }
  assert.equal(csv.length, 325);
  fs.writeFileSync("reuse.csv", csv.join("\n") + "\n");
}
main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
