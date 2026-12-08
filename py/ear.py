"""The 'ear': teacher-forced Whisper log-likelihood of target transcriptions (CTranslate2, GPU).

score(item) = log sum_{orthographies} P(text | audio) / n_morae
Training uses a small Whisper; evaluation uses a different, larger model with free decoding.

CUDA 12 runtime libraries are borrowed (read-only) from an existing conda env via LD_LIBRARY_PATH.
"""
import os, sys, glob, numpy as np

CUDA_LIBS = sorted(glob.glob(os.path.expanduser('~/miniconda3/envs/futon-asr/lib/python3.*/site-packages/nvidia/*/lib')))


def ensure_cuda_env():
    """Re-exec the current script with LD_LIBRARY_PATH set (must be called before importing ctranslate2)."""
    if CUDA_LIBS and os.environ.get('KOE_LD') != '1':
        os.environ['LD_LIBRARY_PATH'] = ':'.join(CUDA_LIBS + [os.environ.get('LD_LIBRARY_PATH', '')])
        os.environ['KOE_LD'] = '1'
        os.execv(sys.executable, [sys.executable] + sys.argv)


from scipy.signal import resample_poly

MODELS = {
    'small': os.path.expanduser('~/projects/koe-lab/models/whisper-small-ct2'),
    'turbo': 'mobiuslabsgmbh/faster-whisper-large-v3-turbo',
}


def kata2hira(s):
    return ''.join(chr(ord(c) - 0x60) if 'ァ' <= c <= 'ヶ' else c for c in s)


def hira2kata(s):
    return ''.join(chr(ord(c) + 0x60) if 'ぁ' <= c <= 'ゖ' else c for c in s)


def candidates(w, r):
    return list(dict.fromkeys([w, r, hira2kata(r)]))


def model_path(name):
    p = MODELS.get(name, name)
    if os.path.isdir(p): return p
    from huggingface_hub import snapshot_download
    return snapshot_download(p)


class Ear:
    def __init__(self, name='small', device='cuda', ctx=500):
        self.ctx = ctx  # encoder window in mel frames (3000 = Whisper's full 30 s)
        import ctranslate2, tokenizers
        from faster_whisper.feature_extractor import FeatureExtractor
        path = model_path(name)
        if device == 'cuda' and ctranslate2.get_cuda_device_count() == 0: device = 'cpu'
        self.device = device
        self.model = ctranslate2.models.Whisper(path, device=device,
                                                compute_type='float16' if device == 'cuda' else 'int8')
        self.fe = FeatureExtractor(feature_size=self.model.n_mels)
        self.tok = tokenizers.Tokenizer.from_file(os.path.join(path, 'tokenizer.json'))
        tid = self.tok.token_to_id
        self.sot = [tid('<|startoftranscript|>'), tid('<|ja|>'), tid('<|transcribe|>')]
        self.notime = tid('<|notimestamps|>')
        self.eot = tid('<|endoftext|>')
        self._cache = {}
        self.ct2 = ctranslate2

    def toks(self, text):
        if text not in self._cache:
            self._cache[text] = self.tok.encode(' ' + text if False else text, add_special_tokens=False).ids
        return self._cache[text]

    def feats(self, wavs16):
        """Exact Whisper log-mel for 30 s windows, computing the STFT only over the non-silent part."""
        nm = self.model.n_mels
        F = np.zeros((len(wavs16), nm, 3000), np.float32)
        mel = self.fe.mel_filters  # (n_mels, 201)
        win = np.hanning(401)[:-1].astype(np.float32)
        for i, w in enumerate(wavs16):
            x = np.asarray(w, np.float32)[:480000]
            n = len(x)
            nfr = min(3000, (n + 200) // 160 + 2)
            xp = np.concatenate([x[1:201][::-1], x, np.zeros(nfr * 160 + 400, np.float32)])
            idx = np.arange(nfr)[:, None] * 160 + np.arange(400)[None, :]
            spec = np.abs(np.fft.rfft(xp[idx] * win, axis=1)) ** 2  # (nfr, 201)
            m = mel @ spec.T  # (n_mels, nfr)
            lg = np.log10(np.maximum(m, 1e-10))
            gmax = max(lg.max(), -10.0)
            floor = gmax - 8.0
            lg = np.maximum(lg, floor)
            F[i, :, :nfr] = (lg + 4.0) / 4.0
            F[i, :, nfr:] = (max(-10.0, floor) + 4.0) / 4.0
        return F

    def score16(self, wavs16, cands, norms, B=16):
        out = np.zeros(len(wavs16))
        for b0 in range(0, len(wavs16), B):
            sub = wavs16[b0:b0 + B]
            F = np.ascontiguousarray(self.feats(sub)[:, :, :self.ctx])
            enc = self.model.encode(self.ct2.StorageView.from_array(F), to_cpu=True)
            enc = np.array(enc)
            rows, texts, owner, nfr = [], [], [], []
            for j in range(len(sub)):
                for c in cands[b0 + j]:
                    rows.append(j); texts.append(self.toks(c)); owner.append(b0 + j)
                    nfr.append(min(self.ctx // 2, int(len(sub[j]) / 320) + 1))
            E = enc[rows]
            res = self.model.align(self.ct2.StorageView.from_array(np.ascontiguousarray(E)),
                                   self.sot + [self.notime], texts, nfr)
            lp = np.array([np.sum(np.log(np.maximum(r.text_token_probs, 1e-12))) for r in res])
            owner = np.array(owner)
            for j in range(len(sub)):
                v = lp[owner == b0 + j]
                m = v.max(); out[b0 + j] = (m + np.log(np.exp(v - m).sum())) / norms[b0 + j]
        return out

    def score(self, wavs48, cands, norms):
        return self.score16([resample_poly(w, 1, 3).astype(np.float32) for w in wavs48], cands, norms)
