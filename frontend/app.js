const STORAGE_KEY = "polyglot_os_state_v1";
const DEFAULT_POMODORO_SEC = 25 * 60;

const state = {
  languages: [],
  activeTrackId: "en-tech-c1",
  content: { vocabulary: [], interviews: [], readings: [] },
  srs: {}, // { [trackId]: { [cardId]: { interval, easeFactor, repetitions, nextReview } } }
  todayDate: new Date().toISOString().slice(0, 10),
  todayMinutes: 0,
  timerSeconds: DEFAULT_POMODORO_SEC,
  timerRunning: false,
  timerInterval: null,
  currentCard: null,
};

// --- LocalStorage Persistence ---
function loadPersistedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved.activeTrackId) state.activeTrackId = saved.activeTrackId;
    if (saved.srs) state.srs = saved.srs;
    if (saved.todayDate === state.todayDate && typeof saved.todayMinutes === "number") {
      state.todayMinutes = saved.todayMinutes;
    }
  } catch (err) {
    console.warn("No se pudo leer localStorage:", err);
  }
}

function savePersistedState() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        activeTrackId: state.activeTrackId,
        srs: state.srs,
        todayDate: state.todayDate,
        todayMinutes: state.todayMinutes,
      })
    );
  } catch (err) {
    console.warn("No se pudo guardar en localStorage:", err);
  }
}

// --- API & Content Loading ---
async function fetchLanguages() {
  const res = await fetch("/api/languages");
  if (!res.ok) throw new Error("Error cargando idiomas");
  const data = await res.json();
  state.languages = data.tracks || [];
  renderTrackSelector();
}

async function loadTrackContent(trackId) {
  state.activeTrackId = trackId;
  savePersistedState();
  const res = await fetch(`/api/content/${trackId}`);
  if (!res.ok) throw new Error(`No se pudo cargar el track ${trackId}`);
  state.content = await res.json();
  renderNextCard();
  renderInterviewsPreview();
  renderReadingsPreview();
}

function renderTrackSelector() {
  const select = document.getElementById("trackSelect");
  select.innerHTML = "";
  state.languages.forEach((track) => {
    const opt = document.createElement("option");
    opt.value = track.id;
    opt.textContent = track.status === "active" ? track.name : `${track.name} (Próximamente)`;
    opt.disabled = track.status !== "active";
    if (track.id === state.activeTrackId) opt.selected = true;
    select.appendChild(opt);
  });
}

// --- Anki SM-2 Algorithm ---
function getTrackSRS() {
  if (!state.srs[state.activeTrackId]) {
    state.srs[state.activeTrackId] = {};
  }
  return state.srs[state.activeTrackId];
}

function updateSM2(cardId, quality) {
  const trackSRS = getTrackSRS();
  const prev = trackSRS[cardId] || { interval: 0, easeFactor: 2.5, repetitions: 0 };

  let { interval, easeFactor, repetitions } = prev;
  if (quality < 3) {
    repetitions = 0;
    interval = 1;
  } else {
    if (repetitions === 0) interval = 1;
    else if (repetitions === 1) interval = 6;
    else interval = Math.round(interval * easeFactor);
    repetitions += 1;
  }

  easeFactor = Math.max(1.3, easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)));
  const nextReview = Date.now() + interval * 24 * 60 * 60 * 1000;

  trackSRS[cardId] = { interval, easeFactor, repetitions, nextReview };
  savePersistedState();
}

function renderNextCard() {
  const vocab = state.content.vocabulary || [];
  const trackSRS = getTrackSRS();
  const now = Date.now();

  const dueCards = vocab.filter((c) => {
    const record = trackSRS[c.id];
    return !record || record.nextReview <= now;
  });

  const masteredCount = vocab.filter((c) => (trackSRS[c.id]?.repetitions || 0) >= 2).length;
  document.getElementById("srsDueCount").textContent = dueCards.length;
  document.getElementById("srsMasteredCount").textContent = masteredCount;

  const card = dueCards[0] || vocab[0] || null;
  state.currentCard = card;

  const answerBlock = document.getElementById("cardAnswerBlock");
  const revealBtn = document.getElementById("revealAnswerBtn");
  const ratingBtns = document.getElementById("srsRatingButtons");

  answerBlock.classList.add("hidden");
  ratingBtns.classList.add("hidden");
  revealBtn.classList.remove("hidden");

  if (!card) {
    document.getElementById("cardCategory").textContent = "Sin tarjetas";
    document.getElementById("cardTerm").textContent = "No hay vocabulario disponible";
    document.getElementById("cardPhonetic").textContent = "";
    return;
  }

  document.getElementById("cardCategory").textContent = card.category || "Tech C1";
  document.getElementById("cardTerm").textContent = card.term;
  document.getElementById("cardPhonetic").textContent = card.phonetic || "";
  document.getElementById("cardDefinition").textContent = card.definition;
  document.getElementById("cardExample").textContent = `"${card.example}"`;
}

// --- TTS Playback (edge-tts con fallback a speechSynthesis) ---
async function speakText(text) {
  if (!text) return;
  const activeTrack = state.languages.find((t) => t.id === state.activeTrackId);
  const voice = activeTrack?.tts_voice || "en-US-AndrewNeural";

  try {
    const res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice }),
    });
    if (!res.ok) throw new Error("TTS API error");
    const blob = await res.blob();
    const audio = new Audio(URL.createObjectURL(blob));
    await audio.play();
  } catch {
    if ("speechSynthesis" in window) {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "en-US";
      window.speechSynthesis.speak(utter);
    }
  }
}

// --- Previews para Fases 3 y 4 ---
function renderInterviewsPreview() {
  const container = document.getElementById("interviewsList");
  const items = state.content.interviews || [];
  container.innerHTML = items
    .map(
      (item) => `
      <article class="card">
        <span class="pill">${item.type || "Interview"}</span>
        <h3 style="margin: 10px 0 8px;">${item.question}</h3>
        <p class="muted">Puntos clave: ${(item.key_points || []).length} ítems</p>
      </article>`
    )
    .join("");
}

function renderReadingsPreview() {
  const container = document.getElementById("readingsList");
  const items = state.content.readings || [];
  container.innerHTML = items
    .map(
      (item) => `
      <article class="card">
        <span class="pill">${item.level || "C1"}</span>
        <h3 style="margin: 10px 0 8px;">${item.title}</h3>
        <p class="muted">${item.summary || ""}</p>
      </article>`
    )
    .join("");
}

// --- Timer ---
function updateTimerUI() {
  const mins = String(Math.floor(state.timerSeconds / 60)).padStart(2, "0");
  const secs = String(state.timerSeconds % 60).padStart(2, "0");
  document.getElementById("timerDisplay").textContent = `${mins}:${secs}`;
  document.getElementById("todayMinutes").textContent = `${state.todayMinutes} min`;
}

function toggleTimer() {
  const btn = document.getElementById("timerToggleBtn");
  if (state.timerRunning) {
    clearInterval(state.timerInterval);
    state.timerRunning = false;
    btn.textContent = "Iniciar";
    return;
  }

  state.timerRunning = true;
  btn.textContent = "Pausar";
  state.timerInterval = setInterval(() => {
    if (state.timerSeconds > 0) {
      state.timerSeconds -= 1;
      if (state.timerSeconds % 60 === 0) {
        state.todayMinutes += 1;
        savePersistedState();
      }
      updateTimerUI();
    } else {
      clearInterval(state.timerInterval);
      state.timerRunning = false;
      btn.textContent = "Iniciar";
    }
  }, 1000);
}

function resetTimer() {
  clearInterval(state.timerInterval);
  state.timerRunning = false;
  state.timerSeconds = DEFAULT_POMODORO_SEC;
  document.getElementById("timerToggleBtn").textContent = "Iniciar";
  updateTimerUI();
}

// --- Event Listeners & Init ---
function setupEvents() {
  document.getElementById("trackSelect").addEventListener("change", (e) => {
    loadTrackContent(e.target.value);
  });

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
    });
  });

  document.getElementById("revealAnswerBtn").addEventListener("click", () => {
    document.getElementById("cardAnswerBlock").classList.remove("hidden");
    document.getElementById("srsRatingButtons").classList.remove("hidden");
    document.getElementById("revealAnswerBtn").classList.add("hidden");
  });

  document.querySelectorAll("#srsRatingButtons button").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!state.currentCard) return;
      updateSM2(state.currentCard.id, Number(btn.dataset.quality));
      renderNextCard();
    });
  });

  document.getElementById("cardSpeakBtn").addEventListener("click", () => {
    if (state.currentCard) speakText(state.currentCard.term);
  });

  document.getElementById("timerToggleBtn").addEventListener("click", toggleTimer);
  document.getElementById("timerResetBtn").addEventListener("click", resetTimer);
}

async function init() {
  loadPersistedState();
  updateTimerUI();
  setupEvents();
  try {
    await fetchLanguages();
    await loadTrackContent(state.activeTrackId);
  } catch (err) {
    console.error("Error inicializando Polyglot OS:", err);
  }
}

init();
