#!/usr/bin/env python3
"""Rerunnable git-history extraction. Usage: githist.py [repo] [outdir]
Writes commits.jsonl (all non-merge), corrective.tsv."""
import subprocess,re,sys,json,os
REPO=sys.argv[1] if len(sys.argv)>1 else '/home/user/tiny-agents'
OUT=sys.argv[2] if len(sys.argv)>2 else os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','findings')
REF='origin/main'
def git(*a): return subprocess.run(['git','-C',REPO,*a],capture_output=True,text=True,errors='replace',check=True).stdout
raw=git('log','--no-merges','--reverse','-M','--numstat','--date=short','--format=%x1e%H%x1f%cd%x1f%ct%x1f%an%x1f%s%x1f%b%x1f',REF)
# Not product fixes: bot releases, boilerplate syncs, marketing film/site
SKIP=re.compile(r'^(chore: version packages|Demo:|Teaser:|Site:|Film|chore\(groot\)|sync\(groot\)|sync with groot|WIP |wip:|Init commit)',re.I)
# A: subject says it corrects something
SUBJ=re.compile(r"(^fix\b|\bfix(es|ed|ing)?\b|\brevert|\bfollow-?up|\bactually\b|\bagain\b|\bregression|\bflak|\bbroke|\bbroken\b|\brestor(e|es|ed)\b|\bmiss(ed|ing)\b|\bforg[eo]t|\bstale\b|\bdrift|out of sync|\bbug|\bleak|\brace[sd]?\b|\bcrash|\bfriction|\baudit\b|\bstop(s|ping)?\b|\bno longer\b|\bnever\b|\brefuse|\bbring .* (back|in (line|step))|\bre-?record|\bre-?land|\bwrong\b|\bfail(s|ed)?\b|\bhang|\bbackfill|\bgreen\b|\bsteady|\bsurviv|\bunbreak|\bharden|\bdon't\b|\bonly (once|when|while)\b|\baddress (react|findings)|\bclear react doctor)",re.I)
# B: body carries an explicit fix item (bullet/line starting with fix, or strong defect words)
BFIX=re.compile(r"^\s*(?:[-*]\s*)?(?:fix(?:es|ed)?\b(?:\(|:| )|revert\b)",re.I|re.M)
BSTRONG=re.compile(r"\b(regression|flaky|flaked|broke\b|out of sync|out of step|had drifted|drifted|stale copy|was reverted|forgot|went red|turned CI red|raced|race condition|never (?:worked|ran|fired|reached)|silently|crashed|leaked)\b",re.I)
rows=[]
for rec in raw.split('\x1e')[1:]:
    p=rec.split('\x1f'); sha,date,ct,an,s,b,stat=p[0],p[1],int(p[2]),p[3],p[4],p[5],p[6]
    files=[]
    for l in stat.strip().splitlines():
        a,d,f=l.split('\t',2)
        m=re.search(r'\{(.*?) => (.*?)\}',f)
        if m: f=(f[:m.start()]+m.group(2)+f[m.end():]).replace('//','/')
        elif ' => ' in f: f=f.split(' => ')[1]
        files.append((f,0 if a=='-' else int(a),0 if d=='-' else int(d)))
    skip=bool(SKIP.search(s))
    tier=''
    if not skip:
        if SUBJ.search(s): tier='A'
        elif BFIX.search(b): tier='B'
        elif BSTRONG.search(b): tier='C'
    feat=bool(re.match(r'(feat\b|Add\b|Let\b|Show\b|Bring\b)|.*\b(add|new)\b',s,re.I)) and tier!='A' and not skip
    rows.append(dict(sha=sha,date=date,ct=ct,author=an,subject=s,body=b,files=files,tier=tier,skip=skip,feat=feat))
with open(f'{OUT}/commits.jsonl','w') as f:
    for r in rows: f.write(json.dumps(r)+'\n')
with open(f'{OUT}/corrective.tsv','w') as f:
    f.write('sha\tdate\ttier\tsubject\tfiles_touched\tlines_changed\tfiles\n')
    for r in rows:
        if r['tier']:
            f.write('\t'.join([r['sha'][:10],r['date'],r['tier'],r['subject'].replace('\t',' '),str(len(r['files'])),str(sum(a+d for _,a,d in r['files'])),','.join(x[0] for x in r['files'][:40])])+'\n')
from collections import Counter
print('non-merge',len(rows),'skipped',sum(r['skip'] for r in rows),'tiers',Counter(r['tier'] for r in rows),'feat',sum(r['feat'] for r in rows))
