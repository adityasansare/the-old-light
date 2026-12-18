// Constellation stick figures (d3-celestial, © Olaf Frohn, BSD-3-Clause)
//   data/raw/ext/lines.json  ->  public/data/lines.json   [[con, [[raDeg, decDeg], ...]], ...]
import fs from "node:fs";
const src = JSON.parse(fs.readFileSync(process.argv[2] ?? "data/raw/ext/lines.json", "utf8"));
const out = [];
for (const f of src.features)
  for (const line of f.geometry.coordinates)
    out.push([f.id, line.map(([ra, dec]) => [Math.round(((ra + 360) % 360) * 100) / 100, Math.round(dec * 100) / 100])]);
fs.writeFileSync("public/data/lines.json", JSON.stringify(out));
console.log(`wrote public/data/lines.json: ${out.length} polylines`);
