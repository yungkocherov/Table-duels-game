#!/usr/bin/env bash
# Проверка связи между двумя эмуляторами Android: один создаёт игру, второй находит её поблизости.
# Запускается после того, как первый эмулятор (emulator-5554) уже работает; второй поднимается здесь.
# Это эксперимент: виртуальный Bluetooth между эмуляторами есть не во всех сборках, поэтому
# провал этой проверки не роняет сборку, а только записывается в журнал и на скриншоты.
set -u
APK="$1"
OUT=tests/emu-out
PKG=com.yungkocherov.tableduel
A=emulator-5554
B=emulator-5556
mkdir -p "$OUT"
shot() { adb -s "$1" exec-out screencap -p > "$OUT/$2.png"; }
dump() { adb -s "$1" shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb -s "$1" pull /sdcard/ui.xml "$OUT/$2.xml" >/dev/null 2>&1; }
tap()  { ANDROID_SERIAL="$1" python3 tests/uitap.py "$OUT/$2.xml" "$3" ${4:-} || true; }

echo no | avdmanager create avd -n second -k "system-images;android-34;google_apis;x86_64" --device pixel_6 --force >/dev/null
"$ANDROID_HOME/emulator/emulator" -avd second -port 5556 -no-window -gpu swiftshader_indirect -noaudio -no-boot-anim -no-snapshot >/dev/null 2>&1 &
adb -s "$B" wait-for-device
for i in $(seq 1 90); do [ "$(adb -s "$B" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break; sleep 4; done
echo "второй эмулятор загрузился: $(adb devices | tr '\n' ' ')"

for D in "$A" "$B"; do
  adb -s "$D" install -r "$APK" >/dev/null || { echo "FAIL установка на $D"; exit 0; }
  for P in BLUETOOTH_ADVERTISE BLUETOOTH_CONNECT BLUETOOTH_SCAN NEARBY_WIFI_DEVICES; do adb -s "$D" shell pm grant "$PKG" "android.permission.$P" || true; done
  adb -s "$D" logcat -c
  adb -s "$D" shell am start -W -n "$PKG/.MainActivity" >/dev/null
done
# Ждём появления текста на экране: снимок экрана иногда приходит пустым или с опозданием
wait_text() {  # устройство, имя снимка, шаблон, сколько попыток
  for attempt in $(seq 1 "$4"); do
    dump "$1" "$2"
    if grep -q -i -E "$3" "$OUT/$2.xml" 2>/dev/null; then return 0; fi
    sleep 3
  done
  return 1
}
result="хост не дошёл до экрана «Игра создана»"
if wait_text "$A" pair_a_home "Создать игру" 15 && wait_text "$B" pair_b_home "Найти игру" 15; then
  tap "$A" pair_a_home "Создать игру"
  if wait_text "$A" pair_a "Игра создана" 15; then
    echo "хост создал игру, второй начинает поиск"
    tap "$B" pair_b_home "Найти игру"
    result="нет соединения за 2 минуты"
    for i in $(seq 1 20); do
      sleep 3
      dump "$A" pair_a; dump "$B" pair_b
      # признак начала партии: экран выбора темы у одного и ожидание темы у другого
      if grep -q -i -E "Тему выбира" "$OUT/pair_a.xml" "$OUT/pair_b.xml" 2>/dev/null; then result="СОЕДИНИЛИСЬ, партия началась"; break; fi
    done
  fi
fi
echo "связь между двумя эмуляторами: $result"
shot "$A" pair_a; shot "$B" pair_b
for D in "$A" "$B"; do adb -s "$D" logcat -d | grep -i -E "chromium|tableduel|NearbyConnections|AndroidRuntime" | tail -60 > "$OUT/pair_logcat_$D.txt" || true; done
grep -o 'text="[^"]\{3,160\}"' "$OUT/pair_a.xml" | head -8
grep -o 'text="[^"]\{3,160\}"' "$OUT/pair_b.xml" | head -8
exit 0
