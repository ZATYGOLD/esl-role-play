/*
 * Role-play practice app. Routes (all in the URL hash, so a link or QR code restores the same view):
 *   #/                        home: Role-Play, Questionnaire, QR code
 *   #/groups                  choose a group
 *   #/?g=2                    choose a scene
 *   #/qr                      class QR code for the projector
 *   #/questions               questionnaire
 *   #/<scene>?g=2&A=..&B=..   choose words, then a role
 *   #/<scene>?..&role=c1      one student's lines (tab=all → whole scene)
 */
(() => {
  "use strict";

  const app = document.getElementById("app");
  const modalRoot = document.getElementById("modal");
  const TARGET_SECONDS = 60;
  const GROUP_COUNT = 4;
  const ROLE_PITCH = [1, 1.2, 0.85, 1.1, 0.95];
  const ACCENT_ORDER = ["en-US", "en-GB", "en-AU", "en-IE", "en-CA", "en-ZA", "en-IN", "en-NZ"];
  const NOVELTY_VOICES = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|junior|ralph|fred|kathy|grandma|grandpa|eddy|flo|reed|rocko|sandy|shelley/i;

  const ICON = {
    speak: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6h12v12H6z"/></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.4 7.4 14 6l-6 6 6 6 1.4-1.4L10.8 12z"/></svg>',
    edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h10l4 4v14H5V3zm2 2v14h10V8h-3V5H7zm2 6h6v2H9v-2zm0 4h6v2H9v-2z"/></svg>',
    qr: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3h8v8H3V3zm2 2v4h4V5H5zm8-2h8v8h-8V3zm2 2v4h4V5h-4zM3 13h8v8H3v-8zm2 2v4h4v-4H5zm8-2h2v2h-2v-2zm2 2h2v2h-2v-2zm2-2h2v2h-2v-2zm2 2h2v2h-2v-2zm-6 2h2v2h-2v-2zm2 2h2v2h-2v-2zm2-2h2v2h-2v-2zm2 2h2v2h-2v-2z"/></svg>',
    store: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M8 26h48v30H8z" fill="#fff" stroke="currentColor" stroke-width="3"/><path d="M6 14h52l-3 12H9z" fill="#E8871E" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><path d="M14 34h14v22H14z" fill="#E3F1E9" stroke="currentColor" stroke-width="3"/><path d="M34 34h16v10H34z" fill="#FDF0DF" stroke="currentColor" stroke-width="3"/></svg>',
    movie: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M8 24h48v30H8z" fill="#fff" stroke="currentColor" stroke-width="3"/><path d="m8 12 46-6 2 12-46 6z" fill="#1F4E5F" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><path d="m18 10.7 4 11.3M30 9.2l4 11.2M42 7.6l4 11.3" stroke="#fff" stroke-width="3"/><path d="m27 32 14 7-14 7z" fill="#E8871E"/></svg>',
  };

  // ---------- Helpers

  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const baseUrl = () => location.href.split("#")[0];
  const roleById = (scene, id) => scene.roles.find((r) => r.id === id);
  const speakers = (scene, line) => line.who || line.by.map((id) => roleById(scene, id).name).join(" & ");
  const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const lineVoice = (scene, line) => Math.max(0, scene.roles.findIndex((r) => r.id === line.by[0]));
  const defaultChoices = (scene) =>
    Object.fromEntries(scene.blanks.filter((b) => b.default).map((b) => [b.key, b.default]));
  const QUESTION_SCENE = Object.values(SCENES).find((s) => s.questions);
  const missingBlanks = (scene, choices) => scene.blanks.filter((b) => !(choices[b.key] || "").trim());

  function ideaFor(blank, value) {
    const v = (value || "").trim().toLowerCase();
    return v ? (blank.ideas || []).find((idea) => idea.en.toLowerCase() === v) : undefined;
  }

  /** Budget scenes: what one payer spends (their items + extra) and has left on their card. */
  function payerTotals(scene, payer, choices) {
    const picks = payer.blanks.map((key) => ideaFor(scene.blanks.find((b) => b.key === key), choices[key]));
    const extra = picks.some(Boolean) ? payer.extra || 0 : 0;
    const spent = picks.reduce((sum, i) => sum + (i ? i.price : 0), extra);
    return { spent, left: scene.budget - spent, complete: picks.every(Boolean) };
  }

  /** The text for one placeholder ({A}, {A.ask}, {TOTAL1}, {LEFT1}) in English or 中文, or "" if not chosen yet. */
  function placeholderValue(scene, choices, key, field, lang) {
    const money = /^(TOTAL|LEFT)(\d+)$/.exec(key);
    if (money) {
      const payer = (scene.payers || []).find((p) => p.id === money[2]);
      const totals = payer && payerTotals(scene, payer, choices);
      return totals && totals.complete ? String(money[1] === "TOTAL" ? totals.spent : totals.left) : "";
    }
    const blank = scene.blanks.find((b) => b.key === key);
    const value = (choices[key] || "").trim();
    const idea = ideaFor(blank, value);
    if (field) return idea ? idea[lang === "zh" ? `${field}Zh` : field] || "" : "";
    if (!value) return "";
    return lang === "zh" && idea ? idea.zh : value;
  }

  /** Fills placeholders. mode: "html" (highlighted English), "zh" (highlighted 中文 hint), "speech" (plain). */
  function fill(scene, template, choices, mode = "html") {
    const source = mode === "speech" ? template : esc(template);
    return source.replace(/\{([A-Z]+\d*)(?:\.(\w+))?\}/g, (_, key, field) => {
      const value = placeholderValue(scene, choices, key, field, mode === "zh" ? "zh" : "en");
      if (mode === "speech") return value || "blank";
      if (!value) return `<span class="fill empty">(${key.length === 1 ? key : "?"}) ____</span>`;
      return `<span class="fill">${esc(value)}</span>`;
    });
  }

  function qrSvg(text) {
    const qr = new QRCode(-1, QRErrorCorrectLevel.M);
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const quiet = 4;
    let d = "";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
    }
    const size = n + quiet * 2;
    return `<svg class="qr" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  }

  // ---------- State ⇄ URL hash

  function readHash() {
    const [path = "", query = ""] = location.hash.replace(/^#\/?/, "").split("?");
    const params = new URLSearchParams(query);
    const sceneId = SCENES[path] ? path : null;
    const choices = sceneId ? defaultChoices(SCENES[sceneId]) : {};
    if (sceneId) {
      SCENES[sceneId].blanks.forEach((b) => {
        const v = params.get(b.key);
        if (v) choices[b.key] = v;
      });
    }
    const role = sceneId && roleById(SCENES[sceneId], params.get("role")) ? params.get("role") : null;
    const g = Number(params.get("g"));
    return {
      view: ["qr", "questions", "groups"].includes(path) ? path : sceneId ? "scene" : "home",
      group: Number.isInteger(g) && g >= 1 && g <= GROUP_COUNT ? g : null,
      sceneId,
      choices,
      role,
      tab: params.get("tab") === "all" ? "all" : "mine",
    };
  }

  function hashFor(s, { share = false } = {}) {
    if (["qr", "questions", "groups"].includes(s.view)) return `#/${s.view}`;
    const params = new URLSearchParams();
    if (s.group) params.set("g", s.group);
    if (!s.sceneId) return s.group ? `#/?${params}` : "#/";
    SCENES[s.sceneId].blanks.forEach((b) => {
      const v = (s.choices[b.key] || "").trim();
      if (v) params.set(b.key, v);
    });
    if (!share && s.role) {
      params.set("role", s.role);
      if (s.tab !== "mine") params.set("tab", s.tab);
    }
    const q = params.toString();
    return `#/${s.sceneId}${q ? `?${q}` : ""}`;
  }

  let state = readHash();
  const ui = { editing: null };

  /** Updates state and the URL. push=true adds a history step (the phone's Back button returns to it). */
  function commit(next, { push = false, rerender = true } = {}) {
    state = { ...state, ...next };
    const hash = hashFor(state);
    if (hash !== location.hash) history[push ? "pushState" : "replaceState"](null, "", hash);
    if (rerender) render();
  }

  function syncFromUrl() {
    const next = readHash();
    if (hashFor(next) === hashFor(state) && next.view === state.view) return;
    if (next.sceneId !== state.sceneId || !next.role) ui.editing = null;
    state = next;
    render();
  }

  // ---------- Speech

  /** Text-to-speech with a different English voice (and pitch) for each role, from the voices on the device. */
  const speech = {
    voices: [],
    supported: "speechSynthesis" in window,
    init() {
      if (!this.supported) return;
      const load = () => {
        const english = speechSynthesis.getVoices().filter((v) => /^en[-_]/i.test(v.lang));
        const usable = english.filter((v) => !NOVELTY_VOICES.test(v.name));
        const rank = (v) => {
          const i = ACCENT_ORDER.indexOf(v.lang.replace("_", "-"));
          return (i < 0 ? ACCENT_ORDER.length : i) * 2 + (v.localService ? 0 : 1);
        };
        this.voices = (usable.length ? usable : english).sort((a, b) => rank(a) - rank(b));
      };
      load();
      speechSynthesis.addEventListener("voiceschanged", load);
    },
    say(text, roleIndex, onend) {
      if (!this.supported) return onend();
      const u = new SpeechSynthesisUtterance(text);
      const voice = this.voices.length ? this.voices[roleIndex % this.voices.length] : null;
      u.lang = voice ? voice.lang : "en-US";
      if (voice) u.voice = voice;
      u.rate = 0.85;
      u.pitch = ROLE_PITCH[roleIndex % ROLE_PITCH.length];
      u.onend = u.onerror = onend;
      speechSynthesis.speak(u);
    },
    cancel() {
      if (this.supported) speechSynthesis.cancel();
    },
  };

  /** Plays a queue of { text, voice, el }; the element being read gets .playing. */
  const player = {
    token: 0,
    clear() {
      document.querySelectorAll(".playing").forEach((el) => el.classList.remove("playing"));
    },
    stop() {
      this.token++;
      speech.cancel();
      this.clear();
    },
    play(items, onDone = () => {}) {
      this.stop();
      const token = this.token;
      let i = 0;
      const next = () => {
        if (token !== this.token) return;
        this.clear();
        if (i >= items.length) return onDone();
        const item = items[i++];
        if (item.el) {
          item.el.classList.add("playing");
          item.el.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }
        speech.say(item.text, item.voice, next);
      };
      next();
    },
  };

  const timer = {
    id: null,
    startedAt: 0,
    stop() {
      clearInterval(this.id);
      this.id = null;
    },
    toggle(btn) {
      const out = btn.querySelector(".time");
      if (this.id) {
        this.stop();
        btn.classList.remove("running");
        return;
      }
      this.startedAt = Date.now();
      btn.classList.add("running");
      btn.classList.remove("over");
      const tick = () => {
        const s = Math.floor((Date.now() - this.startedAt) / 1000);
        out.textContent = clock(s);
        btn.classList.toggle("over", s > TARGET_SECONDS);
      };
      tick();
      this.id = setInterval(tick, 250);
    },
  };

  // ---------- Components

  const listenButton = (index) =>
    `<button class="listen" data-action="listen" data-line="${index}" aria-label="Listen">${ICON.speak}</button>`;

  const roleIndex = (scene, id) => scene.roles.findIndex((r) => r.id === id);
  const roleColor = (index) => `--role: var(--r${index})`;

  const actNote = (line) =>
    line.act ? `<p class="act">${esc(line.act[0])} <span class="zh">${esc(line.act[1])}</span></p>` : "";

  /** One chat message. Your own lines sit on the right in your role's color; a cue shows only its English. */
  function message(scene, line, index, { mine = false, cue = false } = {}) {
    const color = roleColor(roleIndex(scene, mine ? state.role : line.by[0]));
    const zh = cue ? "" : `<div class="zh">${fill(scene, line.zh, state.choices, "zh")}</div>`;
    return `
      <div class="msg${mine ? " me" : ""}${cue ? " cue" : ""}" style="${color}"${cue ? "" : ` data-row="${index}"`}>
        <div class="bubble">
          <span class="who">${mine ? "You" : esc(speakers(scene, line))}</span>
          <div class="en">${fill(scene, line.en, state.choices)}</div>${zh}
        </div>
        ${cue ? "" : listenButton(index)}
      </div>`;
  }

  const backButton = (action, label, zh) =>
    `<button class="back" data-action="${action}">${ICON.back}<span>${label}</span><span class="zh">${zh}</span></button>`;

  const titleBlock = (title, zh, tag = "h1") =>
    `<div class="title"><${tag}>${esc(title)}</${tag}><span class="zh">${esc(zh)}</span></div>`;

  function sceneCard(id, scene) {
    return `
      <button class="scene-card ${scene.icon}" data-action="scene" data-value="${id}">
        <span class="scene-text"><span class="word">${esc(scene.title)}</span><span class="zh">${esc(scene.zh)}</span></span>
        <span class="scene-icon">${ICON[scene.icon]}</span>
      </button>`;
  }

  function chip(blank, idea, selected) {
    const showZh = idea.zh && idea.zh !== idea.en;
    return `<button class="chip${selected ? " on" : ""}" data-action="pick" data-key="${blank.key}" data-value="${esc(idea.en)}" aria-pressed="${selected}">
      <span class="chip-en">${esc(idea.en)}</span>${showZh ? `<span class="zh">${esc(idea.zh)}</span>` : ""}${idea.price != null ? `<span class="price">$${idea.price}</span>` : ""}</button>`;
  }

  function blankPicker(blank) {
    const value = state.choices[blank.key] || "";
    const idea = ideaFor(blank, value);
    const typed = value && !idea ? value : "";
    const hasIdeas = blank.ideas.length > 0;
    const input = blank.fixed
      ? ""
      : `<input class="other${typed ? " on" : ""}" data-key="${blank.key}" value="${esc(typed)}" maxlength="40"
          ${blank.number ? 'inputmode="numeric"' : 'autocapitalize="words"'}
          placeholder="${hasIdeas ? "Or type your own 或自己輸入" : "Type it here 在這裡輸入"}">`;
    return `
      <div class="blank" data-blank="${blank.key}">
        <div class="blank-head"><span class="key">${blank.key}</span><span class="label">${esc(blank.label)}</span><span class="zh">${esc(blank.zh)}</span></div>
        ${hasIdeas ? `<div class="chips">${blank.ideas.map((i) => chip(blank, i, !!idea && idea.en === i.en)).join("")}</div>` : ""}
        ${input}
      </div>`;
  }

  function budgetMeter(scene) {
    if (!scene.payers) return "";
    const cards = scene.payers.map((payer) => {
      const t = payerTotals(scene, payer, state.choices);
      return `<div class="gift${t.left < 0 ? " over" : ""}"><span class="gift-name">${esc(payer.name)}</span><span class="gift-left">$${t.left}</span><span class="zh">剩下</span></div>`;
    });
    return `<div class="budget"><p class="budget-title">$${scene.budget} gift card each <span class="zh">每人一張 $${scene.budget} 禮物卡</span></p>${cards.join("")}</div>`;
  }

  function choiceSummary(scene) {
    return `<div class="summary">${scene.blanks
      .map((b) => `<span class="pill"><b>${b.key}</b> ${esc(state.choices[b.key] || "____")}</span>`)
      .join("")}</div>`;
  }

  function missingNote(scene) {
    const missing = missingBlanks(scene, state.choices);
    return missing.length ? `Still empty: ${missing.map((b) => b.key).join(", ")} <span class="zh">還沒選</span>` : "";
  }

  const pickButton = (action, value, name, zh, colorIndex) => `
      <button class="pick" data-action="${action}" data-value="${esc(value)}" style="${roleColor(colorIndex)}">
        <span class="pick-name">${esc(name)}</span>
        <span class="zh">${esc(zh)}</span>
      </button>`;

  const groupBadge = ({ compact = false } = {}) =>
    state.group ? `<span class="badge">Group ${state.group}${compact ? "" : ` <span class="zh">第 ${state.group} 組</span>`}</span>` : "";

  function myLineCard(scene, line, index) {
    const prev = scene.lines[index - 1];
    const cue = prev ? message(scene, prev, index - 1, { cue: true }) : `<p class="act">Start <span class="zh">開始</span></p>`;
    return `<article class="exchange">${cue}${actNote(line)}${message(scene, line, index, { mine: true })}</article>`;
  }

  const sceneRow = (scene, line, index) =>
    `${actNote(line)}${message(scene, line, index, { mine: line.by.includes(state.role) })}`;

  function openQrModal(url, heading, zh) {
    modalRoot.innerHTML = `
      <div class="backdrop" data-close>
        <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(heading)}">
          ${titleBlock(heading, zh, "h2")}
          ${qrSvg(url)}
          <div class="sheet-actions">
            <button class="btn ghost" data-copy>Copy link <span class="zh">複製連結</span></button>
            <button class="btn" data-close>Close <span class="zh">關閉</span></button>
          </div>
        </div>
      </div>`;
    modalRoot.onclick = (e) => {
      const copy = e.target.closest("[data-copy]");
      if (copy) {
        navigator.clipboard?.writeText(url).then(() => (copy.innerHTML = 'Copied! <span class="zh">已複製</span>'));
      } else if (e.target.matches("[data-close]") || e.target.closest("button[data-close]")) {
        modalRoot.innerHTML = "";
      }
    };
  }

  // ---------- Views

  function homeView() {
    return `
      <header class="hero">
        <div class="hero-icons"><span>${ICON.store}</span><span>${ICON.movie}</span></div>
        ${titleBlock("Role-Play Practice", "角色扮演練習")}
      </header>
      <div class="home-menu">
        <button class="btn big" data-action="groups">${ICON.play} Role-Play <span class="zh">角色扮演</span></button>
        ${QUESTION_SCENE ? `<button class="btn big alt" data-action="questions">${ICON.edit} Questionnaire <span class="zh">問卷</span></button>` : ""}
        <button class="btn big ghost" data-action="class-qr">${ICON.qr} QR code</button>
      </div>`;
  }

  function groupsView() {
    const groups = Array.from({ length: GROUP_COUNT }, (_, i) => i + 1);
    return `
      <div class="bar">${backButton("home", "Home", "首頁")}</div>
      <header class="top">${titleBlock("Your group", "你的組別")}</header>
      <div class="groups">${groups
        .map((g) => `<button class="group" data-action="group" data-value="${g}"><span class="group-num">${g}</span><span class="group-name">Group ${g}</span><span class="zh">第 ${g} 組</span></button>`)
        .join("")}</div>`;
  }

  function questionsView() {
    const saved = answers.load();
    return `
      <div class="bar">${backButton("home", "Home", "首頁")}</div>
      <header class="top">${titleBlock("Questionnaire", "問卷")}</header>
      <p class="act">After the movie: answer, then read your answers to your group and teacher. <span class="zh">看完電影後回答，再唸給組員和老師聽。</span></p>
      <div class="questions">${QUESTION_SCENE.questions.map((q, i) => questionCard(q, i, saved[i] || "")).join("")}</div>`;
  }

  function sceneListView() {
    return `
      <div class="bar">${backButton("groups", "Groups", "組別")}${groupBadge()}</div>
      <header class="top">${titleBlock("Choose a scene", "選擇場景")}</header>
      <div class="scenes">${Object.entries(SCENES).map(([id, s]) => sceneCard(id, s)).join("")}</div>`;
  }

  function classQrView() {
    return `
      <div class="bar">${backButton("home", "Home", "首頁")}</div>
      <section class="panel center">
        ${titleBlock("Scan to start", "掃描開始")}
        ${qrSvg(baseUrl())}
        <p class="url">${esc(baseUrl())}</p>
      </section>`;
  }

  function setupView(scene) {
    const complete = !missingBlanks(scene, state.choices).length;
    if (ui.editing === null) ui.editing = !complete;
    const words = ui.editing
      ? `<button class="btn ghost wide" data-action="random">Random <span class="zh">隨機</span></button>
         ${budgetMeter(scene)}
         ${scene.blanks.map(blankPicker).join("")}`
      : `${choiceSummary(scene)}
         ${budgetMeter(scene)}
         <button class="btn ghost" data-action="edit">Change <span class="zh">修改</span></button>`;
    return `
      <div class="bar">${backButton("scenes", "Scenes", "場景")}${groupBadge()}</div>
      <header class="top">${titleBlock(scene.title, scene.zh)}</header>
      <section class="panel">
        <h2><span class="step">1</span> Choose <span class="zh">選擇</span></h2>
        ${words}
        <button class="btn" data-action="share">${ICON.qr} Share <span class="zh">分享</span></button>
      </section>
      <section class="panel">
        <h2><span class="step">2</span> Your role <span class="zh">你的角色</span></h2>
        <p class="missing">${missingNote(scene)}</p>
        <div class="picks">${scene.roles.map((r, i) => pickButton("role", r.id, r.name, r.zh, i)).join("")}</div>
      </section>`;
  }

  /** Questionnaire answers: kept on this phone only, so a refresh keeps them. */
  const answers = {
    key: () => "rp-answers:after-movie",
    load() {
      try {
        return JSON.parse(localStorage.getItem(this.key())) || [];
      } catch {
        return [];
      }
    },
    save(index, value) {
      const list = this.load();
      list[index] = value;
      try {
        localStorage.setItem(this.key(), JSON.stringify(list));
      } catch {
        /* storage unavailable: the answer still shows until the page reloads */
      }
    },
  };

  /** Puts the movie into a question: highlighted, or "the movie" if none is set. */
  function movieFill(text, lang) {
    const movie = (QUESTION_SCENE ? defaultChoices(QUESTION_SCENE).A || "" : "").trim();
    const shown = movie ? (lang === "zh" ? `《${esc(movie)}》` : esc(movie)) : lang === "zh" ? "這部電影" : "the movie";
    return esc(text).replace("{A}", movie ? `<span class="fill">${shown}</span>` : shown);
  }

  function answerSentence(question, answer) {
    const text = [movieFill(question.starter, "en"), answer.trim(), question.end].filter(Boolean).join(" ").replace(/<[^>]+>/g, "");
    return /[.!?]$/.test(text) ? text : `${text}.`;
  }

  /** For each choice group, the option already in the answer (longest match), or undefined. */
  function pickedChoices(question, answer) {
    const text = answer.toLowerCase();
    return (question.choices || []).map((group) =>
      group.map(([en]) => en).filter((en) => text.includes(en.toLowerCase())).sort((a, b) => b.length - a.length)[0]
    );
  }

  function choiceChips(question, index, answer) {
    const picked = pickedChoices(question, answer);
    return (question.choices || [])
      .map(
        (group, g) => `<div class="chips" data-q="${index}">${group
          .map(([en, zh]) => {
            const on = picked[g] === en;
            return `<button class="chip${on ? " on" : ""}" data-action="q-pick" data-q="${index}" data-g="${g}" data-value="${esc(en)}" aria-pressed="${on}"><span class="chip-en">${esc(en)}</span>${zh !== en ? `<span class="zh">${esc(zh)}</span>` : ""}</button>`;
          })
          .join("")}</div>`
      )
      .join("");
  }

  function questionCard(question, index, answer) {
    return `
      <article class="q-card" data-q="${index}">
        <div class="q-head"><span class="step">${index + 1}</span><div><div class="en">${movieFill(question.en, "en")}</div><div class="zh">${movieFill(question.zh, "zh")}</div></div></div>
        <div class="q-answer">
          <span class="starter">${movieFill(question.starter, "en")}</span>
          <textarea class="answer" data-q="${index}" rows="2" maxlength="140" placeholder="Tap a choice or type 點選或輸入">${esc(answer)}</textarea>
          ${question.end ? `<span class="starter">${esc(question.end)}</span>` : ""}
        </div>
        <div class="q-choices">${choiceChips(question, index, answer)}</div>
        <button class="btn ghost" data-action="say-answer" data-q="${index}">${ICON.speak} Listen <span class="zh">聽</span></button>
      </article>`;
  }

  /** Re-draws one card's choice chips to match its answer box. */
  function refreshChoices(index) {
    const box = app.querySelector(`.q-card[data-q="${index}"] .q-choices`);
    const answer = app.querySelector(`.answer[data-q="${index}"]`).value;
    if (box) box.innerHTML = choiceChips(QUESTION_SCENE.questions[index], index, answer);
  }

  const tabButton = (id, en, zh, current) =>
    `<button class="tab${id === current ? " on" : ""}" role="tab" aria-selected="${id === current}" data-action="tab" data-tab="${id}">${en} <span class="zh">${zh}</span></button>`;

  function roleView(scene) {
    const role = roleById(scene, state.role);
    const tab = state.tab;
    const body =
      tab === "mine"
        ? `<div class="chat">${scene.lines.map((l, i) => (l.by.includes(role.id) ? myLineCard(scene, l, i) : "")).join("")}</div>`
        : `<div class="tools">
           <button class="btn" data-action="play-all"><span class="ico">${ICON.play}</span><span class="label">Play scene <span class="zh">播放</span></span></button>
           <button class="btn ghost timer" data-action="timer"><span class="time">0:00</span>&nbsp;/ ${clock(TARGET_SECONDS)}</button>
         </div>
         <div class="chat">${scene.lines.map((l, i) => sceneRow(scene, l, i)).join("")}</div>`;
    return `
      <div class="bar">${backButton("roles", "Roles", "角色")}<span class="badges">${groupBadge({ compact: true })}<span class="badge role" style="${roleColor(roleIndex(scene, role.id))}">${esc(role.name)}</span></span></div>
      <header class="top">${titleBlock(scene.title, scene.zh)}</header>
      <div class="tabs" role="tablist">
        ${tabButton("mine", "My lines", "我的台詞", tab)}
        ${tabButton("all", "Whole scene", "整個劇本", tab)}
      </div>
      ${body}
`;
  }

  function render() {
    player.stop();
    timer.stop();
    modalRoot.innerHTML = "";
    const scene = state.sceneId && SCENES[state.sceneId];
    if (state.view === "qr") app.innerHTML = classQrView();
    else if (state.view === "questions") app.innerHTML = questionsView();
    else if (state.view === "groups") app.innerHTML = groupsView();
    else if (!scene) app.innerHTML = state.group ? sceneListView() : homeView();
    else app.innerHTML = state.role ? roleView(scene) : setupView(scene);
    document.title = scene ? `${scene.title} · Role-Play Practice` : "Role-Play Practice";
    window.scrollTo(0, 0);
  }

  // ---------- Partial updates while choosing words (keeps the keyboard open)

  function refreshBlank(key) {
    const scene = SCENES[state.sceneId];
    const blank = scene.blanks.find((b) => b.key === key);
    const value = state.choices[key] || "";
    const idea = ideaFor(blank, value);
    const box = app.querySelector(`[data-blank="${key}"]`);
    box.querySelectorAll(".chip").forEach((c) => {
      const on = !!idea && c.dataset.value === idea.en;
      c.classList.toggle("on", on);
      c.setAttribute("aria-pressed", on);
    });
    const other = box.querySelector(".other");
    if (other) other.classList.toggle("on", !!value && !idea);
    const meter = app.querySelector(".budget");
    if (meter) meter.outerHTML = budgetMeter(scene);
    app.querySelector(".missing").innerHTML = missingNote(scene);
  }

  // ---------- Events

  const actions = {
    home: () => commit({ view: "home", group: null, sceneId: null, choices: {}, role: null }, { push: true }),
    groups: () => commit({ view: "groups", group: null, sceneId: null, choices: {}, role: null }, { push: true }),
    scenes: () => commit({ view: "home", sceneId: null, choices: {}, role: null }, { push: true }),
    group: (el) => commit({ view: "home", group: Number(el.dataset.value) }, { push: true }),
    scene: (el) => {
      ui.editing = null;
      commit({ view: "scene", sceneId: el.dataset.value, choices: defaultChoices(SCENES[el.dataset.value]), role: null, tab: "mine" }, { push: true });
    },
    "class-qr": () => commit({ view: "qr", group: null, sceneId: null }, { push: true }),
    questions: () => commit({ view: "questions", group: null, sceneId: null, role: null }, { push: true }),
    roles: () => commit({ role: null, tab: "mine" }, { push: true }),
    edit: () => {
      ui.editing = true;
      render();
    },
    pick: (el) => {
      commit({ choices: { ...state.choices, [el.dataset.key]: el.dataset.value } }, { rerender: false });
      const other = app.querySelector(`.other[data-key="${el.dataset.key}"]`);
      if (other) other.value = "";
      refreshBlank(el.dataset.key);
    },
    share: () => {
      const scene = SCENES[state.sceneId];
      openQrModal(baseUrl() + hashFor(state, { share: true }), scene.title, "掃描加入");
    },
    random: () => {
      const scene = SCENES[state.sceneId];
      const choices = { ...state.choices };
      scene.blanks.forEach((b) => {
        if (b.ideas.length) choices[b.key] = b.ideas[Math.floor(Math.random() * b.ideas.length)].en;
      });
      commit({ choices });
    },
    role: (el) => commit({ role: el.dataset.value, tab: "mine" }, { push: true }),
    tab: (el) => commit({ tab: el.dataset.tab }),
    listen: (el) => {
      const scene = SCENES[state.sceneId];
      const line = scene.lines[Number(el.dataset.line)];
      if (el.classList.contains("playing")) return player.stop();
      player.play([{ text: fill(scene, line.en, state.choices, "speech"), voice: lineVoice(scene, line), el }]);
    },
    "play-all": (el) => {
      const scene = SCENES[state.sceneId];
      const label = el.querySelector(".label");
      const reset = () => {
        el.classList.remove("on");
        el.querySelector(".ico").innerHTML = ICON.play;
        label.innerHTML = 'Play scene <span class="zh">播放</span>';
      };
      if (el.classList.contains("on")) {
        player.stop();
        return reset();
      }
      el.classList.add("on");
      el.querySelector(".ico").innerHTML = ICON.stop;
      label.innerHTML = 'Stop <span class="zh">停止</span>';
      const items = scene.lines.map((line, i) => ({
        text: fill(scene, line.en, state.choices, "speech"),
        voice: lineVoice(scene, line),
        el: app.querySelector(`[data-row="${i}"]`),
      }));
      player.play(items, reset);
    },
    timer: (el) => timer.toggle(el),
    "q-pick": (el) => {
      const index = Number(el.dataset.q);
      const question = QUESTION_SCENE.questions[index];
      const field = app.querySelector(`.answer[data-q="${index}"]`);
      const picked = pickedChoices(question, field.value);
      picked[Number(el.dataset.g)] = el.dataset.value;
      field.value = picked.filter(Boolean).join(" ");
      answers.save(index, field.value);
      refreshChoices(index);
    },
    "say-answer": (el) => {
      const index = Number(el.dataset.q);
      const typed = app.querySelector(`.answer[data-q="${index}"]`).value;
      if (el.classList.contains("playing")) return player.stop();
      player.play([{ text: answerSentence(QUESTION_SCENE.questions[index], typed), voice: 0, el }]);
    },
  };

  app.addEventListener("click", (e) => {
    const el = e.target.closest("[data-action]");
    if (el && actions[el.dataset.action]) actions[el.dataset.action](el);
  });

  app.addEventListener("input", (e) => {
    if (e.target.matches(".answer")) {
      answers.save(Number(e.target.dataset.q), e.target.value);
      return refreshChoices(Number(e.target.dataset.q));
    }
    if (!e.target.matches(".other")) return;
    const key = e.target.dataset.key;
    commit({ choices: { ...state.choices, [key]: e.target.value } }, { rerender: false });
    refreshBlank(key);
  });

  addEventListener("keydown", (e) => {
    if (e.key === "Escape") modalRoot.innerHTML = "";
  });
  addEventListener("popstate", syncFromUrl);
  addEventListener("hashchange", syncFromUrl);

  speech.init();
  render();
})();
