import sys, time; sys.path.insert(0, 'py')
from ear import ensure_cuda_env; ensure_cuda_env()
from ear import Ear
import soundfile as sf
name = sys.argv[1] if len(sys.argv) > 1 else 'turbo'
t = time.time(); e = Ear(name); print('load', time.time() - t, e.device)
w = [sf.read(f'out/t_{x}.wav')[0] for x in ['ありがとう', 'こんにちは', 'さかな']]
c = [['ありがとう', 'ありがと'], ['こんにちは'], ['さかな', '魚', 'サカナ']]
wrong = [['さようなら'], ['こんばんは'], ['あかわ']]
t = time.time()
print('right', e.score(w, c, [5, 5, 3])); print('wrong', e.score(w, wrong, [5, 5, 3])); print('t', time.time() - t)
import numpy as np
t = time.time(); ws = w * 22; e.score(ws, c * 22, [5, 5, 3] * 22); print('66 clips', time.time() - t)
