const STORAGE_KEY = "polyglot_os_state_v1";

const state = {
  languages: [],
  activeTrackId: "en-tech-c1",
  content: { vocabulary: [], interviews: [], readings: [] },
  srs: {}, // { [trackId]: { [cardId]: { interval, easeFactor, repetitions, nextReview } } }
  customCards: {}, // { [trackId]: [ { id, term, phonetic, category, definition, example } ] }
  watchWords: {}, // { [trackId]: [ "word1", ... ] }
  selectedWord: "",
  selectedWordData: null,
  todayDate: new Date().toISOString().slice(0, 10),
  todayMinutes: 0,
  timerMode: "1500", // seconds string or "free"
  timerSeconds: 1500,
  timerRunning: false,
  timerInterval: null,
  currentCard: null,
  activeInterviewIdx: 0,
  recognition: null,
  isRecording: false,
  recordingStartMs: 0,
};

// --- LocalStorage Persistence & Backup ---
function loadPersistedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved.activeTrackId) state.activeTrackId = saved.activeTrackId;
    if (saved.srs) state.srs = saved.srs;
    if (saved.customCards) state.customCards = saved.customCards;
    if (saved.watchWords) state.watchWords = saved.watchWords;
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
        customCards: state.customCards,
        watchWords: state.watchWords,
        todayDate: state.todayDate,
        todayMinutes: state.todayMinutes,
      })
    );
  } catch (err) {
    console.warn("No se pudo guardar en localStorage:", err);
  }
}

function exportBackupJSON() {
  const payload = localStorage.getItem(STORAGE_KEY) || "{}";
  const blob = new Blob([payload], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `polyglot-os-backup-${state.todayDate}.json`;
  a.click();
}

function importBackupJSON(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
      loadPersistedState();
      updateTimerUI();
      renderNextCard();
      alert("Backup importado correctamente.");
    } catch {
      alert("El archivo JSON no es válido.");
    }
  };
  reader.readAsText(file);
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
  renderInterviewWorkspace();
  renderReadingsSidebar();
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
  if (!state.srs[state.activeTrackId]) state.srs[state.activeTrackId] = {};
  return state.srs[state.activeTrackId];
}

function getAllVocab() {
  const base = state.content.vocabulary || [];
  const custom = state.customCards[state.activeTrackId] || [];
  return [...custom, ...base];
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
  const vocab = getAllVocab();
  const trackSRS = getTrackSRS();
  const now = Date.now();

  const dueCards = vocab.filter((c) => !trackSRS[c.id] || trackSRS[c.id].nextReview <= now);
  const masteredCount = vocab.filter((c) => (trackSRS[c.id]?.repetitions || 0) >= 2).length;
  document.getElementById("srsDueCount").textContent = dueCards.length;
  document.getElementById("srsMasteredCount").textContent = masteredCount;

  const card = dueCards[0] || vocab[0] || null;
  state.currentCard = card;

  document.getElementById("cardAnswerBlock").classList.add("hidden");
  document.getElementById("srsRatingButtons").classList.add("hidden");
  document.getElementById("revealAnswerBtn").classList.remove("hidden");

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

// --- Entrevistas Tech + Web Speech API ---
function renderInterviewWorkspace() {
  const items = state.content.interviews || [];
  const select = document.getElementById("interviewSelect");
  select.innerHTML = items
    .map((item, idx) => `<option value="${idx}">${idx + 1}. [${item.type}] ${item.question.slice(0, 48)}...</option>`)
    .join("");
  select.value = state.activeInterviewIdx;

  const item = items[state.activeInterviewIdx];
  if (!item) return;

  document.getElementById("interviewType").textContent = item.type;
  document.getElementById("interviewQuestion").textContent = item.question;
  document.getElementById("interviewKeyPoints").innerHTML = (item.key_points || [])
    .map((kp) => `<li>${kp}</li>`)
    .join("");
  document.getElementById("interviewModelAnswer").textContent = item.model_answer || "";
  document.getElementById("speechTranscript").value = "";
  updateSpeechMetrics("");
}

function updateSpeechMetrics(transcript) {
  const items = state.content.interviews || [];
  const item = items[state.activeInterviewIdx];
  const words = transcript.trim() ? transcript.trim().split(/\s+/) : [];
  document.getElementById("wordCountDisplay").textContent = words.length;

  const elapsedMin = state.recordingStartMs ? Math.max(0.1, (Date.now() - state.recordingStartMs) / 60000) : 1;
  const wpm = words.length ? Math.round(words.length / elapsedMin) : 0;
  document.getElementById("wpmDisplay").textContent = `${wpm} WPM`;

  const keywords = item?.target_keywords || [];
  const lower = transcript.toLowerCase();
  let hits = 0;
  const chipsHtml = keywords
    .map((kw) => {
      const matched = lower.includes(kw.toLowerCase());
      if (matched) hits += 1;
      return `<span class="keyword-chip ${matched ? "hit" : ""}">${kw}</span>`;
    })
    .join("");

  document.getElementById("keywordsHitDisplay").textContent = `${hits}/${keywords.length}`;
  document.getElementById("keywordsChips").innerHTML = chipsHtml;
}

function toggleSpeechRecording() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const statusEl = document.getElementById("speechStatus");
  const btn = document.getElementById("recordToggleBtn");

  if (!SpeechRecognition) {
    statusEl.textContent = "Web Speech API no soportada en este navegador (usa Microsoft Edge).";
    return;
  }

  if (state.isRecording && state.recognition) {
    state.recognition.stop();
    state.isRecording = false;
    btn.textContent = "Grabar respuesta (Mic)";
    statusEl.textContent = "Grabación finalizada.";
    return;
  }

  const recognition = new SpeechRecognition();
  recognition.lang = "en-US";
  recognition.continuous = true;
  recognition.interimResults = true;

  state.recognition = recognition;
  state.isRecording = true;
  state.recordingStartMs = Date.now();
  btn.textContent = "Detener grabación";
  statusEl.textContent = "Escuchando en inglés (en-US)...";

  recognition.onresult = (event) => {
    let fullText = "";
    for (let i = 0; i < event.results.length; i++) {
      fullText += event.results[i][0].transcript + " ";
    }
    document.getElementById("speechTranscript").value = fullText.trim();
    updateSpeechMetrics(fullText);
  };

  recognition.onerror = (e) => {
    statusEl.textContent = `Error de micrófono: ${e.error}`;
    state.isRecording = false;
    btn.textContent = "Grabar respuesta (Mic)";
  };

  recognition.start();
}

// --- Lectura & Extractor de URLs + Click-to-Anki ---
function renderReadingsSidebar() {
  const items = state.content.readings || [];
  const list = document.getElementById("readingsList");
  list.innerHTML = items
    .map(
      (item, idx) => `
      <button class="reading-item" data-idx="${idx}">
        <span class="pill">${item.level || "C1"}</span>
        <div style="font-weight: 600; margin-top: 6px;">${item.title}</div>
        <div class="muted" style="font-size: 0.8rem;">${item.summary || ""}</div>
      </button>`
    )
    .join("");

  list.querySelectorAll(".reading-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = items[Number(btn.dataset.idx)];
      renderArticleReader(item.title, item.paragraphs || [item.summary], `${item.level || "C1"} • Curado`, item.questions || []);
    });
  });

  if (items[0]) {
    renderArticleReader(items[0].title, items[0].paragraphs || [items[0].summary], `${items[0].level || "C1"} • Curado`, items[0].questions || []);
  }
}

function renderArticleReader(title, paragraphs, metaLabel, questions = []) {
  document.getElementById("readerTitle").textContent = title;
  document.getElementById("readerMeta").textContent = metaLabel;
  const container = document.getElementById("readerParagraphs");
  const watchList = (state.watchWords[state.activeTrackId] || []).map((w) => w.toLowerCase());

  container.innerHTML = paragraphs
    .map((p, idx) => {
      const tokens = p
        .split(/(\s+)/)
        .map((tok) => {
          if (!/^[A-Za-z'-]{3,}$/.test(tok)) return tok;
          const clean = tok.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "").toLowerCase();
          const cls = watchList.includes(clean) ? "word-token word-yellow" : "word-token";
          return `<span class="${cls}" data-word="${tok}">${tok}</span>`;
        })
        .join("");
      return `
        <div class="reader-paragraph">
          <p>${tokens}</p>
          <button class="btn btn-secondary btn-sm speak-para-btn" data-idx="${idx}">TTS</button>
        </div>`;
    })
    .join("");

  container.querySelectorAll(".speak-para-btn").forEach((btn) => {
    btn.addEventListener("click", () => speakText(paragraphs[Number(btn.dataset.idx)]));
  });

  container.querySelectorAll(".word-token").forEach((span) => {
    span.addEventListener("click", () => openWordPopover(span.dataset.word));
  });

  renderComprehensionQuestions(questions);
}

function openWordPopover(rawWord) {
  const clean = rawWord.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "");
  if (!clean) return;
  state.selectedWord = clean;
  state.selectedWordData = null;

  document.getElementById("popoverWordTitle").textContent = clean;
  document.getElementById("popoverDefineBox").classList.add("hidden");
  document.getElementById("wordPopover").classList.remove("hidden");
}

function markWordYellow() {
  const word = state.selectedWord;
  if (!word) return;
  if (!state.watchWords[state.activeTrackId]) state.watchWords[state.activeTrackId] = [];
  const list = state.watchWords[state.activeTrackId];
  if (!list.some((w) => w.toLowerCase() === word.toLowerCase())) {
    list.push(word);
    savePersistedState();
  }
  document.querySelectorAll(".word-token").forEach((el) => {
    const clean = el.dataset.word.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "").toLowerCase();
    if (clean === word.toLowerCase()) el.classList.add("word-yellow");
  });
  document.getElementById("wordPopover").classList.add("hidden");
}

async function defineWordRed() {
  const word = state.selectedWord;
  if (!word) return;
  const box = document.getElementById("popoverDefineBox");
  box.classList.remove("hidden");
  document.getElementById("popoverPhonetic").textContent = "Consultando diccionario...";
  document.getElementById("popoverDefInput").value = "";
  document.getElementById("popoverExample").textContent = "";

  try {
    const res = await fetch(`/api/define?word=${encodeURIComponent(word)}`);
    const data = await res.json();
    state.selectedWordData = data;
    document.getElementById("popoverPhonetic").textContent = `${data.phonetic || ""} ${data.partOfSpeech ? `(${data.partOfSpeech})` : ""}`.trim();
    document.getElementById("popoverDefInput").value = data.definition || "";
    document.getElementById("popoverExample").textContent = data.example ? `Ej: "${data.example}"` : "";
  } catch {
    document.getElementById("popoverPhonetic").textContent = "Error consultando diccionario";
  }
}

function sendPopoverWordToAnki() {
  const word = state.selectedWord;
  if (!word) return;
  const customDef = document.getElementById("popoverDefInput").value.trim() || "Palabra capturada durante lectura técnica.";
  const data = state.selectedWordData || {};
  saveWordToAnki(word, data.phonetic || "Reading Capture", customDef, data.example || `Review "${word}" in context.`);
  document.getElementById("wordPopover").classList.add("hidden");
}

function renderComprehensionQuestions(questions) {
  const section = document.getElementById("comprehensionSection");
  const container = document.getElementById("comprehensionQuestions");
  if (!questions || !questions.length) {
    section.classList.add("hidden");
    container.innerHTML = "";
    return;
  }

  section.classList.remove("hidden");
  container.innerHTML = questions
    .map(
      (q, idx) => `
      <div class="comp-item" data-qidx="${idx}">
        <p style="font-weight: 600; margin-bottom: 8px;">${idx + 1}. ${q.question}</p>
        <textarea class="transcript-box comp-input" rows="3" placeholder="Escribe tu respuesta en inglés (C1)..."></textarea>
        <button class="btn btn-primary btn-sm comp-eval-btn" data-idx="${idx}">Evaluar respuesta</button>
        <div class="comp-feedback hidden" id="compFeedback-${idx}"></div>
      </div>`
    )
    .join("");

  container.querySelectorAll(".comp-eval-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.idx);
      const itemEl = container.querySelector(`.comp-item[data-qidx="${idx}"]`);
      const answer = itemEl.querySelector(".comp-input").value;
      evaluateWritingC1(questions[idx], answer, idx);
    });
  });
}

function evaluateWritingC1(q, answer, idx) {
  const lower = answer.toLowerCase();
  const concepts = q.expected_concepts || [];
  const covered = concepts.filter((c) => lower.includes(c.toLowerCase()));
  const missed = concepts.filter((c) => !lower.includes(c.toLowerCase()));

  const c1Markers = ["however", "whereas", "therefore", "consequently", "moreover", "trade-off", "resilient", "ensures", "allows", "prevents", "because", "although"];
  const usedC1 = c1Markers.filter((m) => lower.includes(m));

  const fb = document.getElementById(`compFeedback-${idx}`);
  fb.classList.remove("hidden");
  fb.innerHTML = `
    <p><strong>Precisión conceptual:</strong> ${covered.length}/${concepts.length} conceptos cubiertos
      ${covered.length ? `(<span style="color: var(--success)">${covered.join(", ")}</span>)` : ""}
      ${missed.length ? `• Faltaron: <span style="color: var(--danger)">${missed.join(", ")}</span>` : ""}
    </p>
    <p style="margin-top: 6px;"><strong>Nivel C1:</strong> ${usedC1.length ? `Conectores/vocabulario avanzado detectado: <em>${usedC1.join(", ")}</em>` : "Intenta usar conectores C1 (e.g. <em>whereas, therefore, ensures</em>)."}</p>
    <div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--border);">
      <strong>Respuesta Modelo C1:</strong>
      <p class="muted" style="margin: 4px 0 8px;">${q.model_answer_c1}</p>
      <button class="btn btn-secondary btn-sm comp-tts-btn">Escuchar Modelo (TTS)</button>
    </div>
  `;
  fb.querySelector(".comp-tts-btn").addEventListener("click", () => speakText(q.model_answer_c1));
}

function saveWordToAnki(rawWord, phonetic = "Reading Capture", definition = "Palabra capturada durante lectura técnica.", example = "") {
  const clean = rawWord.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "");
  if (!clean) return;
  if (!state.customCards[state.activeTrackId]) state.customCards[state.activeTrackId] = [];

  const exists = getAllVocab().some((c) => c.term.toLowerCase() === clean.toLowerCase());
  if (!exists) {
    state.customCards[state.activeTrackId].unshift({
      id: `custom-${Date.now()}`,
      term: clean,
      phonetic,
      category: "Reading Capture",
      definition,
      example: example || `Review "${clean}" in context.`,
    });
    savePersistedState();
    renderNextCard();
  }

  const toast = document.getElementById("toastSavedWord");
  toast.textContent = `"${clean}" en Anki`;
  toast.classList.remove("hidden");
  setTimeout(() => toast.classList.add("hidden"), 2000);
}

async function handleUrlExtract(e) {
  e.preventDefault();
  const url = document.getElementById("urlInput").value.trim();
  if (!url) return;

  document.getElementById("readerMeta").textContent = "Extrayendo...";
  try {
    const res = await fetch("/api/extract-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    if (!res.ok) throw new Error("Error extrayendo URL");
    const data = await res.json();
    renderArticleReader(data.title, data.paragraphs, `${data.word_count} palabras • ~${data.reading_time_min} min`);
  } catch (err) {
    alert("No se pudo extraer la URL. Verifica que sea pública.");
    document.getElementById("readerMeta").textContent = "Error al extraer";
  }
}

// --- Adaptive Timer ---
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
    if (state.timerMode === "free") {
      state.timerSeconds += 1;
      if (state.timerSeconds % 60 === 0) {
        state.todayMinutes += 1;
        savePersistedState();
      }
      updateTimerUI();
    } else if (state.timerSeconds > 0) {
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
  state.timerSeconds = state.timerMode === "free" ? 0 : Number(state.timerMode);
  document.getElementById("timerToggleBtn").textContent = "Iniciar";
  updateTimerUI();
}

// --- Event Listeners & Init ---
function setupEvents() {
  document.getElementById("trackSelect").addEventListener("change", (e) => loadTrackContent(e.target.value));

  document.getElementById("timerPresetSelect").addEventListener("change", (e) => {
    state.timerMode = e.target.value;
    resetTimer();
  });
  document.getElementById("timerToggleBtn").addEventListener("click", toggleTimer);
  document.getElementById("timerResetBtn").addEventListener("click", resetTimer);

  document.getElementById("exportBackupBtn").addEventListener("click", exportBackupJSON);
  document.getElementById("importBackupBtn").addEventListener("click", () => document.getElementById("importBackupInput").click());
  document.getElementById("importBackupInput").addEventListener("change", (e) => importBackupJSON(e.target.files[0]));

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

  document.getElementById("interviewSelect").addEventListener("change", (e) => {
    state.activeInterviewIdx = Number(e.target.value);
    renderInterviewWorkspace();
  });
  document.getElementById("interviewSpeakQuestionBtn").addEventListener("click", () => {
    const item = (state.content.interviews || [])[state.activeInterviewIdx];
    if (item) speakText(item.question);
  });
  document.getElementById("interviewSpeakModelBtn").addEventListener("click", () => {
    const item = (state.content.interviews || [])[state.activeInterviewIdx];
    if (item) speakText(item.model_answer);
  });
  document.getElementById("recordToggleBtn").addEventListener("click", toggleSpeechRecording);
  document.getElementById("speechTranscript").addEventListener("input", (e) => updateSpeechMetrics(e.target.value));

  document.getElementById("urlExtractForm").addEventListener("submit", handleUrlExtract);

  document.getElementById("popoverCloseBtn").addEventListener("click", () => {
    document.getElementById("wordPopover").classList.add("hidden");
  });
  document.getElementById("popoverYellowBtn").addEventListener("click", markWordYellow);
  document.getElementById("popoverRedBtn").addEventListener("click", defineWordRed);
  document.getElementById("popoverSendAnkiBtn").addEventListener("click", sendPopoverWordToAnki);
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
