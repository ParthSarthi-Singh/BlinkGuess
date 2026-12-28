# Blink Guess — Project Context & Engineering Handoff

> Single source of truth for developers and AI assistants working on **Blink Guess**.
> Last updated: December 29, 2026

---

## 1. Overview

**Blink Guess** is a minimal, mobile-first **and** desktop-adaptive flash-trivia web game built around a **Read → Blur/Disappear → 3-Option Timed Guess** mechanic.

- **Target audience:** North India (Ages 10–30 — School, JEE/NEET, College, Young Professionals).
- **Live static hosting (GitHub Pages):** https://jaitank.github.io/BlinkGuess/
- **Repository:** https://github.com/Jaitank/BlinkGuess.git (`main` branch)

---

## 2. Architecture & Locked Tech Stack

| Layer | Technology | Notes |
| :--- | :--- | :--- |
| **Frontend (Player App)** | Vanilla HTML5, CSS3, JS (ES6+) | Zero heavy frameworks; fully offline-capable audio & styles |
| **Audio** | Browser Web Audio API | Synthesized SFX (`audio.js`); zero external MP3 dependencies |
| **Backend API** | Python (`>=3.11`, local dev pinned to `3.15.1` via `uv`) + Flask + Flask-CORS | REST API + static file serving + HMAC token auth for admin |
| **Database (v1)** | SQLite (`backend/data/blink_guess.db`) | Auto-created & auto-seeded from `backend/data/seed_data.json` on first startup |
| **Production WSGI** | Gunicorn (`sys_platform != 'win32'`) | Configured in `Procfile` and `Dockerfile` |
| **Static Hosting** | GitHub Pages (`.github/workflows/pages.yml`) | Uses static JSON fallback inside `frontend/js/api.js` |

### Dual-Mode API Design (`frontend/js/api.js`)
- On **`*.github.io`** (GitHub Pages), `api.js` loads relative `data/seed_data.json` directly and runs the exact same balanced session logic (`3 Easy / 4 Medium / 3 Hard` + Fisher-Yates option shuffle + remapped `answer_index`) in the browser.
- On **localhost / full-stack cloud hosts**, `api.js` calls the live Python Flask REST API (`/api/topics`, `/api/session/<topic_id>`), falling back to `data/seed_data.json` only if the API is unreachable.
- All frontend asset links in `frontend/index.html` use **relative paths** (`css/styles.css`, `js/...`) so subpath hosting (`/BlinkGuess/`) works cleanly.

---

## 3. Repository Structure

```text
BlinkGuess/
├── .github/
│   └── workflows/
│       └── pages.yml           # Auto-deploys Player App + seed_data.json to GitHub Pages
├── backend/
│   ├── app.py                  # Flask server (REST API, static serving, ENABLE_ADMIN gate)
│   ├── database.py             # SQLite schema, FK constraints, validation, auto-seeding
│   ├── requirements.txt        # Cloud/pip-compatible dependencies
│   └── data/
│       └── seed_data.json      # Master dataset: 10 topics × 20 questions = 200 questions
├── frontend/
│   ├── index.html              # Player App (Hub, Flash Arena, Result Card, FX & Theme toggle)
│   ├── admin.html              # Admin CMS UI (currently disabled via ENABLE_ADMIN=0)
│   ├── css/
│   │   ├── styles.css          # Dark/Light theme tokens, responsive breakpoints, FX animations
│   │   └── admin.css           # Admin CMS styles (currently blocked when admin disabled)
│   └── js/
│       ├── api.js              # Fetch wrapper + GitHub Pages static JSON fallback
│       ├── audio.js            # Web Audio API synth (chimes, buzz, timeout, tick, blur, theme)
│       ├── game.js             # Game loop, timers, scoring, confetti FX, keyboard shortcuts
│       └── admin.js            # Admin CMS CRUD/search/import/export logic (disabled by default)
├── .env.example                # Safe env template (tracked)
├── .gitignore                  # Multi-OS team ignore rules (.env, *.db, .venv/, _site/, etc.)
├── .python-version             # Local uv Python pin (3.15)
├── CONTEXT.md                  # This handoff document
├── Dockerfile                  # Cloud container image (uv + Gunicorn)
├── Procfile                    # PaaS start command (Render / Railway / Fly.io)
├── pyproject.toml              # uv project config (requires-python >= 3.11)
├── README.md                   # Public overview, quick-start & deployment guide
└── uv.lock                     # Locked dependency graph (tracked for reproducible installs)
```

---

## 4. Key Product Decisions & Current Status

### Implemented & Verified
- **Master Seed Data (`backend/data/seed_data.json`):**
  - **16 Topics:**
    - Entertainment (8): `cartoons`, `anime`, `hindi_tv`, `kdrama`, `bollywood`, `desi_memes`, `hollywood`, `gaming`
    - Sports (4): `cricket`, `football`, `f1_motorsport`, `olympics_sports`
    - Study Grind (4): `pcm`, `pcb`, `tech_coding`, `india_gk`
  - **320 Questions:** Exactly 20 per topic (`96` Easy / `112` Medium / `112` Hard total).
- **Player App Core Mechanics:**
  - Category filter pills: `All`, `Entertainment`, `Sports`, `Study Grind`.
  - Session generator picks **10 balanced questions** (targeting `3` Easy, `4` Medium, `3` Hard), prioritizes unseen questions via `?exclude=` / `localStorage` (`blink_guess_recent_qs_v1`) so consecutive plays have zero overlap, and **fully shuffles final question order** (no predictable Easy → Medium → Hard progression); option order is also shuffled dynamically.
  - **Global Top 100 Leaderboard (Supabase + GitHub Pages):**
    - Connected to Supabase project `BlinkGuess` (`ap-south-1`, `https://sllzvylbhulteaxburri.supabase.co`) via publishable key in `frontend/js/api.js`.
    - Direct table access to `players` (private emails) and `leaderboard_entries` is blocked by RLS (`401`). Clients interact strictly through two Postgres RPC functions: `get_leaderboard(p_topic_id, p_limit)` and `submit_leaderboard_score(...)` (mirrors `backend/data/supabase_leaderboard.sql`).
    - Falls back to Flask `/api/leaderboard` or browser `localStorage` if Supabase is unreachable.
  - **Reading Window:** `displayMs = clamp(2500, wordCount * 420, 6000)` with smooth progress bar and optional skip button (`Ready — Show Options →` or `Space`/`Enter`). At `0ms`, applies `filter: blur(14px); opacity: 0; pointer-events: none;`.
  - **Guess Window:** `5.0s` (Easy), `4.0s` (Medium), `3.5s` (Hard) with countdown ticks in the final 2 seconds.
  - **Scoring:** Correct = `round(100 × streakMultiplier) + floor(secondsLeft × 20)`. Streak multipliers: `1×` (0–1), `1.5×` (2–3), `2×` (4–6), `3×` (7+). Wrong/Timeout = `-1 Heart`, reset streak to `1×`, no negative points, `1.5s` answer + `fun_fact` reveal. Ends after 10 rounds or `0` hearts.
  - **Persona Titles & Share Card:** `title_low` (<50%), `title_mid` (50–79%), `title_high` (80%+) + `Copy Challenge` WhatsApp-friendly emoji string (`🟩`/`🟥`).
  - **Persistence (`localStorage`):** Best scores per topic (`blink_guess_best_scores_v1`), mute toggle (`blink_guess_muted`), and theme preference (`blink_guess_theme`).
- **UX Upgrades Added Post-MVP:**
  - **Admin Console Disabled:** Guarded behind `ENABLE_ADMIN` env flag (default `0`). When disabled, `/admin`, `/admin/`, `/admin.html`, `/css/admin.css`, `/js/admin.js`, and `/api/admin/*` all return `404`, and the header link is removed from `index.html`. Code is kept intact to split into a separate service later.
  - **Juicy Animations & SFX:**
    - Correct: Spring pop + emerald glow ring, radial confetti particle burst, floating `+points` badge, green vignette flash, score bump, crystalline ascending chime + streak shimmer chord.
    - Wrong/Timeout: Shake animation, red glow ring, shattering heart animation, floating `−1 ♥` / `TIME'S UP! −1 ♥`, red vignette flash, punchy dual-tone buzzer (distinct descending alarm cue on timeout), green reveal glow on the right option.
    - Respects `prefers-reduced-motion: reduce`.
  - **Light & Dark Theme Switcher:** Sun/Moon toggle in top bar with full CSS token palettes and pre-paint inline `<script>` to eliminate flash of wrong theme.
  - **Full Multi-Screen Responsive Layout:**
    - Mobile (`<600px`): 2-column topic grid, stacked option cards.
    - Tablet (`600px+`): 3-column topic grid, horizontal result actions.
    - Desktop (`860px+`): Centered hero, 4-column topic grid, **3 options side-by-side**, keyboard shortcuts (`Space`/`Enter` to skip reading, `1`/`2`/`3` to answer) with keycap hints.
    - Ultrawide (`1360px+`): `max-width: 1240px`, balanced 5-column topic grid (2 even rows of 5).
- **Git & GitHub Setup:**
  - Fresh clean Git repository initialized on `main` (`origin`: `https://github.com/Jaitank/BlinkGuess.git`).
  - Multi-OS team `.gitignore` (explicitly keeps `pyproject.toml`, `uv.lock`, `.python-version`, `.env.example`, `backend/requirements.txt`, `backend/data/seed_data.json` tracked).
  - GitHub Pages workflow (`.github/workflows/pages.yml`) pushed and configured for `Source: GitHub Actions`.

---

## 5. Commit History Snapshot

- `c5a3599` — `feat: initial Blink Guess MVP (responsive UI, theme toggle, SFX/FX, uv + Flask/SQLite)`
- `c9a8d64` — `feat: add GitHub Pages auto-deploy workflow and static fallback`

*(This document and the README refresh are committed right after `c9a8d64`.)*

---

## 6. Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `ENABLE_ADMIN` | `0` | Set `1` to re-enable `/admin` and `/api/admin/*` |
| `ADMIN_PIN` | `1234` | Admin PIN when `ENABLE_ADMIN=1` (change in production!) |
| `SECRET_KEY` | derived from PIN | Signing key for stateless HMAC admin tokens |
| `HOST` | `0.0.0.0` | Flask bind address |
| `PORT` | `5000` | Server port (auto-injected by cloud hosts) |
| `DATABASE_PATH` | `backend/data/blink_guess.db` | SQLite path (mount persistent disk in cloud) |
| `CORS_ORIGINS` | `*` | Allowed CORS origins for `/api/*` |
| `FLASK_DEBUG` | `0` | Set `1` for local Flask hot-reload debugging |

---

## 7. API Endpoints (`backend/app.py`)

### Public Endpoints
- `GET /api/health` — `{ status, topics, questions }`
- `GET /api/topics?active_only=true&category=` — Topics list with active/total question counts
- `GET /api/session/<topic_id>` — 10 balanced questions (`3/4/3`) with shuffled options
- `GET /api/leaderboard?topic_id=all&limit=100` — Top 100 leaderboard (`all` combined sum of per-topic bests, or a specific topic slug); omits emails and flags `duplicate_name` with a short `#TAG`
- `POST /api/leaderboard` — Submit `{ name, email, topic_id, score, correct_count, total_questions, best_streak }`; links player by normalized email, updates best score only when improved, returns `player { id, name, tag }` and updated topic/overall ranks

### Admin Endpoints (disabled unless `ENABLE_ADMIN=1`; require `X-Admin-Token` / `Authorization: Bearer` / `X-Admin-Pin`)
- `POST /api/admin/auth` — Verify PIN, return signed HMAC token
- `GET /api/admin/stats` — Counts & difficulty breakdown
- `POST /api/admin/topics` · `PUT /api/admin/topics/<id>` · `DELETE /api/admin/topics/<id>`
- `GET /api/admin/questions?topic_id=&difficulty=&is_active=&q=&page=1&per_page=20`
- `POST /api/admin/questions` · `PUT /api/admin/questions/<id>` · `DELETE /api/admin/questions/<id>`
- `POST /api/admin/import` — Bulk JSON validation & upsert (returns `207` on partial errors)
- `GET /api/admin/export` — Download full JSON snapshot
- `POST /api/admin/reset-seed` — Restore exact 10 topics & 200 seed questions

---

## 8. Database Schema (`backend/database.py`)

- `topics`: `id` (PK slug), `name`, `category` (`Entertainment`/`Sports`/`Study Grind`), `accent` (`#RRGGBB`), `icon`, `title_low`, `title_mid`, `title_high`, `is_active`, `updated_at`.
- `questions`: `id` (PK), `topic_id` (FK → `topics.id` `ON DELETE RESTRICT`), `difficulty` (`1|2|3`), `clue` (10–180 chars), `option_0`, `option_1`, `option_2` (non-empty & case-insensitive unique), `answer_index` (`0|1|2`), `fun_fact`, `source` (`seed|admin|ai`), `is_active`, `updated_at`.
- `players`: `id` (PK autoincrement), `email` (unique `COLLATE NOCASE`, never exposed publicly), `name` (2–30 chars), `tag` (short 4-char alphanumeric disambiguator for duplicate names), `created_at`, `updated_at`.
- `leaderboard_entries`: composite PK `(player_id, topic_id)` (FKs → `players.id`, `topics.id` `ON DELETE CASCADE`), `best_score`, `correct_count`, `total_questions`, `accuracy`, `best_streak`, `games_played`, `created_at`, `updated_at`.
- Indexes: `idx_questions_topic_active(topic_id, is_active, difficulty)`, `idx_leaderboard_topic_score(topic_id, best_score DESC, accuracy DESC, updated_at ASC)`.

---

## 9. Local Verification Checklist

- **Backend + Seed + Admin Gate:**
  - `uv run python backend/app.py` serves `/` (`200`), `/api/health` (`10` topics, `200` questions), `/api/topics`, and `/api/session/<topic_id>`.
  - With `ENABLE_ADMIN=0`, `/admin`, `/admin.html`, `/css/admin.css`, `/js/admin.js`, and `/api/admin/*` return `404`.
  - With `ENABLE_ADMIN=1`, all Admin CRUD, search/filter/pagination, export/import, and reset-seed endpoints work.
- **Frontend JS:** `node --check` passes on `api.js`, `audio.js`, `game.js`, `admin.js`.
- **Static GitHub Pages Mode:** Verified `api.js` against `backend/data/seed_data.json` with `hostname = "jaitank.github.io"`.

---

## 10. Next Steps / Planned Roadmap

1. **Confirm live GitHub Pages deployment** under **Actions → Deploy Blink Guess to GitHub Pages** (`https://jaitank.github.io/BlinkGuess/`).
2. **Separate Admin CMS** into its own repo/service or standalone deployment connected to a cloud backend/database.
3. **Cloud Backend Hosting (v2):** Deploy `Dockerfile` / `Procfile` to Render, Railway, Fly.io, or Google Cloud Run, optionally swapping SQLite for PostgreSQL.
4. **Future Content & Gameplay Ideas:** Daily challenge mode, leaderboards, PWA installability (`manifest.json` + service worker), and new regional/exam topics.
