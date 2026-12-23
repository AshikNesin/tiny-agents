#!/usr/bin/env python3
"""Hand-assigned class per AI-review finding (index into data/findings.jsonl). Rejected findings are dropped."""
import json,collections as C,re
D='<scratch>/data/'
F=[json.loads(l) for l in open(D+'findings.jsonl')]
def ex(s):
    o=set()
    for t in s.split():
        a,_,b=t.partition('-'); o|=set(range(int(a),int(b or a)+1))
    return o
K={
'DOC prose/changeset/ADR contradicts or copies code':'3 4 22 36-39 46 59 60 70 71 73 75 77 78 85 93 96 100 102 103 110 113 114 126 127 130-132 138 144 146 148 151 154-158 167 179 186 201 202 213 216 220 221 225 227-229 234 235 238 241 245 249 256-258 279-281 283 285 286 289 294 300 313 317 319-322 324 327 329-331 334 337 343 347 349-351 353 363-366 368-372 374-380 382-389 391 393 405 415-420 422 423 425-428 434 435 438-440 442 449 455 459 466 471 477 478 480 482 484 487 488 501 516 520 521 523-526 529 537 541-543 547-549 551 575 579 586',
'TEST passes without proving the behaviour':'15 19 25 33 52 64 101 109 133 141 142 170 178 211 214 217 233 246 248 278 282 290-292 302 332 339 392 394 396 429 445 447 452 462 472 489-497 504 517 522 550 580 581',
'FLAKE test timing or leaked state':'17 90-92 116 152 174 208 218 219 303 325 333 395 398 421 456 463 465 468 518 533 559 560 582',
'RACE stale read before await/lock, not atomic, retry':'2 13 24 43 98 120 194 198 200 205-207 226 271 273 293 326 407-409 451 454 460 461 464 202',
'SECURITY guard bypassable, fail-open or optional':'0 16 49 50 150 175 263 272 288 310-312 314 323 328 450 457 508 510 544 545 553 567 574 576',
'SILENT failure hidden, or error text names wrong cause':'7 8 12 14 21 44 76 79 80 83 89 107 159 231 236 239 242 247 250-252 254 255 260-262 275-277 295 301 308 356 357 402 403 430 502 503 507 519 530 531 558 578',
'CLIENT-STATE draft lost, unloaded=default, stale cache':'48 69 153 162 163 165 173 176 190-193 195 209 224 232 264 265 269 274 390 399 404 410-413 432 436',
'PARITY second engine/client/copy of the rule not updated':'6 30 34 88 136 164 168 172 188 189 341 397 406 414 424 554 563 569 570',
'LINT-HOLE a check/gate has a bypass':'105 106 117 122-124 128 129 197 361 381 467 473 476 479 481 485 486 513 527 540',
'LEAK resource not released on failure/shutdown':'10 31 47 53 62 68 119 135 453 556 557',
'UNBOUNDED memory/prompt/time or avoidable latency':'1 32 97 99 360 498 539 562 571 573 583 587',
'CONFIG option accepted then ignored / env semantics changed':'28 54 57 61 145 230 237 253 259 270 284 287 315 318 335 546 572',
'UI layout/focus/feedback':'51 55 56 58 63 65-67 180 182 196 212 215 348 352 437 561 568',
}
cls={}
for k,s in K.items():
    for i in ex(s): cls.setdefault(i,k)
rows=[];un=[]
for i,o in enumerate(F):
    if o['verdict']=='rejected': continue
    o['cls']=cls.get(i,'OTHER edge-case logic'); o['i']=i; rows.append(o)
json.dump(rows,open(D+'classified.json','w'))
def area(p):
    p=p.replace('apps/web/src/',''); a=p.split('/')
    if p.startswith('mobile'):return 'mobile/android'
    if a[0] in('tests','packages','server','client','docs','scripts'): return '/'.join(a[:3 if a[0]=='server' and len(a)>3 else 2])
    return a[0]
T=C.Counter(r['cls'] for r in rows)
print(len(rows),'non-rejected of',len(F))
for k,n in T.most_common():
    rs=[r for r in rows if r['cls']==k]; m=C.Counter(r['date'][5:7] for r in rs)
    print(f"{k} | {n} | fixed {sum(r['verdict']=='fixed' for r in rs)} | PRs {len({r['pr'] for r in rs})} | {min(r['date'] for r in rs)}..{max(r['date'] for r in rs)} | Oct {m['10']} Nov {m['11']} Dec {m['12']} | P0/P1 {sum(r['sev'] in('P0','P1') for r in rs)} | {C.Counter(area(r['path']) for r in rs).most_common(5)}")
dd=[r for r in rows if r['cls'].startswith('DOC')]
print('DOC by file',C.Counter('changeset/changelog' if re.search('changeset|no-release|CHANGELOG',r['path']) else 'adr' if '/adr/' in r['path'] else 'docs/reference' if 'reference' in r['path'] else 'docs/features+guides' if r['path'].startswith('docs/') else '.agents' if r['path'].startswith('.agents') else 'other' for r in dd))
