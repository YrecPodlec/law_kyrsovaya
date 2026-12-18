# Архитектура системы «ПРАВО»

Приложение реализовано в стиле **модульного монолита** на базе Next.js 16 (App Router) и методологии **Feature-Sliced Design (FSD)** со строгой изоляцией серверного слоя (`server-only`) и модульными стилями `*.module.scss` (без глобальных CSS-файлов и Tailwind).

```text
proxy.ts                     # Next.js 16 Proxy: сквозной X-Request-ID и security-заголовки (CSP, X-Frame-Options)
app/                         # Next.js entry points (SSR страницы + Route Handlers API/OIDC/Health/Metrics)
  login/                     # Корпоративный вход SSO (OIDC + PKCE)
  cases/                     # Список дел, обзор, документы, почта
  admin/                     # Панель администратора, аудит и наблюдаемость
  auth/                      # /auth/login, /auth/callback, /auth/logout
  api/                       # /api/me, /api/idp/*, /api/v1/cases/*, /api/v1/admin/*, /api/health/*, /api/metrics
src/
  _pages/                    # Композиция экранов: login, case-list, case-details, admin
  widgets/                   # Самостоятельные UI-блоки: workspace-shell, case-overview (+actions),
                             # case-timeline, case-navigation, documents-browser, mail-browser, material-linker
  entities/                  # Доменные модели: legal-case, case-document, email-thread
  shared/
    api/                     # Серверный слой: db (Prisma 7), auth (OIDC RS256 + DB Session),
                             # adapters (ArchiveAdapter, MailAdapter), audit, observability (Prometheus + JSON logs)
    lib/                     # Чистая бизнес-логика: rbac (BOLA/RBAC), validation (Zod strict), date
    ui/                      # Panel, Badge, SourceNotice, Collection
prisma/                      # Схема PostgreSQL 18, миграции, идемпотентный seed
archive-share/               # Учебный том корпоративного файлового архива (монтируется в Docker как :ro)
monitoring/                  # Конфигурация Prometheus, правила алертов и авто-провижининг дашборда Grafana
k8s/                         # Манифесты Kubernetes (Namespace, RBAC, Deployment, Service, NetworkPolicy)
docs/                        # OpenAPI 3.1.0 (openapi.yaml), architecture.md, ux-review.md
```

## Ключевые архитектурные принципы

1. **Единый источник истины (SSOT):** PostgreSQL хранит карточки дел, события таймлайна, назначения (`CaseMember`), серверные сессии (`Session`), журнал аудита (`AuditLog`) и ссылки привязок (`Document`, `Email`) с уникальными ограничениями от дубликатов. Оригиналы файлов остаются в архиве, оригиналы писем — на почтовом сервере.
2. **Антикоррупционный слой (Adapter Pattern):** доступ к файловому архиву (`ArchiveAdapter`: `local-fs` с защитой от path traversal / `mock`) и к почте (`MailAdapter`: `mailpit` / `imap` read-only / `mock`) изолирован за серверными адаптерами с таймаутами (2,5 с) и управляемым режимом деградации (`pravo_degraded_mode_active`).
3. **Безопасность (OWASP Top 10 / API Top 10):** OIDC + PKCE S256 (RS256 JWT + JWKS), серверные сессии в `HttpOnly` cookie, мгновенный отзыв сессий при оффбординге, объектная авторизация (BOLA — чужие дела возвращают `404`), строгая валидация Zod `.strict()` против BOPLA / Mass Assignment, ответы об ошибках по RFC 9457 (`application/problem+json`).
4. **Наблюдаемость и эксплуатация:** 8 метрик Prometheus (`pravo_*`), структурированные JSON-логи в `stdout` без ПДн и секретов со сквозным `trace_id`, раздельные `readinessProbe` (`/api/health/ready`) и `livenessProbe` (`/api/health/live`), многостадийная сборка Docker и CI/CD-пайплайн с Trivy и ручным подтверждением выката в `prod`.
