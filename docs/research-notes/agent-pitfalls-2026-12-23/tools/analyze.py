#!/usr/bin/env python3
"""Reads findings/commits.jsonl + tools/labels.py. Prints class, hotspot, latency, refix and trend tables (all measured)."""
import json,os,re,subprocess,sys,datetime as dt
from collections import Counter,defaultdict
H=os.path.dirname(os.path.abspath(__file__)); OUT=os.path.join(H,'..','findings'); REPO='/home/user/tiny-agents'
sys.path.insert(0,H); import labels as L
R=[json.loads(l) for l in open(f'{OUT}/commits.jsonl')]; by={r['sha'][:8]:r for r in R}
order={r['sha'][:8]:i for i,r in enumerate(R)}
def git(*a): return subprocess.run(['git','-C',REPO,*a],capture_output=True,text=True,errors='replace').stdout
bad=set(); lab=defaultdict(set)
def ids(s):
    o=[]
    for x in s.split():
        if x in by: o.append(x) if x not in o else None
        else: bad.add(x)
    return o
CL={k:ids(v) for k,v in L.CLASSES.items()}; SB={k:ids(v) for k,v in L.SUB.items()}
for k,v in CL.items():
    for s in v: lab[s].add(k[0])
FP={x for x in L.FALSE_POSITIVE if x in by}
cor={s for s,r in by.items() if r['tier']=='A' and s not in FP}|{s for s in lab if lab[s]!={'O'}}
PREV=set(L.PREVENTION)
corr=[r for r in R if r['sha'][:8] in cor]
json.dump(sorted(cor),open(f'{OUT}/corrective-shas.json','w'))
with open(f'{OUT}/corrective-curated.tsv','w') as f:
    f.write('sha\tdate\tclasses\tsubject\tfiles_touched\tlines_changed\tfiles\n')
    for r in corr: f.write('\t'.join([r['sha'][:10],r['date'],''.join(sorted(lab[r['sha'][:8]])),r['subject'].replace('\t',' '),str(len(r['files'])),str(sum(a+d for _,a,d in r['files'])),','.join(x[0] for x in r['files'][:40])])+'\n')
GEN=re.compile(r'(^|/)(CHANGELOG\.md|pnpm-lock\.yaml|package\.json|version\.properties|_journal\.json|\d+_snapshot\.json)$|^\.changeset/|^\.no-release/|^docs/adr/|^apps/web/drizzle/|\.(png|jpg|mp4|aria)$|durations\.json$|baseline')
P=print
P('invalid ids (ignored):',sorted(bad)); P('regex tier A',sum(r['tier']=='A' for r in R),'false positives',len(FP),'curated corrective',len(cor),'labelled',len(lab),'unlabelled',len(cor-set(lab)))
P('\n# CLASSES\nclass|n|of which prevention|first|last|after enforcer(s)|top areas')
def area(f):
    p=f.split('/')
    if f.startswith('apps/web/src/server/api/') or f.startswith('apps/web/src/client/'): return '/'.join(p[:6] if f.startswith('apps/web/src/server') else p[:5])
    if f.startswith('mobile/android'): return 'mobile/android'
    if f.startswith('.agents/skills'): return '/'.join(p[:3])
    if p[0] in('packages','tests'): return '/'.join(p[:2] if len(p)<4 else p[:3])
    return '/'.join(p[:2]) if len(p)>1 else f
def line(k,v,key):
    d=sorted(v,key=lambda s:order[s]); a=Counter()
    for s in d:
        for x in {area(f[0]) for f in by[s]['files'] if not GEN.search(f[0])}: a[x]+=1
    e='; '.join(f"{n} ({by[s]['date'][5:]}): {sum(order[x]>order[s] and x not in PREV for x in d)} after" for n,s in L.ENFORCERS.get(key,[])) or 'none'
    P(f"{k}|{len(d)}|{sum(x in PREV for x in d)}|{by[d[0]]['date']}|{by[d[-1]]['date']}|{e}|{', '.join(f'{x} {n}' for x,n in a.most_common(5))}")
for k,v in sorted(CL.items(),key=lambda x:-len(x[1])): line(k,v,k[0])
P(); [line(k,v,k.split()[0]) for k,v in SB.items()]
P('\n# per class per week'); wk=lambda r:'%d-W%02d'%dt.datetime.fromtimestamp(r['ct'],dt.timezone.utc).isocalendar()[:2]
W=sorted({wk(r) for r in R}); P('class|'+'|'.join(w[5:] for w in W))
for k,v in CL.items():
    c=Counter(wk(by[s]) for s in v); P(k[:40]+'|'+'|'.join(str(c[w]) for w in W))
P('\n# TREND week|non-merge|excluding bot releases, syncs, film|corrective|ratio|A-regex ratio')
for w in W:
    a=[r for r in R if wk(r)==w]; b=[r for r in a if not r['skip']]; c=[r for r in b if r['sha'][:8] in cor]; t=[r for r in b if r['tier']=='A']
    P(f"{w}|{len(a)}|{len(b)}|{len(c)}|{100*len(c)/len(b):.0f}%|{100*len(t)/len(b):.0f}%")
P('\n# HOT FILES (generated and version files left out) file|corrective|all commits|lines now|share')
fc,fa=Counter(),Counter()
# rename map so counts follow a file to its current path
cur=set(git('ls-tree','-r','--name-only','origin/main').split('\n'))
ren={}
for l in git('log','--no-merges','-M','--diff-filter=R','--name-status','--format=','origin/main').split('\n'):
    q=l.split('\t')
    if len(q)==3 and q[1] not in ren: ren[q[1]]=q[2]
def now(f):
    seen=set()
    while f not in cur and f in ren and f not in seen: seen.add(f); f=ren[f]
    return f
for r in R:
    fs={now(f[0]) for f in r['files']}
    for f in fs: fa[f]+=1
    if r['sha'][:8] in cor:
        for f in fs: fc[f]+=1
def loc(f):
    return len(git('show','origin/main:'+f).split('\n'))-1 if f in cur else 'deleted'
n=0
for f,c in fc.most_common(400):
    if GEN.search(f): continue
    P(f"{f}|{c}|{fa[f]}|{loc(f)}|{100*c/fa[f]:.0f}%"); n+=1
    if n==30: break
P('\n## same, only files that still exist and are not tests/docs/skills'); n=0
for f,c in fc.most_common(2000):
    if GEN.search(f) or f not in cur or re.match(r'tests/|docs/|\.agents|\.github|AGENTS|README|mobile/(AGENTS|CHANGELOG)|\.env',f) or '/src/test/' in f: continue
    P(f"{f}|{c}|{fa[f]}|{loc(f)}|{100*c/fa[f]:.0f}%"); n+=1
    if n==30: break
P('\n# HOT DIRS dir|corrective|all'); dc,da=Counter(),Counter()
for r in R:
    ds={os.path.dirname(now(f[0])) for f in r['files'] if not GEN.search(f[0])}
    for d in ds: da[d]+=1
    if r['sha'][:8] in cor:
        for d in ds: dc[d]+=1
for d,c in dc.most_common(15): P(f"{d or '(root)'}|{c}|{da[d]}|{'exists' if any(x.startswith(d+'/') for x in cur) else 'deleted'}")
P('\n# LATENCY: corrective commit on the same source file within N days of a feature commit')
SRC=re.compile(r'\.(ts|tsx|mjs|kt)$')
feats=[r for r in R if r['feat'] and r['sha'][:8] not in cor]
cf=defaultdict(list); af=defaultdict(list)
for r in R:
    for f in r['files']:
        g=now(f[0]); af[g].append(r['ct'])
        if r['sha'][:8] in cor and len(r['files'])<=60: cf[g].append(r['ct'])
last=max(r['ct'] for r in R)
for days in (1,3,7):
    w=days*86400; tot=hit=pre=0; fh=0; base=bt=0; el=0
    for r in feats:
        if last-r['ct']<w: continue
        el+=1; any_=False
        for f in r['files']:
            g=now(f[0])
            if GEN.search(g) or not SRC.search(g): continue
            tot+=1
            pre+=any(r['ct']-w<=t<r['ct'] for t in cf[g])
            if any(r['ct']<t<=r['ct']+w for t in cf[g]): hit+=1; any_=True
        fh+=any_
    P(f"{days}d: features {el}; with >=1 file corrected {fh} ({100*fh/el:.0f}%); file touches {tot}, corrected after {hit} ({100*hit/tot:.0f}%), control: corrected in the same window BEFORE {pre} ({100*pre/tot:.0f}%)")
P('\nfix-on-fix: corrective commits whose source file was itself corrected in the 3 days before')
k=0;m=0
for r in corr:
    fs=[now(f[0]) for f in r['files'] if SRC.search(f[0]) and not GEN.search(f[0])]
    if not fs: continue
    m+=1; k+=any(any(r['ct']-3*86400<=t<r['ct'] for t in cf[g]) for g in fs)
P(f"{k} of {m} ({100*k/m:.0f}%)")
P('\n# test/CI/docs-only share of corrective commits')
T=re.compile(r'^(tests/|\.github/|scripts/|\.agents/|docs/|AGENTS\.md|vitest|vite\.config|playwright|knip|package\.json|pnpm-lock|\.changeset/|\.no-release/|CHANGELOG|mobile/.*(src/test/|CHANGELOG|package\.json|version\.properties)|\.groot|doctor|\.claude|\.kilo|\.vite-hooks|README|CONTRIBUTING)')
for lo,hi in(('2026-10-17','2026-11-14'),('2026-11-15','2026-11-30'),('2026-12-01','2026-12-24')):
    c=[r for r in corr if lo<=r['date']<=hi and r['files']]; t=[r for r in c if all(T.match(f[0]) for f in r['files'])]
    P(f"{lo}..{hi}: {len(t)} of {len(c)} ({100*len(t)/len(c):.0f}%)")
P('\n# main red, in the words of the commit (hand read)')
for s in L.MAIN_RED: P(s,by[s]['date'],by[s]['subject'][:90])
P('\n# RE-FIX CLUSTERS: corrective commits (<=15 source files) sharing >=30% of files and a subject keyword, within 30 days')
STOP=set("a an the of to in on and or for with from its it is as at by that when one not no so fix fixes fixed fix( test tests chat code page into only two their them how what new add keep make show bot bots after before while web same every each".split())
def kw(r): return {w for w in re.findall(r'[a-z0-9]{4,}',r['subject'].lower())}-STOP
C=[(r,{now(f[0]) for f in r['files'] if SRC.search(f[0]) and not GEN.search(f[0])},kw(r)) for r in corr]; C=[c for c in C if 0<len(c[1])<=15]
par=list(range(len(C)))
def root(x):
    while par[x]!=x: x=par[x]
    return x
for x in range(len(C)):
    for y in range(x):
        if C[x][0]['ct']-C[y][0]['ct']<30*86400 and len(C[x][1]&C[y][1])/min(len(C[x][1]),len(C[y][1]))>=.3 and C[x][2]&C[y][2]: par[root(x)]=root(y)
g=defaultdict(list)
for x in range(len(C)): g[root(x)].append(C[x][0])
for v in sorted(g.values(),key=lambda v:-len(v)):
    if len(v)>1: P(f"[{len(v)}]",' || '.join(f"{r['sha'][:8]} {r['date'][5:]} {r['subject'][:60]}" for r in v))
P('\n# UNLABELLED corrective'); 
for r in corr:
    if r['sha'][:8] not in lab: P(r['sha'][:8],r['date'][5:],r['subject'][:110])
P('\n# CORRECTIVE WORK ON CODE SINCE DELETED')
SR=lambda f: SRC.search(f) and not GEN.search(f) and not T.match(f)
alld=some=tot=0; tl=dl=0
for r in corr:
    fs=[(now(f[0]),f[1]+f[2]) for f in r['files'] if SR(f[0])]
    if not fs: continue
    tot+=1; d=[f for f,_ in fs if f not in cur]; alld+=len(d)==len(fs); some+=bool(d)
    if len(r['files'])<=60: tl+=sum(n for _,n in fs); dl+=sum(n for f,n in fs if f not in cur)
P(f"corrective commits with product source: {tot}; every file since deleted {alld}; some {some}; lines {tl}, on deleted files {dl} ({100*dl/tl:.0f}%)")
a=sum(f[1] for r in R for f in r['files'] if SR(f[0])); 
P(f"product source lines ever added {a}; lines in the tree now {sum(loc(f) for f in cur if SR(f))}")
P('Code: prefixed commits',sum(r['subject'].startswith('Code:') for r in R))
P('# hot dirs line counts (source now)')
for d,_ in dc.most_common(15):
    if d: P(d,sum(loc(f) for f in cur if os.path.dirname(f)==d and SRC.search(f)))
