# AGENTS.md — Руководство по архитектуре и правилам кода «ПочтаЭнерго»

Этот документ задаёт обязательные архитектурные границы и стандарты для всех разработчиков и AI-агентов, работающих с монорепозиторием **ПочтаЭнерго**.

## 1. Структура монорепозитория

- `backend/app/core/` — конфигурация (`config.py`, Pydantic Settings) и подключение к БД (`database.py`, async SQLAlchemy 2.0).
- `backend/app/models/` — ORM-модели SQLAlchemy 2.0 (`Office`, `Meter`, `Reading`, `Equipment`, `MaintenanceTicket`) и общие `StrEnum`.
- `backend/app/schemas/` — строго типизированные DTO-схемы Pydantic v2 (`ConfigDict(from_attributes=True)`).
- `backend/app/services/` — **вся бизнес-логика**, расчёты, агрегации, детекция аномалий, генерация заявок на ТО и работа с БД.
- `backend/app/api/` — тонкие FastAPI-роутеры (только HTTP-слой).
- `backend/scripts/` — идемпотентные CLI-скрипты (`seed.py`).
- `frontend/src/` — SPA на Vite + React + TypeScript + Tailwind CSS v3 + `lucide-react` + `recharts`.

## 2. Строгие правила Backend (Python 3.11+ / FastAPI / SQLAlchemy 2.0)

1. **Запрет на бизнес-логику в `backend/app/api/`**:
   - Роутеры отвечают исключительно за маршрутизацию, парсинг query/path/body параметров, инъекцию зависимостей (`Depends(get_db)`), вызов функции/класса из `services/` и возврат Pydantic-схемы (`response_model=...`).
   - В файлах `api/` запрещено писать сложные SQL-запросы, циклы расчёта аномалий, бизнес-условия и транзакционную логику.
2. **Обязательное использование `backend/app/services/`**:
   - Любая новая фича (аналитика, OCR-импорт, скоринг перерасхода, управление заявками на ТО) реализуется как отдельный модуль в `backend/app/services/<domain>_service.py`.
   - Функции сервисов принимают `db: AsyncSession`, возвращают типизированные Pydantic-схемы или доменные объекты и не зависят от HTTP-объектов (`Request`, `Response`).
3. **Строгая типизация и Pydantic v2**:
   - Все функции и методы обязаны иметь аннотации типов (параметры и возвращаемое значение).
   - Запрещено возвращать «сырые» `dict` или ORM-модели напрямую из эндпоинтов без `response_model` и Pydantic-схемы.
   - В моделях SQLAlchemy 2.0 использовать только `Mapped[...]` и `mapped_column(...)`.
4. **Асинхронность и производительность**:
   - Использовать только async SQLAlchemy (`AsyncSession`, `asyncpg`) и избегать N+1 запросов (применять `selectinload` / `joinedload` или SQL-агрегации).
   - Не использовать синхронный сетевой или файловый I/O внутри `async def` обработчиков.
5. **Идемпотентность скриптов**:
   - Любой seed-скрипт в `backend/scripts/` обязан безопасно запускаться повторно без дублирования данных.

## 3. Строгие правила Frontend (React / TypeScript / Tailwind CSS v3)

1. **Строгий TypeScript**:
   - `strict: true` обязательно; использование `any` запрещено (используй `unknown` с проверкой типов или точные интерфейсы).
   - Все контракты API описываются в `frontend/src/types/` и должны точно соответствовать Pydantic-схемам из `backend/app/schemas/`.
2. **Разделение слоёв**:
   - HTTP-запросы к бэкенду выносятся в `frontend/src/api/` — не вызывай `fetch` напрямую внутри UI-компонентов.
   - Базовый URL API берётся из `import.meta.env.VITE_API_URL`.
3. **UI-стек**:
   - Стилизация — только через Tailwind CSS v3.
   - Иконки — `lucide-react`, графики — `recharts`.

## 4. Чеклист перед завершением задачи

- Проверить, что в `backend/app/api/` не появилась бизнес-логика.
- Убедиться, что новые модели экспортируются из `backend/app/models/__init__.py` (чтобы `Base.metadata.create_all` видел их).
- Проверить импорты Python, синтаксис и соответствие TypeScript-типов схемам Pydantic.
- Не коммитить `.env`, секреты, `node_modules` и временные файлы.
