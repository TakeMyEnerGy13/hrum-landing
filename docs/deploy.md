# Деплой

Сервер: личный VPS `89.127.202.41`, ключ `~/.ssh/redpill_vps`.
Каталог приложения: `/opt/hrum-landing`. Юнит: `hrum-landing.service`.

**Важно:** на сервере уже работают Caddy, xray и amnezia. Перед первой
выкаткой проверить, что порт 3000 свободен, и снять резервную копию
конфига Caddy.

## Публичный доступ: Tailscale Funnel

Порт 443 на сервере занят VPN (xray), а Caddy отдаёт HTTPS на нестандартном
порту 88 — обычная ссылка через него не работает. Поэтому сайт смотрит
наружу через Tailscale Funnel: трафик приходит по зашифрованному каналу
Tailscale прямо на `localhost:3000`, новых слушающих портов на сервере
не появляется и конфигурация VPN не меняется.

```bash
tailscale up --hostname=hrum-landing   # разовый вход по ссылке из вывода
tailscale funnel --bg 3000             # разовое разрешение Funnel в панели
tailscale funnel status                # проверить
```

Адрес: `https://hrum-landing.taile9bb5d.ts.net` — постоянный, переживает
перезапуски. Сертификат выписывает Tailscale.

Отключить публикацию: `tailscale funnel --https=443 off`.

**Запасной вариант.** Если Funnel окажется недоступен (он в статусе беты),
быстрый туннель Cloudflare поднимается одной командой и даёт временный
адрес:

```bash
cloudflared tunnel --url http://localhost:3000
```

Юнит для него лежит в `/etc/systemd/system/hrum-tunnel.service`
(выключен): `systemctl enable --now hrum-tunnel`, адрес искать в
`journalctl -u hrum-tunnel | grep trycloudflare`.

## Первая выкатка

### 1. Поддомен

Зарегистрировать поддомен на duckdns.org, указать IP `89.127.202.41`.
Проверить: `nslookup <имя>.duckdns.org` возвращает нужный адрес.

DuckDNS выбран вместо nip.io намеренно: он входит в Public Suffix List,
поэтому лимиты Let's Encrypt считаются на собственный поддомен, а не на
общий домен, который другие пользователи могли исчерпать.

### 2. Проверка сервера

```bash
ssh -i ~/.ssh/redpill_vps root@89.127.202.41 \
  'ss -tlnp | grep -E ":3000|:80|:443"; cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak.$(date +%F)'
```

Порт 3000 должен быть свободен. Если занят — выбрать другой и синхронно
поменять `PORT` в переменных окружения и порт в `deploy/Caddyfile.snippet`.

### 3. Сборка и загрузка

```bash
npm run build
scp -i ~/.ssh/redpill_vps -r dist public package.json package-lock.json \
    root@89.127.202.41:/opt/hrum-landing/
ssh -i ~/.ssh/redpill_vps root@89.127.202.41 \
    'cd /opt/hrum-landing && npm ci --omit=dev'
```

`npm ci --omit=dev` на сервере обязателен: `better-sqlite3` — нативный
модуль, собранный под Windows бинарник на Linux не заработает.

### 4. Переменные окружения

Создать `/opt/hrum-landing/.env` прямо на сервере (не копировать с локальной
машины и не хранить в репозитории) по образцу `.env.example`:

```
PORT=3000
SITE_URL=https://hrum-landing.taile9bb5d.ts.net
AUTHOR_NAME=<ФИО исполнителя>
BOT_TOKEN=<токен от BotFather>
BOT_USERNAME=<имя бота без @>
SMTP_USER=<ящик@yandex.ru>
SMTP_PASS=<пароль приложения Яндекса>
MAIL_TO=superhumansmm@yandex.ru
DB_PATH=/opt/hrum-landing/data/hrum.sqlite
```

Права: `chmod 600 /opt/hrum-landing/.env`.

### 5. Служба и проксирование

```bash
scp -i ~/.ssh/redpill_vps deploy/hrum-landing.service \
    root@89.127.202.41:/etc/systemd/system/hrum-landing.service
ssh -i ~/.ssh/redpill_vps root@89.127.202.41 \
    'systemctl daemon-reload && systemctl enable --now hrum-landing && systemctl status hrum-landing --no-pager'
```

Дописать содержимое `deploy/Caddyfile.snippet` в `/etc/caddy/Caddyfile`,
затем проверить и перезагрузить:

```bash
ssh -i ~/.ssh/redpill_vps root@89.127.202.41 \
    'caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy'
```

Если `caddy validate` ругается — восстановить резервную копию из шага 2
и разбираться, не трогая работающую конфигурацию.

### 6. Приёмка

1. `https://<имя>.duckdns.org` открывается с валидным сертификатом
2. Заявка проходит, письмо доходит на `superhumansmm@yandex.ru`
   (проверить и «Входящие», и «Спам»)
3. Редирект открывает бота, бот здоровается по имени из заявки
4. Повторный `/start` даёт «мы уже знакомы», а не второе вылупление
5. `systemctl status hrum-landing` — active (running)
6. Остальные сайты на сервере по-прежнему отвечают

## Обновление

```bash
npm run build
scp -i ~/.ssh/redpill_vps -r dist public root@89.127.202.41:/opt/hrum-landing/
ssh -i ~/.ssh/redpill_vps root@89.127.202.41 'systemctl restart hrum-landing'
```

## Логи

```bash
ssh -i ~/.ssh/redpill_vps root@89.127.202.41 'journalctl -u hrum-landing -f'
```

Полезные метки в логах: `[http]` — старт сервера, `[bot]` — состояние бота,
`[mail]` — неудачные попытки отправки писем с номером заявки.

## Диагностика

**Письма не приходят.** Посмотреть `journalctl -u hrum-landing | grep '\[mail\]'`.
Заявки при этом не теряются — они лежат в базе. Посмотреть застрявшие:

```sql
SELECT id, name, phone, mail_status, mail_attempts, created_at
FROM leads WHERE mail_status <> 'sent';
```

**Бот молчит, сайт работает.** Так и задумано: бот стартует отдельно от HTTP
и при неверном токене не роняет сайт. Проверить `journalctl -u hrum-landing | grep '\[bot\]'`.

**Конверсия в бота.** Сколько заявок дошло до Telegram:

```sql
SELECT COUNT(*) AS всего, COUNT(claimed_at) AS дошли_до_бота FROM leads;
```
