const API = "https://api.alquran.cloud/v1";
const AUDIO_BASE = "https://cdn.mp3quran.net/audio/mahmoud-husary/r1/";
const LOCAL_AUDIO_DIR = "./audio/";
const audio = document.getElementById("audio");
const list = document.getElementById("surahList");
const statusEl = document.getElementById("status");
const searchInput = document.getElementById("search");
const searchResultsEl = document.getElementById("searchResults");
const readingSection = document.getElementById("readingSection");
const langDropdown = document.getElementById("langDropdown");
const langTrigger = document.getElementById("langTrigger");
const langMenu = document.getElementById("langMenu");
const currentLangFlag = document.getElementById("currentLangFlag");
const currentLangName = document.getElementById("currentLangName");

let lang = getSavedLang();
let selected = 1;
let surahs = SURAHS.map((item, i) => ({ number: i + 1, ...item }));
let ayahTimings = [];
let currentAyah = 1;
let verseCount = 0;
let verseMode = false;
let versesLoaded = false;
let currentBlobUrl = null;
let savedSurahs = new Set();
let readingPositions = loadReadingPositions();

const pad = n => String(n).padStart(3, "0");
function remoteAudioUrl(n) { return AUDIO_BASE + pad(n) + ".mp3"; }
function localAudioUrl(n) { return LOCAL_AUDIO_DIR + pad(n) + ".mp3"; }
function setStatus(msg) { statusEl.textContent = msg; }
function surahLabel(n) { return getSurahName(n, lang, true); }

function loadReadingPositions() {
  try {
    const raw = localStorage.getItem("husary-last-ayahs");
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (e) {
    return {};
  }
}

function saveReadingPosition(surahNum, ayahNum) {
  const n = Number(ayahNum);
  if (!Number.isInteger(n) || n < 1) return;
  readingPositions[String(surahNum)] = n;
  try {
    localStorage.setItem("husary-last-ayahs", JSON.stringify(readingPositions));
  } catch (e) {}
}

function getLastReadAyah(surahNum) {
  const saved = Number(readingPositions[String(surahNum)]);
  return Number.isInteger(saved) && saved >= 1 ? saved : 1;
}

function renderLangSelector() {
  const activeObj = LANG_OPTIONS.find(o => o.code === lang) || LANG_OPTIONS[0];
  currentLangFlag.innerHTML = activeObj.flagSvg;
  currentLangName.textContent = activeObj.label;

  langMenu.innerHTML = "";
  LANG_OPTIONS.forEach(opt => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lang-option" + (opt.code === lang ? " active" : "");
    btn.setAttribute("role", "option");
    btn.setAttribute("aria-selected", opt.code === lang ? "true" : "false");
    btn.innerHTML = `<span class="flag-box">${opt.flagSvg}</span><span>${opt.label}</span>`;
    btn.onclick = () => {
      lang = opt.code;
      setSavedLang(lang);
      closeLangMenu();
      applyLanguageUI();
    };
    li.appendChild(btn);
    langMenu.appendChild(li);
  });
}

function closeLangMenu() {
  langMenu.hidden = true;
  langTrigger.setAttribute("aria-expanded", "false");
}

langTrigger.onclick = (e) => {
  e.stopPropagation();
  const isOpen = !langMenu.hidden;
  langMenu.hidden = isOpen;
  langTrigger.setAttribute("aria-expanded", String(!isOpen));
};

document.addEventListener("click", (e) => {
  if (!langDropdown.contains(e.target)) closeLangMenu();
});

function applyLanguageUI() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  document.title = t(lang, "pageTitle");
  renderLangSelector();

  document.querySelectorAll("[data-i18n]").forEach(el => {
    const key = el.getAttribute("data-i18n");
    if (key === "chooseSurahPrompt" && versesLoaded) return;
    if (key === "loadingSurahs" && list.children.length > 0 && !list.querySelector("p")) return;
    el.textContent = t(lang, key);
  });

  searchInput.placeholder = t(lang, "searchPlaceholder");
  document.getElementById("currentName").textContent = surahLabel(selected);
  document.getElementById("readTitle").textContent = t(lang, "surahPrefix") + surahLabel(selected);
  render(searchInput.value);
}

function getMatchingSurahs(filter = "") {
  const q = filter.trim().toLowerCase();
  if (!q) return surahs;
  return surahs.filter(s =>
    s.ar.includes(filter.trim()) ||
    s.en.toLowerCase().includes(q) ||
    s.bg.toLowerCase().includes(q) ||
    s.kmr.toLowerCase().includes(q) ||
    String(s.number).includes(q)
  );
}

function renderSearchQuickResults(filter = "") {
  const trimmed = filter.trim();
  searchResultsEl.innerHTML = "";
  if (!trimmed) return;

  const matches = getMatchingSurahs(trimmed).slice(0, 8);
  matches.forEach(s => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "search-hit" + (s.number === selected ? " active" : "");
    const displayName = s[lang] || s.ar;
    const savedAyah = getLastReadAyah(s.number);
    btn.innerHTML = `<span class="search-hit-num">${s.number}</span><span>${displayName}</span>${savedAyah > 1 ? `<span>· ${savedAyah}</span>` : ""}`;
    btn.onclick = () => selectSurahFromSearch(s.number);
    searchResultsEl.appendChild(btn);
  });
}

function render(filter = "") {
  const matches = getMatchingSurahs(filter);
  list.innerHTML = "";
  matches.forEach(s => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "surah" + (s.number === selected ? " active" : "");
    const place = (s.number === 1 || s.number === 9 || s.number >= 87)
      ? t(lang, "meccan")
      : t(lang, "medinan");
    const displayName = s[lang] || s.ar;
    const badge = savedSurahs.has(s.number) ? t(lang, "downloadedTag") : "";
    b.innerHTML = `<span class="num">${s.number}</span><span>${displayName}<br><small>${place}</small></span><span class="downloaded" id="d${s.number}">${badge}</span>`;
    b.onclick = () => choose(s.number, { restoreSavedAyah: true });
    list.appendChild(b);
  });
  renderSearchQuickResults(filter);
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("HusaryQuran", 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains("audio")) {
        req.result.createObjectStore("audio");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function hasLocalAudioFile(n) {
  try {
    const res = await fetch(localAudioUrl(n), { method: "HEAD" });
    if (!res.ok) return false;
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    return ct.includes("audio") || ct.includes("mpeg") || ct.includes("octet-stream") || (!ct.includes("text/html") && Number(res.headers.get("content-length") || 0) > 1000);
  } catch (e) {
    return false;
  }
}

async function refreshSavedSurahs() {
  try {
    const db = await openDb();
    const keys = await new Promise((resolve, reject) => {
      const tx = db.transaction("audio", "readonly");
      const r = tx.objectStore("audio").getAllKeys();
      r.onsuccess = () => resolve(r.result || []);
      r.onerror = () => reject(r.error);
    });
    const dbNums = keys
      .filter(k => typeof k === "string" && k.startsWith("husary-surah-"))
      .map(k => Number(k.replace("husary-surah-", "")));
    savedSurahs = new Set(dbNums);

    const checks = Array.from(new Set([selected, 1])).map(async n => {
      if (await hasLocalAudioFile(n)) savedSurahs.add(n);
    });
    await Promise.all(checks);
    render(searchInput.value);
  } catch (e) {}
}

async function getSavedAudio(n) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("audio", "readonly");
      const r = tx.objectStore("audio").get("husary-surah-" + n);
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => reject(r.error);
    });
  } catch (e) {
    return null;
  }
}

async function resolveAudioSource(n) {
  const saved = await getSavedAudio(n);
  if (saved) {
    currentBlobUrl = URL.createObjectURL(saved);
    return { src: currentBlobUrl, sourceType: "db" };
  }
  if (await hasLocalAudioFile(n)) {
    savedSurahs.add(n);
    return { src: localAudioUrl(n), sourceType: "local-file" };
  }
  return { src: remoteAudioUrl(n), sourceType: "remote" };
}

function highlightSavedAyah(n, shouldScroll = false) {
  const targetAyah = Math.max(1, Number(n) || 1);
  currentAyah = targetAyah;
  document.getElementById("ayahNumber").value = targetAyah;
  document.querySelectorAll(".ayah.current").forEach(el => el.classList.remove("current"));
  const el = document.getElementById("ayah-" + targetAyah);
  if (el) {
    el.classList.add("current");
    if (shouldScroll) {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }
}

async function choose(n, options = {}) {
  const { restoreSavedAyah = false, scrollToReading = false } = options;
  selected = n;
  verseMode = false;
  audio.pause();
  const label = surahLabel(n);
  const targetAyah = restoreSavedAyah ? getLastReadAyah(n) : 1;

  document.getElementById("currentName").textContent = label;
  document.getElementById("readTitle").textContent = t(lang, "surahPrefix") + label;
  document.getElementById("ayahNumber").value = targetAyah;

  if (currentBlobUrl) {
    URL.revokeObjectURL(currentBlobUrl);
    currentBlobUrl = null;
  }
  const resolved = await resolveAudioSource(n);
  audio.dataset.sourceType = resolved.sourceType;
  audio.src = resolved.src;
  audio.load();
  render(searchInput.value);
  setStatus(t(lang, "preparingSurah", label));

  if (scrollToReading && readingSection) {
    readingSection.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  await Promise.all([loadText(n, targetAyah, scrollToReading), loadTimings(n)]);
}

async function selectSurahFromSearch(n) {
  await choose(n, { restoreSavedAyah: true, scrollToReading: true });
}

async function loadText(n, focusAyah = 1, shouldScroll = false) {
  const box = document.getElementById("verses");
  versesLoaded = false;
  box.textContent = t(lang, "loadingVerses");
  try {
    const cacheKey = "husary-text-" + n;
    const cachedText = localStorage.getItem(cacheKey);
    let verses = cachedText ? JSON.parse(cachedText) : null;
    if (!Array.isArray(verses) || !verses.length) {
      const r = await fetch(`${API}/surah/${n}/quran-uthmani`);
      if (!r.ok) throw Error();
      const j = await r.json();
      verses = j.data.ayahs;
      try { localStorage.setItem(cacheKey, JSON.stringify(verses)); } catch (e) {}
    }
    verseCount = verses.length;
    versesLoaded = true;
    box.innerHTML = verses
      .map(a => `<span class="ayah" id="ayah-${a.numberInSurah}" data-ayah="${a.numberInSurah}">${a.text} <span class="ayahnum">۞ ${a.numberInSurah}</span> </span>`)
      .join("");

    box.querySelectorAll(".ayah").forEach(ayahEl => {
      ayahEl.addEventListener("click", () => {
        const ayahNum = Number(ayahEl.getAttribute("data-ayah"));
        if (ayahNum >= 1) {
          saveReadingPosition(selected, ayahNum);
          highlightSavedAyah(ayahNum, false);
        }
      });
    });

    const clampedAyah = Math.min(Math.max(1, Number(focusAyah) || 1), verseCount);
    saveReadingPosition(n, clampedAyah);
    highlightSavedAyah(clampedAyah, shouldScroll);
  } catch (e) {
    box.textContent = t(lang, "versesError");
    setStatus(t(lang, "textLoadFailedStatus"));
  }
}

async function loadTimings(n) {
  ayahTimings = [];
  const label = surahLabel(n);
  try {
    const key = "husary-timings-" + n;
    const cached = localStorage.getItem(key);
    if (cached) {
      ayahTimings = JSON.parse(cached);
      if (Array.isArray(ayahTimings) && ayahTimings.length) {
        setStatus(t(lang, "surahReady", label));
        return;
      }
    }
    const url = `https://api.mp3quran.net/v4/recitations/mahmoud-husary/r1/surahs/${n}/ayah-timings`;
    const r = await fetch(url);
    if (!r.ok) throw Error("timings unavailable");
    const j = await r.json();
    const raw = j.data?.ayahs || j.data?.timings || j.ayahs || j.timings || [];
    ayahTimings = raw
      .map(x => Array.isArray(x) ? x : [x.ayah ?? x.number, x.start_ms ?? x.startMs ?? x.start, x.end_ms ?? x.endMs ?? x.end])
      .filter(x => x.length >= 3)
      .map(x => [Number(x[0]), Number(x[1]), Number(x[2])]);
    if (!ayahTimings.length) throw Error("empty timings");
    try { localStorage.setItem(key, JSON.stringify(ayahTimings)); } catch (e) {}
    setStatus(t(lang, "surahReady", label));
  } catch (e) {
    ayahTimings = [];
    setStatus(t(lang, "timingsUnavailable"));
  }
}

function markAyah(n) {
  saveReadingPosition(selected, n);
  highlightSavedAyah(n, true);
}

async function startFromAyah() {
  const n = Number(document.getElementById("ayahNumber").value);
  if (!Number.isInteger(n) || n < 1 || (verseCount && n > verseCount)) {
    setStatus(t(lang, "invalidAyah"));
    return;
  }
  saveReadingPosition(selected, n);
  if (!ayahTimings.length) {
    highlightSavedAyah(n, true);
    setStatus(t(lang, "noTimingsForAyah"));
    return;
  }
  const timing = ayahTimings.find(x => x[0] === n);
  if (!timing) {
    setStatus(t(lang, "ayahTimingMissing"));
    return;
  }
  if (!audio.src) {
    const resolved = await resolveAudioSource(selected);
    audio.src = resolved.src;
  }
  verseMode = true;
  markAyah(n);
  audio.currentTime = timing[1] / 1000;
  try {
    await audio.play();
    setStatus(t(lang, "playingFromAyah", surahLabel(selected), n));
  } catch (e) {
    setStatus(t(lang, "pressPlayAfterLoad"));
  }
}

document.getElementById("playFromAyah").onclick = startFromAyah;
document.getElementById("pauseBtn").onclick = () => {
  audio.pause();
  verseMode = false;
  setStatus(t(lang, "paused"));
};
document.getElementById("playBtn").onclick = async () => {
  verseMode = false;
  if (!audio.src) {
    const resolved = await resolveAudioSource(selected);
    audio.src = resolved.src;
  }
  audio.currentTime = 0;
  audio.play().catch(() => setStatus(t(lang, "playError")));
};
document.getElementById("downloadBtn").onclick = async () => {
  const n = selected;
  const key = "husary-surah-" + n;
  setStatus(t(lang, "downloadingSurah"));
  try {
    const fetchTarget = (await hasLocalAudioFile(n)) ? localAudioUrl(n) : remoteAudioUrl(n);
    const response = await fetch(fetchTarget);
    if (!response.ok) throw Error();
    const blob = await response.blob();
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction("audio", "readwrite");
      tx.objectStore("audio").put(blob, key);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    if (currentBlobUrl) URL.revokeObjectURL(currentBlobUrl);
    currentBlobUrl = URL.createObjectURL(blob);
    audio.src = currentBlobUrl;
    audio.load();
    savedSurahs.add(n);
    setStatus(t(lang, "downloadedSuccess", surahLabel(n)));
    render(searchInput.value);
  } catch (e) {
    setStatus(t(lang, "downloadFailed"));
  }
};

audio.addEventListener("error", async () => {
  if (audio.dataset.sourceType === "local-file") {
    audio.dataset.sourceType = "remote";
    audio.src = remoteAudioUrl(selected);
    audio.load();
  }
});

audio.addEventListener("timeupdate", () => {
  document.getElementById("progressBar").style.width = (audio.duration ? audio.currentTime / audio.duration * 100 : 0) + "%";
  if (ayahTimings.length) {
    const ms = audio.currentTime * 1000;
    const tItem = ayahTimings.find(x => ms >= x[1] && ms < x[2]);
    if (tItem && tItem[0] !== currentAyah) markAyah(tItem[0]);
  }
});

audio.addEventListener("ended", () => {
  verseMode = false;
  setStatus(t(lang, "surahEnded", surahLabel(selected)));
});

searchInput.addEventListener("input", e => render(e.target.value));
searchInput.addEventListener("keydown", e => {
  if (e.key === "Enter") {
    const matches = getMatchingSurahs(searchInput.value);
    if (matches.length > 0) {
      e.preventDefault();
      selectSurahFromSearch(matches[0].number);
    }
  }
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}

applyLanguageUI();
refreshSavedSurahs();
choose(1, { restoreSavedAyah: true, scrollToReading: false });
