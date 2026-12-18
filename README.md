# ПРАВО — корпоративная CRM юридической фирмы (учебный проект)

**Стек:** Next.js 16 (App Router, `output: "standalone"`), React 19, TypeScript, FSD, SCSS Modules, Prisma 7, PostgreSQL 18, Prometheus (`prom-client`), Grafana, Mailpit (SMTP/HTTP) / IMAP (`imapflow`), Docker Compose, Kubernetes.

## Основные маршруты

- `/` → переадресация на `/cases` (без сессии — на `/login`).
- `/login` — корпоративный вход SSO (учебный OpenID Connect: Authorization Code + PKCE S256, подпись RS256, серверная сессия в `HttpOnly` cookie, маппинг групп AD: `PRAVO_LAWYERS`, `PRAVO_ASSISTANTS`, `PRAVO_ADMINS`).
- `/cases` — список доступных сотруднику дел (контроль BOLA), поиск, фильтры по статусу, создание дела (`LAWYER`).
- `/cases/[caseNumber]` — обзор дела, смена статуса (`PATCH /api/v1/cases/{caseId}`), добавление сроков/событий в таймлайн (`POST /events`).
- `/cases/[caseNumber]/documents` — дерево папок, поиск, сортировка, предпросмотр файлов из адаптера файлового архива (`local-fs`, монтируется `:ro`) и ручная привязка документов (SSOT).
- `/cases/[caseNumber]/mail` — цепочки переписки, фильтры, поиск, ручная привязка писем из корпоративного почтового сервера (`mailpit` или `imap` read-only) и управляемый режим деградации.
- `/admin` — панель администратора (`PRAVO_ADMINS` only): управление ролями AD, оффбординг с мгновенным отзывом сессий, назначения на дела, журнал аудита безопасности, живые метрики Prometheus, имитация отказов адаптеров и отправка тестовых писем в Mailpit.

## API и наблюдаемость

- `GET /api/me` — профиль текущей сессии (`401` без сессии, `200` с сессией / Bearer JWT).
- `GET/POST /api/v1/cases`, `GET/PATCH/DELETE /api/v1/cases/{caseId}` — REST CRUD, защита от BOLA (`404` на чужое дело) и BOPLA (`422` на лишние поля), ошибки по **RFC 9457 (`application/problem+json`)**, спецификация: [docs/openapi.yaml](docs/openapi.yaml).
- `POST /api/v1/cases/{caseId}/events` — добавление события в таймлайн.
- `POST /api/v1/cases/{caseId}/materials` — идемпотентная ручная привязка документа архива или письма (SSOT).
- `GET /api/health/live` и `GET /api/health/ready` — раздельные пробы живости и готовности (PostgreSQL блокирует readiness, деградация почты/архива — нет).
- `GET /metrics` (`/api/metrics`) — метрики Prometheus (`pravo_http_requests_total`, `pravo_http_request_duration_seconds`, `pravo_http_errors_5xx_total`, `pravo_auth_access_denied_total`, `pravo_dependency_duration_seconds`, `pravo_dependency_errors_total`, `pravo_degraded_mode_active`, `pravo_prisma_pool_connections`).

## Быстрый запуск всего корпоративного стенда (Docker Compose)

Поднимает в единой сети: **PostgreSQL 18**, **Mailpit** (SMTP + Web UI почты), автомиграции + seed (`db-init`), **ПРАВО Web** (multi-stage образ Node 22 Alpine, non-root), **Prometheus** и **Grafana** с готовым 5-панельным дашбордом:

```bash
docker compose up -d --build
```

Адреса сервисов после запуска:
- CRM «ПРАВО»: http://localhost:3000
- Mailpit (корпоративный почтовый сервер): http://localhost:8025
- Prometheus (метрики и алерты): http://localhost:9090
- Grafana (дашборд «Здоровье системы ПРАВО», `admin` / `pravo_grafana`): http://localhost:3001

## Подключение внешнего почтового ящика (IMAP read-only)

По умолчанию в Docker используется `MAIL_PROVIDER=mailpit`. Для подключения реального внешнего ящика (Яндекс / Mail.ru / Gmail по паролю приложения) задайте в `.env`:

```env
MAIL_PROVIDER=imap
IMAP_HOST=imap.yandex.ru
IMAP_PORT=993
IMAP_TLS=true
IMAP_USER=your-box@yandex.ru
IMAP_PASS=app-password
```

## Деплой на Vercel (демо-стенд по публичной ссылке)

Проект готов к деплою на Vercel Serverless ([vercel.json](vercel.json), [scripts/vercel-build.mjs](scripts/vercel-build.mjs)):
- OIDC-коды и ключ подписи RS256 сохраняются в PostgreSQL (`SystemSetting`), поэтому вход SSO стабильно работает между serverless-функциями;
- каталог `archive-share/` автоматически включается в сборку (`outputFileTracingIncludes`), а почтовый адаптер работает во встроенном режиме с сохранением тестовых писем из `/admin` в БД (либо подключается к реальному IMAP);
- подключите **Neon Postgres** (Vercel Storage → Neon, бесплатный тариф) — переменная `DATABASE_URL` пропишется автоматически, а `vercel-build.mjs` сам применит миграции и выполнит seed при сборке.

## Развёртывание в локальном Kubernetes (Docker Desktop K8s)

```bash
# Если Docker Desktop K8s работает в режиме kind (нода desktop-control-plane), загрузите локальный образ в containerd ноды:
docker save pravo-web:1.0.0 | docker exec -i desktop-control-plane ctr -n=k8s.io images import -

kubectl apply -f k8s/local-demo.yaml
kubectl -n pravo-demo rollout status deployment/pravo-web
kubectl -n pravo-demo get pods,svc
```

Полные промышленные манифесты (Namespaces, ResourceQuota, RBAC, ConfigMap, Secret template, RollingUpdate Deployment, Service, NetworkPolicy) находятся в каталоге `k8s/`.

## Проверки и тесты

```bash
npm run lint
npm run typecheck
npm test
npm run db:validate
npm run build
# При запущенном Docker-стеке:
CHECK_DOCKER_STACK=true npm run test:e2e
```
