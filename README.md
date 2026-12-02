# AI Assistant для Р7-Офис и GigaCowork на Debian 13

В репозитории есть исходники AI Assistant для настольного Р7-Офис. Актуальная версия — [`0.3.2+debian13.7`](https://github.com/ikucherevsky/ai-assistant-gigacowork-debian13/releases/tag/v0.3.2%2Bdebian13.7). Комплект содержит Host для GigaCowork и панели для DOCX/PPTX. Настольный Р7-Офис и GigaCowork должны быть установлены на рабочем компьютере. Перед проверкой войдите в GigaCowork и убедитесь, что модель отвечает в рабочей области.

## Установка

1. Скачайте готовый ZIP из [актуального релиза](https://github.com/ikucherevsky/ai-assistant-gigacowork-debian13/releases/latest) и распакуйте его. Внутри оба DEB, инструкция и `SHA256SUMS`.
2. Сохраните документы, полностью закройте Р7 и GigaCowork. При переходе с MultiTool также закройте MultiTool и остановите его пользовательскую службу.
3. Откройте терминал в каталоге с DEB и выполните:

   ```bash
   sha256sum -c SHA256SUMS
   sudo apt install \
     ./r7-ai-assistant-r7-plugins_0.3.2+debian13.7_all.deb \
     ./r7-ai-assistant-host-gigacowork_0.3.2+debian13.7_all.deb
   systemctl --user daemon-reload
   node /usr/share/r7-ai-assistant-host-gigacowork/server/debian-launcher.mjs desktop-login
   systemctl --user restart r7-ai-assistant-gigacowork-launcher.service
   ```

При переключении с комплекта MultiTool APT предложит удалить конфликтующий Host. Оба комплекта используют стандартные порты 47847 и 47848.

## Укажите путь к GigaCowork, если он установлен отдельно

Создайте `${XDG_CONFIG_HOME:-$HOME/.config}/r7-ai-assistant-gigacowork/launcher.json` и укажите абсолютный путь к приложению. Например:

```json
{
  "executable": "/home/user/Apps/GigaCowork.AppImage"
}
```

Пробелы в пути допустимы. Без явного пути служба ищет пользовательский или системный ярлык. Для MultiTool тот же параметр находится в `${XDG_CONFIG_HOME:-$HOME/.config}/r7-ai-assistant-multitool/launcher.json`. После изменения пути перезапустите пользовательскую службу соответствующего комплекта.

## Проверка на рабочем компьютере

Полностью закройте GigaCowork, откройте тестовый DOCX в настольном Р7, откройте панель AI Assistant и нажмите «Запустить» с подготовленным запросом. Проверьте запуск GigaCowork, появление результата и ответ Host:

```bash
curl -fsS http://127.0.0.1:47847/health
```

Ожидаются `"ok":true`, `"backend":"gigacowork"` и версия `0.3.2+debian13.7`. Для установки, настройки загрузчика, переноса портов и диагностики используйте файл `INSTALL-DEBIAN13.md` из скачанного комплекта. Для проверки DOCX/PPTX через CDP используйте [инструкцию передачи проекта](docs/DEBIAN-HANDOFF.md).

## Сборка

```bash
npm ci --omit=dev --ignore-scripts
npm test
python3 packaging/debian/build.py gigacowork output/debian
(cd output/debian && sha256sum -c SHA256SUMS)
```
