import sys, numpy as np
from scipy.signal import find_peaks
y = np.fromfile(sys.argv[1], dtype=np.float32); sr = 48000
Y = np.abs(np.fft.rfft(y * np.hanning(len(y)) , 1<<17)); f = np.fft.rfftfreq(1<<17, 1/sr)
db = 20*np.log10(Y+1e-12); m = f < 5500
pk, _ = find_peaks(db[m], prominence=3)
out = []
for p in pk[:6]:
    # -3 dB bandwidth
    lv = db[p]-3; l=p; r=p
    while l>0 and db[l]>lv: l-=1
    while r<len(db)-1 and db[r]>lv: r+=1
    out.append(f"{f[p]:.0f}Hz(B{f[r]-f[l]:.0f})")
print(' '.join(out))
tr, _ = find_peaks(-db[m], prominence=6)
print('troughs:', ' '.join(f"{f[t]:.0f}" for t in tr[:5]))
