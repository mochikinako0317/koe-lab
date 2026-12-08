import sys; sys.path.insert(0, 'py')
from ear import ensure_cuda_env; ensure_cuda_env()
from ear import Ear
import soundfile as sf, numpy as np
from scipy.signal import resample_poly
e = Ear('turbo')
w = resample_poly(sf.read('out/t_ありがとう.wav')[0], 1, 3).astype(np.float32)
F = e.feats([w]); sv = e.ct2.StorageView.from_array(F)
r = e.model.generate(sv, [e.sot + [e.notime]], beam_size=1, return_scores=True, max_length=40)
print(r[0].sequences_ids, r[0].scores, [e.tok.decode([t]) for t in r[0].sequences_ids[0]])
print('ours', e.toks('ありがとう'))
res = e.model.align(sv, e.sot + [e.notime], [e.toks('ありがとう') + [e.eot]], [len(w)//320])
print('probs', res[0].text_token_probs)
res = e.model.align(sv, e.sot, [e.toks('ありがとう') + [e.eot]], [len(w)//320])
print('probs no-notime', res[0].text_token_probs)
