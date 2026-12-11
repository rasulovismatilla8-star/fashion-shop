// Эталонные тела (размер M по сетке MOON) → JSON для Blender
const path = require("path"), fs = require("fs");
const proj = process.argv[2], out = process.argv[3];
globalThis.window = globalThis;
require(path.join(proj, "avatar-data.js"));
const { create } = require(path.join(proj, "avatar.js"));
const A = create(globalThis.MH_DATA);
const REF = {
  f: { gender: "f", height: 168, weight: 58, shape: "none", overrides: { bust: 88, waist: 70, hips: 96 } },
  m: { gender: "m", height: 180, weight: 76, shape: "none", overrides: { bust: 98, waist: 84, hips: 100 } },
};
for (const g of ["f", "m"]) {
  const r = A.build(REF[g]);
  console.log(g, JSON.stringify(r.meas));
  fs.writeFileSync(path.join(out, `ref_${g}.json`), JSON.stringify({
    params: REF[g], meas: r.meas, levels: r.levels, joints: r.joints,
    pos: Array.from(r.pos, (v) => +v.toFixed(5)),
    body: Array.from(A.tris.body), tights: Array.from(A.tris.tights), skirt: Array.from(A.tris.skirt), eyes: Array.from(A.tris.eyes),
  }));
}
