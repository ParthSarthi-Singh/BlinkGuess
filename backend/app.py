"""Blink Guess — Flask REST API and static frontend server."""

from __future__ import annotations

import hashlib
import hmac
import math
import os
import random
import sqlite3
import time
from functools import wraps
from pathlib import Path
from typing import Any, Callable

from dotenv import load_dotenv
from flask import Flask, Response, jsonify, request, send_from_directory
from flask_cors import CORS

import database as db

BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent
FRONTEND_DIR = PROJECT_ROOT / "frontend"

load_dotenv(PROJECT_ROOT / ".env")
load_dotenv(BASE_DIR / ".env")

TOKEN_TTL_SECONDS = 12 * 60 * 60  # 12 hours


def _get_admin_pin() -> str:
    return os.environ.get("ADMIN_PIN", "1234").strip() or "1234"


def _get_signing_key() -> bytes:
    secret = os.environ.get("SECRET_KEY", "").strip()
    if not secret:
        secret = f"blink-guess-token-key:{_get_admin_pin()}"
    return secret.encode("utf-8")


def _issue_admin_token() -> tuple[str, int]:
    expires_at = int(time.time()) + TOKEN_TTL_SECONDS
    payload = str(expires_at).encode("utf-8")
    sig = hmac.new(_get_signing_key(), payload, hashlib.sha256).hexdigest()
    return f"{expires_at}.{sig}", expires_at


def _verify_admin_token(token: str) -> bool:
    if not token or "." not in token:
        return False
    exp_str, provided_sig = token.split(".", 1)
    if not exp_str.isdigit():
        return False
    if int(exp_str) < int(time.time()):
        return False
    expected_sig = hmac.new(
        _get_signing_key(), exp_str.encode("utf-8"), hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(provided_sig, expected_sig)


def _is_request_authorized() -> bool:
    pin_header = request.headers.get("X-Admin-Pin", "").strip()
    if pin_header and hmac.compare_digest(pin_header, _get_admin_pin()):
        return True

    token = request.headers.get("X-Admin-Token", "").strip()
    if not token:
        auth_header = request.headers.get("Authorization", "").strip()
        if auth_header.lower().startswith("bearer "):
            token = auth_header[7:].strip()
    return _verify_admin_token(token)


def _is_admin_enabled() -> bool:
    return os.environ.get("ENABLE_ADMIN", "0").strip().lower() in ("1", "true", "yes", "on")


def require_admin(fn: Callable[..., Any]) -> Callable[..., Any]:
    @wraps(fn)
    def wrapper(*args: Any, **kwargs: Any) -> Any:
        if not _is_admin_enabled():
            return jsonify({"error": "Admin console is currently disabled."}), 404
        if not _is_request_authorized():
            return jsonify({"error": "Unauthorized. Valid Admin PIN or token required."}), 401
        return fn(*args, **kwargs)

    return wrapper


def create_app() -> Flask:
    flask_app = Flask(__name__, static_folder=str(FRONTEND_DIR), static_url_path="")

    cors_raw = os.environ.get("CORS_ORIGINS", "*").strip()
    origins = "*" if cors_raw == "*" else [o.strip() for o in cors_raw.split(",") if o.strip()]
    CORS(flask_app, resources={r"/api/*": {"origins": origins}})

    # Initialize & auto-seed SQLite database on startup
    db.init_db()

    # ------------------------------------------------------------------
    # Frontend Routes
    # ------------------------------------------------------------------

    @flask_app.get("/")
    def serve_index() -> Response:
        return send_from_directory(FRONTEND_DIR, "index.html")

    @flask_app.get("/admin")
    @flask_app.get("/admin/")
    @flask_app.get("/admin.html")
    def serve_admin() -> Response:
        if not _is_admin_enabled():
            return jsonify({"error": "Admin console is currently disabled."}), 404
        return send_from_directory(FRONTEND_DIR, "admin.html")

    @flask_app.get("/css/admin.css")
    @flask_app.get("/js/admin.js")
    def block_admin_assets() -> Response:
        if not _is_admin_enabled():
            return jsonify({"error": "Admin console is currently disabled."}), 404
        rel = request.path.lstrip("/")
        return send_from_directory(FRONTEND_DIR, rel)

    # ------------------------------------------------------------------
    # Health Check (for cloud platforms)
    # ------------------------------------------------------------------

    @flask_app.get("/api/health")
    def health_check() -> Response:
        with db.get_connection() as conn:
            topics_count = conn.execute("SELECT COUNT(*) FROM topics").fetchone()[0]
            questions_count = conn.execute("SELECT COUNT(*) FROM questions").fetchone()[0]
        return jsonify(
            {
                "status": "ok",
                "topics": topics_count,
                "questions": questions_count,
            }
        )

    # ------------------------------------------------------------------
    # Public Player API
    # ------------------------------------------------------------------

    @flask_app.get("/api/topics")
    def list_topics() -> Response:
        active_only_param = request.args.get("active_only", "true").strip().lower()
        active_only = active_only_param not in ("0", "false", "no")
        category = request.args.get("category", "").strip()

        conditions: list[str] = []
        params: list[Any] = []
        if active_only:
            conditions.append("t.is_active = 1")
        if category and category != "All":
            conditions.append("t.category = ?")
            params.append(category)

        where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""
        sql = f"""
            SELECT
                t.*,
                SUM(CASE WHEN q.id IS NOT NULL AND q.is_active = 1 THEN 1 ELSE 0 END) AS question_count,
                COUNT(q.id) AS total_question_count
            FROM topics t
            LEFT JOIN questions q ON q.topic_id = t.id
            {where_sql}
            GROUP BY t.id
            ORDER BY t.rowid ASC
        """
        with db.get_connection() as conn:
            rows = conn.execute(sql, params).fetchall()

        topics = []
        for row in rows:
            item = db.serialize_topic(row)
            item["question_count"] = int(item.get("question_count") or 0)
            item["total_question_count"] = int(item.get("total_question_count") or 0)
            topics.append(item)

        return jsonify({"topics": topics})

    @flask_app.get("/api/session/<topic_id>")
    def generate_session(topic_id: str) -> Response:
        tid = topic_id.strip().lower()
        with db.get_connection() as conn:
            topic_row = conn.execute(
                "SELECT * FROM topics WHERE id = ? AND is_active = 1", (tid,)
            ).fetchone()
            if not topic_row:
                return jsonify({"error": f"Active topic '{tid}' not found."}), 404

            q_rows = conn.execute(
                """
                SELECT * FROM questions
                WHERE topic_id = ? AND is_active = 1
                """,
                (tid,),
            ).fetchall()

        if not q_rows:
            return jsonify({"error": "No active questions available for this topic."}), 400

        exclude_raw = request.args.get("exclude", "").strip()
        exclude_ids = {
            qid.strip() for qid in exclude_raw.split(",") if qid.strip()
        }

        # Group by difficulty tiers: target 3 Easy (1), 4 Medium (2), 3 Hard (3)
        # Prefer unseen questions across ALL tiers before recycling recently played ones.
        by_diff: dict[int, list[sqlite3.Row]] = {1: [], 2: [], 3: []}
        for row in q_rows:
            by_diff[int(row["difficulty"])].append(row)

        def pick_fresh_tier(rows: list[sqlite3.Row], count: int) -> list[sqlite3.Row]:
            fresh = [r for r in rows if r["id"] not in exclude_ids]
            random.shuffle(fresh)
            return fresh[:count]

        target_counts = {1: 3, 2: 4, 3: 3}
        selected: list[sqlite3.Row] = []
        selected_ids: set[str] = set()

        for tier in (1, 2, 3):
            picks = pick_fresh_tier(by_diff[tier], target_counts[tier])
            selected.extend(picks)
            selected_ids.update(r["id"] for r in picks)

        # Backfill from any remaining unseen questions first, then recycle seen ones
        if len(selected) < 10:
            leftover_fresh = [
                r for r in q_rows if r["id"] not in selected_ids and r["id"] not in exclude_ids
            ]
            leftover_seen = [
                r for r in q_rows if r["id"] not in selected_ids and r["id"] in exclude_ids
            ]
            random.shuffle(leftover_fresh)
            random.shuffle(leftover_seen)
            selected.extend((leftover_fresh + leftover_seen)[: 10 - len(selected)])

        # Shuffle final question order so every play feels unpredictable
        random.shuffle(selected)

        session_questions: list[dict[str, Any]] = []
        for row in selected:
            raw_options = [
                (0, row["option_0"]),
                (1, row["option_1"]),
                (2, row["option_2"]),
            ]
            random.shuffle(raw_options)
            original_answer_idx = int(row["answer_index"])
            shuffled_options: list[str] = []
            new_answer_index = 0
            for idx, (orig_idx, text) in enumerate(raw_options):
                shuffled_options.append(text)
                if orig_idx == original_answer_idx:
                    new_answer_index = idx

            session_questions.append(
                {
                    "id": row["id"],
                    "topic_id": row["topic_id"],
                    "difficulty": int(row["difficulty"]),
                    "clue": row["clue"],
                    "options": shuffled_options,
                    "answer_index": new_answer_index,
                    "fun_fact": row["fun_fact"] or "",
                }
            )

        return jsonify(
            {
                "topic": db.serialize_topic(topic_row),
                "total": len(session_questions),
                "questions": session_questions,
            }
        )

    @flask_app.get("/api/leaderboard")
    def get_leaderboard() -> Response:
        topic_id = request.args.get("topic_id", "all").strip().lower()
        try:
            limit = int(request.args.get("limit", db.MAX_LEADERBOARD_LIMIT))
        except ValueError:
            limit = db.MAX_LEADERBOARD_LIMIT
        limit = max(1, min(db.MAX_LEADERBOARD_LIMIT, limit))

        with db.get_connection() as conn:
            if topic_id and topic_id != "all":
                exists = conn.execute(
                    "SELECT id FROM topics WHERE id = ?", (topic_id,)
                ).fetchone()
                if not exists:
                    return jsonify({"error": f"Topic '{topic_id}' not found."}), 404
            data = db.fetch_leaderboard(conn, topic_id=topic_id, limit=limit)

        return jsonify(data)

    @flask_app.post("/api/leaderboard")
    def submit_leaderboard_score() -> Response:
        payload = request.get_json(silent=True)
        with db.get_connection() as conn:
            valid_topic_ids = {
                r["id"] for r in conn.execute("SELECT id FROM topics").fetchall()
            }
            cleaned, errors = db.validate_leaderboard_payload(
                payload, valid_topic_ids=valid_topic_ids
            )
            if errors or cleaned is None:
                return jsonify({"error": errors[0], "details": errors}), 400

            result = db.upsert_leaderboard_score(conn, cleaned)
            conn.commit()

        status_code = 201 if result["is_first_entry"] else 200
        return jsonify(result), status_code

    @flask_app.post("/api/profile")
    def get_profile() -> Response:
        payload = request.get_json(silent=True) or {}
        email = str(payload.get("email", "") or "").strip().lower()
        if not email or not db.EMAIL_RE.match(email):
            return jsonify({"error": "Please enter a valid email address."}), 400
        with db.get_connection() as conn:
            data = db.fetch_player_profile(conn, email)
        return jsonify(data)

    @flask_app.post("/api/profile/avatar")
    def save_profile_avatar() -> Response:
        payload = request.get_json(silent=True) or {}
        email = str(payload.get("email", "") or "").strip().lower()
        avatar_id = str(payload.get("avatar_id", "") or "").strip().lower()
        if not email or not db.EMAIL_RE.match(email):
            return jsonify({"error": "Please enter a valid email address."}), 400
        try:
            with db.get_connection() as conn:
                res = db.update_player_avatar(conn, email, avatar_id)
                if res is None:
                    return jsonify({"error": "Player profile not found."}), 404
                conn.commit()
        except ValueError as exc:
            return jsonify({"error": str(exc)}), 400
        return jsonify(res)

    # ------------------------------------------------------------------
    # Admin Auth & Stats
    # ------------------------------------------------------------------

    @flask_app.post("/api/admin/auth")
    def admin_auth() -> Response:
        if not _is_admin_enabled():
            return jsonify({"error": "Admin console is currently disabled."}), 404
        data = request.get_json(silent=True) or {}
        pin = str(data.get("pin", "")).strip()
        if not pin or not hmac.compare_digest(pin, _get_admin_pin()):
            return jsonify({"ok": False, "error": "Invalid PIN."}), 401
        token, expires_at = _issue_admin_token()
        return jsonify({"ok": True, "token": token, "expires_at": expires_at})

    @flask_app.get("/api/admin/stats")
    @require_admin
    def admin_stats() -> Response:
        with db.get_connection() as conn:
            t_total = conn.execute("SELECT COUNT(*) FROM topics").fetchone()[0]
            t_active = conn.execute(
                "SELECT COUNT(*) FROM topics WHERE is_active = 1"
            ).fetchone()[0]
            q_total = conn.execute("SELECT COUNT(*) FROM questions").fetchone()[0]
            q_active = conn.execute(
                "SELECT COUNT(*) FROM questions WHERE is_active = 1"
            ).fetchone()[0]
            diff_rows = conn.execute(
                "SELECT difficulty, COUNT(*) AS cnt FROM questions GROUP BY difficulty"
            ).fetchall()

        by_difficulty = {"1": 0, "2": 0, "3": 0}
        for r in diff_rows:
            by_difficulty[str(r["difficulty"])] = int(r["cnt"])

        return jsonify(
            {
                "topics_total": int(t_total),
                "topics_active": int(t_active),
                "questions_total": int(q_total),
                "questions_active": int(q_active),
                "by_difficulty": by_difficulty,
            }
        )

    # ------------------------------------------------------------------
    # Admin Topic CRUD
    # ------------------------------------------------------------------

    @flask_app.post("/api/admin/topics")
    @require_admin
    def create_topic() -> Response:
        payload = request.get_json(silent=True)
        cleaned, errors = db.validate_topic_payload(payload, is_create=True)
        if errors or cleaned is None:
            return jsonify({"error": "Validation failed.", "details": errors}), 400

        now = db.utc_now_iso()
        try:
            with db.get_connection() as conn:
                conn.execute(
                    """
                    INSERT INTO topics (
                        id, name, category, accent, icon,
                        title_low, title_mid, title_high, is_active, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        cleaned["id"],
                        cleaned["name"],
                        cleaned["category"],
                        cleaned["accent"],
                        cleaned["icon"],
                        cleaned["title_low"],
                        cleaned["title_mid"],
                        cleaned["title_high"],
                        cleaned["is_active"],
                        now,
                    ),
                )
                row = conn.execute("SELECT * FROM topics WHERE id = ?", (cleaned["id"],)).fetchone()
                conn.commit()
        except sqlite3.IntegrityError:
            return jsonify({"error": f"Topic ID '{cleaned['id']}' already exists."}), 409

        result = db.serialize_topic(row)
        result["question_count"] = 0
        result["total_question_count"] = 0
        return jsonify({"topic": result}), 201

    @flask_app.put("/api/admin/topics/<topic_id>")
    @require_admin
    def update_topic(topic_id: str) -> Response:
        tid = topic_id.strip().lower()
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"error": "Topic payload must be a JSON object."}), 400

        with db.get_connection() as conn:
            existing = conn.execute("SELECT * FROM topics WHERE id = ?", (tid,)).fetchone()
            if not existing:
                return jsonify({"error": f"Topic '{tid}' not found."}), 404

            merged = dict(existing)
            merged.update(payload)
            cleaned, errors = db.validate_topic_payload(
                merged, is_create=False, forced_id=tid
            )
            if errors or cleaned is None:
                return jsonify({"error": "Validation failed.", "details": errors}), 400

            now = db.utc_now_iso()
            conn.execute(
                """
                UPDATE topics
                SET name = ?, category = ?, accent = ?, icon = ?,
                    title_low = ?, title_mid = ?, title_high = ?,
                    is_active = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    cleaned["name"],
                    cleaned["category"],
                    cleaned["accent"],
                    cleaned["icon"],
                    cleaned["title_low"],
                    cleaned["title_mid"],
                    cleaned["title_high"],
                    cleaned["is_active"],
                    now,
                    tid,
                ),
            )
            row = conn.execute(
                """
                SELECT
                    t.*,
                    SUM(CASE WHEN q.id IS NOT NULL AND q.is_active = 1 THEN 1 ELSE 0 END) AS question_count,
                    COUNT(q.id) AS total_question_count
                FROM topics t
                LEFT JOIN questions q ON q.topic_id = t.id
                WHERE t.id = ?
                GROUP BY t.id
                """,
                (tid,),
            ).fetchone()
            conn.commit()

        result = db.serialize_topic(row)
        result["question_count"] = int(result.get("question_count") or 0)
        result["total_question_count"] = int(result.get("total_question_count") or 0)
        return jsonify({"topic": result})

    @flask_app.delete("/api/admin/topics/<topic_id>")
    @require_admin
    def delete_topic(topic_id: str) -> Response:
        tid = topic_id.strip().lower()
        try:
            with db.get_connection() as conn:
                existing = conn.execute("SELECT id FROM topics WHERE id = ?", (tid,)).fetchone()
                if not existing:
                    return jsonify({"error": f"Topic '{tid}' not found."}), 404
                conn.execute("DELETE FROM topics WHERE id = ?", (tid,))
                conn.commit()
        except sqlite3.IntegrityError:
            return (
                jsonify(
                    {
                        "error": (
                            f"Cannot delete topic '{tid}' because questions still belong to it. "
                            "Archive it or delete/move its questions first."
                        )
                    }
                ),
                409,
            )
        return jsonify({"deleted": tid})

    # ------------------------------------------------------------------
    # Admin Question CRUD + Search/Filters/Pagination
    # ------------------------------------------------------------------

    @flask_app.get("/api/admin/questions")
    @require_admin
    def list_questions() -> Response:
        topic_id = request.args.get("topic_id", "").strip().lower()
        difficulty = request.args.get("difficulty", "").strip()
        is_active = request.args.get("is_active", "").strip()
        query = request.args.get("q", "").strip()

        try:
            page = max(1, int(request.args.get("page", 1)))
        except ValueError:
            page = 1
        try:
            per_page = min(100, max(1, int(request.args.get("per_page", 20))))
        except ValueError:
            per_page = 20

        conditions: list[str] = []
        params: list[Any] = []

        if topic_id:
            conditions.append("topic_id = ?")
            params.append(topic_id)
        if difficulty in ("1", "2", "3"):
            conditions.append("difficulty = ?")
            params.append(int(difficulty))
        if is_active in ("0", "1"):
            conditions.append("is_active = ?")
            params.append(int(is_active))
        if query:
            like = f"%{query}%"
            conditions.append(
                "(clue LIKE ? OR option_0 LIKE ? OR option_1 LIKE ? OR option_2 LIKE ? OR id LIKE ?)"
            )
            params.extend([like, like, like, like, like])

        where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""
        offset = (page - 1) * per_page

        with db.get_connection() as conn:
            total = int(
                conn.execute(f"SELECT COUNT(*) FROM questions {where_sql}", params).fetchone()[0]
            )
            rows = conn.execute(
                f"""
                SELECT * FROM questions
                {where_sql}
                ORDER BY updated_at DESC, id ASC
                LIMIT ? OFFSET ?
                """,
                [*params, per_page, offset],
            ).fetchall()

        total_pages = max(1, math.ceil(total / per_page)) if total else 1
        return jsonify(
            {
                "items": [db.serialize_question(r) for r in rows],
                "total": total,
                "page": page,
                "per_page": per_page,
                "total_pages": total_pages,
            }
        )

    @flask_app.post("/api/admin/questions")
    @require_admin
    def create_question() -> Response:
        payload = request.get_json(silent=True)
        with db.get_connection() as conn:
            valid_topic_ids = {
                r["id"] for r in conn.execute("SELECT id FROM topics").fetchall()
            }
            cleaned, errors = db.validate_question_payload(
                payload, is_create=True, valid_topic_ids=valid_topic_ids
            )
            if errors or cleaned is None:
                return jsonify({"error": "Validation failed.", "details": errors}), 400

            now = db.utc_now_iso()
            try:
                conn.execute(
                    """
                    INSERT INTO questions (
                        id, topic_id, difficulty, clue,
                        option_0, option_1, option_2,
                        answer_index, fun_fact, source, is_active, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        cleaned["id"],
                        cleaned["topic_id"],
                        cleaned["difficulty"],
                        cleaned["clue"],
                        cleaned["option_0"],
                        cleaned["option_1"],
                        cleaned["option_2"],
                        cleaned["answer_index"],
                        cleaned["fun_fact"],
                        cleaned["source"],
                        cleaned["is_active"],
                        now,
                    ),
                )
                row = conn.execute(
                    "SELECT * FROM questions WHERE id = ?", (cleaned["id"],)
                ).fetchone()
                conn.commit()
            except sqlite3.IntegrityError:
                return (
                    jsonify({"error": f"Question ID '{cleaned['id']}' already exists."}),
                    409,
                )

        return jsonify({"question": db.serialize_question(row)}), 201

    @flask_app.put("/api/admin/questions/<question_id>")
    @require_admin
    def update_question(question_id: str) -> Response:
        qid = question_id.strip()
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"error": "Question payload must be a JSON object."}), 400

        with db.get_connection() as conn:
            existing = conn.execute("SELECT * FROM questions WHERE id = ?", (qid,)).fetchone()
            if not existing:
                return jsonify({"error": f"Question '{qid}' not found."}), 404

            valid_topic_ids = {
                r["id"] for r in conn.execute("SELECT id FROM topics").fetchall()
            }
            merged = dict(existing)
            merged.update(payload)
            # Clear stale option_0..2 if caller supplied an 'options' list
            if "options" in payload and isinstance(payload["options"], list):
                merged.pop("option_0", None)
                merged.pop("option_1", None)
                merged.pop("option_2", None)

            cleaned, errors = db.validate_question_payload(
                merged, is_create=False, forced_id=qid, valid_topic_ids=valid_topic_ids
            )
            if errors or cleaned is None:
                return jsonify({"error": "Validation failed.", "details": errors}), 400

            now = db.utc_now_iso()
            conn.execute(
                """
                UPDATE questions
                SET topic_id = ?, difficulty = ?, clue = ?,
                    option_0 = ?, option_1 = ?, option_2 = ?,
                    answer_index = ?, fun_fact = ?, source = ?,
                    is_active = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    cleaned["topic_id"],
                    cleaned["difficulty"],
                    cleaned["clue"],
                    cleaned["option_0"],
                    cleaned["option_1"],
                    cleaned["option_2"],
                    cleaned["answer_index"],
                    cleaned["fun_fact"],
                    cleaned["source"],
                    cleaned["is_active"],
                    now,
                    qid,
                ),
            )
            row = conn.execute("SELECT * FROM questions WHERE id = ?", (qid,)).fetchone()
            conn.commit()

        return jsonify({"question": db.serialize_question(row)})

    @flask_app.delete("/api/admin/questions/<question_id>")
    @require_admin
    def delete_question(question_id: str) -> Response:
        qid = question_id.strip()
        with db.get_connection() as conn:
            existing = conn.execute("SELECT id FROM questions WHERE id = ?", (qid,)).fetchone()
            if not existing:
                return jsonify({"error": f"Question '{qid}' not found."}), 404
            conn.execute("DELETE FROM questions WHERE id = ?", (qid,))
            conn.commit()
        return jsonify({"deleted": qid})

    # ------------------------------------------------------------------
    # Bulk JSON Import / Export & Reset to Seed
    # ------------------------------------------------------------------

    @flask_app.get("/api/admin/export")
    @require_admin
    def export_data() -> Response:
        with db.get_connection() as conn:
            topic_rows = conn.execute("SELECT * FROM topics ORDER BY rowid ASC").fetchall()
            question_rows = conn.execute(
                "SELECT * FROM questions ORDER BY topic_id ASC, difficulty ASC, id ASC"
            ).fetchall()

        snapshot = {
            "version": "1.0.0",
            "exported_at": db.utc_now_iso(),
            "topics": [db.serialize_topic(r) for r in topic_rows],
            "questions": [db.serialize_question(r) for r in question_rows],
        }
        response = jsonify(snapshot)
        response.headers["Content-Disposition"] = 'attachment; filename="blink_guess_export.json"'
        return response

    @flask_app.post("/api/admin/import")
    @require_admin
    def import_data() -> Response:
        payload = request.get_json(silent=True)
        if payload is None:
            return jsonify({"error": "Invalid or missing JSON body."}), 400

        if isinstance(payload, list):
            raw_topics: list[Any] = []
            raw_questions: list[Any] = payload
        elif isinstance(payload, dict):
            raw_topics = payload.get("topics") or []
            raw_questions = payload.get("questions") or []
            if not isinstance(raw_topics, list) or not isinstance(raw_questions, list):
                return jsonify({"error": "'topics' and 'questions' must be JSON arrays."}), 400
        else:
            return jsonify({"error": "JSON payload must be an object or array of questions."}), 400

        now = db.utc_now_iso()
        report: dict[str, Any] = {
            "topics_upserted": 0,
            "questions_upserted": 0,
            "errors": [],
        }

        with db.get_connection() as conn:
            valid_topic_ids = {
                r["id"] for r in conn.execute("SELECT id FROM topics").fetchall()
            }

            for idx, item in enumerate(raw_topics, start=1):
                cleaned, errs = db.validate_topic_payload(item, is_create=True)
                if errs or cleaned is None:
                    report["errors"].append(
                        {"type": "topic", "row": idx, "id": (item or {}).get("id") if isinstance(item, dict) else None, "messages": errs}
                    )
                    continue
                conn.execute(
                    """
                    INSERT INTO topics (
                        id, name, category, accent, icon,
                        title_low, title_mid, title_high, is_active, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        name = excluded.name,
                        category = excluded.category,
                        accent = excluded.accent,
                        icon = excluded.icon,
                        title_low = excluded.title_low,
                        title_mid = excluded.title_mid,
                        title_high = excluded.title_high,
                        is_active = excluded.is_active,
                        updated_at = excluded.updated_at
                    """,
                    (
                        cleaned["id"],
                        cleaned["name"],
                        cleaned["category"],
                        cleaned["accent"],
                        cleaned["icon"],
                        cleaned["title_low"],
                        cleaned["title_mid"],
                        cleaned["title_high"],
                        cleaned["is_active"],
                        now,
                    ),
                )
                valid_topic_ids.add(cleaned["id"])
                report["topics_upserted"] += 1

            for idx, item in enumerate(raw_questions, start=1):
                cleaned, errs = db.validate_question_payload(
                    item, is_create=True, valid_topic_ids=valid_topic_ids
                )
                if errs or cleaned is None:
                    report["errors"].append(
                        {"type": "question", "row": idx, "id": (item or {}).get("id") if isinstance(item, dict) else None, "messages": errs}
                    )
                    continue
                conn.execute(
                    """
                    INSERT INTO questions (
                        id, topic_id, difficulty, clue,
                        option_0, option_1, option_2,
                        answer_index, fun_fact, source, is_active, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        topic_id = excluded.topic_id,
                        difficulty = excluded.difficulty,
                        clue = excluded.clue,
                        option_0 = excluded.option_0,
                        option_1 = excluded.option_1,
                        option_2 = excluded.option_2,
                        answer_index = excluded.answer_index,
                        fun_fact = excluded.fun_fact,
                        source = excluded.source,
                        is_active = excluded.is_active,
                        updated_at = excluded.updated_at
                    """,
                    (
                        cleaned["id"],
                        cleaned["topic_id"],
                        cleaned["difficulty"],
                        cleaned["clue"],
                        cleaned["option_0"],
                        cleaned["option_1"],
                        cleaned["option_2"],
                        cleaned["answer_index"],
                        cleaned["fun_fact"],
                        cleaned["source"],
                        cleaned["is_active"],
                        now,
                    ),
                )
                report["questions_upserted"] += 1

            conn.commit()

        status = 200 if not report["errors"] else 207
        return jsonify(report), status

    @flask_app.post("/api/admin/reset-seed")
    @require_admin
    def reset_seed() -> Response:
        counts = db.reset_to_seed()
        return jsonify({"ok": True, "restored": counts})

    return flask_app


app = create_app()


if __name__ == "__main__":
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "0").strip().lower() in ("1", "true", "yes")
    admin_note = " (Admin CMS: /admin)" if _is_admin_enabled() else " (Admin CMS: disabled)"
    print(f"Blink Guess running at http://localhost:{port}{admin_note}")
    app.run(host=host, port=port, debug=debug)
