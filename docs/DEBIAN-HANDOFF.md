# Продолжение разработки AI Assistant на Debian 13

## 1. Откройте проект в новом чате

Текущая версия установочных пакетов — `0.3.2+debian13.1`. Если Р7 и плагин уже установлены, начните с раздела 2. Для работы с исходниками клонируйте репозиторий комплекта, установленного на Debian.

| Комплект | Исходники и пакеты |
| --- | --- |
| Боевой · GigaCowork | [Исходники](https://github.com/ikucherevsky/ai-assistant-gigacowork-debian13) · [Пакеты](https://github.com/ikucherevsky/ai-assistant-gigacowork-debian13/tree/main/releases) |
| Тестовый · MultiTool | [Исходники](https://github.com/ikucherevsky/ai-assistant-multitool-debian13) · [Пакеты](https://github.com/ikucherevsky/ai-assistant-multitool-debian13/tree/main/releases) |

Выполните одну из команд. Для уже клонированного проекта при чистом рабочем дереве достаточно `git pull --ff-only`.

```bash
# GigaCowork
git clone https://github.com/ikucherevsky/ai-assistant-gigacowork-debian13.git
# MultiTool
git clone https://github.com/ikucherevsky/ai-assistant-multitool-debian13.git
```

Откройте папку клона в новом чате Codex. Навык проекта расположен в [SKILL.md](../.agents/skills/r7-ai-assistant-debian/SKILL.md). Если он виден в списке навыков, вызовите `$r7-ai-assistant-debian`. Можно прямо указать файлы по путям от корня проекта.

> Прочитай `.agents/skills/r7-ai-assistant-debian/SKILL.md` и `docs/DEBIAN-HANDOFF.md`. Продолжаем отладку установленного AI Assistant в настольном Р7-Офис на Debian 13. Проверь, какой Host и какая версия установлены. Воспроизведи замечание в реальном DOCX или PPTX и собери трассу через CDP. При недоступном CDP укажи это и используй встроенные DevTools. Вот замечание: …

Если чат открыт на другом компьютере, дайте ему доступ к рабочей копии и графической сессии Debian либо передайте итог диагностики из раздела 3. Для сверки дизайна и требований приложите разрешённые копии PDF «Улучшения (Плагин Р7 Офис)», PDF с бизнес-требованиями MVP 0, XLSX «Требования безопасности» или конкретный документ с замечаниями. В исходной рабочей копии Windows эти материалы хранятся в `AI_assist_host/docs/`.

Связка компонентов — панель Р7 (DOCX/PPTX) → HTTP на `127.0.0.1` → Host в процессе GigaCowork или MultiTool → служебная сессия через MCP → модель. Пользовательская служба запускает backend по запросу панели. Для штатной пары в Р7 применяется проверка процесса того же пользователя. Код связки предназначен для веб-стенда.

## 2. Проверьте уже установленный комплект

Запускайте проверки в графическом терминале пользователя, под которым работает Р7. Укажите нужное значение `backend`. Откройте панель AI Assistant в Р7 перед запросом `/health`.

```bash
backend=gigacowork  # для тестовой сборки укажите multitool
service="r7-ai-assistant-${backend}-launcher.service"
adapter="/usr/share/r7-ai-assistant-host-${backend}/server/debian-launcher.mjs"
endpoints="/etc/r7-ai-assistant-${backend}/endpoints.json"
plugin='/opt/r7-office/desktopeditors/editors/sdkjs-plugins/{B23577B0-9BD5-45E7-A218-1D2F22057BF4}'

dpkg-query -W r7-ai-assistant-r7-plugins "r7-ai-assistant-host-${backend}"
systemctl --user status "$service" --no-pager
cat "$endpoints"
grep -E 'hostPort|launcherPort' "$plugin/connection-config.js"
host_port=$(node -p "require(process.argv[1]).hostPort" "$endpoints") &&
  curl -fsS "http://127.0.0.1:${host_port}/health"
journalctl --user -u "$service" -n 50 --no-pager
```

Сверьте порты в двух файлах. По умолчанию порт Host — `47847`, помощника — `47848`. В `/health` проверьте `ok`, `version` и `backend`. До запуска backend может отвечать только служба запуска. Если служба после установки не найдена или запись Host отсутствует, при закрытом backend выполните:

```bash
systemctl --user daemon-reload
cfg=$(node "$adapter" register) &&
  grep -F "file:///usr/share/r7-ai-assistant-host-${backend}/server/debian-r7-plugin.mjs" "$cfg"
systemctl --user restart "$service"
```

По умолчанию запись GigaCowork добавляется в `~/.wsc/config/wsc.json`, MultiTool — в `${XDG_CONFIG_HOME:-$HOME/.config}/gigatool/opencode.json`. Для AppImage и нестандартной установки откройте [инструкцию пакета](../releases/INSTALL-DEBIAN13.md) и проверьте `/etc/r7-ai-assistant-${backend}/launcher.json`. Она описывает переопределение пути к приложению и загрузчику, модель, обновление и удаление. Рабочие файлы системных пакетов принадлежат `root:root`.

## 3. Снимите трассу из настольного Р7

1. Сохраните документы и полностью завершите Р7. Для проверки холодного запуска также завершите backend. Запустите Р7 из графического терминала:

```bash
/opt/r7-office/desktopeditors/DesktopEditors \
  --ascdesktop-support-debug-info \
  --remote-debugging-address=127.0.0.1 \
  --remote-debugging-port=9222
```

2. Откройте нужный DOCX или PPTX, затем панель AI Assistant. В другом терминале проверьте, что порт слушает только loopback и Р7 публикует цели:

```bash
ss -lntp '( sport = :9222 )'
curl -fsS http://127.0.0.1:9222/json/list
```

3. Если сборка открывает CDP, в локальном Chromium откройте `chrome://inspect/#devices`, добавьте `127.0.0.1:9222` в **Configure** и выберите **Inspect** у окна Р7. В Console выберите фрейм AI Assistant. Можно использовать встроенные DevTools через F1 или «Проинспектировать элемент». Возможность внешнего подключения зависит от сборки. Если порт слушает внешний адрес, завершите отладочный запуск и используйте встроенные DevTools. [Отладка Р7 в Linux](https://support.r7-office.ru/desktop-editors/developers-de/debugging-de/debugging-linux/) · [Подключение через Chrome DevTools](https://developer.chrome.com/docs/devtools/remote-debugging/local-server)
4. В **Network** включите **Preserve log**, очистите список и отправьте один запрос. Для контрольного прогона создайте DOCX с текстом «В детском зале было 8 книг», выберите весь документ и спросите «Сколько книг было в детском зале?». Ожидается ответ «8 книг». Для дефекта повторите исходный сценарий с тем же выделением, настройками и последовательностью действий.
5. Сохраните `POST /tasks` и опрос `GET /tasks/<id>`. Если проверяете старт или связь, начните запись до открытия панели и отдельно снимите `/start` при холодном запуске, `/pair` и `/heartbeat`. Сохраните время, HTTP-код, ID задачи, последнее состояние и этапы `diagnostics`, если они доступны. При ошибке интерфейса приложите короткий стек из **Console** и снимок панели. Перед передачей удалите токены, заголовки Authorization, содержимое документа и ответы модели. После прогона закройте режим отладки.

| Наблюдение | Что проверить дальше |
| --- | --- |
| `/health` недоступен | Служба запуска, запись в конфиге backend, совпадение портов, рабочая область и пользователь запуска. |
| `/health` отвечает, `/pair` возвращает 403 | Проверка процесса Р7, одинаковый UID и видимость `/proc` для backend. |
| Запрос остаётся `queued` | Дошла ли задача до диспетчера и запустилась ли служебная сессия. |
| Запрос остаётся `working` | Были ли вызваны чтение задачи и возврат результата. Проверьте ошибку инструмента, разрешение или ответ провайдера. Служебный чат может отсутствовать в списке обычных чатов. |
| Задача `ready`, но действие в редакторе не выполнено | Воспроизведите вставку, оформление или восстановление из истории и проверьте Console фрейма панели. |

Для MultiTool на стандартных портах можно запустить `r7-multitool-doctor` в отдельном терминале, дождаться готовности, отправить один запрос из Р7 и приложить сохранённый JSON. Это сборщик трассы с установленного экземпляра. [Репозиторий и инструкция диагностики MultiTool](https://github.com/ikucherevsky/r7-multitool-doctor-debian13)

## 4. Найдите код, соберите пакет и повторите сценарий

| Слой | Исходники |
| --- | --- |
| DOCX | `plugin/index.html`, `plugin/app.js`, `plugin/native.js`, `plugin/image-ui.js`, `plugin/format-native.js` |
| PPTX | `plugin/presentation.html`, `plugin/presentation-panel.js`, `plugin/presentation-native.js`, `plugin/presentation-preview.js` |
| Рамка, история и сворачивание | `plugin/image-area-engine.js`, `plugin/presentation-area.js`, `plugin/request-history.js`, `plugin/panel-lifetime.js`, `sidebar-plugin/` |
| Порты и запуск | `plugin/connection-config.js`, `plugin/local-endpoints.js`, `plugin/on-demand.js`, `server/debian-endpoints.mjs`, `server/debian-launcher.mjs` |
| Pairing, задачи и MCP | `server/debian-r7-plugin.mjs`, `server/embedded-plugin.mjs`, `server/main.mjs`, `server/store.mjs`, `server/host-dispatch.mjs`, `server/host-tools.mjs` |
| DEB и служба | `packaging/debian/` |

Поправленный дефект очереди воспроизводился, когда одна рабочая область привязывала задачу к служебной сессии, а другая обрабатывала её callback. В обоих комплектах обработчик перенаправляет обратный вызов владельцу по точному `sessionID`. Регрессионный тест проверяет чтение своей задачи и отказ для чужой сессии. Для приёмки живого прогона дождитесь результата в Р7 и сохраните этапы работы сессии.

Сборка выполняется из корня выбранного репозитория. Требуются Node.js версии 20.19 или новее, npm и Python 3.

```bash
backend=gigacowork  # в репозитории MultiTool укажите multitool
npm ci --omit=dev --ignore-scripts
npm test
python3 packaging/debian/build.py "$backend" output/debian
(cd output/debian && sha256sum -c SHA256SUMS)
```

При чистой установке или обновлении следуйте [инструкции соответствующего DEB](../releases/INSTALL-DEBIAN13.md). Для повторной установки версии с тем же номером выполните команды ниже из корня клона. Подставьте фактическую версию пакетов из `output/debian`. Перед переустановкой сохраните документы и полностью закройте Р7 и backend.

```bash
version='0.3.2+debian13.1'
systemctl --user stop "r7-ai-assistant-${backend}-launcher.service"
sudo apt install --reinstall \
  "./output/debian/r7-ai-assistant-r7-plugins_${version}_all.deb" \
  "./output/debian/r7-ai-assistant-host-${backend}_${version}_all.deb"
systemctl --user daemon-reload
node "/usr/share/r7-ai-assistant-host-${backend}/server/debian-launcher.mjs" desktop-login
```

Откройте тот же документ в Р7 и повторите шаги раздела 3. Для приёмки правки сохраните версию пакетов, путь репозитория и коммит, шаги воспроизведения, состояние до и после и результат действия в редакторе. Стенд `npm run qa:cdp` остаётся дополнительной автоматической проверкой и использует свой CDP-браузер. Живой запуск проверяется отдельно.

При правке общего кода проверьте открытие панели и запрос в DOCX и PPTX. Для изображений проверьте вставку в исходный диапазон или слайд после сворачивания, восстановление из истории и уведомление. Для форматирования проверьте предварительный просмотр, применение к ожидаемой области и отмену в редакторе.

Перед публикацией сопоставьте исходники и версии пакетов. Для правок панели, портов или общих модулей Host проверьте применимость ко второму комплекту. При обновлении релиза публикуйте два DEB, ZIP, инструкцию и `SHA256SUMS` вместе. Новому чату передайте ссылку на коммит и каталог релиза.
