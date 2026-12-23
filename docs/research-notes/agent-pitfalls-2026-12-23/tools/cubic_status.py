#!/usr/bin/env python3
"""What did cubic's check say on the last commit of each merged PR since 1 Nov?"""
import json,subprocess,collections as C,concurrent.futures as cf
D='<scratch>/data/'
L=lambda n:[json.loads(l) for l in open(D+n+'.jsonl')]
last={c['pr']:c['sha'] for c in L('pr_commits')}
P=[p for p in L('pulls') if p['merged'] and p['author']!='github-actions[bot]' and p['created']>='2026-11-01' and p['n'] in last]
def g(p):
    r=subprocess.run(['gh','api',f"repos/ashiknesin/tiny-agents/commits/{last[p['n']]}/check-runs?per_page=100",'--jq','[.check_runs[]|select(.app.slug=="cubic-dev-ai")|(.output.title//.conclusion)]|first'],capture_output=True,text=True)
    return p['created'][:10],r.stdout.strip() or 'none'
with cf.ThreadPoolExecutor(8) as e: R=list(e.map(g,P))
import re
for lab,a,b in(('Nov','2026-11-01','2026-12-01'),('1-8 Dec','2026-12-01','2026-12-09'),('9-23 Dec','2026-12-09','2027')):
    print(lab,C.Counter(re.sub(r'\d+','N',t)[:60] for d,t in R if a<=d<b).most_common(8))
