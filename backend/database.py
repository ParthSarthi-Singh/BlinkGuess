"""SQLite database management, schema initialization, validation, and seeding for Blink Guess."""

from __future__ import annotations

import json
import os
import re
import secrets
import sqlite3
import uuid
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
SEED_FILE = DATA_DIR / "seed_data.json"

VALID_CATEGORIES = ("Entertainment", "Sports", "Study Grind")
VALID_SOURCES = ("seed", "admin", "ai")
TOPIC_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{1,40}$")
QUESTION_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_-]{1,60}$")
HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
TAG_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
MAX_LEADERBOARD_LIMIT = 100
MAX_SCORE_ALLOWED = 10000
VALID_AVATAR_IDS = (
    "hero_ace", "hero_nova", "hero_kai", "hero_arya",
    "bot_spark", "bot_turbo",
    "pixel_ninja", "pixel_wizard", "pixel_gamer",
    "anime_zen", "anime_pro",
    "emoji_champ",
)
DEFAULT_AVATAR_ID = "hero_ace"

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS topics (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK(category IN ('Entertainment', 'Sports', 'Study Grind')),
    accent TEXT NOT NULL DEFAULT '#6366F1',
    icon TEXT NOT NULL DEFAULT '🎯',
    title_low TEXT NOT NULL,
    title_mid TEXT NOT NULL,
    title_high TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    topic_id TEXT NOT NULL,
    difficulty INTEGER NOT NULL CHECK(difficulty IN (1, 2, 3)),
    clue TEXT NOT NULL,
    option_0 TEXT NOT NULL,
    option_1 TEXT NOT NULL,
    option_2 TEXT NOT NULL,
    answer_index INTEGER NOT NULL CHECK(answer_index IN (0, 1, 2)),
    fun_fact TEXT DEFAULT '',
    source TEXT NOT NULL DEFAULT 'seed' CHECK(source IN ('seed', 'admin', 'ai')),
    is_active INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_questions_topic_active
    ON questions(topic_id, is_active, difficulty);

CREATE TABLE IF NOT EXISTS players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    tag TEXT NOT NULL,
    avatar_id TEXT NOT NULL DEFAULT 'hero_ace',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS game_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id INTEGER NOT NULL,
    topic_id TEXT NOT NULL,
    score INTEGER NOT NULL CHECK(score >= 0),
    correct_count INTEGER NOT NULL DEFAULT 0,
    total_questions INTEGER NOT NULL DEFAULT 10,
    accuracy INTEGER NOT NULL DEFAULT 0,
    best_streak INTEGER NOT NULL DEFAULT 0,
    played_at TEXT NOT NULL,
    FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE,
    FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_game_history_player_played
    ON game_history(player_id, played_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS leaderboard_entries (
    player_id INTEGER NOT NULL,
    topic_id TEXT NOT NULL,
    best_score INTEGER NOT NULL CHECK(best_score >= 0),
    correct_count INTEGER NOT NULL DEFAULT 0,
    total_questions INTEGER NOT NULL DEFAULT 10,
    accuracy INTEGER NOT NULL DEFAULT 0,
    best_streak INTEGER NOT NULL DEFAULT 0,
    games_played INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (player_id, topic_id),
    FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE,
    FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_leaderboard_topic_score
    ON leaderboard_entries(topic_id, best_score DESC, accuracy DESC, updated_at ASC);
"""


def get_db_path() -> Path:
    configured = os.environ.get("DATABASE_PATH", "").strip()
    if configured:
        return Path(configured).expanduser().resolve()
    return DATA_DIR / "blink_guess.db"


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def get_connection() -> sqlite3.Connection:
    db_path = get_db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn


def load_seed_data() -> dict[str, Any]:
    with SEED_FILE.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, dict) or "topics" not in data or "questions" not in data:
        raise ValueError("seed_data.json must contain 'topics' and 'questions' keys.")
    return data


def _extract_options(payload: dict[str, Any]) -> list[str] | None:
    if "options" in payload and isinstance(payload["options"], list):
        raw = payload["options"]
    elif all(k in payload for k in ("option_0", "option_1", "option_2")):
        raw = [payload["option_0"], payload["option_1"], payload["option_2"]]
    else:
        return None
    if len(raw) != 3:
        return None
    return [str(item).strip() if item is not None else "" for item in raw]


def _coerce_bool_int(val: Any, default: int = 1) -> int:
    if val is None:
        return default
    if isinstance(val, bool):
        return 1 if val else 0
    if isinstance(val, (int, float)):
        return 1 if int(val) != 0 else 0
    if isinstance(val, str):
        lowered = val.strip().lower()
        if lowered in ("1", "true", "yes", "on"):
            return 1
        if lowered in ("0", "false", "no", "off"):
            return 0
    return default


def validate_topic_payload(
    payload: Any,
    *,
    is_create: bool = True,
    forced_id: str | None = None,
) -> tuple[dict[str, Any] | None, list[str]]:
    errors: list[str] = []
    if not isinstance(payload, dict):
        return None, ["Topic payload must be a JSON object."]

    topic_id = (forced_id if forced_id is not None else str(payload.get("id", ""))).strip().lower()
    if is_create or forced_id is not None:
        if not TOPIC_ID_RE.match(topic_id):
            errors.append(
                "Topic 'id' must be 2–41 chars using lowercase letters, numbers, '_' or '-'."
            )

    name = str(payload.get("name", "")).strip()
    if not name or len(name) > 60:
        errors.append("Topic 'name' is required (1–60 characters).")

    category = str(payload.get("category", "")).strip()
    if category not in VALID_CATEGORIES:
        errors.append(f"Topic 'category' must be one of: {', '.join(VALID_CATEGORIES)}.")

    accent = str(payload.get("accent", "#6366F1")).strip() or "#6366F1"
    if not HEX_COLOR_RE.match(accent):
        errors.append("Topic 'accent' must be a 6-digit hex color like '#6366F1'.")

    icon = str(payload.get("icon", "🎯")).strip() or "🎯"
    if len(icon) > 12:
        errors.append("Topic 'icon' must be short (1–12 characters/emoji).")

    title_low = str(payload.get("title_low", "")).strip()
    title_mid = str(payload.get("title_mid", "")).strip()
    title_high = str(payload.get("title_high", "")).strip()
    if not title_low or not title_mid or not title_high:
        errors.append("All persona titles ('title_low', 'title_mid', 'title_high') are required.")

    is_active = _coerce_bool_int(payload.get("is_active"), default=1)

    if errors:
        return None, errors

    return {
        "id": topic_id,
        "name": name,
        "category": category,
        "accent": accent.upper(),
        "icon": icon,
        "title_low": title_low,
        "title_mid": title_mid,
        "title_high": title_high,
        "is_active": is_active,
    }, []


def validate_question_payload(
    payload: Any,
    *,
    is_create: bool = True,
    forced_id: str | None = None,
    valid_topic_ids: set[str] | None = None,
) -> tuple[dict[str, Any] | None, list[str]]:
    errors: list[str] = []
    if not isinstance(payload, dict):
        return None, ["Question payload must be a JSON object."]

    raw_id = forced_id if forced_id is not None else payload.get("id")
    if raw_id is None or str(raw_id).strip() == "":
        if is_create:
            question_id = f"q_{uuid.uuid4().hex[:10]}"
        else:
            question_id = ""
            errors.append("Question 'id' is required.")
    else:
        question_id = str(raw_id).strip()
        if not QUESTION_ID_RE.match(question_id):
            errors.append(
                "Question 'id' must be 2–61 chars using letters, numbers, '_' or '-'."
            )

    topic_id = str(payload.get("topic_id", "")).strip().lower()
    if not topic_id:
        errors.append("Question 'topic_id' is required.")
    elif valid_topic_ids is not None and topic_id not in valid_topic_ids:
        errors.append(f"Unknown 'topic_id': '{topic_id}'.")

    raw_diff = payload.get("difficulty")
    try:
        difficulty = int(raw_diff)
    except (TypeError, ValueError):
        difficulty = -1
    if difficulty not in (1, 2, 3):
        errors.append("Question 'difficulty' must be 1 (Easy), 2 (Medium), or 3 (Hard).")

    clue = str(payload.get("clue", "")).strip()
    if len(clue) < 10 or len(clue) > 180:
        errors.append(f"Question 'clue' must be 10–180 characters (got {len(clue)}).")

    options = _extract_options(payload)
    if options is None:
        errors.append("Exactly 3 options are required ('options' array or option_0..2).")
        opt0 = opt1 = opt2 = ""
    else:
        opt0, opt1, opt2 = options
        if any(not o for o in options):
            errors.append("All 3 options must be non-empty.")
        elif len({o.casefold() for o in options}) != 3:
            errors.append("All 3 options must be unique.")

    raw_ans = payload.get("answer_index")
    try:
        answer_index = int(raw_ans)
    except (TypeError, ValueError):
        answer_index = -1
    if answer_index not in (0, 1, 2):
        errors.append("Question 'answer_index' must be 0, 1, or 2.")

    fun_fact = str(payload.get("fun_fact", "") or "").strip()
    if len(fun_fact) > 260:
        errors.append("Question 'fun_fact' must be 260 characters or fewer.")

    source = str(payload.get("source", "admin" if is_create else "admin")).strip().lower()
    if source not in VALID_SOURCES:
        source = "admin"

    is_active = _coerce_bool_int(payload.get("is_active"), default=1)

    if errors:
        return None, errors

    return {
        "id": question_id,
        "topic_id": topic_id,
        "difficulty": difficulty,
        "clue": clue,
        "option_0": opt0,
        "option_1": opt1,
        "option_2": opt2,
        "answer_index": answer_index,
        "fun_fact": fun_fact,
        "source": source,
        "is_active": is_active,
    }, []


def _insert_seed_records(conn: sqlite3.Connection, seed: dict[str, Any]) -> tuple[int, int]:
    now = utc_now_iso()
    topic_count = 0
    for topic in seed["topics"]:
        conn.execute(
            """
            INSERT INTO topics (
                id, name, category, accent, icon,
                title_low, title_mid, title_high, is_active, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                topic["id"],
                topic["name"],
                topic["category"],
                topic.get("accent", "#6366F1"),
                topic.get("icon", "🎯"),
                topic["title_low"],
                topic["title_mid"],
                topic["title_high"],
                _coerce_bool_int(topic.get("is_active"), 1),
                now,
            ),
        )
        topic_count += 1

    question_count = 0
    for q in seed["questions"]:
        opts = _extract_options(q)
        if not opts:
            raise ValueError(f"Seed question {q.get('id')} is missing 3 options.")
        conn.execute(
            """
            INSERT INTO questions (
                id, topic_id, difficulty, clue,
                option_0, option_1, option_2,
                answer_index, fun_fact, source, is_active, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                q["id"],
                q["topic_id"],
                int(q["difficulty"]),
                q["clue"].strip(),
                opts[0],
                opts[1],
                opts[2],
                int(q["answer_index"]),
                str(q.get("fun_fact", "") or "").strip(),
                q.get("source", "seed"),
                _coerce_bool_int(q.get("is_active"), 1),
                now,
            ),
        )
        question_count += 1

    return topic_count, question_count


def init_db() -> None:
    with get_connection() as conn:
        conn.executescript(SCHEMA_SQL)
        # Ensure avatar_id exists on older local SQLite DBs
        cols = {r[1] for r in conn.execute("PRAGMA table_info(players)").fetchall()}
        if "avatar_id" not in cols:
            conn.execute(
                f"ALTER TABLE players ADD COLUMN avatar_id TEXT NOT NULL DEFAULT '{DEFAULT_AVATAR_ID}'"
            )
        row = conn.execute("SELECT COUNT(*) AS cnt FROM topics").fetchone()
        if row and row["cnt"] == 0:
            seed = load_seed_data()
            _insert_seed_records(conn, seed)
        conn.commit()


def reset_to_seed() -> dict[str, int]:
    seed = load_seed_data()
    with get_connection() as conn:
        conn.execute("DELETE FROM questions")
        conn.execute("DELETE FROM topics")
        topic_count, question_count = _insert_seed_records(conn, seed)
        conn.commit()
    return {"topics": topic_count, "questions": question_count}


def serialize_topic(row: sqlite3.Row) -> dict[str, Any]:
    data = dict(row)
    data["is_active"] = int(data.get("is_active", 1))
    return data


def serialize_question(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "topic_id": row["topic_id"],
        "difficulty": int(row["difficulty"]),
        "clue": row["clue"],
        "option_0": row["option_0"],
        "option_1": row["option_1"],
        "option_2": row["option_2"],
        "options": [row["option_0"], row["option_1"], row["option_2"]],
        "answer_index": int(row["answer_index"]),
        "fun_fact": row["fun_fact"] or "",
        "source": row["source"],
        "is_active": int(row["is_active"]),
        "updated_at": row["updated_at"],
    }


def _generate_unique_tag(conn: sqlite3.Connection, name: str) -> str:
    """Generate a short 4-char tag that won't collide with existing same-named players."""
    existing = {
        r["tag"]
        for r in conn.execute(
            "SELECT tag FROM players WHERE LOWER(name) = LOWER(?)", (name,)
        ).fetchall()
    }
    for _ in range(32):
        candidate = "".join(secrets.choice(TAG_ALPHABET) for _ in range(4))
        if candidate not in existing:
            return candidate
    return "".join(secrets.choice(TAG_ALPHABET) for _ in range(6))


def validate_leaderboard_payload(
    payload: Any,
    *,
    valid_topic_ids: set[str] | None = None,
) -> tuple[dict[str, Any] | None, list[str]]:
    errors: list[str] = []
    if not isinstance(payload, dict):
        return None, ["Submission payload must be a JSON object."]

    raw_name = str(payload.get("name", "") or "")
    name = " ".join(raw_name.split()).strip()
    if len(name) < 2 or len(name) > 30:
        errors.append("Display name must be between 2 and 30 characters.")
    elif any(ord(ch) < 32 for ch in name):
        errors.append("Display name contains invalid characters.")

    email = str(payload.get("email", "") or "").strip().lower()
    if not email:
        errors.append("Email is required to save and link your scores.")
    elif len(email) > 120 or not EMAIL_RE.match(email):
        errors.append("Please enter a valid email address.")

    topic_id = str(payload.get("topic_id", "") or "").strip().lower()
    if not topic_id:
        errors.append("Topic ID is required.")
    elif valid_topic_ids is not None and topic_id not in valid_topic_ids:
        errors.append(f"Unknown topic '{topic_id}'.")

    try:
        score = int(payload.get("score"))
    except (TypeError, ValueError):
        score = -1
    if score < 0 or score > MAX_SCORE_ALLOWED:
        errors.append(f"Score must be an integer between 0 and {MAX_SCORE_ALLOWED}.")

    try:
        total_questions = int(payload.get("total_questions", 10))
    except (TypeError, ValueError):
        total_questions = -1
    if total_questions < 1 or total_questions > 20:
        errors.append("total_questions must be between 1 and 20.")

    try:
        correct_count = int(payload.get("correct_count", 0))
    except (TypeError, ValueError):
        correct_count = -1
    if correct_count < 0 or (total_questions > 0 and correct_count > total_questions):
        errors.append("correct_count must be between 0 and total_questions.")

    try:
        best_streak = int(payload.get("best_streak", 0))
    except (TypeError, ValueError):
        best_streak = -1
    if best_streak < 0 or (total_questions > 0 and best_streak > total_questions):
        errors.append("best_streak must be between 0 and total_questions.")

    raw_avatar = payload.get("avatar_id")
    avatar_id: str | None = None
    if raw_avatar is not None and str(raw_avatar).strip() != "":
        candidate = str(raw_avatar).strip().lower()
        if candidate not in VALID_AVATAR_IDS:
            errors.append("Invalid avatar selection.")
        else:
            avatar_id = candidate

    if errors:
        return None, errors

    accuracy = int(round(100.0 * correct_count / total_questions)) if total_questions > 0 else 0
    return {
        "name": name,
        "email": email,
        "topic_id": topic_id,
        "score": score,
        "correct_count": correct_count,
        "total_questions": total_questions,
        "accuracy": accuracy,
        "best_streak": best_streak,
        "avatar_id": avatar_id,
    }, []


def _compute_topic_rank(conn: sqlite3.Connection, topic_id: str, player_id: int) -> tuple[int | None, int]:
    rows = conn.execute(
        """
        SELECT player_id
        FROM leaderboard_entries
        WHERE topic_id = ?
        ORDER BY best_score DESC, accuracy DESC, updated_at ASC, player_id ASC
        """,
        (topic_id,),
    ).fetchall()
    total = len(rows)
    for idx, row in enumerate(rows, start=1):
        if int(row["player_id"]) == player_id:
            return idx, total
    return None, total


def _compute_all_rank(conn: sqlite3.Connection, player_id: int) -> tuple[int | None, int]:
    rows = conn.execute(
        """
        WITH best_single AS (
            SELECT
                le.player_id,
                le.best_score,
                le.accuracy,
                le.updated_at,
                ROW_NUMBER() OVER (
                    PARTITION BY le.player_id
                    ORDER BY le.best_score DESC, le.accuracy DESC, le.updated_at ASC
                ) AS rn
            FROM leaderboard_entries le
        )
        SELECT player_id
        FROM best_single
        WHERE rn = 1
        ORDER BY best_score DESC, accuracy DESC, updated_at ASC, player_id ASC
        """
    ).fetchall()
    total = len(rows)
    for idx, row in enumerate(rows, start=1):
        if int(row["player_id"]) == player_id:
            return idx, total
    return None, total


def upsert_leaderboard_score(conn: sqlite3.Connection, cleaned: dict[str, Any]) -> dict[str, Any]:
    now = utc_now_iso()
    email = cleaned["email"]
    name = cleaned["name"]
    topic_id = cleaned["topic_id"]
    score = cleaned["score"]
    correct_count = cleaned["correct_count"]
    total_questions = cleaned["total_questions"]
    accuracy = cleaned["accuracy"]
    best_streak = cleaned["best_streak"]
    requested_avatar = cleaned.get("avatar_id")

    player_row = conn.execute(
        "SELECT id, email, name, tag, avatar_id FROM players WHERE LOWER(email) = LOWER(?)",
        (email,),
    ).fetchone()

    if player_row is None:
        tag = _generate_unique_tag(conn, name)
        avatar_id = requested_avatar or DEFAULT_AVATAR_ID
        cursor = conn.execute(
            """
            INSERT INTO players (email, name, tag, avatar_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (email, name, tag, avatar_id, now, now),
        )
        player_id = int(cursor.lastrowid)
        player_tag = tag
    else:
        player_id = int(player_row["id"])
        player_tag = str(player_row["tag"])
        avatar_id = requested_avatar or str(player_row["avatar_id"] or DEFAULT_AVATAR_ID)
        if player_row["name"] != name:
            collision = conn.execute(
                "SELECT 1 FROM players WHERE LOWER(name) = LOWER(?) AND tag = ? AND id != ?",
                (name, player_tag, player_id),
            ).fetchone()
            if collision:
                player_tag = _generate_unique_tag(conn, name)
        conn.execute(
            "UPDATE players SET name = ?, tag = ?, avatar_id = ?, updated_at = ? WHERE id = ?",
            (name, player_tag, avatar_id, now, player_id),
        )

    # Record every single game in game_history
    conn.execute(
        """
        INSERT INTO game_history (
            player_id, topic_id, score, correct_count, total_questions,
            accuracy, best_streak, played_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (player_id, topic_id, score, correct_count, total_questions, accuracy, best_streak, now),
    )

    existing = conn.execute(
        """
        SELECT best_score, correct_count, total_questions, accuracy, best_streak, games_played
        FROM leaderboard_entries
        WHERE player_id = ? AND topic_id = ?
        """,
        (player_id, topic_id),
    ).fetchone()

    is_first_entry = existing is None
    previous_best = int(existing["best_score"]) if existing else None
    improved = False

    if existing is None:
        improved = True
        best_score = score
        conn.execute(
            """
            INSERT INTO leaderboard_entries (
                player_id, topic_id, best_score, correct_count, total_questions,
                accuracy, best_streak, games_played, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
            """,
            (
                player_id,
                topic_id,
                score,
                correct_count,
                total_questions,
                accuracy,
                best_streak,
                now,
                now,
            ),
        )
    else:
        prev_score = int(existing["best_score"])
        prev_acc = int(existing["accuracy"])
        new_games = int(existing["games_played"]) + 1
        if score > prev_score or (score == prev_score and accuracy > prev_acc):
            improved = score > prev_score
            best_score = score
            conn.execute(
                """
                UPDATE leaderboard_entries
                SET best_score = ?, correct_count = ?, total_questions = ?,
                    accuracy = ?, best_streak = ?, games_played = ?, updated_at = ?
                WHERE player_id = ? AND topic_id = ?
                """,
                (
                    score,
                    correct_count,
                    total_questions,
                    accuracy,
                    best_streak,
                    new_games,
                    now,
                    player_id,
                    topic_id,
                ),
            )
        else:
            best_score = prev_score
            conn.execute(
                """
                UPDATE leaderboard_entries
                SET games_played = ?, updated_at = ?
                WHERE player_id = ? AND topic_id = ?
                """,
                (new_games, now, player_id, topic_id),
            )

    rank_topic, total_topic_players = _compute_topic_rank(conn, topic_id, player_id)
    rank_all, total_all_players = _compute_all_rank(conn, player_id)

    return {
        "ok": True,
        "player": {
            "id": player_id,
            "name": name,
            "tag": player_tag,
            "avatar_id": avatar_id,
        },
        "topic_id": topic_id,
        "score_submitted": score,
        "best_score": best_score,
        "previous_best": previous_best,
        "improved": improved,
        "is_first_entry": is_first_entry,
        "rank_topic": rank_topic,
        "rank_all": rank_all,
        "total_topic_players": total_topic_players,
        "total_all_players": total_all_players,
    }


def fetch_leaderboard(
    conn: sqlite3.Connection,
    *,
    topic_id: str | None = None,
    limit: int = MAX_LEADERBOARD_LIMIT,
) -> dict[str, Any]:
    capped_limit = max(1, min(MAX_LEADERBOARD_LIMIT, int(limit)))
    normalized_topic = (topic_id or "").strip().lower()

    if not normalized_topic or normalized_topic == "all":
        total_players = int(
            conn.execute("SELECT COUNT(DISTINCT player_id) FROM leaderboard_entries").fetchone()[0]
        )
        rows = conn.execute(
            """
            WITH best_single AS (
                SELECT
                    le.player_id,
                    le.topic_id AS top_topic_id,
                    le.best_score AS score,
                    le.accuracy,
                    le.correct_count,
                    le.total_questions,
                    le.best_streak,
                    le.updated_at,
                    ROW_NUMBER() OVER (
                        PARTITION BY le.player_id
                        ORDER BY le.best_score DESC, le.accuracy DESC, le.updated_at ASC
                    ) AS rn
                FROM leaderboard_entries le
            ),
            player_meta AS (
                SELECT
                    player_id,
                    COUNT(DISTINCT topic_id) AS topics_played,
                    SUM(games_played) AS games_played
                FROM leaderboard_entries
                GROUP BY player_id
            )
            SELECT
                p.id AS player_id,
                p.name AS name,
                p.tag AS tag,
                p.avatar_id AS avatar_id,
                bs.score AS score,
                bs.correct_count AS correct_count,
                bs.total_questions AS total_questions,
                bs.accuracy AS accuracy,
                bs.best_streak AS best_streak,
                pm.topics_played AS topics_played,
                pm.games_played AS games_played,
                bs.top_topic_id AS top_topic_id,
                bs.score AS top_topic_score,
                bs.updated_at AS updated_at
            FROM best_single bs
            JOIN player_meta pm ON pm.player_id = bs.player_id
            JOIN players p ON p.id = bs.player_id
            WHERE bs.rn = 1
            ORDER BY bs.score DESC, bs.accuracy DESC, bs.updated_at ASC, p.id ASC
            LIMIT ?
            """,
            (capped_limit,),
        ).fetchall()
        scope = "all"
        resp_topic = None
    else:
        total_players = int(
            conn.execute(
                "SELECT COUNT(*) FROM leaderboard_entries WHERE topic_id = ?",
                (normalized_topic,),
            ).fetchone()[0]
        )
        rows = conn.execute(
            """
            SELECT
                p.id AS player_id,
                p.name AS name,
                p.tag AS tag,
                p.avatar_id AS avatar_id,
                le.best_score AS score,
                le.correct_count AS correct_count,
                le.total_questions AS total_questions,
                le.accuracy AS accuracy,
                le.best_streak AS best_streak,
                1 AS topics_played,
                le.games_played AS games_played,
                le.topic_id AS top_topic_id,
                le.best_score AS top_topic_score,
                le.updated_at AS updated_at
            FROM leaderboard_entries le
            JOIN players p ON p.id = le.player_id
            WHERE le.topic_id = ?
            ORDER BY le.best_score DESC, le.accuracy DESC, le.updated_at ASC, p.id ASC
            LIMIT ?
            """,
            (normalized_topic, capped_limit),
        ).fetchall()
        scope = "topic"
        resp_topic = normalized_topic

    name_counts = Counter(str(r["name"]).casefold() for r in rows)
    entries: list[dict[str, Any]] = []
    for idx, row in enumerate(rows, start=1):
        display_name = str(row["name"])
        entries.append(
            {
                "rank": idx,
                "player_id": int(row["player_id"]),
                "name": display_name,
                "tag": str(row["tag"]),
                "avatar_id": str(row["avatar_id"] or DEFAULT_AVATAR_ID),
                "duplicate_name": name_counts[display_name.casefold()] > 1,
                "score": int(row["score"]),
                "accuracy": int(row["accuracy"]),
                "correct_count": int(row["correct_count"]),
                "total_questions": int(row["total_questions"]),
                "best_streak": int(row["best_streak"]),
                "topics_played": int(row["topics_played"]),
                "games_played": int(row["games_played"]),
                "top_topic_id": str(row["top_topic_id"]),
                "top_topic_score": int(row["top_topic_score"]),
                "updated_at": str(row["updated_at"]),
            }
        )

    return {
        "scope": scope,
        "topic_id": resp_topic,
        "limit": capped_limit,
        "total_players": total_players,
        "entries": entries,
    }


def fetch_player_profile(conn: sqlite3.Connection, email: str) -> dict[str, Any]:
    norm_email = email.strip().lower()
    player = conn.execute(
        "SELECT id, name, tag, avatar_id, created_at FROM players WHERE LOWER(email) = ?",
        (norm_email,),
    ).fetchone()
    if not player:
        return {"found": False}

    pid = int(player["id"])
    bests_rows = conn.execute(
        """
        SELECT topic_id, best_score, accuracy, best_streak, games_played
        FROM leaderboard_entries
        WHERE player_id = ?
        ORDER BY best_score DESC, accuracy DESC, updated_at ASC
        """,
        (pid,),
    ).fetchall()
    games_rows = conn.execute(
        """
        SELECT id, topic_id, score, correct_count, total_questions, accuracy, best_streak, played_at
        FROM game_history
        WHERE player_id = ?
        ORDER BY played_at DESC, id DESC
        LIMIT 100
        """,
        (pid,),
    ).fetchall()
    total_games = int(
        conn.execute("SELECT COUNT(*) FROM game_history WHERE player_id = ?", (pid,)).fetchone()[0]
    )
    avg_acc_row = conn.execute(
        "SELECT ROUND(AVG(accuracy)) FROM game_history WHERE player_id = ?", (pid,)
    ).fetchone()[0]
    best_streak_row = conn.execute(
        "SELECT MAX(best_streak) FROM game_history WHERE player_id = ?", (pid,)
    ).fetchone()[0]

    return {
        "found": True,
        "player": {
            "id": pid,
            "name": str(player["name"]),
            "tag": str(player["tag"]),
            "avatar_id": str(player["avatar_id"] or DEFAULT_AVATAR_ID),
            "created_at": str(player["created_at"]),
        },
        "summary": {
            "total_games": total_games,
            "topics_played": len(bests_rows),
            "best_score": int(bests_rows[0]["best_score"]) if bests_rows else 0,
            "best_topic_id": str(bests_rows[0]["topic_id"]) if bests_rows else None,
            "avg_accuracy": int(avg_acc_row or 0),
            "best_streak": int(best_streak_row or 0),
        },
        "topic_bests": [dict(r) for r in bests_rows],
        "games": [dict(r) for r in games_rows],
    }


def update_player_avatar(conn: sqlite3.Connection, email: str, avatar_id: str) -> dict[str, Any] | None:
    norm_email = email.strip().lower()
    norm_avatar = avatar_id.strip().lower()
    if norm_avatar not in VALID_AVATAR_IDS:
        raise ValueError("Invalid avatar selection.")
    now = utc_now_iso()
    player = conn.execute(
        "SELECT id, name, tag FROM players WHERE LOWER(email) = ?",
        (norm_email,),
    ).fetchone()
    if not player:
        return None
    conn.execute(
        "UPDATE players SET avatar_id = ?, updated_at = ? WHERE id = ?",
        (norm_avatar, now, int(player["id"])),
    )
    return {
        "ok": True,
        "player": {
            "id": int(player["id"]),
            "name": str(player["name"]),
            "tag": str(player["tag"]),
            "avatar_id": norm_avatar,
        },
    }
