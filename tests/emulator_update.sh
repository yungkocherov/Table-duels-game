#!/usr/bin/env bash
# Проверка обновления без переустановки. На эмулятор ставится «старая» сборка того же кода
# с номером версии 1. Она должна сама найти последний релиз на GitHub, скачать папку www
# и перейти на неё: тогда на главном экране появится номер текущей сборки.
# Проверка зависит от интернета на сервере сборки, поэтому её провал сборку не роняет.
set -u
OLD="$1"
EXPECT="1.0.$2"
OUT=tests/emu-out
PKG=com.yungkocherov.tableduel
D=emulator-5554
mkdir -p "$OUT"
adb -s "$D" uninstall "$PKG" >/dev/null 2>&1
adb -s "$D" install "$OLD" >/dev/null || { echo "обновление: не удалось поставить старую версию"; exit 0; }
adb -s "$D" logcat -c
adb -s "$D" shell am start -W -n "$PKG/.MainActivity" >/dev/null
result="старая версия не обновилась за 2 минуты"
first=""
for i in $(seq 1 30); do
  sleep 4
  adb -s "$D" shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  adb -s "$D" pull /sdcard/ui.xml "$OUT/update.xml" >/dev/null 2>&1
  seen=$(grep -o -i 'Версия 1\.0\.[0-9]*' "$OUT/update.xml" 2>/dev/null | head -1)
  [ -z "$first" ] && [ -n "$seen" ] && first="$seen"
  if grep -q -i "Версия $EXPECT\." "$OUT/update.xml" 2>/dev/null; then result="ОБНОВИЛАСЬ САМА до $EXPECT (при запуске была: $first)"; break; fi
done
# Номер установленного APK должен остаться 1: значит, новая версия пришла именно обновлением, а не установкой
installed=$(adb -s "$D" shell dumpsys package "$PKG" | grep -o "versionCode=[0-9]*" | head -1)
echo "обновление без переустановки: $result; установленный APK: $installed"
adb -s "$D" exec-out screencap -p > "$OUT/update.png"
adb -s "$D" logcat -d | grep -i -E "tableduel|AndroidRuntime|chromium" | tail -40 > "$OUT/update_logcat.txt" || true
exit 0
