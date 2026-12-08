
import fs from 'fs'; import { kanaToUtt } from '../src/core/kana.js';
const items = JSON.parse(fs.readFileSync('/dev/shm/koe_kana_test.json'));
let ok=0, okPh=0, okDv=0, bad=[];
for (const it of items) {
  // insert accent mark after mora #acc of the reading (count moras via the parser itself)
  const u0 = kanaToUtt(it.r); const ms = u0.groups[0][0].moras;
  const ph = ms.map(m=>[m.c,m.v]); const exp = it.moras.map(m=>[m[0],m[1]]);
  const phOk = JSON.stringify(ph)===JSON.stringify(exp);
  const dvOk = phOk && ms.every((m,k)=>m.dv===it.moras[k][2]);
  okPh += phOk; okDv += dvOk;
  if (!phOk || !dvOk) bad.push(it.w+' '+it.r+' js='+ms.map(m=>(m.c||'')+m.v+(m.dv?'*':'')).join('.')+' ojt='+it.moras.map(m=>(m[0]||'')+m[1]+(m[2]?'*':'')).join('.'));
}
console.log('n', items.length, 'phones ok', okPh, 'devoice ok', okDv);
console.log(bad.slice(0,25).join('\n'));
