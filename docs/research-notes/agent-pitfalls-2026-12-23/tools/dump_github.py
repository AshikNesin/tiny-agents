#!/usr/bin/env python3
"""Read-only GitHub dump, paged by hand. usage: dump_github.py [review|conv|pulls|issues|reviews|commits|details|runs|jobs]..."""
import json,subprocess,sys,os,concurrent.futures as cf
D='<scratch>/data/'; R='repos/ashiknesin/tiny-agents'
def get(p,tries=3):
    for i in range(tries):
        r=subprocess.run(['gh','api',p],capture_output=True,text=True)
        if r.returncode==0: return json.loads(r.stdout)
    print('FAIL',p,r.stderr[:200],file=sys.stderr); return None
def pages(p,key=None,maxp=60):
    out=[];n=1
    while n<=maxp:
        d=get(f"{p}{'&' if '?' in p else '?'}per_page=100&page={n}")
        if d is None: break
        if key: d=d[key]
        out+=d
        if len(d)<100: break
        n+=1
    return out
def save(n,rows):
    with open(D+n+'.jsonl','w') as f:
        for r in rows: f.write(json.dumps(r)+'\n')
    print(n,len(rows))
def load(n): return [json.loads(l) for l in open(D+n+'.jsonl')]
def pmap(f,xs):
    with cf.ThreadPoolExecutor(8) as e: return list(e.map(f,xs))
num=lambda u:int(u.rsplit('/',1)[1])
for w in sys.argv[1:]:
    if w=='review': save('review_comments',[dict(id=c['id'],author=(c['user'] or {}).get('login'),utype=(c['user'] or {}).get('type'),app=(c.get('performed_via_github_app') or {}).get('slug'),pr=num(c['pull_request_url']),path=c['path'],line=c.get('line'),orig_line=c.get('original_line'),commit=c['original_commit_id'],date=c['created_at'],reply_to=c.get('in_reply_to_id'),body=c['body']) for c in pages(R+'/pulls/comments?sort=created&direction=asc')])
    if w=='conv': save('conversation_comments',[dict(id=c['id'],author=(c['user'] or {}).get('login'),utype=(c['user'] or {}).get('type'),app=(c.get('performed_via_github_app') or {}).get('slug'),pr=num(c['issue_url']),is_pr='/pull/' in c['html_url'],date=c['created_at'],body=c['body']) for c in pages(R+'/issues/comments?sort=created&direction=asc')])
    if w=='pulls': save('pulls',[dict(n=p['number'],title=p['title'],body=p['body'],author=p['user']['login'],state=p['state'],draft=p['draft'],created=p['created_at'],closed=p['closed_at'],merged=p['merged_at'],head=p['head']['ref'],base=p['base']['ref'],labels=[l['name'] for l in p['labels']],sha=p['merge_commit_sha']) for p in pages(R+'/pulls?state=all&sort=created&direction=asc')])
    if w=='issues': save('issues',[dict(n=p['number'],title=p['title'],body=p['body'],author=p['user']['login'],state=p['state'],reason=p.get('state_reason'),created=p['created_at'],closed=p['closed_at'],labels=[l['name'] for l in p['labels']]) for p in pages(R+'/issues?state=all&sort=created&direction=asc') if 'pull_request' not in p])
    prs=lambda:[p['n'] for p in load('pulls')]
    if w=='reviews': save('reviews',[dict(pr=n,author=(r['user'] or {}).get('login'),state=r['state'],date=r.get('submitted_at'),commit=r['commit_id'],body=r['body']) for n,rs in zip(prs(),pmap(lambda n:pages(f'{R}/pulls/{n}/reviews'),prs())) for r in rs])
    if w=='details': save('pr_details',[{k:d[k] for k in('number','additions','deletions','changed_files','commits','comments','review_comments','merged','merged_by')}|{'merged_by':(d['merged_by'] or {}).get('login')} for d in pmap(lambda n:get(f'{R}/pulls/{n}'),prs()) if d])
    if w=='files': save('pr_files',[dict(pr=n,files=[(f['filename'],f['additions'],f['deletions'],f['status']) for f in fs]) for n,fs in zip(prs(),pmap(lambda n:pages(f'{R}/pulls/{n}/files'),prs()))])
    if w=='commits': save('pr_commits',[dict(pr=n,sha=c['sha'],date=c['commit']['committer']['date'],msg=c['commit']['message'],author=c['commit']['author']['name']) for n,cs in zip(prs(),pmap(lambda n:pages(f'{R}/pulls/{n}/commits'),prs())) for c in cs])
    rf=lambda r:dict(id=r['id'],wf=r['name'],path=r['path'],event=r['event'],branch=r['head_branch'],sha=r['head_sha'],status=r['status'],conclusion=r['conclusion'],created=r['created_at'],started=r['run_started_at'],updated=r['updated_at'],attempt=r['run_attempt'],title=r['display_title'])
    if w=='runs': save('runs',[rf(r) for r in pages(R+'/actions/runs','workflow_runs',10)])
    if w=='failruns': save('failruns',[rf(r) for r in pages(R+'/actions/workflows/test.yml/runs?status=failure','workflow_runs',10)])
    if w=='jobs':
        ids=[r['id'] for r in load('failruns')][:300]
        save('fail_jobs',[dict(run=i,name=j['name'],conclusion=j['conclusion'],id=j['id'],start=j['started_at'],end=j['completed_at'],steps=[s['name'] for s in j['steps'] if s['conclusion']=='failure']) for i,d in zip(ids,pmap(lambda i:get(f'{R}/actions/runs/{i}/jobs?per_page=100'),ids)) if d for j in d['jobs']])
