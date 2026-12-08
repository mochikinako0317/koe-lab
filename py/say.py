"""python3 py/say.py "テキスト" out.wav [params.json]"""
import sys, json, subprocess, os, tempfile
sys.path.insert(0, os.path.dirname(__file__))
from frontend import text_to_utt
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def render(items, params=None):
    job = {'params': params or {}, 'items': items}
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False) as f:
        json.dump(job, f); fn = f.name
    subprocess.run(['node', os.path.join(ROOT, 'tools/render.mjs'), fn], check=True, capture_output=True)
    os.unlink(fn)
if __name__ == '__main__':
    params = json.load(open(sys.argv[3])) if len(sys.argv) > 3 else None
    render([{'utt': text_to_utt(sys.argv[1]), 'out': sys.argv[2]}], params)
