# AI Assistant для Р7-Офис и @APP@ на Debian 13

Версия `@VERSION@`. Комплект предназначен для настольного Р7-Офис с редакторами DOCX и PPTX.

## Комплект и права

- `r7-ai-assistant-r7-plugins_@VERSION@_all.deb` устанавливает панель и боковую кнопку в `/opt/r7-office/desktopeditors/editors/sdkjs-plugins/`.
- `r7-ai-assistant-host-@BACKEND@_@VERSION@_all.deb` устанавливает Host с MCP и его зависимости в `/usr/share/r7-ai-assistant-host-@BACKEND@/`, пользовательскую службу systemd и запись автозапуска графической сессии.
- ZIP содержит оба DEB, эту инструкцию и `SHA256SUMS`.

Системные файлы принадлежат `root:root`. Каталоги имеют режим `0755`, файлы — `0644`. Обычному пользователю доступна регистрация Host в его профиле. Установка проверяет системный каталог Р7 и права на него. [Документация Р7 по установке плагинов](https://support.r7-office.ru/desktop-editors/developers-de/plugins/get-started-plugins-and-macros/plugin-install/)

## 1. Установите комплект

1. Установите настольный Р7 в стандартный системный каталог и @APP@. В меню рабочего стола проверьте, что @APP@ открывается, вход выполнен и модель отвечает. Для проверки изображений в рабочей области нужен генератор `gigachat_image`. Р7 и @APP@ должны работать под одним обычным пользователем в одной графической сессии.
2. Закройте оба приложения. Остановите службу прежнего комплекта, если она запущена. Распакуйте ZIP в отдельный каталог. В каталоге с DEB выполните:

```bash
sha256sum -c SHA256SUMS
sudo apt install ./r7-ai-assistant-r7-plugins_@VERSION@_all.deb ./r7-ai-assistant-host-@BACKEND@_@VERSION@_all.deb
sudo dpkg -V r7-ai-assistant-r7-plugins r7-ai-assistant-host-@BACKEND@
```

`apt` установит Node.js, Zenity и другие системные зависимости при необходимости. При смене с предыдущего единого пакета `r7-ai-assistant-host` или комплекта для второго приложения проверьте предложенное `apt` удаление конфликтующего пакета. Оба Host используют порты 47847 и 47848. Для параллельной проверки комплектов используйте две виртуальные машины.

3. Выйдите из графической сессии и войдите снова. Автозапуск рабочего стола поднимет службу и зарегистрирует Host в профиле. Чтобы применить установку в уже открытой сессии, выполните вместо повторного входа под рабочим пользователем:

```bash
systemctl --user daemon-reload
node /usr/share/r7-ai-assistant-host-@BACKEND@/server/debian-launcher.mjs desktop-login
systemctl --user status r7-ai-assistant-@BACKEND@-launcher.service
```

4. Если уже была пользовательская копия AI Assistant с теми же GUID, переместите её вне `~/.local/share/r7-office/editors/data/sdkjs-plugins` при закрытом Р7. Системные каталоги устанавливает администратор. Управление установкой других личных плагинов настраивается политикой Р7. [Политика установки плагинов Р7](https://support.r7-office.ru/desktop-editors/developers-de/macros-dev-de/upravlenie-nastrojkami-redaktora-dlja-makrosov/zapret-ustanovki-i-udalenija-dopolnitelnyh-plaginov/)

## 2. Где регистрируется Host

@LOADER@

Служба добавляет `file:///usr/share/r7-ai-assistant-host-@BACKEND@/server/debian-r7-plugin.mjs` в массив `plugin`. Перед изменением сохраняется резервная копия файла. Остальные настройки и записи сохраняются. Код `qa-code` используется веб-стендом. В настольном Р7 токен выдаётся после проверки процесса Р7 того же пользователя.

### Путь к @APP@

По умолчанию поле `executable` равно `null`, и служба ищет ярлык @APP@ сначала в пользовательском каталоге XDG, затем в системных каталогах. Если ярлыка нет или нужно выбрать конкретную копию приложения, укажите её путь в пользовательском файле `${XDG_CONFIG_HOME:-$HOME/.config}/r7-ai-assistant-@BACKEND@/launcher.json`. Для этого не нужны права администратора:

```bash
config_dir="${XDG_CONFIG_HOME:-$HOME/.config}/r7-ai-assistant-@BACKEND@"
mkdir -p "$config_dir"
editor "$config_dir/launcher.json"
```

Пример содержимого файла:

```json
{
  "executable": "/home/user/Apps/@APP@.AppImage"
}
```

Укажите абсолютный путь к исполняемому файлу или AppImage. Пробелы в пути допустимы. Если запуску нужны аргументы, укажите путь к исполняемому скрипту-обёртке. Общие настройки хранятся в `/etc/r7-ai-assistant-@BACKEND@/launcher.json`. Поля пользовательского файла имеют приоритет. Значение `"executable": null` включает поиск по ярлыку. Необязательное поле `loaderConfig` задаёт файл конфигурации загрузчика Host.

Полностью закройте @APP@ и перезапустите пользовательскую службу:

```bash
systemctl --user restart r7-ai-assistant-@BACKEND@-launcher.service
journalctl --user -u r7-ai-assistant-@BACKEND@-launcher.service -n 50
```

Чтобы выбрать модель для служебной сессии, укажите её ID в `${XDG_CONFIG_HOME:-$HOME/.config}/r7-ai-assistant-host/host-model.json`, например `{"providerID":"deepseek","modelID":"deepseek-v4.1-flash"}`. При отсутствии файла модель выбирает @APP@.

## 3. Проверьте запуск из Р7 и приёмку

1. Полностью завершите @APP@. Откройте DOCX в Р7 и щёлкните AI Assistant. Подготовьте запрос и нажмите «Запустить». Служба запустит @APP@ и дождётся ответа Host. При необходимости завершите первый вход и откройте рабочую область, затем повторите запрос.
2. Проверьте связь под рабочим пользователем.

```bash
curl -fsS http://127.0.0.1:47847/health
ss -lntp '( sport = :47847 or sport = :47848 )'
```

В `/health` ожидаются `"ok":true`, версия `@VERSION@` и `"backend":"@BACKEND@"`. Оба порта слушают `127.0.0.1`.

| Проверка | Действия и ожидаемый результат |
| --- | --- |
| DOCX, запрос и история | Введите «В детском зале забрали 8 книг». Задайте вопрос о числе книг. Панель отвечает «8 книг», история восстанавливает запрос и ответ. |
| DOCX, клавиатура | Сгенерируйте несколько слайдов в «Суммаризации», откройте миниатюру в «Просмотре». Клавиши ← и → меняют слайды. |
| PPTX, область применения | Запросите красный цвет заголовков для двух слайдов. Откройте второй и нажмите «Применить к этому слайду». Меняется только второй. Снова откройте галерею и примените ко всей презентации. Меняются оба. |
| Изображение и сворачивание | Запустите генерацию в DOCX или PPTX, сверните панель. При успехе изображение попадает в выбранное место и появляется уведомление. Проверьте просмотр, буфер и сохранение. |

Проверьте права без `sudo`: `test ! -w /usr/share/r7-ai-assistant-host-@BACKEND@` и `test ! -w /opt/r7-office/desktopeditors/editors/sdkjs-plugins/{B23577B0-9BD5-45E7-A218-1D2F22057BF4}`. Обе команды должны завершиться с кодом 0.

Для отладки запустите `/opt/r7-office/desktopeditors/DesktopEditors --ascdesktop-support-debug-info`. В DevTools откройте **Network**. При холодном старте проверьте `/start`, затем `/pair` и `/heartbeat`. При 403 из Р7 проверьте одинаковый UID и возможность чтения `/proc` внутри @APP@. Для отчёта сохраните статусы и версии, исключив токены и содержимое документов. [Отладка Р7 в Linux](https://support.r7-office.ru/desktop-editors/developers-de/debugging-de/debugging-linux/)

@DIAGNOSTICS@

## 4. Настройка локальных портов

По умолчанию Host использует `47847`, помощник запуска использует `47848`. Оба слушают адрес `127.0.0.1`. При конфликте портов администратор задаёт одинаковые значения в двух файлах:

```bash
sudoedit /etc/r7-ai-assistant-@BACKEND@/endpoints.json
sudoedit '/opt/r7-office/desktopeditors/editors/sdkjs-plugins/{B23577B0-9BD5-45E7-A218-1D2F22057BF4}/connection-config.js'
```

Для `endpoints.json` пример содержимого — `{"hostPort": 47917, "launcherPort": 47918}`. В `connection-config.js` измените числа в объекте `window.AILocalPorts`. Выберите два разных свободных порта от 1024 до 65535. Оба файла регистрируются в dpkg как конфигурационные.

Полностью закройте Р7 и @APP@. Выполните `systemctl --user restart r7-ai-assistant-@BACKEND@-launcher.service`, запустите Р7 и откройте AI Assistant. Для этого примера проверьте `curl -fsS http://127.0.0.1:47917/health`.

## 5. Обновление и удаление

Перед обновлением закройте Р7 и @APP@ и остановите службу. Установите DEB новой версии, затем повторно войдите в графическую сессию или запустите `desktop-login` из раздела 1.

Перед удалением под каждым рабочим пользователем выполните при закрытом @APP@:

```bash
systemctl --user stop r7-ai-assistant-@BACKEND@-launcher.service
node /usr/share/r7-ai-assistant-host-@BACKEND@/server/debian-launcher.mjs unregister
```

Администратор затем удаляет установленные пакеты:

```bash
sudo apt remove r7-ai-assistant-host-@BACKEND@ r7-ai-assistant-r7-plugins
```
