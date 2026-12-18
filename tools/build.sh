#!/usr/bin/env bash
# Пересобирает app/src/main/assets/www/data.json из открытых источников.
# Источники один раз кладутся в tools/sources (в репозиторий не входят):
#   git clone --depth 1 https://github.com/VladDyshlyuk/wwbm-ru-API tools/sources/wwbm-ru-API
#   git clone --depth 1 https://github.com/Harrix/Russian-Nouns   tools/sources/Russian-Nouns
#   git clone --depth 1 https://github.com/evrog/Russian-QA-Jeopardy tools/sources/Russian-QA-Jeopardy
# Столицы в tools/geo/capitals_ru.json сверены со списком https://github.com/nikita-potashev/countries-capitals-json
#   (cd tools/geo && npm install)
set -euo pipefail
cd "$(dirname "$0")"
OUT=../app/src/main/assets/www/data.json
TMP=$(mktemp -d)
python3 -I load_wwbm.py sources "$TMP/wwbm.json"
python3 -I build_words.py sources/Russian-Nouns/dist/russian_nouns.txt "$TMP/subwords.json" base_words.txt
(cd geo && node build_countries.js "$TMP/countries.json" "$TMP/countries_preview.html")
(cd geo && node build_nums.js ../../app/src/main/assets/www/js/nums_data.js)
python3 -I build_si.py sources/Russian-QA-Jeopardy/Russian_QA_Jeopardy_dataset_extended.csv "$TMP/si.json"
python3 -I build_data.py "$TMP/wwbm.json" "$TMP/subwords.json" "$OUT" base_words.txt "$TMP/countries.json" "$TMP/si.json"
echo "Готово: $OUT. Лист контуров для просмотра: $TMP/countries_preview.html"
