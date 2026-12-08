import sys, time, json; sys.path.insert(0, 'py')
from ear import ensure_cuda_env; ensure_cuda_env()
from ear import Ear, candidates
from pool import Pool
from frontend import text_to_utt
import numpy as np
from scipy.signal import resample_poly
e = Ear('small')
words = json.load(open('data/words_dev.json'))[:64]
pool = Pool(8)
wavs = pool.render([({}, text_to_utt(w['w'])) for w in words]) + pool.render([({}, text_to_utt(w['w'])) for w in words[1:] + words[:1]])
pool.close()
w16 = [resample_poly(x, 1, 3).astype(np.float32) for x in wavs]
cands = [candidates(w['w'], w['r']) for w in words] * 2   # second half: mismatched audio
norms = [w['n'] for w in words] * 2
def run(frames):
    F = e.feats(w16)
    out = np.zeros(len(w16))
    t = time.time()
    for b0 in range(0, len(w16), 32):
        Fb = np.ascontiguousarray(F[b0:b0 + 32, :, :frames])
        enc = np.array(e.model.encode(e.ct2.StorageView.from_array(Fb), to_cpu=True))
        rows, texts, own = [], [], []
        for j in range(Fb.shape[0]):
            for c in cands[b0 + j]: rows.append(j); texts.append(e.toks(c)); own.append(b0 + j)
        res = e.model.align(e.ct2.StorageView.from_array(np.ascontiguousarray(enc[rows])), e.sot + [e.notime], texts, [frames // 2] * len(rows))
        lp = np.array([np.log(np.maximum(r.text_token_probs, 1e-12)).sum() for r in res]); own = np.array(own)
        for j in range(Fb.shape[0]):
            v = lp[own == b0 + j]; m = v.max(); out[b0 + j] = (m + np.log(np.exp(v - m).sum())) / norms[b0 + j]
    return out, time.time() - t
full, tf = run(3000)
for fr in (3000, 1000, 400, 300):
    s, t = run(fr)
    match, mism = s[:64], s[64:]
    print(f'frames {fr}: time {t:.2f}s  matched {match.mean():.2f} mismatched {mism.mean():.2f}  auc {np.mean(match[:,None] > mism[None,:]):.3f}  corr_with_full {np.corrcoef(s[:64], full[:64])[0,1]:.3f}')
