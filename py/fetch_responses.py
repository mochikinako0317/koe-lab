"""Fetch the anonymous listening-test answers from D1 (admin only: needs the Cloudflare login of wrangler).

python3 py/fetch_responses.py            # remote D1
python3 py/fetch_responses.py --local    # the local D1 of `wrangler dev` (testing)

Writes one file per answer, in the pages' download format (+ survey, flags, received_on, source):
  data/listen_results/d1-<receipt>.json   (test 1)    data/listen2_results/d1-<receipt>.json   (test 2)
These folders are git-ignored: answers never go into the public repository.
Then: python3 py/listen_analyze.py data/listen_results/ ; python3 py/listen2_analyze.py data/listen2_results/
"""
import json, os, subprocess, sys

WRANGLER = os.environ.get('WRANGLER', 'npx wrangler')
where = '--local' if '--local' in sys.argv else '--remote'
cmd = WRANGLER.split() + ['d1', 'execute', 'koe-listen', where, '--json', '--command',
                          'SELECT submission_id, test, stim, received_on, survey, result, flags FROM responses']
out = subprocess.run(cmd, cwd=os.path.join(os.path.dirname(__file__), '..', 'api'), capture_output=True, text=True)
if out.returncode:
    sys.exit(out.stderr[-2000:])
rows = json.loads(out.stdout)[0]['results']
n = {'listen1': 0, 'listen2': 0}
for r in rows:
    d = json.loads(r['result'])
    d.update(source='d1', test=r['test'], stim=r['stim'], received_on=r['received_on'],
             survey=json.loads(r['survey']) if r['survey'] else None, flags=r['flags'].split(',') if r['flags'] else [])
    folder = 'data/listen_results' if r['test'] == 'listen1' else 'data/listen2_results'
    os.makedirs(folder, exist_ok=True)
    rc = r['submission_id'].replace('-', '')[:8].upper()
    json.dump(d, open(f'{folder}/d1-{rc}.json', 'w'), ensure_ascii=False, indent=1)
    n[r['test']] += 1
print(f"test 1: {n['listen1']}  test 2: {n['listen2']}  (from {where[2:]} D1)")
