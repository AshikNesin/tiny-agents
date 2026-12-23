#!/usr/bin/env python3
"""PR shape + CI numbers from the JSONL dumps."""
import json,collections as C,statistics as S,datetime as T,re
D='<scratch>/data/'
L=lambda n:[json.loads(l) for l in open(D+n+'.jsonl')]
dt=lambda s:T.datetime.fromisoformat(s.replace('Z','+00:00'))
def q(v,p): v=sorted(v); return v[min(len(v)-1,int(p*len(v)))] if v else None
P=L('pulls'); det={d['number']:d for d in L('pr_details')}; files={f['pr']:f['files'] for f in L('pr_files')}
wk=C.Counter(dt(p['created']).strftime('%G-W%V') for p in P); print('PRs/week',dict(sorted(wk.items())))
cl=[p for p in P if p['state']=='closed']; print('state',C.Counter('merged' if p['merged'] else p['state'] for p in P),'closed unmerged share',round(sum(not p['merged'] for p in cl)/len(cl),3))
def gen(f): return bool(re.search(r'pnpm-lock|\.(json|svg|png|webp|aria|snap|lock|lockfile)$|/drizzle/|wire/|CHANGELOG',f))
def shape(ps,l):
    d=[det[p['n']] for p in ps if p['n'] in det]
    cf=[x['changed_files'] for x in d]; ln=[x['additions']+x['deletions'] for x in d]
    hand=[sum(a+b for f,a,b,_ in files[x['number']] if not gen(f)) for x in d]
    hrs=[(dt(p['merged'])-dt(p['created'])).total_seconds()/3600 for p in ps if p['merged']]
    dirs=[len({('/'.join(f[0].split('/')[:4]) if f[0].startswith('apps/') else '/'.join(f[0].split('/')[:2])) for f in files[x['number']]}) for x in d]
    print(l,'n',len(d),'files med/p90',S.median(cf),q(cf,.9),'lines med/p90',S.median(ln),q(ln,.9),'hand lines med/p90',S.median(hand),q(hand,.9),'commits med/p90',S.median(x['commits'] for x in d),q([x['commits'] for x in d],.9),'hrs-to-merge med/p90',round(S.median(hrs),2),round(q(hrs,.9),1),'areas med/p90',S.median(dirs),q(dirs,.9),'>1000 hand lines',sum(h>1000 for h in hand))
hum=[p for p in P if not re.match(r'(?i)(chore\(?release|version packages|release)',p['title']) and p['author']!='github-actions[bot]']
print('non-release',len(hum)); shape(hum[-150:],'last150')
for m in('2026-10','2026-11','2026-12'): shape([p for p in hum if p['created'].startswith(m)],m)
# mobile together with server
tch=lambda n,pre:any(f[0].startswith(pre) for f in files[n])
rec=[p for p in hum if p['created']>='2026-12-01' and p['merged']]
print('Dec merged',len(rec),'touch mobile',sum(tch(p['n'],'mobile/') for p in rec),'touch shared/api',sum(tch(p['n'],'apps/web/src/shared/api') for p in rec),'shared/api w/o mobile',sum(tch(p['n'],'apps/web/src/shared/api') and not tch(p['n'],'mobile/') for p in rec))
print('no tests touched but apps/packages src touched',sum((tch(p['n'],'apps/web/src') or tch(p['n'],'packages/')) and not any('test' in f[0].lower() for f in files[p['n']]) for p in rec))
hot=C.Counter(f[0] for p in rec for f in files[p['n']]); print('hot files Dec',hot.most_common(40))
# follow-ups
mg={p['n']:dt(p['merged']) for p in P if p['merged']}
fu=[]
for p in P:
    if p['author']=='github-actions[bot]': continue
    t=p['title']; b=p['body'] or ''
    refs={int(x) for x in re.findall(r'(?:#|/pull/)(\d+)',t+' '+b)}
    near=[r for r in refs if r in mg and r<p['n'] and 0<=(dt(p['created'])-mg[r]).total_seconds()<=3*86400]
    isfix=bool(re.search(r'(?i)^(fix|revert|hotfix|repair|restore|stop )|\bfix(es)?\b',t))
    strong=[r for r in near if re.search(r'(?i)(follow.?up (to|of|for|from)|broke|regress|introduced|since|caused|left|missed|after|review (comments|findings) (on|from)|fix(es)?( the)?[^.\n]{0,60})[^\n]{0,60}(#|/pull/)'+str(r)+r'\b',t+'\n'+b)]
    if near: fu.append((p['n'],p['created'][:10],bool(p['merged']),isfix,strong,near,t))
print('refs a PR merged <=3d before',len(fu),'fix-titled',sum(x[3] for x in fu),'fix/follow-up wording next to ref',sum(bool(x[4]) for x in fu),'either',sum(x[3] or bool(x[4]) for x in fu))
json.dump(fu,open(D+'followups.json','w'))
# CI
R=L('runs')[:300]; print('runs',R[-1]['created'],R[0]['created'])
def tab(R):
    w=C.defaultdict(C.Counter)
    for r in R: w[r['wf']][r['conclusion'] or r['status']]+=1
    for k,c in sorted(w.items(),key=lambda x:-sum(x[1].values())):
        done=c['success']+c['failure']+c['timed_out']+c['startup_failure']; print('  ',k,sum(c.values()),dict(c),'fail rate',round((done-c['success'])/done,3) if done else None)
tab(R); print('--1000 runs since',L('runs')[-1]['created']); tab(L('runs'))
def dur(r): return (dt(r['updated'])-dt(r['started'])).total_seconds()/60
for ev in('pull_request','push','merge_group'):
    v=[dur(r) for r in L('runs') if r['wf']=='Tests' and r['conclusion']=='success' and r['event']==ev]
    if v: print('Tests success min',ev,len(v),'med',round(S.median(v),1),'p90',round(q(v,.9),1))
F=L('failruns'); print('failed Tests runs total',len(F),'by week',dict(sorted(C.Counter(dt(f['created']).strftime('%G-W%V') for f in F).items())),'by event',C.Counter(f['event'] for f in F))
J=[j for j in L('fail_jobs')]; ids=[f['id'] for f in F]
for lab,sel in(('last30',set(ids[:30])),('last100',set(ids[:100])),('last300',set(ids[:300]))):
    jj=[j for j in J if j['run'] in sel and j['conclusion']=='failure']
    print(lab,'jobs',C.Counter(j['name'] for j in jj).most_common(8)); print('   steps',C.Counter(re.sub(r'\$\{\{.*|--shard=\S+.*','',s)[:70] for j in jj for s in (j['steps'] or ['<no step: runner/infra>'])).most_common(22))
