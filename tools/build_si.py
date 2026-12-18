"""Отбирает темы «Своей игры» для раунда с вводом ответа.

Источник: набор Russian-QA-Jeopardy (вопросы из Базы вопросов «Что? Где? Когда?», db.chgk.info).
Берутся только темы из пяти вопросов, где все ответы короткие и их можно напечатать с телефона,
а в вопросах нет картинок, звука и раздаточного материала.

Запуск: python3 build_si.py Russian_QA_Jeopardy_dataset_extended.csv si.json
"""
import collections
import csv
import json
import re
import sys

rows = list(csv.DictReader(open(sys.argv[1], encoding='utf-8'), delimiter='\t'))
themes = collections.OrderedDict()
for r in rows:
    themes.setdefault((r['TourName'], (r['Topic'] or '').strip()), []).append(r)

BAD_Q = re.compile(r'доп\d|\[|\]|картинк|изображен|раздат|видео|аудио|на фото|фотограф|слушайте|прослуша|http|www\.|перед вами|на экране|<|>', re.I)
MASK = re.compile(r'\.\.|_|\*')


def clean_answer(a):
    a = re.sub(r'\([^)]*\)', ' ', a or '')
    a = re.split(r'\s[-–—]\s|\.\s|;|/', a.strip())[0]
    a = a.strip(' ."«»\'“”„')
    a = a.replace('"', '').replace('«', '').replace('»', '')
    return re.sub(r'\s+', ' ', a).strip()


def clean_text(t):
    t = re.sub(r'\s+', ' ', (t or '').replace('—', '-').replace('–', '-')).strip()
    return t


def title(name):
    name = clean_text(name).strip(' .:')
    # тема, набранная заглавными, приводится к обычному виду
    if name.upper() == name and len(name) > 3:
        name = name[0] + name[1:].lower()
    return name


out = []
seen_names = set()
for (tour, topic), qs in themes.items():
    if not topic or topic == 'None' or MASK.search(topic) or len(topic) > 40 or len(qs) != 5:
        continue
    qs = sorted(qs, key=lambda r: int(r['QuestionNumber']) if (r['QuestionNumber'] or '').isdigit() else 0)
    items = []
    for r in qs:
        q, a = clean_text(r['QuestionText']), clean_answer(r['Answer'])
        if not (15 <= len(q) <= 170) or BAD_Q.search(q) or BAD_Q.search(r['Answer'] or ''):
            break
        if not (2 <= len(a) <= 22) or len(a.split()) > 3 or not re.fullmatch(r"[А-Яа-яЁёA-Za-z0-9 \-']+", a):
            break
        items.append([q, a])
    if len(items) != 5:
        continue
    name = title(topic)
    # темы-шаблоны вроде «-ть-» без пояснения непонятны
    if re.match(r'^[-–—]|.*[-–—]$', name) or not re.search(r'[А-Яа-яЁёA-Za-z]{3}', name):
        continue
    key = name.lower()
    if key in seen_names:
        continue
    seen_names.add(key)
    authors = sorted({(r['Author Full Name'] or '').strip() for r in qs} - {'', 'None'})
    out.append({'n': name, 's': clean_text(tour)[:80], 'a': ', '.join(authors)[:80], 'q': items})

out.sort(key=lambda t: t['n'].lower())
json.dump(out, open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('тем «Своей игры»:', len(out), 'вопросов:', 5 * len(out), 'байт:', len(json.dumps(out, ensure_ascii=False).encode()))
