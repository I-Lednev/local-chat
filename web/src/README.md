# web/src — исходники интерфейса

`web/index.html` теперь собирается из этих файлов. Вручную его больше не правим:
меняем файлы здесь и запускаем сборку.

## Сборка

```powershell
& .\runtime\python\python.exe .\tools\build_web.py
```

Проверка без записи:

```powershell
& .\runtime\python\python.exe .\tools\build_web.py --check
```

`android/build.ps1` и `android/publish.ps1` вызывают сборку автоматически.

## Структура

- `index.template.html` — HTML-каркас с метками `/* @styles */` и `/* @scripts */`.
- `manifest.json` — порядок подключения файлов.
- `styles/` — CSS по блокам:
  - `base.css` — переменные и общее;
  - `layout.css`, `views.css` — каркас и экраны;
  - `chat.css` — лента и сообщения;
  - `composer.css` — ввод и выделение;
  - `notes.css` — заметки и редактор;
  - `overlays.css` — шторки и меню;
  - `settings.css`, `admin.css` — настройки и админка;
  - `devices.css`, `tv.css` — телефон/ПК/ТВ;
  - `ui-editor.css` — визуальный редактор.
- `js/` — скрипты:
  - `main-a.js` — всё до конструктора UI;
  - `ui-editor.js` — конструктор и визуальный редактор;
  - `main-b.js` — остальной клиент.

Дальше по плану сюда переедут сеть, чат, медиа, настройки, админка и ТВ.
