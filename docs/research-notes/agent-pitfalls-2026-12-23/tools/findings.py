#!/usr/bin/env python3
"""Pair each AI-reviewer finding with its reply and verdict -> data/findings.jsonl"""
import json,re,collections as C
D='<scratch>/data/'
r=[json.loads(l) for l in open(D+'review_comments.jsonl')]
rep=C.defaultdict(list)
for x in r:
    if x['reply_to']: rep[x['reply_to']].append(x)
out=[]
BOT={'cubic-dev-ai[bot]','capy-ai[bot]','pullfrog[bot]','cursor[bot]'}
for x in r:
    if x['reply_to'] or x['author'] not in BOT: continue
    b=re.sub(r'<!--.*?-->','',x['body'],flags=re.S)
    b=re.sub(r'<details>.*?</details>','',b,flags=re.S); b=re.sub(r'<a href.*','',b,flags=re.S)
    m=re.search(r'\b(P[0-3])\b',b); 
    b=' '.join(b.split())
    rs=[y['body'] for y in rep[x['id']]if y['author'] not in BOT]; t=' '.join(rs)
    addr='Addressed in' in x['body']
    if addr: v='fixed'
    elif re.search(r'\b(not chang|not fix|kept as|keeping|kept|declin|won.t|not valid|false positive|leaving|by design|on purpose|intentional|not doing|left as|no change|pre-existing|out of scope|disagree|doesn.t apply|not a bug|not applicable|outdated)',t[:220],re.I): v='rejected'
    elif re.search(r'\b(fixed|fix(es)?|done|valid|good catch|correct|added|changed|removed|agreed|addressed|now|right|updated)\b',t[:400],re.I): v='fixed'
    else: v='other-reply' if rs else 'no-reply'
    out.append(dict(id=x['id'],pr=x['pr'],date=x['date'][:10],bot=x['author'][:5],sev=m and m[1],path=x['path'],text=b,verdict=v,reply=t[:500]))
with open(D+'findings.jsonl','w') as f:
    for o in out: f.write(json.dumps(o)+'\n')
print(len(out),C.Counter(o['verdict'] for o in out),C.Counter((o['date'][:7],o['verdict']) for o in out))
