"""Находит на экране эмулятора элемент с нужным текстом и нажимает на него.

Запуск: python3 uitap.py ui.xml "текст" [exact]
ui.xml получен командой `adb shell uiautomator dump`. Код возврата 1, если элемент не найден.
"""
import re
import subprocess
import sys
import xml.etree.ElementTree as ET

path, needle = sys.argv[1], sys.argv[2]
exact = len(sys.argv) > 3 and sys.argv[3] == "exact"
best = None
for node in ET.parse(path).iter("node"):
    for attr in ("text", "content-desc"):
        value = (node.get(attr) or "").strip()
        if (value == needle) if exact else (needle.lower() in value.lower()):
            m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
            if m:
                x1, y1, x2, y2 = map(int, m.groups())
                area = (x2 - x1) * (y2 - y1)
                # берём самый маленький подходящий элемент: это сама кнопка, а не её контейнер
                if area > 0 and (best is None or area < best[0]):
                    best = (area, (x1 + x2) // 2, (y1 + y2) // 2)
if best is None:
    print("не найден элемент: " + needle)
    sys.exit(1)
subprocess.run(["adb", "shell", "input", "tap", str(best[1]), str(best[2])], check=True)
print("нажато: %s (%d, %d)" % (needle, best[1], best[2]))
