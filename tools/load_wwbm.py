"""Читает вопросы «Кто хочет стать миллионером?» из репозитория wwbm-ru-API и убирает дубли.

Запуск: python3 load_wwbm.py <папка с клоном wwbm-ru-API рядом> wwbm.json
"""
import json,re,sys,collections
D=sys.argv[1]
out=[]
for f,lvl in [('questionsEasy.js',1),('questionsMiddle.js',2),('questionsDifficult.js',3)]:
    t=open(f'{D}/wwbm-ru-API/{f}',encoding='utf-8').read()
    t=t[t.index('['):t.rindex(']')+1]
    try: arr=json.loads(t)
    except Exception as e:
        t2=re.sub(r',\s*\]',']',t); arr=json.loads(t2)
    for q in arr:
        q['lvl']=lvl; out.append(q)
print(len(out), collections.Counter(q['lvl'] for q in out))
seen=set(); uq=[]
for q in out:
    k=re.sub(r'\W+','',q['question'].lower())
    if k in seen: continue
    seen.add(k); uq.append(q)
print('unique',len(uq), collections.Counter(q['lvl'] for q in uq))
json.dump(uq,open(sys.argv[2],'w',encoding='utf-8'),ensure_ascii=False)
