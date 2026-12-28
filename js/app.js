(() => {
  const STATE = {
    lang: 'en',
    demoData: null,
    pageIndex: 0,
    activeWordIdx: -1,
    isPlaying: false,
    rafId: null,
    peekTimer: null,
  };

  const audio = new Audio();
  audio.preload = 'metadata';

  const els = {
    langButtons: () => document.querySelectorAll('[data-set-lang]'),
    mascot: document.getElementById('hero-mascot'),
    mascotBubble: document.getElementById('mascot-bubble'),
    demoShell: document.getElementById('demo-shell'),
    demoTitle: document.getElementById('demo-title'),
    demoSub: document.getElementById('demo-sub'),
    demoImage: document.getElementById('demo-image'),
    demoPageBadge: document.getElementById('demo-page-badge'),
    demoMoodBadge: document.getElementById('demo-mood-badge'),
    demoTextBox: document.getElementById('demo-text-box'),
    demoProgress: document.getElementById('demo-progress'),
    demoProgressFill: document.getElementById('demo-progress-fill'),
    demoTimeCur: document.getElementById('demo-time-cur'),
    demoTimeTotal: document.getElementById('demo-time-total'),
    demoPrev: document.getElementById('demo-prev'),
    demoPlay: document.getElementById('demo-play'),
    demoNext: document.getElementById('demo-next'),
    demoStatus: document.getElementById('demo-status'),
    peekerBtn: document.getElementById('peeker-btn'),
    peekerBubble: document.getElementById('peeker-bubble'),
    galleryPhoneImg: document.getElementById('hero-phone-img'),
  };

  function fmtTime(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function currentEdition() {
    return STATE.demoData ? STATE.demoData[STATE.lang] : null;
  }

  function setStatus(msg) {
    if (els.demoStatus) els.demoStatus.textContent = msg;
  }

  function updateGlobalLanguage(lang) {
    STATE.lang = lang;
    els.langButtons().forEach(btn => {
      btn.classList.toggle('active', btn.dataset.setLang === lang);
    });

    // Update bilingual copy attributes if present
    document.querySelectorAll('[data-en][data-te]').forEach(node => {
      node.textContent = lang === 'te' ? node.dataset.te : node.dataset.en;
    });

    if (els.galleryPhoneImg) {
      els.galleryPhoneImg.src = lang === 'te'
        ? 'assets/captures/home_te.webp'
        : 'assets/captures/home_en.webp';
    }

    if (STATE.demoData) {
      const wasPlaying = STATE.isPlaying;
      stopPlayback(true);
      STATE.pageIndex = 0;
      STATE.activeWordIdx = -1;
      const ed = currentEdition();
      audio.src = ed.audioUrl;
      audio.load();
      renderDemoPage();
      updateProgressUI(0, ed.durationMs);
      setStatus(lang === 'te'
        ? 'పేజీలోని ఏ పదాన్నైనా నొక్కి ఆ చోటు నుంచి వినండి!'
        : 'Tap Play to hear full narration, or tap any word to jump right there!');
      if (wasPlaying) {
        togglePlay();
      }
    }
  }

  function renderDemoPage() {
    const ed = currentEdition();
    if (!ed || !els.demoTextBox) return;
    const page = ed.pages[STATE.pageIndex];
    const total = ed.pages.length;

    els.demoTitle.textContent = ed.title;
    els.demoSub.textContent = ed.subtitle;
    els.demoPageBadge.textContent = `${page.pageNumber} / ${total}`;
    els.demoShell.classList.toggle('night-mode', Boolean(page.isNightScene));
    els.demoMoodBadge.textContent = page.isNightScene
      ? (STATE.lang === 'te' ? 'నిద్రవేళ 🌙' : 'Bedtime 🌙')
      : (STATE.lang === 'te' ? 'పగటి వెలుగు ☀️' : 'Sunny Meadow ☀️');

    if (els.demoImage.getAttribute('src') !== page.image) {
      els.demoImage.style.opacity = '0.2';
      setTimeout(() => {
        els.demoImage.src = page.image;
        els.demoImage.style.opacity = '1';
      }, 140);
    }

    els.demoPrev.disabled = STATE.pageIndex === 0;
    els.demoNext.disabled = STATE.pageIndex >= total - 1;

    const tokens = page.text.split(/\s+/);
    els.demoTextBox.innerHTML = '';
    tokens.forEach((tok, offset) => {
      const wordIdx = page.wordStart + offset;
      const span = document.createElement('span');
      span.className = 'demo-word';
      if (wordIdx === STATE.activeWordIdx) span.classList.add('active');
      span.textContent = tok;
      span.dataset.wordIdx = String(wordIdx);
      span.addEventListener('click', () => seekToWord(wordIdx));
      els.demoTextBox.appendChild(span);
      if (offset < tokens.length - 1) {
        els.demoTextBox.appendChild(document.createTextNode(' '));
      }
    });

    if (els.peekerBubble) {
      els.peekerBubble.textContent = ed.peekerMessage;
    }
  }

  function highlightActiveWord(idx) {
    if (idx === STATE.activeWordIdx) return;
    STATE.activeWordIdx = idx;
    const prev = els.demoTextBox.querySelector('.demo-word.active');
    if (prev) prev.classList.remove('active');
    if (idx >= 0) {
      const next = els.demoTextBox.querySelector(`.demo-word[data-word-idx="${idx}"]`);
      if (next) next.classList.add('active');
    }
  }

  function updateProgressUI(curMs, totalMs) {
    const pct = totalMs > 0 ? Math.min(100, (curMs / totalMs) * 100) : 0;
    if (els.demoProgressFill) els.demoProgressFill.style.width = `${pct}%`;
    if (els.demoTimeCur) els.demoTimeCur.textContent = fmtTime(curMs);
    if (els.demoTimeTotal) els.demoTimeTotal.textContent = fmtTime(totalMs);
  }

  function findWordIndexAtMs(words, ms) {
    let lo = 0;
    let hi = words.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (words[mid].s <= ms) {
        found = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return found;
  }

  function syncLoop() {
    if (!STATE.isPlaying) return;
    const ed = currentEdition();
    if (!ed) return;
    const ms = audio.currentTime * 1000;
    updateProgressUI(ms, ed.durationMs);

    const wIdx = findWordIndexAtMs(ed.words, ms);
    if (wIdx >= 0) {
      const targetPage = ed.pages.findIndex(p => wIdx >= p.wordStart && wIdx < p.wordEnd);
      if (targetPage >= 0 && targetPage !== STATE.pageIndex) {
        STATE.pageIndex = targetPage;
        renderDemoPage();
      }
      highlightActiveWord(wIdx);
    }
    STATE.rafId = requestAnimationFrame(syncLoop);
  }

  function startPlayback() {
    const ed = currentEdition();
    if (!ed) return;
    if (!audio.src || !audio.src.includes(ed.audioUrl)) {
      audio.src = ed.audioUrl;
    }
    setStatus(STATE.lang === 'te' ? 'కథ ఆడియో లోడ్ అవుతోంది...' : 'Streaming narration from Cloudflare R2...');
    audio.play().then(() => {
      STATE.isPlaying = true;
      els.demoPlay.textContent = '❚❚';
      els.demoPlay.setAttribute('aria-label', 'Pause narration');
      setStatus(STATE.lang === 'te' ? 'వింటూ ఆనందించండి! ఏ పదాన్నైనా నొక్కి మార్చవచ్చు.' : 'Now playing · tap any word to jump straight there.');
      cancelAnimationFrame(STATE.rafId);
      syncLoop();
    }).catch(() => {
      STATE.isPlaying = false;
      els.demoPlay.textContent = '▶';
      setStatus(STATE.lang === 'te'
        ? 'ఆడియో ప్లే కాలేదు. మళ్లీ నొక్కి ప్రయత్నించండి.'
        : 'Could not start audio automatically. Tap Play to listen!');
    });
  }

  function stopPlayback(silent = false) {
    audio.pause();
    STATE.isPlaying = false;
    cancelAnimationFrame(STATE.rafId);
    if (els.demoPlay) {
      els.demoPlay.textContent = '▶';
      els.demoPlay.setAttribute('aria-label', 'Play narration');
    }
    if (!silent) {
      setStatus(STATE.lang === 'te' ? 'ఆగింది · కొనసాగించడానికి ప్లే నొక్కండి.' : 'Paused · tap Play to continue.');
    }
  }

  function togglePlay() {
    if (STATE.isPlaying) {
      stopPlayback();
    } else {
      startPlayback();
    }
  }

  function seekToWord(wordIdx) {
    const ed = currentEdition();
    if (!ed || wordIdx < 0 || wordIdx >= ed.words.length) return;
    const ms = ed.words[wordIdx].s;
    const targetPage = ed.pages.findIndex(p => wordIdx >= p.wordStart && wordIdx < p.wordEnd);
    if (targetPage >= 0 && targetPage !== STATE.pageIndex) {
      STATE.pageIndex = targetPage;
      renderDemoPage();
    }
    highlightActiveWord(wordIdx);
    updateProgressUI(ms, ed.durationMs);
    if (!audio.src || !audio.src.includes(ed.audioUrl)) {
      audio.src = ed.audioUrl;
    }
    audio.currentTime = Math.max(0, ms / 1000);
    if (!STATE.isPlaying) startPlayback();
  }

  function changePage(delta) {
    const ed = currentEdition();
    if (!ed) return;
    const next = Math.max(0, Math.min(ed.pages.length - 1, STATE.pageIndex + delta));
    if (next === STATE.pageIndex) return;
    STATE.pageIndex = next;
    const page = ed.pages[next];
    STATE.activeWordIdx = page.wordStart;
    renderDemoPage();
    const startMs = ed.words[page.wordStart]?.s || 0;
    updateProgressUI(startMs, ed.durationMs);
    if (audio.readyState > 0) {
      audio.currentTime = startMs / 1000;
    }
  }

  function triggerPeek(showBubble = true) {
    if (!els.peekerBtn) return;
    els.peekerBtn.classList.add('peek-in');
    if (showBubble && els.peekerBubble) {
      els.peekerBubble.classList.add('show');
    }
    clearTimeout(STATE.peekTimer);
    STATE.peekTimer = setTimeout(() => {
      els.peekerBtn.classList.remove('peek-in');
      if (els.peekerBubble) els.peekerBubble.classList.remove('show');
    }, showBubble ? 3800 : 3200);
  }

  function wireEvents() {
    els.langButtons().forEach(btn => {
      btn.addEventListener('click', () => updateGlobalLanguage(btn.dataset.setLang));
    });

    if (els.mascot && els.mascotBubble) {
      let bTimer;
      els.mascot.addEventListener('click', () => {
        els.mascotBubble.textContent = STATE.lang === 'te'
          ? 'హాయ్ చిన్నారి! ఒక కథ విందామా? ✨'
          : 'Hi, little dreamer! Ready for a story? ✨';
        els.mascotBubble.classList.add('show');
        clearTimeout(bTimer);
        bTimer = setTimeout(() => els.mascotBubble.classList.remove('show'), 2800);
      });
    }

    if (els.demoPlay) els.demoPlay.addEventListener('click', togglePlay);
    if (els.demoPrev) els.demoPrev.addEventListener('click', () => changePage(-1));
    if (els.demoNext) els.demoNext.addEventListener('click', () => changePage(1));
    if (els.peekerBtn) els.peekerBtn.addEventListener('click', () => triggerPeek(true));

    if (els.demoProgress) {
      els.demoProgress.addEventListener('click', (e) => {
        const ed = currentEdition();
        if (!ed) return;
        const rect = els.demoProgress.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const ms = ratio * ed.durationMs;
        if (!audio.src || !audio.src.includes(ed.audioUrl)) {
          audio.src = ed.audioUrl;
        }
        audio.currentTime = ms / 1000;
        const wIdx = findWordIndexAtMs(ed.words, ms);
        if (wIdx >= 0) {
          const targetPage = ed.pages.findIndex(p => wIdx >= p.wordStart && wIdx < p.wordEnd);
          if (targetPage >= 0) STATE.pageIndex = targetPage;
          renderDemoPage();
          highlightActiveWord(wIdx);
        }
        updateProgressUI(ms, ed.durationMs);
      });
    }

    audio.addEventListener('ended', () => {
      stopPlayback(true);
      setStatus(STATE.lang === 'te'
        ? 'కథ పూర్తయింది! తీయని కలలు ✨'
        : 'The End! Sweet dreams, little dreamer ✨');
      triggerPeek(true);
    });

    // Periodically peek the friendly tortoise
    setInterval(() => {
      if (els.peekerBtn && !els.peekerBtn.classList.contains('peek-in')) {
        triggerPeek(false);
      }
    }, 9500);
  }

  async function init() {
    wireEvents();
    if (!els.demoShell) return;
    try {
      const res = await fetch('data/tortoise_and_hare_demo.json');
      STATE.demoData = await res.json();
      const ed = currentEdition();
      audio.src = ed.audioUrl;
      renderDemoPage();
      updateProgressUI(0, ed.durationMs);
      setTimeout(() => triggerPeek(true), 1200);
    } catch {
      setStatus('Unable to load demo data. Please refresh the page.');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
