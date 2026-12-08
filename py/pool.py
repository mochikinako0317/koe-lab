"""Parallel rendering with several node servers; returns 48k float arrays."""
import os, json, threading, numpy as np, soundfile as sf, uuid
from concurrent.futures import ThreadPoolExecutor
from koe import Synth

SHM = '/dev/shm/koe'
os.makedirs(SHM, exist_ok=True)


class Pool:
    def __init__(self, n=8):
        self.synths = [Synth() for _ in range(n)]
        self.ex = ThreadPoolExecutor(n)

    def render(self, jobs):
        """jobs: list of (params_dict, utt). Returns list of np arrays."""
        tag = uuid.uuid4().hex[:8]
        paths = [f'{SHM}/{tag}_{i}.wav' for i in range(len(jobs))]
        # group consecutive jobs with the same params object to reduce JSON
        chunks = [[] for _ in self.synths]
        for i, j in enumerate(jobs):
            chunks[i % len(self.synths)].append(i)

        def work(k):
            s = self.synths[k]
            by = {}
            for i in chunks[k]:
                by.setdefault(id(jobs[i][0]), []).append(i)
            for _, idxs in by.items():
                s.render([{'utt': jobs[i][1], 'out': paths[i]} for i in idxs], jobs[idxs[0]][0])
        list(self.ex.map(work, range(len(self.synths))))
        out = []
        for p in paths:
            x, _ = sf.read(p, dtype='float32'); out.append(x); os.unlink(p)
        return out

    def close(self):
        for s in self.synths: s.close()
