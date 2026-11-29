# ПочтаЭнерго

Веб-сервис учёта энергоресурсов, выявления перерасхода и планирования техобслуживания отделений Почты России (ОПС).

## Архитектура и стек

- **Backend**: Python 3.11+, FastAPI, SQLAlchemy 2.0 (async + `asyncpg`), Pydantic v2, PostgreSQL 16.
- **Frontend**: Vite, React 18, TypeScript (strict), Tailwind CSS v3, `lucide-react`, `recharts`.
- **Инфраструктура**: Docker & Docker Compose (PostgreSQL 16 с `healthcheck`, автоматический сидинг при старте бэкенда).

### Структура репозитория

```text
.
├── backend/
│   ├── app/
│   │   ├── api/            # Тонкие FastAPI-роутеры (healthcheck + offices)
│   │   ├── core/           # config.py (Pydantic Settings) и database.py (async SQLAlchemy)
│   │   ├── models/         # SQLAlchemy 2.0 модели (Office, Meter, Reading, Equipment, MaintenanceTicket)
│   │   ├── schemas/        # Pydantic v2 схемы
│   │   ├── services/       # Бизнес-логика и агрегации
│   │   └── main.py         # Точка входа FastAPI + CORS
│   ├── scripts/
│   │   └── seed.py         # Идемпотентный генератор тестовых данных (20 ОПС, 12 мес., 4 аномалии)
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/               # Vite + React + TypeScript + Tailwind CSS v3
│   ├── src/
│   ├── Dockerfile
│   └── package.json
├── .env.example
├── AGENTS.md               # Правила архитектуры и разработки для команды и AI-агентов
├── docker-compose.yml
└── README.md
```

## Быстрый запуск в 1 команду

> Предварительно убедитесь, что запущен Docker Desktop / Docker Engine.

1. *(Опционально)* Скопируйте переменные окружения (по умолчанию в `docker-compose.yml` уже заданы рабочие dev-значения):
   ```bash
   cp .env.example .env
   ```

2. Запустите весь стек одной командой:
   ```bash
   docker compose up --build
   ```

При старте:
1. Поднимается **PostgreSQL 16** и проходит `healthcheck` (`pg_isready`).
2. Запускается **Backend**, автоматически создаёт все 5 таблиц, выполняет идемпотентный `scripts/seed.py` (20 отделений Ростовской области `344000–344092`, 60 счётчиков, 720 помесячных показаний, 80 единиц оборудования, 4 аномалии с автозаявками `anomaly_auto`) и стартует `uvicorn` на порту `8000`.
3. Поднимается **Frontend** на порту `5173` и проверяет подключение к `GET /api/v1/offices`.

## Адреса сервисов

| Сервис | URL | Описание |
| --- | --- | --- |
| Frontend | http://localhost:5173 | Дашборд проверки подключения и реестр ОПС |
| Swagger UI | http://localhost:8000/docs | Интерактивная документация FastAPI |
| Healthcheck | http://localhost:8000/health | Проверка API и подключения к PostgreSQL |
| Offices API | http://localhost:8000/api/v1/offices | Список отделений с агрегированным потреблением и аномалиями |

## Заложенные демо-аномалии (`seed.py`)

Скрипт `backend/scripts/seed.py` идемпотентен (при повторных перезапусках контейнера дубликаты не создаются) и зашивает в последний месяц 4 явные аномалии с автоматическими заявками в `maintenance_tickets` (`ticket_type="anomaly_auto"`, `status="new"`):

- **ОПС 344010**: резкий скачок холодной воды **+65%** (скрытая утечка ХВС).
- **ОПС 344019**: ночной перерасход электроэнергии **+48%** (сбой терморегулятора электрокотла).
- **ОПС 344038**: перерасход тепловой энергии **+54%** (заклинивание клапана ИТП).
- **ОПС 344082**: избыточное электропотребление **+42%** (неисправность климат-системы и освещения).

Чтобы полностью пересоздать БД и прогнать сидинг с нуля:
```bash
docker compose down -v && docker compose up --build
```
