"""Learn phonetic parameters with CMA-ES, using the Whisper ear as the listener.

Block-coordinate: each block is a small set of parameters, optimised on training
words that contain the relevant phones. A block result is accepted only if it
beats the current parameters on a held-out minibatch (fresh words).

python3 py/train.py --blocks vowels,k,s,... --gens 40 --out params/learned.json
"""
import sys, os, json, time, argparse, random, copy, numpy as np, cma
sys.path.insert(0, os.path.dirname(__file__))
from ear import ensure_cuda_env
ensure_cuda_env()
from koe import Synth
from pool import Pool
from frontend import text_to_utt
from ear import Ear, candidates

ap = argparse.ArgumentParser()
ap.add_argument('--blocks', default='all')
ap.add_argument('--gens', type=int, default=30)
ap.add_argument('--batch', type=int, default=40)
ap.add_argument('--pop', type=int, default=0)
ap.add_argument('--init', default='params/learned.json')
ap.add_argument('--out', default='params/learned.json')
ap.add_argument('--ear', default='small')
ap.add_argument('--workers', type=int, default=8)
ap.add_argument('--rounds', type=int, default=1)
ap.add_argument('--log', default='out/train_log.jsonl')
ap.add_argument('--seed', type=int, default=1)
args = ap.parse_args()
random.seed(args.seed); np.random.seed(args.seed)

# ---------------------------------------------------------------- params helpers
def get(d, path):
    for k in path.split('.'):
        d = d[int(k)] if isinstance(d, list) else d[k]
    return d

def setp(d, path, v):
    ks = path.split('.')
    for k in ks[:-1]:
        d = d[int(k)] if isinstance(d, list) else d.setdefault(k, {})
    last = ks[-1]
    if isinstance(d, list): d[int(last)] = v
    else: d[last] = v

S0 = Synth()
over = json.load(open(args.init)) if os.path.exists(args.init) else {}
full = S0.call(cmd='params', params=over)['params']
S0.close()

# ---------------------------------------------------------------- blocks
def rng_rel(v, lo, hi):  # relative range
    return (v * lo, v * hi)

def cons_block(c, full):
    S = full['cons'][c]; ps = []
    if isinstance(S.get('x'), dict):
        for v in 'aiueo': ps.append((f'cons.{c}.x.{v}', 'abs', 1.6))
    elif 'x' in S: ps.append((f'cons.{c}.x', 'abs', 1.6))
    if 'w' in S and full.get('model') != 'geo': ps.append((f'cons.{c}.w', 'rel', (0.5, 2.0)))  # no width in geo
    if 'ac' in S and S['type'] != 'tap': ps.append((f'cons.{c}.ac', 'box', (0.0, 0.5)))
    if S['type'] == 'tap': ps.append((f'cons.{c}.ac', 'box', (0.0, 0.3)))
    ps.append((f'cons.{c}.dur', 'rel', (0.4, 2.2)))
    if 'fdur' in S: ps.append((f'cons.{c}.fdur', 'rel', (0.4, 2.2)))
    if S.get('vot', 0) > 0: ps.append((f'cons.{c}.vot', 'box', (0.0, 0.09)))
    if 'abd' in S:  # glottal opening: h needs an open glottis, voiced consonants a nearly closed one
        lim = (0.2, 0.6) if S['type'] == 'h' else (0.0, 0.08) if S.get('voiced') else (0.0, 0.6)
        ps.append((f'cons.{c}.abd', 'box', lim))
    if 'lip' in S: ps.append((f'cons.{c}.lip', 'box', (0.05, 4.0)))
    if 'velum' in S: ps.append((f'cons.{c}.velum', 'box', (0.05, 1.0)))
    if 'palX' in S: ps += [(f'cons.{c}.palX', 'abs', 1.6), (f'cons.{c}.palAc', 'box', (0.0, 0.6))]
    return ps

def vowel_block(v):
    if full.get('model') == 'geo':   # articulator positions (jaw deg, tongue/tip cm, lips cm)
        # step range around the current value, clipped to the physical box used by fit_geo_vowels.py (jaw >= 0: no over-closure)
        return ([(f'geo.vowels.{v}.{k}', 'absb', r) for k, r in (('jaw', (4.0, 0, 20)), ('bx', (0.8, 2.5, 6.4)), ('by', (0.8, 5.5, 9.8)),
                                                                  ('tx', (0.8, 5.0, 7.4)), ('ty', (0.8, 6.5, 9.6)))]
                + [(f'geo.vowels.{v}.lipH', 'box', (0.05, 2.5)), (f'geo.vowels.{v}.lipW', 'box', (1.0, 3.5))])
    return [(f'vowels.{v}.q.{k}', 'abs', 0.8) for k in range(5)] + [(f'vowels.{v}.lip', 'box', (0.1, 6.0))]

GLOBAL = [('synth.fricGain', 'box', (0.1, 4)), ('synth.teethGain', 'box', (0, 5)), ('synth.aspGain', 'box', (0.0, 0.6)),
          ('synth.burstGain', 'box', (0, 0.01)), ('synth.wallGain', 'box', (0, 1.0)), ('synth.compliance', 'box', (2e-4, 3e-3)), ('synth.Rec', 'box', (800, 3000)),
          ('tiers.body', 'box', (15, 90)), ('tiers.tip', 'box', (40, 220)), ('tiers.lips', 'box', (40, 220)),
          ('tiers.velum', 'box', (20, 120)), ('tiers.glot', 'box', (30, 160))]
NBLOCK = [('N.velum', 'box', (0.05, 1.0)), ('N.dur', 'rel', (0.5, 1.8)), ('N.uvX', 'box', (10.2, 12.5)), ('N.uvAcMid', 'box', (0, 1.0))]

def block_spec(name, full):
    if name.startswith('V'): return vowel_block(name[1])
    if name == 'global': return GLOBAL
    if name == 'N': return NBLOCK
    return cons_block(name, full)

def block_phones(name):
    if name.startswith('V'): return ('v', name[1])
    if name in ('global',): return None
    if name == 'N': return ('v', 'N')
    return ('c', name)

DEFAULT_SYNTH = {'fricGain': 0.08, 'teethGain': 0.12, 'aspGain': 0.015, 'burstGain': 0.0015, 'wallGain': 0.25, 'compliance': 1e-3, 'Rec': 1600}
full.setdefault('synth', {})
for k, v in DEFAULT_SYNTH.items(): full['synth'].setdefault(k, v)

# ---------------------------------------------------------------- data
train = json.load(open('data/words_train.json'))
for w in train:
    w['utt'] = text_to_utt(w['w'])
    cs, vs = set(), set()
    for g in w['utt']['groups']:
        for ph in g:
            for m in ph['moras']:
                if m['c']: cs.add(m['c']); cs.add(m['c'].rstrip('y') if m['c'] not in ('y',) and m['c'].endswith('y') else m['c'])
                vs.add(m['v'])
    w['cs'], w['vs'] = cs, vs
    w['cands'] = candidates(w['w'], w['r'])

def words_for(name):
    ph = block_phones(name)
    if ph is None: return train
    kind, sym = ph
    return [w for w in train if (sym in w['cs'] if kind == 'c' else sym in w['vs'])]

# ---------------------------------------------------------------- vector mapping
def encode(spec, full):
    lo, hi, x0 = [], [], []
    for path, kind, r in spec:
        v = get(full, path)
        if kind == 'abs': l, h = v - r, v + r
        elif kind == 'absb': l, h = max(v - r[0], r[1]), min(v + r[0], r[2])
        elif kind == 'rel': l, h = v * r[0], v * r[1]
        else: l, h = r
        v = min(max(v, l), h)
        lo.append(l); hi.append(h); x0.append((v - l) / (h - l + 1e-12))
    return np.array(lo), np.array(hi), np.array(x0)

def apply(spec, full, lo, hi, x):
    P = copy.deepcopy(full)
    xc = np.clip(x, 0, 1)
    for (path, _, _), l, h, v in zip(spec, lo, hi, xc):
        setp(P, path, float(l + v * (h - l)))
    return P

# ---------------------------------------------------------------- evaluation
pool = Pool(args.workers)
ear = Ear(args.ear)
print('ear on', ear.device, flush=True)

def evaluate(Ps, words, seed=0):
    jobs = [(P, w['utt']) for P in Ps for w in words]
    wavs = pool.render(jobs)
    cands = [w['cands'] for P in Ps for w in words]
    norms = [w['n'] for P in Ps for w in words]
    sc = ear.score(wavs, cands, norms).reshape(len(Ps), len(words))
    return sc.mean(1), sc

def log(rec):
    with open(args.log, 'a') as f: f.write(json.dumps(rec, ensure_ascii=False) + '\n')

def save(full):
    keep = {k: full[k] for k in ('model', 'geo', 'vowels', 'cons', 'N', 'synth', 'tiers', 'cl', 'devoice', 'f0', 'glottis', 'mora') if k in full}
    json.dump(keep, open(args.out, 'w'), indent=1, ensure_ascii=False)

ALL = ['Va', 'Vi', 'Vu', 'Ve', 'Vo', 'k', 'g', 's', 'sh', 't', 'd', 'n', 'h', 'm', 'r', 'ch', 'ts', 'z', 'j', 'b', 'p', 'y', 'w', 'f', 'N', 'global']
blocks = ALL if args.blocks == 'all' else args.blocks.split(',')

for rnd in range(args.rounds):
    for name in blocks:
        spec = block_spec(name, full)
        pool_words = words_for(name)
        if len(pool_words) < 8:
            print('skip', name, len(pool_words)); continue
        lo, hi, x0 = encode(spec, full)
        pop = args.pop or (4 + int(3 * np.log(len(spec))) + 4)
        es = cma.CMAEvolutionStrategy(list(x0), 0.18, {'popsize': pop, 'bounds': [0, 1], 'verbose': -9, 'seed': args.seed + rnd})
        t0 = time.time()
        bestx, bestf = x0, -1e9
        for gen in range(args.gens):
            batch = random.sample(pool_words, min(args.batch, len(pool_words)))
            X = es.ask()
            Ps = [apply(spec, full, lo, hi, x) for x in X] + [full]
            f, _ = evaluate(Ps, batch)
            es.tell(X, list(-f[:-1]))
            rel = f[:-1] - f[-1]
            print(f'[{name}] gen {gen} cur {f[-1]:.3f} best {f[:-1].max():.3f} mean {f[:-1].mean():.3f} '
                  f'({time.time()-t0:.0f}s)', flush=True)
        # validate the CMA mean and the best-seen against current on fresh words
        cand_x = [es.result.xfavorite, es.result.xbest]
        vb = random.sample(pool_words, min(len(pool_words), 2 * args.batch))
        Ps = [apply(spec, full, lo, hi, x) for x in cand_x] + [full]
        f, _ = evaluate(Ps, vb)
        k = int(np.argmax(f[:-1]))
        accepted = f[k] > f[-1] + 0.005
        changes = {p: (round(get(full, p), 4), round(get(Ps[k], p), 4)) for p, _, _ in spec}
        print(f'[{name}] validate cur {f[-1]:.3f} new {f[k]:.3f} -> {"ACCEPT" if accepted else "reject"}', flush=True)
        log({'round': rnd, 'block': name, 'cur': float(f[-1]), 'new': float(f[k]), 'accepted': bool(accepted),
             'changes': changes, 'time': time.time() - t0})
        if accepted:
            full = Ps[k]; save(full)
pool.close()
