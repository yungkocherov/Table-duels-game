"""Для каждого базового слова находит все существительные словаря, которые можно собрать из его букв.

Запуск: python3 build_words.py russian_nouns.txt subwords.json base_words.txt
"""
import json,sys,collections,random
nouns=set()
for w in open(sys.argv[1],encoding='utf-8'):
    w=w.strip().lower().replace('ё','е')
    if w.isalpha() and 3<=len(w)<=12: nouns.add(w)
print('nouns',len(nouns))
base=open(sys.argv[3],encoding='utf-8').read().split()
res={}
for b in base:
    b=b.replace('ё','е')
    if b not in nouns: print('NOT IN DICT',b); 
    cb=collections.Counter(b)
    subs=[w for w in nouns if w!=b and len(w)<=len(b) and not (collections.Counter(w)-cb)]
    res[b]=sorted(subs,key=lambda w:(-len(w),w))
json.dump(res,open(sys.argv[2],'w',encoding='utf-8'),ensure_ascii=False)
