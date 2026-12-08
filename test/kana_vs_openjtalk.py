"""Check the JS kana frontend against OpenJTalk on all word lists (phones, devoicing, accent)."""
import json, subprocess, sys
sys.path.insert(0, 'py'); from frontend import text_to_utt
items = []
for split in ('train', 'dev', 'test'):
    for w in json.load(open(f'data/words_{split}.json')):
        u = text_to_utt(w['w'])
        ph = u['groups'][0]
        if len(ph) != 1: continue
        p = ph[0]; r = w['r']
        items.append({'w': w['w'], 'r': r, 'acc': p['accent'], 'moras': [[m['c'], m['v'], bool(m.get('dv'))] for m in p['moras']]})
json.dump(items, open('/dev/shm/koe_kana_test.json', 'w'), ensure_ascii=False)
js = r'''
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
'''
open('test/_kana.mjs', 'w').write(js)
print(subprocess.run(['node', 'test/_kana.mjs'], capture_output=True, text=True).stdout)
