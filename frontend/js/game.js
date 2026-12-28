/**
 * Blink Guess — Core Game Loop, Theme Switcher, Animations, Timers, Scoring & Share Card
 */
(() => {
  const BEST_SCORES_KEY = "blink_guess_best_scores_v1";
  const PLAYER_KEY = "blink_guess_player_v1";
  const RECENT_QS_KEY = "blink_guess_recent_qs_v1";
  const THEME_KEY = "blink_guess_theme";
  const GAME_SHARE_URL = "https://jaitank.github.io/BlinkGuess/";
  const FEEDBACK_MS = 1500;
  const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  const BADGE_PALETTE = [
    ["#6366F1", "#4338CA"],
    ["#EC4899", "#BE185D"],
    ["#06B6D4", "#0E7490"],
  ];

  // Difficulty answer timers (ms) per BRD FR-04
  const ANSWER_TIMER_MS = {
    1: 5000,
    2: 4000,
    3: 3500,
  };

  const DIFF_META = {
    1: { label: "Easy", cls: "easy" },
    2: { label: "Medium", cls: "medium" },
    3: { label: "Hard", cls: "hard" },
  };

  // DOM References
  const el = {
    appShell: document.getElementById("appShell"),
    metaThemeColor: document.getElementById("metaThemeColor"),
    vignetteFlash: document.getElementById("vignetteFlash"),
    fxLayer: document.getElementById("fxLayer"),
    brandHomeBtn: document.getElementById("brandHomeBtn"),
    profileBtn: document.getElementById("profileBtn"),
    profileDefaultIcon: document.getElementById("profileDefaultIcon"),
    profileTopbarAvatar: document.getElementById("profileTopbarAvatar"),
    themeToggleBtn: document.getElementById("themeToggleBtn"),
    themeSunIcon: document.getElementById("themeSunIcon"),
    themeMoonIcon: document.getElementById("themeMoonIcon"),
    muteToggleBtn: document.getElementById("muteToggleBtn"),
    soundOnIcon: document.getElementById("soundOnIcon"),
    soundOffIcon: document.getElementById("soundOffIcon"),

    hubScreen: document.getElementById("hubScreen"),
    arenaScreen: document.getElementById("arenaScreen"),
    resultScreen: document.getElementById("resultScreen"),

    categoryFilters: document.getElementById("categoryFilters"),
    topicsGrid: document.getElementById("topicsGrid"),
    hubError: document.getElementById("hubError"),
    hubErrorMsg: document.getElementById("hubErrorMsg"),
    retryTopicsBtn: document.getElementById("retryTopicsBtn"),

    exitArenaBtn: document.getElementById("exitArenaBtn"),
    roundCounter: document.getElementById("roundCounter"),
    diffPill: document.getElementById("diffPill"),
    streakBadge: document.getElementById("streakBadge"),
    heartsDisplay: document.getElementById("heartsDisplay"),
    arenaTopicIcon: document.getElementById("arenaTopicIcon"),
    arenaTopicName: document.getElementById("arenaTopicName"),
    liveScore: document.getElementById("liveScore"),
    timerFill: document.getElementById("timerFill"),
    phaseLabel: document.getElementById("phaseLabel"),
    timerText: document.getElementById("timerText"),
    clueCard: document.getElementById("clueCard"),
    clueText: document.getElementById("clueText"),
    blurPrompt: document.getElementById("blurPrompt"),
    skipReadBtn: document.getElementById("skipReadBtn"),
    optionsPanel: document.getElementById("optionsPanel"),
    feedbackBanner: document.getElementById("feedbackBanner"),
    feedbackStatus: document.getElementById("feedbackStatus"),
    feedbackPoints: document.getElementById("feedbackPoints"),
    feedbackFact: document.getElementById("feedbackFact"),
    feedbackProgressFill: document.getElementById("feedbackProgressFill"),

    resultTopicChip: document.getElementById("resultTopicChip"),
    newBestBadge: document.getElementById("newBestBadge"),
    resultPersona: document.getElementById("resultPersona"),
    resultScore: document.getElementById("resultScore"),
    resultAccuracy: document.getElementById("resultAccuracy"),
    resultCorrect: document.getElementById("resultCorrect"),
    resultBestStreak: document.getElementById("resultBestStreak"),
    resultEmojiStrip: document.getElementById("resultEmojiStrip"),
    resultEndReason: document.getElementById("resultEndReason"),
    copyChallengeBtn: document.getElementById("copyChallengeBtn"),
    playAgainBtn: document.getElementById("playAgainBtn"),
    backToTopicsBtn: document.getElementById("backToTopicsBtn"),

    leaderboardSection: document.getElementById("leaderboardSection"),
    leaderboardFilters: document.getElementById("leaderboardFilters"),
    lbCountBadge: document.getElementById("lbCountBadge"),
    lbSourceBadge: document.getElementById("lbSourceBadge"),
    lbRefreshBtn: document.getElementById("lbRefreshBtn"),
    lbScopeNote: document.getElementById("lbScopeNote"),
    lbTableWrap: document.getElementById("lbTableWrap"),
    lbTable: document.getElementById("lbTable"),
    lbTableBody: document.getElementById("lbTableBody"),
    lbEmptyState: document.getElementById("lbEmptyState"),
    lbEmptyTitle: document.getElementById("lbEmptyTitle"),
    lbEmptySub: document.getElementById("lbEmptySub"),
    lbErrorState: document.getElementById("lbErrorState"),
    lbErrorTitle: document.getElementById("lbErrorTitle"),
    lbRetryBtn: document.getElementById("lbRetryBtn"),
    lbYourRank: document.getElementById("lbYourRank"),

    lbSubmitCard: document.getElementById("lbSubmitCard"),
    lbSubmitForm: document.getElementById("lbSubmitForm"),
    playerNameInput: document.getElementById("playerNameInput"),
    playerEmailInput: document.getElementById("playerEmailInput"),
    lbAvatarPicker: document.getElementById("lbAvatarPicker"),
    lbFormError: document.getElementById("lbFormError"),
    lbSubmitBtn: document.getElementById("lbSubmitBtn"),
    lbSavedState: document.getElementById("lbSavedState"),
    lbSavedHeadline: document.getElementById("lbSavedHeadline"),
    lbSavedPlayerChip: document.getElementById("lbSavedPlayerChip"),
    lbSavedDetail: document.getElementById("lbSavedDetail"),
    viewLeaderboardBtn: document.getElementById("viewLeaderboardBtn"),
    editPlayerBtn: document.getElementById("editPlayerBtn"),

    profileDialog: document.getElementById("profileDialog"),
    closeProfileBtn: document.getElementById("closeProfileBtn"),
    profileLookupView: document.getElementById("profileLookupView"),
    profileLookupForm: document.getElementById("profileLookupForm"),
    profileLookupEmail: document.getElementById("profileLookupEmail"),
    profileLookupBtn: document.getElementById("profileLookupBtn"),
    profileLookupError: document.getElementById("profileLookupError"),
    profileLoadingView: document.getElementById("profileLoadingView"),
    profileContentView: document.getElementById("profileContentView"),
    profileHeroAvatar: document.getElementById("profileHeroAvatar"),
    profileHeroName: document.getElementById("profileHeroName"),
    profileHeroTag: document.getElementById("profileHeroTag"),
    profileHeroSub: document.getElementById("profileHeroSub"),
    profileSwitchBtn: document.getElementById("profileSwitchBtn"),
    profStatGames: document.getElementById("profStatGames"),
    profStatBest: document.getElementById("profStatBest"),
    profStatAcc: document.getElementById("profStatAcc"),
    profStatStreak: document.getElementById("profStatStreak"),
    profileAvatarStatus: document.getElementById("profileAvatarStatus"),
    profileAvatarPicker: document.getElementById("profileAvatarPicker"),
    profileBestsList: document.getElementById("profileBestsList"),
    profileGamesCount: document.getElementById("profileGamesCount"),
    profileGamesList: document.getElementById("profileGamesList"),

    toast: document.getElementById("toast"),
  };

  // App State
  let allTopics = [];
  let activeCategory = "All";
  let activeLeaderboardTopic = "all";
  let selectedSubmitAvatar = window.BlinkAPI.DEFAULT_AVATAR_ID;
  let leaderboardReqSeq = 0;
  let rafId = null;
  let feedbackTimeoutId = null;
  let toastTimeoutId = null;
  let session = null;

  // ------------------------------------------------------------------
  // Theme Switching (Light / Dark)
  // ------------------------------------------------------------------

  function getCurrentTheme() {
    return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
  }

  function applyTheme(theme, playSound = false) {
    const valid = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", valid);
    if (el.metaThemeColor) {
      el.metaThemeColor.setAttribute("content", valid === "light" ? "#F4F6FB" : "#09090D");
    }
    try {
      localStorage.setItem(THEME_KEY, valid);
    } catch {
      // ignore storage errors
    }

    const isLight = valid === "light";
    el.themeSunIcon.classList.toggle("hidden", isLight);
    el.themeMoonIcon.classList.toggle("hidden", !isLight);
    el.themeToggleBtn.setAttribute("aria-pressed", String(isLight));
    el.themeToggleBtn.setAttribute(
      "aria-label",
      isLight ? "Switch to dark theme" : "Switch to light theme"
    );
    if (playSound) {
      window.BlinkAudio.playThemeToggle(isLight);
    }
  }

  // ------------------------------------------------------------------
  // Helpers & Feedback Effects
  // ------------------------------------------------------------------

  function loadBestScores() {
    try {
      const raw = localStorage.getItem(BEST_SCORES_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function saveBestScore(topicId, score) {
    const scores = loadBestScores();
    const prev = Number(scores[topicId] || 0);
    if (score > prev) {
      scores[topicId] = score;
      try {
        localStorage.setItem(BEST_SCORES_KEY, JSON.stringify(scores));
      } catch {
        // ignore quota errors
      }
      return true;
    }
    return false;
  }

  function loadSavedPlayer() {
    try {
      const raw = localStorage.getItem(PLAYER_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.email === "string" && typeof parsed.name === "string") {
        return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return null;
  }

  function savePlayerProfile(profile) {
    try {
      localStorage.setItem(PLAYER_KEY, JSON.stringify(profile));
    } catch {
      // ignore storage errors
    }
    syncTopbarAvatar();
  }

  function syncTopbarAvatar() {
    const saved = loadSavedPlayer();
    if (saved && saved.avatar_id) {
      el.profileTopbarAvatar.src = window.BlinkAPI.getAvatarUrl(saved.avatar_id);
      el.profileTopbarAvatar.alt = `${saved.name || "Player"} avatar`;
      el.profileTopbarAvatar.classList.remove("hidden");
      el.profileDefaultIcon.classList.add("hidden");
      el.profileBtn.setAttribute("aria-label", `Open profile for ${saved.name || "Player"}`);
    } else {
      el.profileTopbarAvatar.classList.add("hidden");
      el.profileDefaultIcon.classList.remove("hidden");
      el.profileBtn.setAttribute("aria-label", "Open player profile");
    }
  }

  function renderAvatarPicker(container, activeId, onSelect) {
    if (!container) return;
    container.innerHTML = window.BlinkAPI.AVATAR_OPTIONS.map((av) => {
      const isSelected = av.id === activeId;
      return `
        <button
          type="button"
          class="avatar-option${isSelected ? " selected" : ""}"
          data-avatar-id="${escapeHtml(av.id)}"
          aria-pressed="${String(isSelected)}"
          title="${escapeHtml(av.label)}"
        >
          <img src="${escapeHtml(av.url)}" alt="${escapeHtml(av.label)} avatar" loading="lazy" />
          <span>${escapeHtml(av.label)}</span>
        </button>
      `;
    }).join("");

    container.querySelectorAll(".avatar-option").forEach((btn) => {
      btn.addEventListener("click", () => {
        const chosen = btn.dataset.avatarId;
        container.querySelectorAll(".avatar-option").forEach((other) => {
          const active = other === btn;
          other.classList.toggle("selected", active);
          other.setAttribute("aria-pressed", String(active));
        });
        if (onSelect) onSelect(chosen);
      });
    });
  }

  function formatPlayedDate(isoStr) {
    try {
      const d = new Date(isoStr);
      if (Number.isNaN(d.getTime())) return "";
      return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) +
        " · " +
        d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    } catch {
      return "";
    }
  }

  function loadRecentQuestionIds(topicId) {
    try {
      const raw = localStorage.getItem(RECENT_QS_KEY);
      const map = raw ? JSON.parse(raw) : {};
      return Array.isArray(map[topicId]) ? map[topicId] : [];
    } catch {
      return [];
    }
  }

  function saveRecentQuestionIds(topicId, ids) {
    try {
      const raw = localStorage.getItem(RECENT_QS_KEY);
      const map = raw ? JSON.parse(raw) : {};
      // Keep the latest round's IDs so the very next play avoids repeats cleanly
      map[topicId] = Array.from(new Set(ids)).slice(-10);
      localStorage.setItem(RECENT_QS_KEY, JSON.stringify(map));
    } catch {
      // ignore storage errors
    }
  }

  function setAccent(colorHex) {
    document.documentElement.style.setProperty("--accent", colorHex || "#6366F1");
  }

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("show");
    clearTimeout(toastTimeoutId);
    toastTimeoutId = setTimeout(() => {
      el.toast.classList.remove("show");
    }, 2100);
  }

  function switchScreen(target, viewName) {
    [el.hubScreen, el.arenaScreen, el.resultScreen].forEach((s) =>
      s.classList.toggle("active", s === target)
    );
    el.appShell.setAttribute("data-view", viewName);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function cancelTimers() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (feedbackTimeoutId !== null) {
      clearTimeout(feedbackTimeoutId);
      feedbackTimeoutId = null;
    }
  }

  function computeDisplayMs(clue) {
    const words = clue.trim().split(/\s+/).filter(Boolean).length;
    return Math.min(6000, Math.max(2500, words * 420));
  }

  function getStreakMultiplier(streak) {
    if (streak >= 7) return 3;
    if (streak >= 4) return 2;
    if (streak >= 2) return 1.5;
    return 1;
  }

  function getInitials(label) {
    const cleaned = String(label || "").replace(/[()\-_/+:]/g, " ").trim();
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return cleaned.slice(0, 2).toUpperCase() || "?";
  }

  function updateMuteUI() {
    const muted = window.BlinkAudio.isMuted();
    el.muteToggleBtn.setAttribute("aria-pressed", String(muted));
    el.soundOnIcon.classList.toggle("hidden", muted);
    el.soundOffIcon.classList.toggle("hidden", !muted);
  }

  function triggerVignette(variant) {
    el.vignetteFlash.classList.remove("is-correct", "is-wrong");
    void el.vignetteFlash.offsetWidth;
    el.vignetteFlash.classList.add(variant);
    setTimeout(() => {
      el.vignetteFlash.classList.remove(variant);
    }, 580);
  }

  function spawnConfettiBurst(anchorEl, accentHex = "#6366F1", count = 22) {
    if (!anchorEl || !el.fxLayer) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const rect = anchorEl.getBoundingClientRect();
    const originX = rect.left + rect.width / 2;
    const originY = rect.top + rect.height / 2;
    const colors = ["#22C55E", "#4ADE80", "#FACC15", accentHex, "#38BDF8", "#F472B6"];

    for (let i = 0; i < count; i++) {
      const piece = document.createElement("span");
      piece.className = "confetti-piece" + (i % 3 === 0 ? " round" : "");
      piece.style.left = `${originX}px`;
      piece.style.top = `${originY}px`;
      piece.style.background = colors[i % colors.length];

      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const dist = 58 + Math.random() * 88;
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist - 28;
      const rot = (Math.random() - 0.5) * 520;
      const dur = 580 + Math.random() * 260;

      piece.style.setProperty("--dx", `${dx.toFixed(1)}px`);
      piece.style.setProperty("--dy", `${dy.toFixed(1)}px`);
      piece.style.setProperty("--rot", `${rot.toFixed(0)}deg`);
      piece.style.setProperty("--dur", `${dur.toFixed(0)}ms`);

      el.fxLayer.appendChild(piece);
      setTimeout(() => piece.remove(), dur + 60);
    }
  }

  function spawnFloatingText(anchorEl, text, variant = "correct") {
    if (!anchorEl || !el.fxLayer) return;
    const rect = anchorEl.getBoundingClientRect();
    const badge = document.createElement("span");
    badge.className = `floating-fx ${variant}`;
    badge.textContent = text;
    badge.style.left = `${rect.left + rect.width / 2}px`;
    badge.style.top = `${rect.top + rect.height * 0.35}px`;
    el.fxLayer.appendChild(badge);
    setTimeout(() => badge.remove(), 1000);
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = String(str ?? "");
    return div.innerHTML;
  }

  // ------------------------------------------------------------------
  // Hub Screen
  // ------------------------------------------------------------------

  function renderSkeletons() {
    el.topicsGrid.innerHTML = Array.from({ length: 10 })
      .map(() => `<div class="skeleton-card" aria-hidden="true"></div>`)
      .join("");
  }

  function renderTopics() {
    const bestScores = loadBestScores();
    const filtered =
      activeCategory === "All"
        ? allTopics
        : allTopics.filter((t) => t.category === activeCategory);

    if (!filtered.length) {
      el.topicsGrid.innerHTML = "";
      el.hubError.classList.remove("hidden");
      el.hubErrorMsg.textContent = "No active topics in this category yet.";
      return;
    }

    el.hubError.classList.add("hidden");
    el.topicsGrid.innerHTML = "";

    filtered.forEach((topic) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "topic-card" + (topic.question_count === 0 ? " disabled" : "");
      btn.style.setProperty("--card-accent", topic.accent);
      btn.disabled = topic.question_count === 0;

      const best = Number(bestScores[topic.id] || 0);
      const bestLabel = best > 0 ? `Best ${best}` : "New";

      btn.innerHTML = `
        <div class="topic-card-top">
          <span class="topic-icon">${topic.icon}</span>
        </div>
        <div class="topic-name">${escapeHtml(topic.name)}</div>
        <div class="topic-meta-bottom">
          <span>${escapeHtml(topic.category)}</span>
          <span class="topic-best">${bestLabel}</span>
        </div>
      `;

      btn.addEventListener("click", () => {
        window.BlinkAudio.unlock();
        window.BlinkAudio.playTap();
        startTopicSession(topic.id);
      });

      el.topicsGrid.appendChild(btn);
    });
  }

  async function fetchTopics() {
    renderSkeletons();
    el.hubError.classList.add("hidden");
    try {
      const data = await window.BlinkAPI.getTopics({ activeOnly: true });
      allTopics = data.topics || [];
      renderTopics();
      renderLeaderboardFilters();
      fetchLeaderboard(activeLeaderboardTopic);
    } catch (err) {
      el.topicsGrid.innerHTML = "";
      el.hubError.classList.remove("hidden");
      el.hubErrorMsg.textContent = err.message || "Failed to load topics from server.";
    }
  }

  // ------------------------------------------------------------------
  // Leaderboard (Top 100 — All Combined & Per Topic)
  // ------------------------------------------------------------------

  function renderLeaderboardFilters() {
    const pills = [
      `<button type="button" class="pill${activeLeaderboardTopic === "all" ? " active" : ""}" data-topic-id="all">🏆 All Combined</button>`,
      ...allTopics.map((t) => {
        const isActive = activeLeaderboardTopic === t.id;
        return `<button type="button" class="pill${isActive ? " active" : ""}" data-topic-id="${escapeHtml(t.id)}">${t.icon} ${escapeHtml(t.name)}</button>`;
      }),
    ];
    el.leaderboardFilters.innerHTML = pills.join("");
  }

  function renderLeaderboardSkeleton() {
    el.lbEmptyState.classList.add("hidden");
    el.lbErrorState.classList.add("hidden");
    el.lbTableWrap.classList.remove("hidden");
    el.lbYourRank.classList.add("hidden");
    el.lbTableBody.innerHTML = Array.from({ length: 5 })
      .map(
        () =>
          `<tr class="lb-skeleton-row"><td colspan="7"><div class="lb-skeleton-bar"></div></td></tr>`
      )
      .join("");
  }

  function formatRankDisplay(rank) {
    if (rank === 1) return "🥇";
    if (rank === 2) return "🥈";
    if (rank === 3) return "🥉";
    return `#${rank}`;
  }

  function getTopicLabelById(topicId) {
    if (!topicId || topicId === "all") return "All Combined";
    const found = allTopics.find((t) => t.id === topicId);
    return found ? `${found.icon} ${found.name}` : topicId;
  }

  function renderLeaderboardData(data) {
    const entries = data.entries || [];
    const totalPlayers = Number(data.total_players || entries.length);
    const isAll = data.scope === "all";
    const savedPlayer = loadSavedPlayer();

    el.lbCountBadge.textContent =
      totalPlayers === 1 ? "1 player" : `${totalPlayers.toLocaleString()} players`;
    el.lbSourceBadge.classList.toggle("hidden", data.source !== "local");

    if (isAll) {
      el.lbScopeNote.textContent =
        "Top 100 highest individual game scores across all categories (no combined sums).";
    } else {
      const topicObj = allTopics.find((t) => t.id === data.topic_id);
      const tName = topicObj ? topicObj.name : data.topic_id;
      el.lbScopeNote.textContent = `Top 100 highest individual game scores in ${tName}.`;
    }

    el.lbTable.classList.toggle("hide-topics", !isAll);

    if (!entries.length) {
      el.lbTableWrap.classList.add("hidden");
      el.lbErrorState.classList.add("hidden");
      el.lbEmptyState.classList.remove("hidden");
      el.lbYourRank.classList.add("hidden");
      el.lbEmptyTitle.textContent = isAll
        ? "No scores on the leaderboard yet"
        : `No scores yet for ${getTopicLabelById(data.topic_id)}`;
      el.lbEmptySub.textContent =
        "Finish a round and save your name & email to claim #1!";
      return;
    }

    el.lbEmptyState.classList.add("hidden");
    el.lbErrorState.classList.add("hidden");
    el.lbTableWrap.classList.remove("hidden");

    let myEntry = null;
    const rowsHtml = entries.map((row) => {
      const isYou =
        savedPlayer &&
        savedPlayer.tag &&
        row.tag === savedPlayer.tag &&
        (Number(savedPlayer.id) === Number(row.player_id) ||
          row.name.toLowerCase() === String(savedPlayer.name || "").toLowerCase());
      if (isYou) myEntry = row;

      const showTag = Boolean(row.duplicate_name || isYou);
      const bestTopicLabel = row.top_topic_id ? getTopicLabelById(row.top_topic_id) : "—";
      const bestTopicTitle =
        row.top_topic_score !== undefined && row.top_topic_score !== null
          ? `Highest category score: ${Number(row.top_topic_score).toLocaleString()} pts`
          : "";
      const subParts = [];
      if (isAll && row.top_topic_id) subParts.push(`Best: ${bestTopicLabel}`);
      if (isAll) subParts.push(`${row.topics_played} ${row.topics_played === 1 ? "topic" : "topics"}`);
      subParts.push(`${row.accuracy}% acc`);
      subParts.push(`${row.best_streak} streak`);

      const trClasses = [
        row.rank <= 3 ? `rank-${row.rank}` : "",
        isYou ? "is-you" : "",
      ]
        .filter(Boolean)
        .join(" ");

      return `
        <tr class="${trClasses}">
          <td class="col-rank">${formatRankDisplay(row.rank)}</td>
          <td class="col-player">
            <div class="lb-player-row-wrap">
              <img class="lb-avatar" src="${escapeHtml(window.BlinkAPI.getAvatarUrl(row.avatar_id))}" alt="" loading="lazy" />
              <div class="lb-player-text">
                <div class="lb-player-main">
                  <span class="lb-player-name">${escapeHtml(row.name)}</span>
                  ${showTag ? `<span class="lb-tag-chip" title="Player ID tag">#${escapeHtml(row.tag)}</span>` : ""}
                  ${isYou ? `<span class="lb-you-chip">You</span>` : ""}
                </div>
                <div class="lb-player-sub">${escapeHtml(subParts.join(" · "))}</div>
              </div>
            </div>
          </td>
          <td class="col-best-topic">
            <span class="lb-best-topic-chip" title="${escapeHtml(bestTopicTitle)}">${escapeHtml(bestTopicLabel)}</span>
          </td>
          <td class="col-topics">${row.topics_played}</td>
          <td class="col-acc">${row.accuracy}%</td>
          <td class="col-streak">${row.best_streak}</td>
          <td class="col-score">${Number(row.score).toLocaleString()}</td>
        </tr>
      `;
    });

    el.lbTableBody.innerHTML = rowsHtml.join("");

    if (myEntry) {
      el.lbYourRank.classList.remove("hidden");
      el.lbYourRank.innerHTML = `
        <span>Your rank: <strong>#${myEntry.rank}</strong> of ${totalPlayers.toLocaleString()} (${escapeHtml(myEntry.name)} #${escapeHtml(myEntry.tag)})</span>
        <strong>${Number(myEntry.score).toLocaleString()} pts</strong>
      `;
    } else {
      el.lbYourRank.classList.add("hidden");
    }
  }

  async function fetchLeaderboard(topicId = activeLeaderboardTopic) {
    const reqId = ++leaderboardReqSeq;
    activeLeaderboardTopic = topicId || "all";
    renderLeaderboardSkeleton();

    try {
      const data = await window.BlinkAPI.getLeaderboard({
        topicId: activeLeaderboardTopic,
        limit: 100,
      });
      if (reqId !== leaderboardReqSeq) return;
      renderLeaderboardData(data);
    } catch (err) {
      if (reqId !== leaderboardReqSeq) return;
      el.lbTableWrap.classList.add("hidden");
      el.lbEmptyState.classList.add("hidden");
      el.lbYourRank.classList.add("hidden");
      el.lbErrorState.classList.remove("hidden");
      el.lbErrorTitle.textContent = err.message || "Could not load leaderboard.";
    }
  }

  function clearLeaderboardFormErrors() {
    el.lbFormError.classList.add("hidden");
    el.lbFormError.textContent = "";
    el.playerNameInput.removeAttribute("aria-invalid");
    el.playerEmailInput.removeAttribute("aria-invalid");
  }

  function resetSaveScoreCard() {
    clearLeaderboardFormErrors();
    const saved = loadSavedPlayer();
    if (saved) {
      el.playerNameInput.value = saved.name || "";
      el.playerEmailInput.value = saved.email || "";
      selectedSubmitAvatar = saved.avatar_id || window.BlinkAPI.DEFAULT_AVATAR_ID;
    } else {
      el.playerNameInput.value = "";
      el.playerEmailInput.value = "";
      selectedSubmitAvatar = window.BlinkAPI.DEFAULT_AVATAR_ID;
    }
    renderAvatarPicker(el.lbAvatarPicker, selectedSubmitAvatar, (id) => {
      window.BlinkAudio.playTap();
      selectedSubmitAvatar = id;
    });
    el.lbSubmitBtn.disabled = false;
    el.lbSubmitBtn.textContent = "Save Score to Leaderboard";
    el.lbSubmitForm.classList.remove("hidden");
    el.lbSavedState.classList.add("hidden");
  }

  async function handleSaveScoreSubmit(e) {
    e.preventDefault();
    if (!session) return;
    clearLeaderboardFormErrors();

    const name = el.playerNameInput.value.replace(/\s+/g, " ").trim();
    const email = el.playerEmailInput.value.trim().toLowerCase();

    if (name.length < 2 || name.length > 30) {
      el.playerNameInput.setAttribute("aria-invalid", "true");
      el.lbFormError.textContent = "Please enter a display name (2–30 characters).";
      el.lbFormError.classList.remove("hidden");
      el.playerNameInput.focus();
      return;
    }

    if (!EMAIL_RE.test(email)) {
      el.playerEmailInput.setAttribute("aria-invalid", "true");
      el.lbFormError.textContent = "Please enter a valid email address.";
      el.lbFormError.classList.remove("hidden");
      el.playerEmailInput.focus();
      return;
    }

    el.lbSubmitBtn.disabled = true;
    el.lbSubmitBtn.textContent = "Saving...";

    try {
      const res = await window.BlinkAPI.submitLeaderboardScore({
        name,
        email,
        topic_id: session.topic.id,
        score: session.score,
        correct_count: session.correctCount,
        total_questions: session.questions.length,
        best_streak: session.bestStreak,
        avatar_id: selectedSubmitAvatar,
      });

      savePlayerProfile({
        id: res.player.id,
        name: res.player.name,
        tag: res.player.tag,
        avatar_id: res.player.avatar_id || selectedSubmitAvatar,
        email,
      });

      session.savedLeaderboardResult = res;

      let headline = "Score Saved!";
      if (res.is_first_entry) {
        headline = "You’re on the Leaderboard!";
      } else if (res.improved) {
        headline = `New Personal Best! (+${(res.best_score - res.previous_best).toLocaleString()})`;
      } else {
        headline = `Saved — Best stays ${Number(res.best_score).toLocaleString()} pts`;
      }

      const rankParts = [];
      if (res.rank_topic) {
        rankParts.push(
          `<strong>#${res.rank_topic}</strong> of ${Number(res.total_topic_players).toLocaleString()} in ${escapeHtml(session.topic.name)}`
        );
      }
      if (res.rank_all) {
        rankParts.push(
          `<strong>#${res.rank_all}</strong> of ${Number(res.total_all_players).toLocaleString()} Overall`
        );
      }
      const modeNote =
        res.source === "local" ? " (stored locally in this browser)" : "";

      el.lbSavedHeadline.textContent = headline;
      el.lbSavedPlayerChip.textContent = `${res.player.name} #${res.player.tag}`;
      el.lbSavedDetail.innerHTML = rankParts.join(" · ") + modeNote;

      el.lbSubmitForm.classList.add("hidden");
      el.lbSavedState.classList.remove("hidden");
      window.BlinkAudio.playCorrect(res.improved ? 3 : 1);
      showToast(res.improved ? "Leaderboard updated!" : "Score linked to your profile!");
    } catch (err) {
      el.lbFormError.textContent = err.message || "Could not save score. Please try again.";
      el.lbFormError.classList.remove("hidden");
      el.lbSubmitBtn.disabled = false;
      el.lbSubmitBtn.textContent = "Save Score to Leaderboard";
    }
  }

  // ------------------------------------------------------------------
  // Arena Screen — Game Loop
  // ------------------------------------------------------------------

  async function startTopicSession(topicId) {
    cancelTimers();
    try {
      const excludeIds = loadRecentQuestionIds(topicId);
      const data = await window.BlinkAPI.getSession(topicId, { excludeIds });
      if (!data.questions || !data.questions.length) {
        showToast("No active questions in this topic.");
        return;
      }

      saveRecentQuestionIds(
        topicId,
        data.questions.map((q) => q.id)
      );

      session = {
        topic: data.topic,
        questions: data.questions,
        index: 0,
        score: 0,
        hearts: 3,
        streak: 0,
        bestStreak: 0,
        correctCount: 0,
        outcomes: [],
        phase: "idle",
        guessEndsAt: 0,
        guessDurationMs: 0,
        lastTickSec: null,
        endReason: "",
      };

      setAccent(session.topic.accent);
      el.arenaTopicIcon.textContent = session.topic.icon;
      el.arenaTopicName.textContent = session.topic.name;

      switchScreen(el.arenaScreen, "arena");
      startRound();
    } catch (err) {
      showToast(err.message || "Could not start game session.");
    }
  }

  function updateHud({ lostHeartIndex = -1, scoreBumped = false } = {}) {
    const total = session.questions.length;
    el.roundCounter.textContent = `${Math.min(session.index + 1, total)}/${total}`;

    const q = session.questions[session.index];
    const diff = DIFF_META[q.difficulty] || DIFF_META[1];
    el.diffPill.textContent = diff.label;
    el.diffPill.className = `diff-pill ${diff.cls}`;

    const mult = getStreakMultiplier(session.streak);
    el.streakBadge.textContent = `${mult}×`;
    el.streakBadge.className = "streak-badge";
    if (mult >= 2) el.streakBadge.classList.add("fire");
    else if (mult >= 1.5) el.streakBadge.classList.add("hot");

    el.heartsDisplay.setAttribute("aria-label", `${session.hearts} hearts remaining`);
    el.heartsDisplay.innerHTML = Array.from({ length: 3 })
      .map((_, i) => {
        if (i === lostHeartIndex) return `<span class="heart breaking">♥</span>`;
        return `<span class="heart ${i < session.hearts ? "alive" : "lost"}">♥</span>`;
      })
      .join("");

    el.liveScore.textContent = session.score.toLocaleString();
    if (scoreBumped) {
      el.liveScore.classList.remove("bump");
      void el.liveScore.offsetWidth;
      el.liveScore.classList.add("bump");
      setTimeout(() => el.liveScore.classList.remove("bump"), 360);
    }
  }

  function setTimerBar(ratio, msLeft, mode) {
    const clamped = Math.max(0, Math.min(1, ratio));
    el.timerFill.style.transform = `scaleX(${clamped})`;
    el.timerFill.classList.remove("warn", "danger");
    if (mode === "guess") {
      if (clamped < 0.25) el.timerFill.classList.add("danger");
      else if (clamped < 0.45) el.timerFill.classList.add("warn");
    }
    el.timerText.textContent = `${Math.max(0, msLeft / 1000).toFixed(1)}s`;
  }

  function startRound() {
    cancelTimers();
    const q = session.questions[session.index];
    session.phase = "read";
    session.lastTickSec = null;

    updateHud();

    el.clueCard.classList.remove("blurred", "revealed-soft");
    el.clueText.textContent = q.clue;
    el.blurPrompt.classList.add("hidden");
    el.skipReadBtn.classList.remove("hidden");

    el.optionsPanel.classList.add("hidden");
    el.optionsPanel.innerHTML = "";
    el.feedbackBanner.classList.add("hidden");
    el.phaseLabel.textContent = "READ THE CLUE";

    const displayMs = computeDisplayMs(q.clue);
    const startTs = performance.now();

    function tickRead(now) {
      if (!session || session.phase !== "read") return;
      const elapsed = now - startTs;
      const remaining = displayMs - elapsed;
      if (remaining <= 0) {
        setTimerBar(0, 0, "read");
        enterGuessPhase();
        return;
      }
      setTimerBar(remaining / displayMs, remaining, "read");
      rafId = requestAnimationFrame(tickRead);
    }

    rafId = requestAnimationFrame(tickRead);
  }

  function enterGuessPhase() {
    if (!session || session.phase !== "read") return;
    cancelTimers();

    const q = session.questions[session.index];
    session.phase = "guess";

    window.BlinkAudio.playBlur();

    el.clueCard.classList.add("blurred");
    el.blurPrompt.classList.remove("hidden");
    el.skipReadBtn.classList.add("hidden");
    el.phaseLabel.textContent = "TAP YOUR GUESS";

    el.optionsPanel.innerHTML = "";
    q.options.forEach((optText, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn";
      btn.dataset.index = String(idx);

      const [c1, c2] = BADGE_PALETTE[idx % BADGE_PALETTE.length];
      btn.innerHTML = `
        <span class="option-key">${idx + 1}</span>
        <span class="option-status-icon" aria-hidden="true"></span>
        <span class="option-badge" style="background: linear-gradient(135deg, ${c1}, ${c2});">
          ${escapeHtml(getInitials(optText))}
        </span>
        <span class="option-text">${escapeHtml(optText)}</span>
      `;

      btn.addEventListener("click", () => handleGuess(idx));
      el.optionsPanel.appendChild(btn);
    });
    el.optionsPanel.classList.remove("hidden");

    const answerMs = ANSWER_TIMER_MS[q.difficulty] || 4000;
    session.guessDurationMs = answerMs;
    const startTs = performance.now();
    session.guessEndsAt = startTs + answerMs;
    session.lastTickSec = Math.ceil(answerMs / 1000);

    function tickGuess(now) {
      if (!session || session.phase !== "guess") return;
      const remaining = session.guessEndsAt - now;
      if (remaining <= 0) {
        setTimerBar(0, 0, "guess");
        handleGuess(-1);
        return;
      }

      setTimerBar(remaining / answerMs, remaining, "guess");

      const secCeil = Math.ceil(remaining / 1000);
      if (secCeil <= 2 && secCeil < session.lastTickSec) {
        session.lastTickSec = secCeil;
        window.BlinkAudio.playTick(secCeil === 1);
      }

      rafId = requestAnimationFrame(tickGuess);
    }

    rafId = requestAnimationFrame(tickGuess);
  }

  function handleGuess(selectedIndex) {
    if (!session || session.phase !== "guess") return;
    const remainingMs = Math.max(0, session.guessEndsAt - performance.now());
    cancelTimers();
    session.phase = "feedback";

    const q = session.questions[session.index];
    const isTimeout = selectedIndex === -1;
    const isCorrect = selectedIndex === q.answer_index;

    const buttons = Array.from(el.optionsPanel.querySelectorAll(".option-btn"));
    buttons.forEach((btn, idx) => {
      btn.disabled = true;
      const iconEl = btn.querySelector(".option-status-icon");
      if (idx === q.answer_index) {
        btn.classList.add("correct");
        btn.classList.add(isCorrect ? "picked" : "reveal-only");
        if (iconEl) iconEl.textContent = "✓";
      } else if (idx === selectedIndex && !isCorrect) {
        btn.classList.add("wrong");
        if (iconEl) iconEl.textContent = "✕";
      } else {
        btn.classList.add("dimmed");
      }
    });

    el.blurPrompt.classList.add("hidden");
    el.clueCard.classList.remove("blurred");
    el.clueCard.classList.add("revealed-soft");

    if (isCorrect) {
      const mult = getStreakMultiplier(session.streak);
      const secondsLeft = remainingMs / 1000;
      const basePoints = Math.round(100 * mult);
      const speedBonus = Math.floor(secondsLeft * 20);
      const earned = basePoints + speedBonus;

      session.score += earned;
      session.streak += 1;
      session.bestStreak = Math.max(session.bestStreak, session.streak);
      session.correctCount += 1;
      session.outcomes.push("🟩");

      const pickedBtn = buttons[selectedIndex];
      window.BlinkAudio.playCorrect(session.streak);
      triggerVignette("is-correct");
      spawnConfettiBurst(pickedBtn, session.topic.accent, session.streak >= 3 ? 30 : 22);
      spawnFloatingText(pickedBtn, `+${earned}`, "correct");

      el.feedbackBanner.className = "feedback-banner is-correct";
      el.feedbackStatus.textContent = mult > 1 ? `Correct! (${mult}× Streak)` : "Correct!";
      el.feedbackPoints.textContent = `+${basePoints} + ${speedBonus} speed = +${earned}`;
      updateHud({ scoreBumped: true });
    } else {
      const lostIdx = session.hearts - 1;
      session.hearts = Math.max(0, session.hearts - 1);
      session.streak = 0;
      session.outcomes.push("🟥");

      if (isTimeout) {
        window.BlinkAudio.playTimeout();
        spawnFloatingText(el.clueCard, "TIME'S UP! −1 ♥", "wrong");
      } else {
        window.BlinkAudio.playWrong();
        spawnFloatingText(buttons[selectedIndex], "−1 ♥", "wrong");
      }

      triggerVignette("is-wrong");

      el.arenaScreen.classList.remove("arena-shake");
      void el.arenaScreen.offsetWidth;
      el.arenaScreen.classList.add("arena-shake");

      el.feedbackBanner.className = "feedback-banner is-wrong";
      el.feedbackStatus.textContent = isTimeout ? "Time's up! -1 ♥" : "Wrong! -1 ♥";
      el.feedbackPoints.textContent = `Ans: ${q.options[q.answer_index]}`;
      updateHud({ lostHeartIndex: lostIdx });
    }

    el.feedbackFact.textContent = q.fun_fact || "";
    el.feedbackBanner.classList.remove("hidden");

    el.feedbackProgressFill.style.transition = "none";
    el.feedbackProgressFill.style.transform = "scaleX(1)";
    requestAnimationFrame(() => {
      el.feedbackProgressFill.style.transition = `transform ${FEEDBACK_MS}ms linear`;
      el.feedbackProgressFill.style.transform = "scaleX(0)";
    });

    feedbackTimeoutId = setTimeout(() => {
      el.arenaScreen.classList.remove("arena-shake");
      const outOfHearts = session.hearts <= 0;
      const doneRounds = session.index + 1 >= session.questions.length;

      if (outOfHearts) {
        session.endReason = "Out of hearts!";
        finishSession();
      } else if (doneRounds) {
        session.endReason = "All 10 rounds completed!";
        finishSession();
      } else {
        session.index += 1;
        startRound();
      }
    }, FEEDBACK_MS);
  }

  // ------------------------------------------------------------------
  // Result Screen & Share Card
  // ------------------------------------------------------------------

  function finishSession() {
    cancelTimers();
    session.phase = "done";

    const played = session.outcomes.length;
    const accuracy = played > 0 ? Math.round((session.correctCount / played) * 100) : 0;

    let persona = session.topic.title_low;
    if (accuracy >= 80) persona = session.topic.title_high;
    else if (accuracy >= 50) persona = session.topic.title_mid;

    const isNewBest = saveBestScore(session.topic.id, session.score);
    window.BlinkAudio.playFinish(isNewBest || accuracy >= 80);

    el.resultTopicChip.textContent = `${session.topic.icon} ${session.topic.name}`;
    el.newBestBadge.classList.toggle("hidden", !isNewBest);
    el.resultPersona.textContent = persona;
    el.resultScore.textContent = session.score.toLocaleString();
    el.resultAccuracy.textContent = `${accuracy}%`;
    el.resultCorrect.textContent = `${session.correctCount}/${session.questions.length}`;
    el.resultBestStreak.textContent = `${session.bestStreak}`;
    el.resultEmojiStrip.textContent = session.outcomes.join("");
    el.resultEndReason.textContent = session.endReason;

    session.summary = { accuracy, persona };
    resetSaveScoreCard();
    switchScreen(el.resultScreen, "result");

    if (isNewBest || accuracy >= 80) {
      setTimeout(() => {
        spawnConfettiBurst(el.resultScore, session.topic.accent, 28);
      }, 180);
    }
  }

  function buildShareText() {
    if (!session) return "";
    const { accuracy, persona } = session.summary || { accuracy: 0, persona: "" };
    return [
      `⚡ Blink Guess — ${session.topic.icon} ${session.topic.name}`,
      `${session.outcomes.join("")}`,
      `Score: ${session.score} pts | Accuracy: ${accuracy}% | Streak: ${session.bestStreak}`,
      `Rank: ${persona}`,
      `Beat my score!`,
      GAME_SHARE_URL,
    ].join("\n");
  }

  async function copyChallenge() {
    window.BlinkAudio.playTap();
    const text = buildShareText();
    try {
      await navigator.clipboard.writeText(text);
      showToast("Challenge copied — paste on WhatsApp!");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        showToast("Challenge copied!");
      } catch {
        showToast("Could not copy automatically.");
      }
      document.body.removeChild(ta);
    }
  }

  function goHome({ focusLeaderboardTopic = null } = {}) {
    cancelTimers();
    session = null;
    setAccent("#6366F1");
    renderTopics();
    if (focusLeaderboardTopic) {
      activeLeaderboardTopic = focusLeaderboardTopic;
    }
    renderLeaderboardFilters();
    fetchLeaderboard(activeLeaderboardTopic);
    switchScreen(el.hubScreen, "hub");
    if (focusLeaderboardTopic) {
      requestAnimationFrame(() => {
        el.leaderboardSection.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }

  // ------------------------------------------------------------------
  // Player Profile Modal (Avatars + All Games History)
  // ------------------------------------------------------------------

  function showProfileView(mode) {
    el.profileLookupView.classList.toggle("hidden", mode !== "lookup");
    el.profileLoadingView.classList.toggle("hidden", mode !== "loading");
    el.profileContentView.classList.toggle("hidden", mode !== "content");
  }

  function renderProfileContent(data, email) {
    const p = data.player;
    const s = data.summary || {};
    const avatarId = p.avatar_id || window.BlinkAPI.DEFAULT_AVATAR_ID;

    savePlayerProfile({
      id: p.id,
      name: p.name,
      tag: p.tag,
      avatar_id: avatarId,
      email,
    });

    el.profileHeroAvatar.src = window.BlinkAPI.getAvatarUrl(avatarId);
    el.profileHeroName.textContent = p.name;
    el.profileHeroTag.textContent = `#${p.tag}`;
    const bestLabel = s.best_topic_id ? ` · Best in ${getTopicLabelById(s.best_topic_id)}` : "";
    el.profileHeroSub.textContent = `${Number(s.total_games || 0)} games played${bestLabel}`;

    el.profStatGames.textContent = Number(s.total_games || 0).toLocaleString();
    el.profStatBest.textContent = Number(s.best_score || 0).toLocaleString();
    el.profStatAcc.textContent = `${Number(s.avg_accuracy || 0)}%`;
    el.profStatStreak.textContent = Number(s.best_streak || 0).toLocaleString();

    el.profileAvatarStatus.textContent = "Tap to change";
    renderAvatarPicker(el.profileAvatarPicker, avatarId, async (newAvatarId) => {
      window.BlinkAudio.playTap();
      el.profileAvatarStatus.textContent = "Saving...";
      try {
        const res = await window.BlinkAPI.updatePlayerAvatar(email, newAvatarId);
        const updatedId = res.player.avatar_id || newAvatarId;
        el.profileHeroAvatar.src = window.BlinkAPI.getAvatarUrl(updatedId);
        savePlayerProfile({
          id: p.id,
          name: p.name,
          tag: p.tag,
          avatar_id: updatedId,
          email,
        });
        el.profileAvatarStatus.textContent = "Saved!";
        showToast("Avatar updated!");
        fetchLeaderboard(activeLeaderboardTopic);
      } catch (err) {
        el.profileAvatarStatus.textContent = "Could not save";
        showToast(err.message || "Could not update avatar.");
      }
    });

    const bests = data.topic_bests || [];
    if (!bests.length) {
      el.profileBestsList.innerHTML = `<p class="profile-empty">No category scores saved yet.</p>`;
    } else {
      el.profileBestsList.innerHTML = bests
        .map(
          (b) => `
          <span class="profile-best-chip">
            <span>${escapeHtml(getTopicLabelById(b.topic_id))}</span>
            <strong>${Number(b.best_score).toLocaleString()}</strong>
          </span>
        `
        )
        .join("");
    }

    const games = data.games || [];
    el.profileGamesCount.textContent =
      games.length === 1 ? "1 game" : `${games.length} games`;
    if (!games.length) {
      el.profileGamesList.innerHTML = `<p class="profile-empty">Play a round and save your score to start your game history!</p>`;
    } else {
      el.profileGamesList.innerHTML = games
        .map(
          (g) => `
          <div class="profile-game-row">
            <div class="profile-game-left">
              <span class="profile-game-topic">${escapeHtml(getTopicLabelById(g.topic_id))}</span>
              <span class="profile-game-meta">${g.correct_count}/${g.total_questions} · ${g.accuracy}% acc · ${g.best_streak} streak · ${escapeHtml(formatPlayedDate(g.played_at))}</span>
            </div>
            <span class="profile-game-score">${Number(g.score).toLocaleString()} pts</span>
          </div>
        `
        )
        .join("");
    }

    showProfileView("content");
  }

  async function loadProfileByEmail(email) {
    showProfileView("loading");
    el.profileLookupError.classList.add("hidden");
    try {
      const data = await window.BlinkAPI.getPlayerProfile(email);
      if (!data.found) {
        showProfileView("lookup");
        el.profileLookupEmail.value = email;
        el.profileLookupError.textContent =
          "No profile found for this email yet. Finish a game and save your score to create one!";
        el.profileLookupError.classList.remove("hidden");
        return;
      }
      renderProfileContent(data, email);
    } catch (err) {
      showProfileView("lookup");
      el.profileLookupEmail.value = email;
      el.profileLookupError.textContent = err.message || "Could not load profile.";
      el.profileLookupError.classList.remove("hidden");
    }
  }

  function openProfileDialog() {
    window.BlinkAudio.playTap();
    el.profileLookupError.classList.add("hidden");
    if (!el.profileDialog.open) {
      el.profileDialog.showModal();
    }
    const saved = loadSavedPlayer();
    if (saved && saved.email) {
      loadProfileByEmail(saved.email);
    } else {
      el.profileLookupEmail.value = "";
      showProfileView("lookup");
    }
  }

  // ------------------------------------------------------------------
  // Event Wiring + Desktop Keyboard Shortcuts
  // ------------------------------------------------------------------

  el.brandHomeBtn.addEventListener("click", () => {
    window.BlinkAudio.playTap();
    goHome();
  });

  el.profileBtn.addEventListener("click", openProfileDialog);

  el.closeProfileBtn.addEventListener("click", () => {
    el.profileDialog.close();
  });

  el.profileDialog.addEventListener("click", (e) => {
    if (e.target === el.profileDialog) {
      el.profileDialog.close();
    }
  });

  el.profileSwitchBtn.addEventListener("click", () => {
    window.BlinkAudio.playTap();
    el.profileLookupEmail.value = "";
    el.profileLookupError.classList.add("hidden");
    showProfileView("lookup");
    el.profileLookupEmail.focus();
  });

  el.profileLookupForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const email = el.profileLookupEmail.value.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      el.profileLookupError.textContent = "Please enter a valid email address.";
      el.profileLookupError.classList.remove("hidden");
      return;
    }
    loadProfileByEmail(email);
  });

  el.themeToggleBtn.addEventListener("click", () => {
    window.BlinkAudio.unlock();
    const next = getCurrentTheme() === "light" ? "dark" : "light";
    applyTheme(next, true);
  });

  el.muteToggleBtn.addEventListener("click", () => {
    window.BlinkAudio.toggleMute();
    updateMuteUI();
  });

  el.categoryFilters.addEventListener("click", (e) => {
    const pill = e.target.closest(".pill");
    if (!pill) return;
    window.BlinkAudio.unlock();
    window.BlinkAudio.playTap();
    activeCategory = pill.dataset.category;
    el.categoryFilters
      .querySelectorAll(".pill")
      .forEach((p) => p.classList.toggle("active", p === pill));
    renderTopics();
  });

  el.retryTopicsBtn.addEventListener("click", () => {
    window.BlinkAudio.playTap();
    fetchTopics();
  });

  el.exitArenaBtn.addEventListener("click", () => {
    window.BlinkAudio.playTap();
    goHome();
  });

  el.skipReadBtn.addEventListener("click", () => {
    window.BlinkAudio.unlock();
    enterGuessPhase();
  });

  el.copyChallengeBtn.addEventListener("click", copyChallenge);

  el.playAgainBtn.addEventListener("click", () => {
    window.BlinkAudio.playTap();
    if (session && session.topic) {
      startTopicSession(session.topic.id);
    } else {
      goHome();
    }
  });

  el.backToTopicsBtn.addEventListener("click", () => {
    window.BlinkAudio.playTap();
    goHome();
  });

  el.leaderboardFilters.addEventListener("click", (e) => {
    const pill = e.target.closest(".pill");
    if (!pill) return;
    window.BlinkAudio.unlock();
    window.BlinkAudio.playTap();
    const tid = pill.dataset.topicId || "all";
    activeLeaderboardTopic = tid;
    el.leaderboardFilters
      .querySelectorAll(".pill")
      .forEach((p) => p.classList.toggle("active", p === pill));
    fetchLeaderboard(tid);
  });

  el.lbRefreshBtn.addEventListener("click", () => {
    window.BlinkAudio.playTap();
    fetchLeaderboard(activeLeaderboardTopic);
  });

  el.lbRetryBtn.addEventListener("click", () => {
    window.BlinkAudio.playTap();
    fetchLeaderboard(activeLeaderboardTopic);
  });

  el.lbSubmitForm.addEventListener("submit", handleSaveScoreSubmit);

  el.viewLeaderboardBtn.addEventListener("click", () => {
    window.BlinkAudio.playTap();
    const tid = (session && session.topic && session.topic.id) || "all";
    goHome({ focusLeaderboardTopic: tid });
  });

  el.editPlayerBtn.addEventListener("click", () => {
    window.BlinkAudio.playTap();
    clearLeaderboardFormErrors();
    el.lbSubmitBtn.disabled = false;
    el.lbSubmitBtn.textContent = "Save Score to Leaderboard";
    el.lbSavedState.classList.add("hidden");
    el.lbSubmitForm.classList.remove("hidden");
    el.playerNameInput.focus();
  });

  document.addEventListener("keydown", (e) => {
    if (!session) return;
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;

    if (session.phase === "read" && (e.code === "Space" || e.key === "Enter")) {
      e.preventDefault();
      window.BlinkAudio.unlock();
      enterGuessPhase();
    } else if (session.phase === "guess" && ["1", "2", "3"].includes(e.key)) {
      e.preventDefault();
      window.BlinkAudio.unlock();
      handleGuess(Number(e.key) - 1);
    }
  });

  // Boot
  applyTheme(getCurrentTheme(), false);
  updateMuteUI();
  syncTopbarAvatar();
  fetchTopics();
})();
