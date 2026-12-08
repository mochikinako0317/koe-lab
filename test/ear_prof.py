import sys, time; sys.path.insert(0, 'py')
from ear import ensure_cuda_env; ensure_cuda_env()
from ear import Ear
import soundfile as sf, numpy as np
from scipy.signal import resample_poly
e = Ear(sys.argv[1])
w = resample_poly(sf.read('out/t_ありがとう.wav')[0], 1, 3).astype(np.float32)
ws = [w] * 16
t = time.time(); F = e.feats(ws); print('feats', time.time() - t)
t = time.time(); enc = e.model.encode(e.ct2.StorageView.from_array(F), to_cpu=True); enc = np.array(enc); print('encode', time.time() - t, enc.dtype, enc.shape)
t = time.time(); E = np.concatenate([enc, enc, enc]); res = e.model.align(e.ct2.StorageView.from_array(E), e.sot + [e.notime], [e.toks('ありがとう')] * 48, [100] * 48); print('align48', time.time() - t)
t = time.time(); print(e.score16(ws, [['ありがとう', 'アリガトウ', '有難う']] * 16, [5] * 16)[:2]); print('score16', time.time() - t)
