"""Quick transcription with faster-whisper large-v3-turbo (CPU int8)."""
import sys
from faster_whisper import WhisperModel
m = WhisperModel('mobiuslabsgmbh/faster-whisper-large-v3-turbo', device='cpu', compute_type='int8', cpu_threads=8)
for fn in sys.argv[1:]:
    segs, _ = m.transcribe(fn, language='ja', beam_size=5, vad_filter=False, condition_on_previous_text=False)
    print(fn, '→', ''.join(s.text for s in segs))
