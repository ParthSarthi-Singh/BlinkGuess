-- =============================================================================
-- Blink Guess — Supabase (Postgres) Leaderboard, Profiles & Avatars Setup
-- Mirrors the applied migrations on Supabase project `BlinkGuess` (ap-south-1):
--   1. init_leaderboard_schema
--   2. add_top_topic_to_leaderboard
--   3. add_profiles_avatars_and_single_game_leaderboard
--
-- Security design:
--   * `players` (contains private emails), `leaderboard_entries`, and
--     `game_history` all have RLS enabled with NO direct browser policies.
--   * Clients interact ONLY through SECURITY DEFINER RPC functions:
--       - submit_leaderboard_score(...)
--       - get_leaderboard(p_topic_id, p_limit)
--       - get_player_profile(p_email)
--       - update_player_avatar(p_email, p_avatar_id)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.players (
    id BIGSERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 30),
    tag TEXT NOT NULL,
    avatar_id TEXT NOT NULL DEFAULT 'hero_ace',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_players_email_lower
    ON public.players (LOWER(email));

CREATE TABLE IF NOT EXISTS public.leaderboard_entries (
    player_id BIGINT NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
    topic_id TEXT NOT NULL,
    best_score INTEGER NOT NULL CHECK (best_score >= 0 AND best_score <= 10000),
    correct_count INTEGER NOT NULL DEFAULT 0,
    total_questions INTEGER NOT NULL DEFAULT 10 CHECK (total_questions BETWEEN 1 AND 20),
    accuracy INTEGER NOT NULL DEFAULT 0 CHECK (accuracy BETWEEN 0 AND 100),
    best_streak INTEGER NOT NULL DEFAULT 0,
    games_played INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (player_id, topic_id)
);

CREATE INDEX IF NOT EXISTS idx_leaderboard_topic_score
    ON public.leaderboard_entries (topic_id, best_score DESC, accuracy DESC, updated_at ASC);

CREATE TABLE IF NOT EXISTS public.game_history (
    id BIGSERIAL PRIMARY KEY,
    player_id BIGINT NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
    topic_id TEXT NOT NULL,
    score INTEGER NOT NULL CHECK (score >= 0 AND score <= 10000),
    correct_count INTEGER NOT NULL DEFAULT 0,
    total_questions INTEGER NOT NULL DEFAULT 10 CHECK (total_questions BETWEEN 1 AND 20),
    accuracy INTEGER NOT NULL DEFAULT 0 CHECK (accuracy BETWEEN 0 AND 100),
    best_streak INTEGER NOT NULL DEFAULT 0,
    played_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_game_history_player_played
    ON public.game_history (player_id, played_at DESC, id DESC);

ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leaderboard_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_history ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.players FROM anon, authenticated;
REVOKE ALL ON public.leaderboard_entries FROM anon, authenticated;
REVOKE ALL ON public.game_history FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public._generate_player_tag(p_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    alphabet CONSTANT TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    candidate TEXT;
    i INT;
    attempt INT;
BEGIN
    FOR attempt IN 1..32 LOOP
        candidate := '';
        FOR i IN 1..4 LOOP
            candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::INT, 1);
        END LOOP;
        IF NOT EXISTS (
            SELECT 1 FROM public.players
            WHERE LOWER(name) = LOWER(p_name) AND tag = candidate
        ) THEN
            RETURN candidate;
        END IF;
    END LOOP;
    RETURN upper(substr(md5(random()::TEXT || clock_timestamp()::TEXT), 1, 6));
END;
$$;

CREATE OR REPLACE FUNCTION public._valid_avatar_id(p_avatar_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
    SELECT p_avatar_id = ANY (ARRAY[
        'hero_ace', 'hero_nova', 'hero_kai', 'hero_arya',
        'bot_spark', 'bot_turbo',
        'pixel_ninja', 'pixel_wizard', 'pixel_gamer',
        'anime_zen', 'anime_pro',
        'emoji_champ'
    ]);
$$;

REVOKE ALL ON FUNCTION public._generate_player_tag(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._valid_avatar_id(TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_leaderboard_score(
    p_name TEXT,
    p_email TEXT,
    p_topic_id TEXT,
    p_score INTEGER,
    p_correct_count INTEGER,
    p_total_questions INTEGER DEFAULT 10,
    p_best_streak INTEGER DEFAULT 0,
    p_avatar_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_name TEXT;
    v_email TEXT;
    v_topic TEXT;
    v_avatar TEXT;
    v_accuracy INTEGER;
    v_player public.players%ROWTYPE;
    v_entry public.leaderboard_entries%ROWTYPE;
    v_has_entry BOOLEAN := FALSE;
    v_previous_best INTEGER := NULL;
    v_best_score INTEGER;
    v_improved BOOLEAN := FALSE;
    v_rank_topic INTEGER;
    v_total_topic INTEGER;
    v_rank_all INTEGER;
    v_total_all INTEGER;
BEGIN
    v_name := trim(regexp_replace(COALESCE(p_name, ''), '\s+', ' ', 'g'));
    v_email := lower(trim(COALESCE(p_email, '')));
    v_topic := lower(trim(COALESCE(p_topic_id, '')));
    v_avatar := NULLIF(lower(trim(COALESCE(p_avatar_id, ''))), '');

    IF char_length(v_name) < 2 OR char_length(v_name) > 30 THEN
        RAISE EXCEPTION 'Display name must be between 2 and 30 characters.' USING ERRCODE = '22023';
    END IF;
    IF v_email = '' OR char_length(v_email) > 120 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RAISE EXCEPTION 'Please enter a valid email address.' USING ERRCODE = '22023';
    END IF;
    IF v_topic = '' OR char_length(v_topic) > 41 OR v_topic !~ '^[a-z0-9][a-z0-9_-]+$' THEN
        RAISE EXCEPTION 'Invalid topic ID.' USING ERRCODE = '22023';
    END IF;
    IF v_avatar IS NOT NULL AND NOT public._valid_avatar_id(v_avatar) THEN
        RAISE EXCEPTION 'Invalid avatar selection.' USING ERRCODE = '22023';
    END IF;
    IF p_score IS NULL OR p_score < 0 OR p_score > 10000 THEN
        RAISE EXCEPTION 'Score must be between 0 and 10000.' USING ERRCODE = '22023';
    END IF;
    IF p_total_questions IS NULL OR p_total_questions < 1 OR p_total_questions > 20 THEN
        RAISE EXCEPTION 'total_questions must be between 1 and 20.' USING ERRCODE = '22023';
    END IF;
    IF p_correct_count IS NULL OR p_correct_count < 0 OR p_correct_count > p_total_questions THEN
        RAISE EXCEPTION 'correct_count must be between 0 and total_questions.' USING ERRCODE = '22023';
    END IF;
    IF p_best_streak IS NULL OR p_best_streak < 0 OR p_best_streak > p_total_questions THEN
        RAISE EXCEPTION 'best_streak must be between 0 and total_questions.' USING ERRCODE = '22023';
    END IF;

    v_accuracy := ROUND(100.0 * p_correct_count / p_total_questions)::INTEGER;

    SELECT * INTO v_player FROM public.players WHERE LOWER(email) = v_email FOR UPDATE;
    IF NOT FOUND THEN
        INSERT INTO public.players (email, name, tag, avatar_id)
        VALUES (v_email, v_name, public._generate_player_tag(v_name), COALESCE(v_avatar, 'hero_ace'))
        RETURNING * INTO v_player;
    ELSE
        IF v_player.name <> v_name AND EXISTS (
            SELECT 1 FROM public.players
            WHERE LOWER(name) = LOWER(v_name) AND tag = v_player.tag AND id <> v_player.id
        ) THEN
            UPDATE public.players
            SET name = v_name, tag = public._generate_player_tag(v_name),
                avatar_id = COALESCE(v_avatar, v_player.avatar_id), updated_at = NOW()
            WHERE id = v_player.id
            RETURNING * INTO v_player;
        ELSE
            UPDATE public.players
            SET name = v_name, avatar_id = COALESCE(v_avatar, v_player.avatar_id), updated_at = NOW()
            WHERE id = v_player.id
            RETURNING * INTO v_player;
        END IF;
    END IF;

    INSERT INTO public.game_history (
        player_id, topic_id, score, correct_count, total_questions, accuracy, best_streak, played_at
    ) VALUES (
        v_player.id, v_topic, p_score, p_correct_count, p_total_questions, v_accuracy, p_best_streak, NOW()
    );

    SELECT * INTO v_entry
    FROM public.leaderboard_entries
    WHERE player_id = v_player.id AND topic_id = v_topic
    FOR UPDATE;
    v_has_entry := FOUND;

    IF NOT v_has_entry THEN
        v_improved := TRUE;
        v_best_score := p_score;
        INSERT INTO public.leaderboard_entries (
            player_id, topic_id, best_score, correct_count, total_questions,
            accuracy, best_streak, games_played, created_at, updated_at
        ) VALUES (
            v_player.id, v_topic, p_score, p_correct_count, p_total_questions,
            v_accuracy, p_best_streak, 1, NOW(), NOW()
        );
    ELSE
        v_previous_best := v_entry.best_score;
        IF p_score > v_entry.best_score OR (p_score = v_entry.best_score AND v_accuracy > v_entry.accuracy) THEN
            v_improved := (p_score > v_entry.best_score);
            v_best_score := p_score;
            UPDATE public.leaderboard_entries
            SET best_score = p_score, correct_count = p_correct_count, total_questions = p_total_questions,
                accuracy = v_accuracy, best_streak = p_best_streak,
                games_played = v_entry.games_played + 1, updated_at = NOW()
            WHERE player_id = v_player.id AND topic_id = v_topic;
        ELSE
            v_best_score := v_entry.best_score;
            UPDATE public.leaderboard_entries
            SET games_played = v_entry.games_played + 1, updated_at = NOW()
            WHERE player_id = v_player.id AND topic_id = v_topic;
        END IF;
    END IF;

    SELECT r.rn, r.cnt INTO v_rank_topic, v_total_topic
    FROM (
        SELECT player_id,
               ROW_NUMBER() OVER (ORDER BY best_score DESC, accuracy DESC, updated_at ASC, player_id ASC) AS rn,
               COUNT(*) OVER () AS cnt
        FROM public.leaderboard_entries
        WHERE topic_id = v_topic
    ) r
    WHERE r.player_id = v_player.id;

    SELECT r.rn, r.cnt INTO v_rank_all, v_total_all
    FROM (
        SELECT player_id,
               ROW_NUMBER() OVER (ORDER BY best_score DESC, accuracy DESC, updated_at ASC, player_id ASC) AS rn,
               COUNT(*) OVER () AS cnt
        FROM (
            SELECT DISTINCT ON (le.player_id)
                le.player_id, le.best_score, le.accuracy, le.updated_at
            FROM public.leaderboard_entries le
            ORDER BY le.player_id, le.best_score DESC, le.accuracy DESC, le.updated_at ASC
        ) best_single
    ) r
    WHERE r.player_id = v_player.id;

    RETURN jsonb_build_object(
        'ok', TRUE,
        'player', jsonb_build_object(
            'id', v_player.id,
            'name', v_player.name,
            'tag', v_player.tag,
            'avatar_id', v_player.avatar_id
        ),
        'topic_id', v_topic,
        'score_submitted', p_score,
        'best_score', v_best_score,
        'previous_best', v_previous_best,
        'improved', v_improved,
        'is_first_entry', NOT v_has_entry,
        'rank_topic', v_rank_topic,
        'rank_all', v_rank_all,
        'total_topic_players', COALESCE(v_total_topic, 0),
        'total_all_players', COALESCE(v_total_all, 0)
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_leaderboard(
    p_topic_id TEXT DEFAULT 'all',
    p_limit INTEGER DEFAULT 100
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_topic TEXT := lower(trim(COALESCE(p_topic_id, 'all')));
    v_limit INTEGER := GREATEST(1, LEAST(100, COALESCE(p_limit, 100)));
    v_total INTEGER := 0;
    v_entries JSONB := '[]'::JSONB;
BEGIN
    IF v_topic = '' OR v_topic = 'all' THEN
        SELECT COUNT(DISTINCT player_id)::INTEGER INTO v_total FROM public.leaderboard_entries;

        WITH best_single AS (
            SELECT DISTINCT ON (le.player_id)
                le.player_id, le.topic_id AS top_topic_id, le.best_score AS score,
                le.accuracy, le.correct_count, le.total_questions, le.best_streak, le.updated_at
            FROM public.leaderboard_entries le
            ORDER BY le.player_id, le.best_score DESC, le.accuracy DESC, le.updated_at ASC
        ),
        player_meta AS (
            SELECT player_id,
                   COUNT(DISTINCT topic_id)::INTEGER AS topics_played,
                   SUM(games_played)::INTEGER AS games_played
            FROM public.leaderboard_entries
            GROUP BY player_id
        ),
        ranked AS (
            SELECT ROW_NUMBER() OVER (ORDER BY bs.score DESC, bs.accuracy DESC, bs.updated_at ASC, p.id ASC)::INTEGER AS rank,
                   p.id AS player_id, p.name, p.tag, p.avatar_id,
                   bs.score, bs.accuracy, bs.correct_count, bs.total_questions, bs.best_streak,
                   pm.topics_played, pm.games_played,
                   bs.top_topic_id, bs.score AS top_topic_score, bs.updated_at,
                   COUNT(*) OVER (PARTITION BY LOWER(p.name)) AS name_count
            FROM best_single bs
            JOIN player_meta pm ON pm.player_id = bs.player_id
            JOIN public.players p ON p.id = bs.player_id
            ORDER BY bs.score DESC, bs.accuracy DESC, bs.updated_at ASC, p.id ASC
            LIMIT v_limit
        )
        SELECT COALESCE(jsonb_agg(
            jsonb_build_object(
                'rank', rank, 'player_id', player_id, 'name', name, 'tag', tag, 'avatar_id', avatar_id,
                'duplicate_name', (name_count > 1), 'score', score, 'accuracy', accuracy,
                'correct_count', correct_count, 'total_questions', total_questions,
                'best_streak', best_streak, 'topics_played', topics_played, 'games_played', games_played,
                'top_topic_id', top_topic_id, 'top_topic_score', top_topic_score, 'updated_at', updated_at
            ) ORDER BY rank
        ), '[]'::JSONB)
        INTO v_entries
        FROM ranked;

        RETURN jsonb_build_object(
            'scope', 'all', 'topic_id', NULL, 'limit', v_limit,
            'total_players', v_total, 'entries', v_entries
        );
    ELSE
        SELECT COUNT(*)::INTEGER INTO v_total FROM public.leaderboard_entries WHERE topic_id = v_topic;

        WITH ranked AS (
            SELECT ROW_NUMBER() OVER (ORDER BY le.best_score DESC, le.accuracy DESC, le.updated_at ASC, p.id ASC)::INTEGER AS rank,
                   p.id AS player_id, p.name, p.tag, p.avatar_id,
                   le.best_score AS score, le.accuracy, le.correct_count, le.total_questions,
                   le.best_streak, 1 AS topics_played, le.games_played,
                   le.topic_id AS top_topic_id, le.best_score AS top_topic_score, le.updated_at,
                   COUNT(*) OVER (PARTITION BY LOWER(p.name)) AS name_count
            FROM public.leaderboard_entries le
            JOIN public.players p ON p.id = le.player_id
            WHERE le.topic_id = v_topic
            ORDER BY le.best_score DESC, le.accuracy DESC, le.updated_at ASC, p.id ASC
            LIMIT v_limit
        )
        SELECT COALESCE(jsonb_agg(
            jsonb_build_object(
                'rank', rank, 'player_id', player_id, 'name', name, 'tag', tag, 'avatar_id', avatar_id,
                'duplicate_name', (name_count > 1), 'score', score, 'accuracy', accuracy,
                'correct_count', correct_count, 'total_questions', total_questions,
                'best_streak', best_streak, 'topics_played', topics_played, 'games_played', games_played,
                'top_topic_id', top_topic_id, 'top_topic_score', top_topic_score, 'updated_at', updated_at
            ) ORDER BY rank
        ), '[]'::JSONB)
        INTO v_entries
        FROM ranked;

        RETURN jsonb_build_object(
            'scope', 'topic', 'topic_id', v_topic, 'limit', v_limit,
            'total_players', v_total, 'entries', v_entries
        );
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_player_profile(p_email TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_email TEXT := lower(trim(COALESCE(p_email, '')));
    v_player public.players%ROWTYPE;
    v_summary JSONB;
    v_topic_bests JSONB;
    v_games JSONB;
BEGIN
    IF v_email = '' OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RAISE EXCEPTION 'Please enter a valid email address.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_player FROM public.players WHERE LOWER(email) = v_email;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('found', FALSE);
    END IF;

    SELECT jsonb_build_object(
        'total_games', COALESCE((SELECT COUNT(*)::INTEGER FROM public.game_history WHERE player_id = v_player.id), 0),
        'topics_played', COALESCE((SELECT COUNT(DISTINCT topic_id)::INTEGER FROM public.leaderboard_entries WHERE player_id = v_player.id), 0),
        'best_score', COALESCE((SELECT MAX(best_score)::INTEGER FROM public.leaderboard_entries WHERE player_id = v_player.id), 0),
        'best_topic_id', (
            SELECT topic_id FROM public.leaderboard_entries
            WHERE player_id = v_player.id
            ORDER BY best_score DESC, accuracy DESC, updated_at ASC
            LIMIT 1
        ),
        'avg_accuracy', COALESCE((SELECT ROUND(AVG(accuracy))::INTEGER FROM public.game_history WHERE player_id = v_player.id), 0),
        'best_streak', COALESCE((SELECT MAX(best_streak)::INTEGER FROM public.game_history WHERE player_id = v_player.id), 0)
    ) INTO v_summary;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'topic_id', topic_id, 'best_score', best_score, 'accuracy', accuracy,
            'best_streak', best_streak, 'games_played', games_played
        ) ORDER BY best_score DESC, accuracy DESC, updated_at ASC
    ), '[]'::JSONB)
    INTO v_topic_bests
    FROM public.leaderboard_entries
    WHERE player_id = v_player.id;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', id, 'topic_id', topic_id, 'score', score, 'correct_count', correct_count,
            'total_questions', total_questions, 'accuracy', accuracy,
            'best_streak', best_streak, 'played_at', played_at
        ) ORDER BY played_at DESC, id DESC
    ), '[]'::JSONB)
    INTO v_games
    FROM (
        SELECT id, topic_id, score, correct_count, total_questions, accuracy, best_streak, played_at
        FROM public.game_history
        WHERE player_id = v_player.id
        ORDER BY played_at DESC, id DESC
        LIMIT 100
    ) recent;

    RETURN jsonb_build_object(
        'found', TRUE,
        'player', jsonb_build_object(
            'id', v_player.id, 'name', v_player.name, 'tag', v_player.tag,
            'avatar_id', v_player.avatar_id, 'created_at', v_player.created_at
        ),
        'summary', v_summary,
        'topic_bests', v_topic_bests,
        'games', v_games
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_player_avatar(p_email TEXT, p_avatar_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_email TEXT := lower(trim(COALESCE(p_email, '')));
    v_avatar TEXT := lower(trim(COALESCE(p_avatar_id, '')));
    v_player public.players%ROWTYPE;
BEGIN
    IF v_email = '' OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RAISE EXCEPTION 'Please enter a valid email address.' USING ERRCODE = '22023';
    END IF;
    IF NOT public._valid_avatar_id(v_avatar) THEN
        RAISE EXCEPTION 'Invalid avatar selection.' USING ERRCODE = '22023';
    END IF;

    UPDATE public.players
    SET avatar_id = v_avatar, updated_at = NOW()
    WHERE LOWER(email) = v_email
    RETURNING * INTO v_player;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Player profile not found. Save a score first to create your profile.' USING ERRCODE = 'P0002';
    END IF;

    RETURN jsonb_build_object(
        'ok', TRUE,
        'player', jsonb_build_object(
            'id', v_player.id, 'name', v_player.name, 'tag', v_player.tag, 'avatar_id', v_player.avatar_id
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_leaderboard_score(TEXT, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_leaderboard(TEXT, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_player_profile(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_player_avatar(TEXT, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.submit_leaderboard_score(TEXT, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_leaderboard(TEXT, INTEGER) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_player_profile(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_player_avatar(TEXT, TEXT) TO anon, authenticated;
