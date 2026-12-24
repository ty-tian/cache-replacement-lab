const fs = require("node:fs");
const file = __dirname + "/bcsstk18.mtx.gz";
const url =
  "https://math.nist.gov/pub/MatrixMarket2/Harwell-Boeing/bcsstruc2/bcsstk18.mtx.gz";
async function main() {
  const data = fs.existsSync(file)
    ? fs.readFileSync(file)
    : Buffer.from(await (await fetch(url)).arrayBuffer());
  const hash = require("node:crypto")
    .createHash("sha256")
    .update(data)
    .digest("hex");
  if (
    hash !== "05a1b09ab7fcd47e816c87aa374c23c6278bc50e7a2d3516ff5d7a868feaae5c"
  )
    throw Error("Matrix checksum mismatch");
  if (!fs.existsSync(file)) fs.writeFileSync(file, data, { flag: "wx" });
  require("./cache.cjs");
}
main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
