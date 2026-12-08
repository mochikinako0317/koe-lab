import sys; sys.path.insert(0,'py')
import numpy as np, soundfile as sf
from scipy.signal import resample_poly
from faster_whisper.feature_extractor import FeatureExtractor
import ear
class Dummy: pass
e = ear.Ear.__new__(ear.Ear); e.model = Dummy(); e.model.n_mels = 80; e.fe = FeatureExtractor(feature_size=80)
w = resample_poly(sf.read('out/t_ありがとう.wav')[0], 1, 3).astype(np.float32)
ref = e.fe(w, padding=480000 - len(w))[:, :3000]
import time; t=time.time(); mine = e.feats([w])[0]; print('time', time.time()-t)
print('max abs diff', np.abs(ref - mine).max(), 'shape', ref.shape)
