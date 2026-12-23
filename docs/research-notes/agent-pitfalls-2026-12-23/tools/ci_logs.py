#!/usr/bin/env python3
"""Merge-vs-CI timing, main redness, and failing test files / gates from failed job logs."""
import json,re,subprocess,collections as C,concurrent.futures as cf,datetime as T,statistics as S,os
D='<scratch>/data/'; R='repos/ashiknesin/tiny-agents'
L=lambda n:[json.loads(l) for l in open(D+n+'.jsonl')]
dt=lambda s:T.datetime.fromisoformat(s.replace('Z','+00:00'))
runs=L('runs'); since=runs[-1]['created']
T_=[r for r in runs if r['wf']=='Tests']
P=[p for p in L('pulls') if p['merged'] and p['created']>since and p['author']!='github-actions[bot]']
c=C.Counter(); red=[]
for p in P:
    rs=[r for r in T_ if r['branch']==p['head'] and r['event']=='pull_request' and r['created']<=p['merged']]
    if not rs: c['no Tests run before merge']+=1; continue
    last=max(rs,key=lambda r:r['created'])
    if dt(last['updated'])<=dt(p['merged']): c['finished before merge: '+str(last['conclusion'])]+=1
    else: c['merged while Tests still running; ended '+str(last['conclusion'])]+=1; 
    if last['conclusion']=='failure': red.append(p['n'])
print('merged PRs since',since[:10],len(P),dict(c)); print('failed run at merge head:',red)
for ev in('push','pull_request','merge_group'):
    x=C.Counter(r['conclusion'] for r in T_ if r['event']==ev); d=x['success']+x['failure']; print(ev,dict(x),'red',round(x['failure']/d,2) if d else None)
wk=C.defaultdict(C.Counter)
os.makedirs(D+'logs',exist_ok=True)
F=L('failruns'); ids={f['id']:f for f in F[:100]}
J=[j for j in L('fail_jobs') if j['run'] in ids and j['conclusion']=='failure']
def log(j):
    f=D+f"logs/{j['id']}.txt"
    if not os.path.exists(f):
        r=subprocess.run(['gh','api',f"{R}/actions/jobs/{j['id']}/logs"],capture_output=True); open(f,'wb').write(r.stdout)
    return open(f,errors='replace').read()
with cf.ThreadPoolExecutor(8) as e: logs=list(e.map(log,J))
tf=C.Counter(); tn=C.Counter(); gates=C.Counter(); kinds=C.Counter(); shas=C.defaultdict(set)
for j,t in zip(J,logs):
    t=re.sub(r'\x1b\[[0-9;]*m','',t)
    if len(t)<200: kinds['no log']+=1; continue
    fs=set(re.findall(r'FAIL\s+(?:\S*?[|:]?\S*\s+)?((?:tests|packages|apps|scripts)/\S+?\.(?:test|spec)\.tsx?)',t)); ns=set(re.findall(r'FAIL\s+.*?((?:tests|packages|apps)/\S+?\.test\.tsx? > .{0,110})',t))
    g=set(re.findall(r'(?m)^\S+Z (?:##\[error\]|✗|✖|×|FAIL(?:ED)?:?)\s*(.{4,90})',t))
    for x in fs: tf[x]+=1; shas[x].add(ids[j['run']]['branch'])
    for x in ns: tn[x]+=1
    for x in g: gates[re.sub(r'\d+','N',x)]+=1
print('jobs',len(J),kinds); print('test files:'); [print('  ',n,len(shas[f]),f) for f,n in tf.most_common(30)]
print('tests:'); [print('  ',n,f) for f,n in tn.most_common(20)]
print('errors:'); [print('  ',n,f) for f,n in gates.most_common(45)]
