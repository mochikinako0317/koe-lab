"""The 'ear': Whisper teacher-forced log-likelihood of target transcriptions.

score = log sum_{orthographies} P(text | audio), normalised per mora.
Used as the training signal. (Evaluation uses a different model, free decoding.)
"""
import os, sys, numpy as np
TORCH_DIR = os.path.expanduser('~/.local/opt/koe-torch')
if os.path.isdir(os.path.join(TORCH_DIR, 'torch')) and TORCH_DIR not in sys.path:
    sys.path.insert(0, TORCH_DIR)
import torch
from transformers import WhisperForConditionalGeneration, WhisperFeatureExtractor, WhisperTokenizer
from scipy.signal import resample_poly


def kata2hira(s):
    return ''.join(chr(ord(c) - 0x60) if 'ァ' <= c <= 'ヶ' else c for c in s)


def hira2kata(s):
    return ''.join(chr(ord(c) + 0x60) if 'ぁ' <= c <= 'ゖ' else c for c in s)


class Ear:
    def __init__(self, name='openai/whisper-small', device=None, dtype=None):
        self.device = device or ('cuda' if torch.cuda.is_available() else 'cpu')
        self.dtype = dtype or (torch.float16 if self.device == 'cuda' else torch.float32)
        self.model = WhisperForConditionalGeneration.from_pretrained(name, torch_dtype=self.dtype).to(self.device).eval()
        fe = WhisperFeatureExtractor.from_pretrained(name)
        self.tok = WhisperTokenizer.from_pretrained(name)
        self.mel = torch.tensor(np.array(fe.mel_filters), dtype=torch.float32, device=self.device)  # (201, n_mels)
        self.win = torch.hann_window(400, device=self.device)
        self.prefix = self.tok.convert_tokens_to_ids(['<|startoftranscript|>', '<|ja|>', '<|transcribe|>', '<|notimestamps|>'])
        self.eot = self.tok.convert_tokens_to_ids('<|endoftext|>')
        self._tokcache = {}

    def features(self, wavs16):
        x = torch.zeros(len(wavs16), 480000, device=self.device)
        for i, w in enumerate(wavs16):
            w = torch.as_tensor(np.asarray(w, dtype=np.float32)[:480000], device=self.device)
            x[i, :len(w)] = w
        st = torch.stft(x, 400, 160, window=self.win, return_complex=True)
        mag = st[..., :-1].abs() ** 2
        mel = torch.einsum('fm,bft->bmt', self.mel, mag)
        lg = torch.clamp(mel, min=1e-10).log10()
        lg = torch.maximum(lg, lg.amax(dim=(1, 2), keepdim=True) - 8.0)
        return ((lg + 4.0) / 4.0).to(self.dtype)

    def toks(self, text):
        if text not in self._tokcache:
            self._tokcache[text] = self.tok.encode(text, add_special_tokens=False)
        return self._tokcache[text]

    @torch.no_grad()
    def encode(self, wavs16):
        return self.model.model.encoder(self.features(wavs16)).last_hidden_state

    @torch.no_grad()
    def logp(self, enc, idx, texts):
        """enc: encoder states (B,T,D); idx: list of row indices into enc; texts: candidate strings.
        returns total log P(text + eot) for each (idx, text) pair."""
        seqs = [self.prefix + self.toks(t) + [self.eot] for t in texts]
        L = max(len(s) for s in seqs)
        ids = torch.full((len(seqs), L), self.eot, dtype=torch.long, device=self.device)
        mask = torch.zeros(len(seqs), L, device=self.device)
        for i, s in enumerate(seqs):
            ids[i, :len(s)] = torch.tensor(s, device=self.device)
            mask[i, len(self.prefix):len(s)] = 1
        e = enc[torch.as_tensor(idx, device=self.device)]
        out = self.model.model.decoder(input_ids=ids[:, :-1], encoder_hidden_states=e).last_hidden_state
        logits = self.model.proj_out(out).float()
        lp = torch.log_softmax(logits, -1).gather(-1, ids[:, 1:, None])[..., 0]
        return (lp * mask[:, 1:]).sum(1).cpu().numpy()

    def score(self, wavs48, cands, norms):
        """wavs48: list of 48k arrays; cands: list of list of candidate strings; norms: per-item mora counts.
        returns per-item normalised log-likelihood (logsumexp over candidates)."""
        wavs16 = [resample_poly(w, 1, 3) for w in wavs48]
        out = np.zeros(len(wavs16))
        B = 32
        for b0 in range(0, len(wavs16), B):
            enc = self.encode(wavs16[b0:b0 + B])
            idx, texts, owner = [], [], []
            for j in range(b0, min(b0 + B, len(wavs16))):
                for c in cands[j]:
                    idx.append(j - b0); texts.append(c); owner.append(j)
            lps = []
            for c0 in range(0, len(texts), 96):
                lps.append(self.logp(enc, idx[c0:c0 + 96], texts[c0:c0 + 96]))
            lps = np.concatenate(lps)
            for j in range(b0, min(b0 + B, len(wavs16))):
                v = lps[[k for k, o in enumerate(owner) if o == j]]
                m = v.max(); out[j] = (m + np.log(np.exp(v - m).sum())) / norms[j]
        return out


def candidates(w, r):
    c = [w, r, hira2kata(r)]
    return list(dict.fromkeys(c))
