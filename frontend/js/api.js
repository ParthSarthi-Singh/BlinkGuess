/**
 * Blink Guess — REST API Fetch Wrapper with Static Fallback
 * - Uses the Python Flask REST API (`/api/*`) locally and on full-stack cloud hosts.
 * - Automatically uses static `data/seed_data.json` on GitHub Pages (`*.github.io`)
 *   or if no backend API is reachable.
 */
window.BlinkAPI = (() => {
  const IS_GITHUB_PAGES = /\.github\.io$/i.test(window.location.hostname);
  const STATIC_SEED_URL = "data/seed_data.json";
  const LOCAL_LEADERBOARD_KEY = "blink_guess_local_leaderboard_v1";
  const TAG_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  // Curated open-source DiceBear v9 SVG avatars (MIT/CC0) matched to Blink Guess themes
  const AVATAR_OPTIONS = [
    { id: "hero_ace", label: "Ace", url: "https://api.dicebear.com/9.x/adventurer/svg?seed=BlinkAce&backgroundColor=c7d2fe" },
    { id: "hero_nova", label: "Nova", url: "https://api.dicebear.com/9.x/adventurer/svg?seed=QuizNova&backgroundColor=fecdd3" },
    { id: "hero_kai", label: "Kai", url: "https://api.dicebear.com/9.x/adventurer/svg?seed=FlashKai&backgroundColor=a7f3d0" },
    { id: "hero_arya", label: "Arya", url: "https://api.dicebear.com/9.x/adventurer/svg?seed=StormArya&backgroundColor=fde68a" },
    { id: "bot_spark", label: "Spark", url: "https://api.dicebear.com/9.x/bottts/svg?seed=CyberBlink&backgroundColor=bae6fd" },
    { id: "bot_turbo", label: "Turbo", url: "https://api.dicebear.com/9.x/bottts/svg?seed=TurboQuiz&backgroundColor=ddd6fe" },
    { id: "pixel_ninja", label: "Ninja", url: "https://api.dicebear.com/9.x/pixel-art/svg?seed=PixelNinja&backgroundColor=a5f3fc" },
    { id: "pixel_wizard", label: "Mage", url: "https://api.dicebear.com/9.x/pixel-art/svg?seed=PixelMage&backgroundColor=e9d5ff" },
    { id: "pixel_gamer", label: "Gamer", url: "https://api.dicebear.com/9.x/pixel-art/svg?seed=ClutchPro&backgroundColor=fed7aa" },
    { id: "anime_zen", label: "Zen", url: "https://api.dicebear.com/9.x/lorelei/svg?seed=LoreleiZen&backgroundColor=fbcfe8" },
    { id: "anime_pro", label: "Sensei", url: "https://api.dicebear.com/9.x/lorelei/svg?seed=LoreleiPro&backgroundColor=99f6e4" },
    { id: "emoji_champ", label: "Champ", url: "https://api.dicebear.com/9.x/fun-emoji/svg?seed=QuizChamp&backgroundColor=fef08a" },
  ];
  const AVATAR_MAP = new Map(AVATAR_OPTIONS.map((a) => [a.id, a]));
  const DEFAULT_AVATAR_ID = "hero_ace";

  function getAvatarUrl(avatarId) {
    const item = AVATAR_MAP.get(String(avatarId || "").toLowerCase()) || AVATAR_MAP.get(DEFAULT_AVATAR_ID);
    return item.url;
  }

  // Supabase public client config (safe for frontend; emails are locked behind RLS + RPC)
  const SUPABASE_URL = "https://sllzvylbhulteaxburri.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_g1xa7rQ7wUSiCTZxfZs75Q_HwqC7TQA";

  let seedCachePromise = null;

  async function supabaseRpc(fnName, params = {}) {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fnName}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
      },
      body: JSON.stringify(params),
    });

    const contentType = response.headers.get("content-type") || "";
    const isJson = contentType.includes("application/json");
    const data = isJson ? await response.json() : await response.text();

    if (!response.ok) {
      const msg =
        (isJson && data && (data.message || data.error || data.hint)) ||
        `Supabase request failed (${response.status})`;
      const err = new Error(msg);
      err.status = response.status;
      err.data = data;
      throw err;
    }

    return data;
  }

  async function request(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body !== undefined && !(options.body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
    }

    const response = await fetch(path, {
      ...options,
      headers,
      body:
        options.body !== undefined && typeof options.body !== "string"
          ? JSON.stringify(options.body)
          : options.body,
    });

    const contentType = response.headers.get("content-type") || "";
    const isJson = contentType.includes("application/json");
    const data = isJson ? await response.json() : await response.text();

    if (!response.ok) {
      const err = new Error(
        (isJson && data && data.error) || `Request failed (${response.status})`
      );
      err.status = response.status;
      err.data = data;
      throw err;
    }

    return data;
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  async function loadSeedData() {
    if (!seedCachePromise) {
      seedCachePromise = fetch(STATIC_SEED_URL).then((res) => {
        if (!res.ok) throw new Error(`Could not load seed data (${res.status})`);
        return res.json();
      });
    }
    return seedCachePromise;
  }

  async function getTopicsStatic({ activeOnly = true, category = "" } = {}) {
    const seed = await loadSeedData();
    const counts = new Map();
    const totals = new Map();

    for (const q of seed.questions || []) {
      totals.set(q.topic_id, (totals.get(q.topic_id) || 0) + 1);
      if (Number(q.is_active ?? 1) !== 0) {
        counts.set(q.topic_id, (counts.get(q.topic_id) || 0) + 1);
      }
    }

    const topics = (seed.topics || [])
      .filter((t) => (!activeOnly || Number(t.is_active ?? 1) !== 0))
      .filter((t) => !category || category === "All" || t.category === category)
      .map((t) => ({
        ...t,
        is_active: Number(t.is_active ?? 1),
        question_count: counts.get(t.id) || 0,
        total_question_count: totals.get(t.id) || 0,
      }));

    return { topics };
  }

  async function getSessionStatic(topicId, { excludeIds = [] } = {}) {
    const seed = await loadSeedData();
    const tid = String(topicId || "").trim().toLowerCase();
    const topic = (seed.topics || []).find(
      (t) => t.id === tid && Number(t.is_active ?? 1) !== 0
    );
    if (!topic) {
      throw new Error(`Active topic '${tid}' not found.`);
    }

    const pool = (seed.questions || []).filter(
      (q) => q.topic_id === tid && Number(q.is_active ?? 1) !== 0
    );
    if (!pool.length) {
      throw new Error("No active questions available for this topic.");
    }

    const excludeSet = new Set(
      (Array.isArray(excludeIds) ? excludeIds : []).map((id) => String(id).trim())
    );

    const pickFreshTier = (rows, count) => {
      const fresh = shuffle(rows.filter((q) => !excludeSet.has(q.id)));
      return fresh.slice(0, count);
    };

    const byDiff = {
      1: pool.filter((q) => Number(q.difficulty) === 1),
      2: pool.filter((q) => Number(q.difficulty) === 2),
      3: pool.filter((q) => Number(q.difficulty) === 3),
    };
    const targets = { 1: 3, 2: 4, 3: 3 };
    const selected = [];
    const usedIds = new Set();

    for (const tier of [1, 2, 3]) {
      const picks = pickFreshTier(byDiff[tier], targets[tier]);
      for (const p of picks) {
        selected.push(p);
        usedIds.add(p.id);
      }
    }

    if (selected.length < 10) {
      const leftoverFresh = shuffle(
        pool.filter((q) => !usedIds.has(q.id) && !excludeSet.has(q.id))
      );
      const leftoverSeen = shuffle(
        pool.filter((q) => !usedIds.has(q.id) && excludeSet.has(q.id))
      );
      selected.push(...leftoverFresh.concat(leftoverSeen).slice(0, 10 - selected.length));
    }

    // Fully randomize final question order every play
    const randomized = shuffle(selected);

    const questions = randomized.map((q) => {
      const rawOpts = Array.isArray(q.options)
        ? q.options
        : [q.option_0, q.option_1, q.option_2];
      const tagged = shuffle(rawOpts.map((text, idx) => ({ text, origIdx: idx })));
      const origAns = Number(q.answer_index);
      const newAns = tagged.findIndex((item) => item.origIdx === origAns);

      return {
        id: q.id,
        topic_id: q.topic_id,
        difficulty: Number(q.difficulty),
        clue: q.clue,
        options: tagged.map((item) => item.text),
        answer_index: newAns >= 0 ? newAns : 0,
        fun_fact: q.fun_fact || "",
      };
    });

    return {
      topic: { ...topic, is_active: Number(topic.is_active ?? 1) },
      total: questions.length,
      questions,
    };
  }

  function loadLocalLeaderboardStore() {
    try {
      const raw = localStorage.getItem(LOCAL_LEADERBOARD_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && Array.isArray(parsed.players) && Array.isArray(parsed.entries)) {
        if (!Array.isArray(parsed.history)) parsed.history = [];
        return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return { nextPlayerId: 1, nextGameId: 1, players: [], entries: [], history: [] };
  }

  function saveLocalLeaderboardStore(store) {
    try {
      localStorage.setItem(LOCAL_LEADERBOARD_KEY, JSON.stringify(store));
    } catch {
      // ignore quota errors
    }
  }

  function makeLocalTag(existingTags) {
    for (let attempt = 0; attempt < 32; attempt++) {
      let code = "";
      for (let i = 0; i < 4; i++) {
        code += TAG_ALPHABET[Math.floor(Math.random() * TAG_ALPHABET.length)];
      }
      if (!existingTags.has(code)) return code;
    }
    return String(Date.now()).slice(-4);
  }

  function sortLeaderboardEntries(rows) {
    return rows.slice().sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.accuracy !== a.accuracy) return b.accuracy - a.accuracy;
      if (a.updated_at !== b.updated_at) return a.updated_at < b.updated_at ? -1 : 1;
      return a.player_id - b.player_id;
    });
  }

  function getLeaderboardLocal({ topicId = "all", limit = 100 } = {}) {
    const store = loadLocalLeaderboardStore();
    const playersById = new Map(store.players.map((p) => [p.id, p]));
    const normalized = String(topicId || "all").trim().toLowerCase();
    const capped = Math.max(1, Math.min(100, Number(limit) || 100));

    let rows = [];
    let totalPlayers = 0;
    let scope = "all";
    let respTopic = null;

    if (!normalized || normalized === "all") {
      // Best individual single-game score per player (NO sum aggregation)
      const bestByPlayer = new Map();
      const metaByPlayer = new Map();
      for (const e of store.entries) {
        const player = playersById.get(e.player_id);
        if (!player) continue;
        const m = metaByPlayer.get(e.player_id) || { topics: new Set(), games: 0 };
        m.topics.add(e.topic_id);
        m.games += Number(e.games_played || 1);
        metaByPlayer.set(e.player_id, m);

        const prev = bestByPlayer.get(e.player_id);
        const s = Number(e.best_score || 0);
        const acc = Number(e.accuracy || 0);
        if (
          !prev ||
          s > prev.score ||
          (s === prev.score && acc > prev.accuracy) ||
          (s === prev.score && acc === prev.accuracy && e.updated_at < prev.updated_at)
        ) {
          bestByPlayer.set(e.player_id, {
            player_id: player.id,
            name: player.name,
            tag: player.tag,
            avatar_id: player.avatar_id || DEFAULT_AVATAR_ID,
            score: s,
            correct_count: Number(e.correct_count || 0),
            total_questions: Number(e.total_questions || 0),
            accuracy: acc,
            best_streak: Number(e.best_streak || 0),
            top_topic_id: e.topic_id,
            top_topic_score: s,
            updated_at: e.updated_at,
          });
        }
      }
      rows = Array.from(bestByPlayer.values()).map((r) => {
        const m = metaByPlayer.get(r.player_id);
        return { ...r, topics_played: m ? m.topics.size : 1, games_played: m ? m.games : 1 };
      });
      totalPlayers = rows.length;
    } else {
      scope = "topic";
      respTopic = normalized;
      rows = store.entries
        .filter((e) => e.topic_id === normalized && playersById.has(e.player_id))
        .map((e) => {
          const player = playersById.get(e.player_id);
          return {
            player_id: player.id,
            name: player.name,
            tag: player.tag,
            avatar_id: player.avatar_id || DEFAULT_AVATAR_ID,
            score: Number(e.best_score || 0),
            correct_count: Number(e.correct_count || 0),
            total_questions: Number(e.total_questions || 0),
            accuracy: Number(e.accuracy || 0),
            best_streak: Number(e.best_streak || 0),
            topics_played: 1,
            games_played: Number(e.games_played || 1),
            top_topic_id: e.topic_id,
            top_topic_score: Number(e.best_score || 0),
            updated_at: e.updated_at,
          };
        });
      totalPlayers = rows.length;
    }

    const topRows = sortLeaderboardEntries(rows).slice(0, capped);
    const nameCounts = new Map();
    for (const r of topRows) {
      const key = r.name.toLowerCase();
      nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
    }

    return {
      scope,
      topic_id: respTopic,
      limit: capped,
      total_players: totalPlayers,
      source: "local",
      entries: topRows.map((r, idx) => ({
        ...r,
        rank: idx + 1,
        duplicate_name: (nameCounts.get(r.name.toLowerCase()) || 0) > 1,
      })),
    };
  }

  function submitLeaderboardLocal(payload) {
    const name = String(payload.name || "").replace(/\s+/g, " ").trim();
    const email = String(payload.email || "").trim().toLowerCase();
    const topicId = String(payload.topic_id || "").trim().toLowerCase();
    const score = Number(payload.score || 0);
    const correctCount = Number(payload.correct_count || 0);
    const totalQuestions = Math.max(1, Number(payload.total_questions || 10));
    const bestStreak = Number(payload.best_streak || 0);
    const accuracy = Math.round((100 * correctCount) / totalQuestions);
    const avatarId =
      payload.avatar_id && AVATAR_MAP.has(String(payload.avatar_id).toLowerCase())
        ? String(payload.avatar_id).toLowerCase()
        : null;

    if (name.length < 2 || name.length > 30) {
      throw new Error("Display name must be between 2 and 30 characters.");
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      throw new Error("Please enter a valid email address.");
    }

    const store = loadLocalLeaderboardStore();
    const now = new Date().toISOString();
    let player = store.players.find((p) => p.email.toLowerCase() === email);
    if (!player) {
      const existingTags = new Set(
        store.players
          .filter((p) => p.name.toLowerCase() === name.toLowerCase())
          .map((p) => p.tag)
      );
      player = {
        id: store.nextPlayerId++,
        email,
        name,
        tag: makeLocalTag(existingTags),
        avatar_id: avatarId || DEFAULT_AVATAR_ID,
        created_at: now,
        updated_at: now,
      };
      store.players.push(player);
    } else {
      player.name = name;
      if (avatarId) player.avatar_id = avatarId;
      player.updated_at = now;
    }

    if (!Array.isArray(store.history)) store.history = [];
    store.history.unshift({
      id: (store.nextGameId = (store.nextGameId || 1) + 1),
      player_id: player.id,
      topic_id: topicId,
      score,
      correct_count: correctCount,
      total_questions: totalQuestions,
      accuracy,
      best_streak: bestStreak,
      played_at: now,
    });

    let entry = store.entries.find(
      (e) => e.player_id === player.id && e.topic_id === topicId
    );
    const isFirstEntry = !entry;
    const previousBest = entry ? Number(entry.best_score) : null;
    let improved = false;
    let bestScore = score;

    if (!entry) {
      improved = true;
      entry = {
        player_id: player.id,
        topic_id: topicId,
        best_score: score,
        correct_count: correctCount,
        total_questions: totalQuestions,
        accuracy,
        best_streak: bestStreak,
        games_played: 1,
        created_at: now,
        updated_at: now,
      };
      store.entries.push(entry);
    } else {
      entry.games_played = Number(entry.games_played || 1) + 1;
      if (score > entry.best_score || (score === entry.best_score && accuracy > entry.accuracy)) {
        improved = score > entry.best_score;
        entry.best_score = score;
        entry.correct_count = correctCount;
        entry.total_questions = totalQuestions;
        entry.accuracy = accuracy;
        entry.best_streak = bestStreak;
      }
      entry.updated_at = now;
      bestScore = entry.best_score;
    }

    saveLocalLeaderboardStore(store);

    const topicBoard = getLeaderboardLocal({ topicId, limit: 100 });
    const allBoard = getLeaderboardLocal({ topicId: "all", limit: 100 });
    const topicRow = topicBoard.entries.find((e) => e.player_id === player.id);
    const allRow = allBoard.entries.find((e) => e.player_id === player.id);

    return {
      ok: true,
      source: "local",
      player: {
        id: player.id,
        name: player.name,
        tag: player.tag,
        avatar_id: player.avatar_id || DEFAULT_AVATAR_ID,
      },
      topic_id: topicId,
      score_submitted: score,
      best_score: bestScore,
      previous_best: previousBest,
      improved,
      is_first_entry: isFirstEntry,
      rank_topic: topicRow ? topicRow.rank : null,
      rank_all: allRow ? allRow.rank : null,
      total_topic_players: topicBoard.total_players,
      total_all_players: allBoard.total_players,
    };
  }

  function getPlayerProfileLocal(email) {
    const norm = String(email || "").trim().toLowerCase();
    const store = loadLocalLeaderboardStore();
    const player = store.players.find((p) => p.email.toLowerCase() === norm);
    if (!player) return { found: false, source: "local" };
    const topicBests = store.entries
      .filter((e) => e.player_id === player.id)
      .sort((a, b) => b.best_score - a.best_score);
    const games = (store.history || [])
      .filter((g) => g.player_id === player.id)
      .slice(0, 100);
    const avgAcc = games.length
      ? Math.round(games.reduce((sum, g) => sum + Number(g.accuracy || 0), 0) / games.length)
      : 0;
    const bestStreak = games.reduce((m, g) => Math.max(m, Number(g.best_streak || 0)), 0);
    return {
      found: true,
      source: "local",
      player: {
        id: player.id,
        name: player.name,
        tag: player.tag,
        avatar_id: player.avatar_id || DEFAULT_AVATAR_ID,
        created_at: player.created_at,
      },
      summary: {
        total_games: games.length,
        topics_played: topicBests.length,
        best_score: topicBests[0] ? topicBests[0].best_score : 0,
        best_topic_id: topicBests[0] ? topicBests[0].topic_id : null,
        avg_accuracy: avgAcc,
        best_streak: bestStreak,
      },
      topic_bests: topicBests,
      games,
    };
  }

  function updatePlayerAvatarLocal(email, avatarId) {
    const norm = String(email || "").trim().toLowerCase();
    const store = loadLocalLeaderboardStore();
    const player = store.players.find((p) => p.email.toLowerCase() === norm);
    if (!player) throw new Error("Player profile not found.");
    player.avatar_id = AVATAR_MAP.has(avatarId) ? avatarId : DEFAULT_AVATAR_ID;
    saveLocalLeaderboardStore(store);
    return {
      ok: true,
      source: "local",
      player: { id: player.id, name: player.name, tag: player.tag, avatar_id: player.avatar_id },
    };
  }

  return {
    request,
    AVATAR_OPTIONS,
    DEFAULT_AVATAR_ID,
    getAvatarUrl,
    async getTopics(opts = {}) {
      if (IS_GITHUB_PAGES) {
        return getTopicsStatic(opts);
      }
      const params = new URLSearchParams();
      params.set("active_only", opts.activeOnly === false ? "false" : "true");
      if (opts.category && opts.category !== "All") {
        params.set("category", opts.category);
      }
      try {
        return await request(`/api/topics?${params.toString()}`);
      } catch {
        return getTopicsStatic(opts);
      }
    },
    async getSession(topicId, opts = {}) {
      const excludeIds = Array.isArray(opts.excludeIds)
        ? opts.excludeIds.filter(Boolean).map(String)
        : [];
      if (IS_GITHUB_PAGES) {
        return getSessionStatic(topicId, { excludeIds });
      }
      const query = excludeIds.length
        ? `?exclude=${encodeURIComponent(excludeIds.join(","))}`
        : "";
      try {
        return await request(`/api/session/${encodeURIComponent(topicId)}${query}`);
      } catch {
        return getSessionStatic(topicId, { excludeIds });
      }
    },
    async getLeaderboard({ topicId = "all", limit = 100 } = {}) {
      const normalizedTopic = String(topicId || "all").trim().toLowerCase() || "all";
      const cappedLimit = Math.max(1, Math.min(100, Number(limit) || 100));

      if (SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY) {
        try {
          const data = await supabaseRpc("get_leaderboard", {
            p_topic_id: normalizedTopic,
            p_limit: cappedLimit,
          });
          return { ...data, source: "supabase" };
        } catch (err) {
          if (err && typeof err.status === "number") {
            throw err;
          }
          // Fall through to Flask/local fallback if Supabase is unreachable
        }
      }

      if (IS_GITHUB_PAGES) {
        return getLeaderboardLocal({ topicId: normalizedTopic, limit: cappedLimit });
      }
      const params = new URLSearchParams();
      params.set("topic_id", normalizedTopic);
      params.set("limit", String(cappedLimit));
      try {
        const data = await request(`/api/leaderboard?${params.toString()}`);
        return { ...data, source: "server" };
      } catch (err) {
        if (err && typeof err.status === "number") {
          throw err;
        }
        return getLeaderboardLocal({ topicId: normalizedTopic, limit: cappedLimit });
      }
    },
    async submitLeaderboardScore(payload) {
      if (SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY) {
        try {
          const data = await supabaseRpc("submit_leaderboard_score", {
            p_name: payload.name,
            p_email: payload.email,
            p_topic_id: payload.topic_id,
            p_score: Number(payload.score),
            p_correct_count: Number(payload.correct_count),
            p_total_questions: Number(payload.total_questions || 10),
            p_best_streak: Number(payload.best_streak || 0),
            p_avatar_id: payload.avatar_id || null,
          });
          return { ...data, source: "supabase" };
        } catch (err) {
          if (err && typeof err.status === "number") {
            throw err;
          }
          // Fall through to Flask/local fallback if Supabase is unreachable
        }
      }

      if (IS_GITHUB_PAGES) {
        return submitLeaderboardLocal(payload);
      }
      try {
        const data = await request("/api/leaderboard", {
          method: "POST",
          body: payload,
        });
        return { ...data, source: "server" };
      } catch (err) {
        if (err && typeof err.status === "number") {
          throw err;
        }
        return submitLeaderboardLocal(payload);
      }
    },
    async getPlayerProfile(email) {
      if (SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY) {
        try {
          const data = await supabaseRpc("get_player_profile", { p_email: email });
          return { ...data, source: "supabase" };
        } catch (err) {
          if (err && typeof err.status === "number") throw err;
        }
      }
      if (IS_GITHUB_PAGES) return getPlayerProfileLocal(email);
      try {
        const data = await request("/api/profile", { method: "POST", body: { email } });
        return { ...data, source: "server" };
      } catch (err) {
        if (err && typeof err.status === "number") throw err;
        return getPlayerProfileLocal(email);
      }
    },
    async updatePlayerAvatar(email, avatarId) {
      if (SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY) {
        try {
          const data = await supabaseRpc("update_player_avatar", {
            p_email: email,
            p_avatar_id: avatarId,
          });
          return { ...data, source: "supabase" };
        } catch (err) {
          if (err && typeof err.status === "number") throw err;
        }
      }
      if (IS_GITHUB_PAGES) return updatePlayerAvatarLocal(email, avatarId);
      try {
        const data = await request("/api/profile/avatar", {
          method: "POST",
          body: { email, avatar_id: avatarId },
        });
        return { ...data, source: "server" };
      } catch (err) {
        if (err && typeof err.status === "number") throw err;
        return updatePlayerAvatarLocal(email, avatarId);
      }
    },
  };
})();
