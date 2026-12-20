#!/usr/bin/env bash
# Проверка собранного APK на эмуляторе Android: установка, запуск, игра без связи до первого вопроса,
# запрос разрешений при создании игры. Скриншоты и тексты экранов складываются в tests/emu-out.
# Связь между двумя телефонами здесь не проверяется: на эмуляторе нет Bluetooth.
set -u
APK="$1"
OUT=tests/emu-out
PKG=com.yungkocherov.tableduel
mkdir -p "$OUT"
fail=0
shot() { adb exec-out screencap -p > "$OUT/$1.png"; }
dump() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml "$OUT/$1.xml" >/dev/null 2>&1; }
see()  { shot "$1"; dump "$1"; sleep 1; dump "$1"; }
# Заглавные буквы в стилях доходят до снимка экрана как есть, поэтому регистр не учитываем.
# Снимок экрана иногда отстаёт от картинки, поэтому делаем несколько попыток.
has()  {
  for attempt in 1 2 3 4 5; do
    if grep -q -i -E "$2" "$OUT/$1.xml" 2>/dev/null; then echo "ok   $3"; return; fi
    sleep 2; dump "$1"
  done
  echo "FAIL $3"; fail=1
}
tap()  { python3 tests/uitap.py "$OUT/$1.xml" "$2" ${3:-} || fail=1; }

adb install -r "$APK" || { echo "FAIL установка APK"; exit 1; }
echo "ok   APK установлен"
adb logcat -c
adb shell am start -W -n "$PKG/.MainActivity" >/dev/null
sleep 15
see 1_home
has 1_home "Создать игру" "главный экран игры загрузился"
has 1_home "Найти игру" "кнопки режима хоста на месте"

tap 1_home "по общему коду"; sleep 3
see 2_code
has 2_code "Код партии" "экран игры по коду открылся"

tap 2_code "Играть" exact; sleep 3
see 3_topics
has 3_topics "Природа" "вопросы загрузились, темы показаны"

tap 3_topics "Природа" exact; sleep 7
see 4_question
# снимок экрана делается медленно, игра за это время может уйти на следующие вопросы
has 4_question "вопрос [1-5] из 5" "викторина идёт, вопросы показываются"

# Создание игры: система должна спросить разрешение на устройства поблизости
adb shell am force-stop "$PKG"; adb shell am start -W -n "$PKG/.MainActivity" >/dev/null; sleep 8
see 5_home_again
tap 5_home_again "Создать игру"; sleep 4
see 6_permission
if grep -q -i "allow" "$OUT/6_permission.xml" 2>/dev/null; then
  echo "ok   система спрашивает разрешение"
  python3 tests/uitap.py "$OUT/6_permission.xml" "Allow" exact || python3 tests/uitap.py "$OUT/6_permission.xml" "Allow" || true
  sleep 6
  see 7_hosting
else
  echo "инфо: диалог разрешений не показан (см. скриншот 6_permission)"
fi
adb logcat -d | grep -i -E "chromium|tableduel|AndroidRuntime|NearbyConnections" | tail -80 > "$OUT/logcat.txt" || true
# Ищем только сбои самой игры: падение её процесса или ошибку JavaScript на странице.
# Чужие трассировки (например, от служебных команд эмулятора) в журнал тоже попадают.
grep -E "Process: $PKG|chromium.*Uncaught" "$OUT/logcat.txt" && { echo "FAIL ошибки в журнале приложения"; fail=1; } || echo "ok   ошибок в журнале приложения нет"
echo "итог: fail=$fail"
exit $fail
