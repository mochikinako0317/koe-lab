// node tools/geo_dump.mjs '{"jaw":6,...}' ... -> JSON lines with outline, grid and area function
import { areaFunction, tongue, OUTER_WALL, GEO_NEUTRAL } from '../src/core/geo.js';
const args = process.argv.slice(2); if (!args.length) args.push('{}');
for (const a of args) {
  const art = { ...GEO_NEUTRAL, ...JSON.parse(a) };
  const r = areaFunction(art);
  console.log(JSON.stringify({ art, A: [...r.A], L: r.L, pen: r.pen, outer: OUTER_WALL, tongue: tongue(r.s), lines: r.lines.map((l) => [l.inner, l.outer]) }));
}
