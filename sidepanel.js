(function () {
  'use strict';

  var cache = {};
  var words = [];
  var dark  = false;

  // ── Theme ─────────────────────────────────────────────────────────
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : '');
    document.getElementById('themeToggle').setAttribute('aria-checked', dark ? 'true' : 'false');
  }
  // A user switch eases between looks (see ::view-transition in the CSS).
  // Without the API, or with reduced motion, it switches at once.
  function switchTheme() {
    var root = document.documentElement;
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || still) { applyTheme(); return; }
    var cls = dark ? 'to-dark' : 'to-light';
    root.classList.remove('to-dark', 'to-light');
    root.classList.add(cls);
    var t = document.startViewTransition(applyTheme);
    t.finished.finally(function () { root.classList.remove(cls); });
  }
  if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) dark = true;
  applyTheme();
  chrome.storage.local.get({ theme: '' }, function (data) {
    if (data.theme === 'dark' || data.theme === 'light') { dark = data.theme === 'dark'; applyTheme(); }
  });
  document.getElementById('themeToggle').addEventListener('click', function () {
    dark = !dark;
    switchTheme();
    chrome.storage.local.set({ theme: dark ? 'dark' : 'light' });
  });

  // ── Settings menu (⋯): theme lives here, out of the header ────────
  var btnMenu = document.getElementById('btnMenu');
  var menu    = document.getElementById('menu');
  var menuChangeKey = document.getElementById('menuChangeKey');
  var menuRemoveKey = document.getElementById('menuRemoveKey');
  var removeTimer = null;
  function resetRemove() {
    clearTimeout(removeTimer);
    menuRemoveKey.classList.remove('confirm');
    menuRemoveKey.textContent = 'Remove API key';
  }
  var menuClearWords = document.getElementById('menuClearWords');
  var clearSep = document.getElementById('clearSep');
  var clearTimer = null;
  function resetClear() {
    clearTimeout(clearTimer);
    menuClearWords.classList.remove('confirm');
    menuClearWords.textContent = 'Delete all words';
  }
  // byKey: opened from the keyboard (click with detail 0), so focus moves into the menu.
  // A mouse open leaves focus alone, so no focus ring flashes on the first item.
  function setMenu(open, byKey) {
    menu.hidden = !open;
    btnMenu.setAttribute('aria-expanded', open ? 'true' : 'false');
    resetRemove();
    resetClear();
    if (open) {
      // Nothing to delete with an empty list.
      menuClearWords.hidden = clearSep.hidden = !words.length;
      // With no key saved there is nothing to remove, and "change" is "add".
      chrome.storage.local.get({ claudeApiKey: '' }, function (d) {
        var has = !!(d.claudeApiKey && d.claudeApiKey.trim());
        menuChangeKey.textContent = has ? 'Change API key' : 'Add API key';
        menuRemoveKey.hidden = !has;
      });
      if (byKey) document.getElementById('themeToggle').focus();
    }
  }
  menuChangeKey.addEventListener('click', function (e) {
    var cancellable = menuChangeKey.textContent === 'Change API key';
    setMenu(false);
    restartOnboarding(cancellable, e.detail === 0);
  });
  // Removing asks once more in place: the first click arms it for 4 seconds.
  menuRemoveKey.addEventListener('click', function (e) {
    if (!menuRemoveKey.classList.contains('confirm')) {
      menuRemoveKey.classList.add('confirm');
      menuRemoveKey.textContent = 'Click again to remove';
      clearTimeout(removeTimer);
      removeTimer = setTimeout(resetRemove, 4000);
      return;
    }
    setMenu(false);
    var byKey = e.detail === 0;
    chrome.storage.local.set({ claudeApiKey: '' }, function () { restartOnboarding(false, byKey); });
  });
  // Deleting every word asks once more in place, like removing the key.
  menuClearWords.addEventListener('click', function () {
    if (!menuClearWords.classList.contains('confirm')) {
      menuClearWords.classList.add('confirm');
      menuClearWords.textContent = 'Click again to delete ' + (words.length === 1 ? '1 word' : 'all ' + words.length);
      clearTimeout(clearTimer);
      clearTimer = setTimeout(resetClear, 4000);
      return;
    }
    setMenu(false);
    clearAllWords();
  });
  btnMenu.addEventListener('click', function (e) { e.stopPropagation(); setMenu(menu.hidden, e.detail === 0); });
  menu.addEventListener('click', function (e) { e.stopPropagation(); });
  document.addEventListener('click', function () { if (!menu.hidden) setMenu(false); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !menu.hidden) { setMenu(false); btnMenu.focus(); }
  });

  // ── API key banner ────────────────────────────────────────────────
  var apiBanner  = document.getElementById('apiBanner');
  var apiInput   = document.getElementById('apiKeyInput');
  var apiSaveBtn = document.getElementById('apiKeySave');

  function showBanner() { apiBanner.className = 'api-banner show'; }
  function hideBanner() { apiBanner.className = 'api-banner'; }

  function checkAndShowBanner() {
    chrome.storage.local.get({ claudeApiKey: '' }, function (data) {
      if (!(data.claudeApiKey && data.claudeApiKey.trim())) showBanner();
      else hideBanner();
    });
  }

  apiSaveBtn.addEventListener('click', saveKey);
  apiInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') saveKey(); });

  function saveKey() {
    var key = (apiInput.value || '').trim();
    if (!key) return;
    chrome.runtime.sendMessage({ type: 'SS_SAVE_KEY', key: key }, function () {
      hideBanner();
      apiInput.value = '';
      // Give every card that failed another try with the new key.
      Object.keys(status).forEach(function (id) { if (status[id].error) delete status[id]; });
      render();
    });
  }

  // ── State ─────────────────────────────────────────────────────────
  // cache[word]   word-level lookup results (shared by every card with that word,
  //               and read by the Google Doc sync: translation/definition/pos)
  // cardInfo[id]  results that depend on the card's own sentence
  // status[id]    in-memory request state: { loading: true } or { error: CODE }
  var cardInfo = {};
  var status   = {};
  var moreOpen = {};   // ids of cards whose "More" section is open (not saved)
  var trShown  = {};   // ids of cards where "Show translation" was tapped (not saved)
  var folded   = {};   // ids of folded cards (saved as foldedIds)
  var exStatus = {};   // explanation requests, keyed "id|level": { loading } or { error }
  var noteEdit = {};   // card ids whose "your own meaning" field is open
  var svRefresh = {};  // words re-looked-up this session to get the Swedish rows
  var synced = {};     // syncedWords from the Google Doc sync: { day: { words: [...] } }

  // ── Language switch (EN/SV) ───────────────────────────────────────
  // One global switch in the header. EN: English translation and English
  // explanation alongside. SV: the explanation in simple Swedish only, with
  // the word's gloss kept and "Show translation" one tap away.
  // Stored as the old level values so saved explanations keep working:
  // EN = 'beginner', SV = 'intermediate'. 'advanced' is retired and reads as SV.
  var LEVELS = ['beginner', 'intermediate'];
  var level = 'beginner';
  function normLevel(l) { return l === 'intermediate' || l === 'advanced' ? 'intermediate' : 'beginner'; }
  function showsGloss() { return true; }
  function showsExplainEn() { return level === 'beginner'; }

  var langFlip = document.getElementById('langFlip');
  function applyLevel() {
    var sv = level === 'intermediate';
    langFlip.setAttribute('aria-checked', sv ? 'true' : 'false');
    document.body.classList.toggle('lang-sv', sv);
    document.querySelectorAll('.word-card').forEach(setFaces);
    // While the cards turn over, their height eases to the new side's height
    // (CSS: body.lang-flipping .fc-in), so the cards above and below glide
    // instead of jumping.
    if (applyLevel.ran) {
      document.body.classList.add('lang-flipping');
      clearTimeout(applyLevel.t);
      applyLevel.t = setTimeout(function () { document.body.classList.remove('lang-flipping'); }, 700);
    }
    applyLevel.ran = true;
    fitAll();
    // Redraw the underline under each example word as the cards land.
    document.body.classList.remove('landing'); void document.body.offsetWidth;
    document.body.classList.add('landing');
    updateEol();
  }
  langFlip.addEventListener('click', function () {
    setLevel(level === 'intermediate' ? 'beginner' : 'intermediate');
  });
  function setLevel(l) {
    if (LEVELS.indexOf(l) === -1 || l === level) return;
    answerCoach();
    level = l;
    trShown = {};
    applyLevel();
    chrome.storage.local.set({ level: level });
    render();
  }

  // ── Request queue ─────────────────────────────────────────────────
  // At most two requests at a time, so a level change on a long list does
  // not hit the API all at once.
  var queue = [], running = 0, MAX_RUNNING = 2;
  function enqueue(job) { queue.push(job); pump(); }
  function pump() {
    while (running < MAX_RUNNING && queue.length) {
      running++;
      queue.shift()(function () { running--; pump(); });
    }
  }

  function keyOf(w) { return w.text.toLowerCase(); }
  // How the word is written on its card: small letters (wordcase.js), but
  // names and abbreviations as the lookup writes them ("Stockholm", "SVT").
  // The lookup may only change the case, never the letters.
  function shownText(w, def) {
    var written = def && def.written;
    return written && written.toLocaleLowerCase('sv') === w.text.toLocaleLowerCase('sv') ? written : w.text;
  }

  // ── Fold ──────────────────────────────────────────────────────────
  // Chrome draws the side panel, so it can't have a handle of its own. Folding
  // closes it and leaves a slim handle on the right edge of web pages
  // (content.js); the handle opens the panel again. The background worker
  // holds this port: while it's open the panel is open, and when it drops
  // (fold button, Chrome's own close, closing the window) the handle shows.
  // The worker can be stopped while idle, which drops the port: ping it, and
  // connect again if it drops anyway.
  (function holdPort() {
    var port = chrome.runtime.connect({ name: 'ss-panel' });
    var ping = setInterval(function () { try { port.postMessage(1); } catch (e) {} }, 20000);
    port.onDisconnect.addListener(function () { clearInterval(ping); setTimeout(holdPort, 200); });
  })();
  var handleToggle = document.getElementById('handleToggle');
  chrome.storage.local.get({ showHandle: true }, function (d) {
    handleToggle.setAttribute('aria-checked', d.showHandle ? 'true' : 'false');
  });
  handleToggle.addEventListener('click', function () {
    var on = handleToggle.getAttribute('aria-checked') !== 'true';
    handleToggle.setAttribute('aria-checked', on ? 'true' : 'false');
    chrome.storage.local.set({ showHandle: on });
  });
  function foldPanel() {
    chrome.storage.local.set({ panelFolded: true, panelOpen: false }, function () {
      if (chrome.sidePanel && chrome.sidePanel.close) {
        chrome.windows.getCurrent(function (win) {
          var p = chrome.sidePanel.close({ windowId: win.id });
          if (p && p.catch) p.catch(function () { window.close(); });
        });
      } else {
        window.close();
      }
    });
  }
  document.getElementById('btnFold').addEventListener('click', foldPanel);
  // The page's edge tab (content.js) folds the panel too.
  chrome.runtime.onMessage.addListener(function (msg) {
    if (msg && msg.type === 'SS_FOLD_PANEL') foldPanel();
  });

  // When the page beside the panel shows its edge tab, the panel's own tab
  // steps aside so there's only one. Pages extensions can't reach (Chrome's
  // own pages, the Web Store, PDFs) keep the panel's tab.
  function checkEdgeTab() {
    if (!chrome.tabs || !chrome.tabs.query) return;
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var t = tabs && tabs[0];
      if (!t || t.id == null) { document.body.classList.remove('edge-tab'); return; }
      try {
        chrome.tabs.sendMessage(t.id, { type: 'SS_HAS_EDGE_TAB' }, function (yes) {
          void chrome.runtime.lastError;
          document.body.classList.toggle('edge-tab', yes === true);
        });
      } catch (e) { document.body.classList.remove('edge-tab'); }
    });
  }
  setTimeout(checkEdgeTab, 300);
  if (chrome.tabs && chrome.tabs.onActivated) chrome.tabs.onActivated.addListener(function () { setTimeout(checkEdgeTab, 150); });
  if (chrome.tabs && chrome.tabs.onUpdated) chrome.tabs.onUpdated.addListener(function (id, info) { if (info.status === 'complete') setTimeout(checkEdgeTab, 300); });
  chrome.storage.onChanged.addListener(function (c, area) { if (area === 'local' && (c.showHandle || c.panelOpen)) setTimeout(checkEdgeTab, 250); });

  // ── Load ──────────────────────────────────────────────────────────
  chrome.storage.local.get({ words: [], cache: {}, cardInfo: {}, level: 'beginner', onboarded: false, claudeApiKey: '', syncedWords: {}, foldedIds: [] }, function (data) {
    synced = data.syncedWords || {};
    words    = data.words || [];
    // Words saved before small letters were the rule keep their page casing
    // ("REGERINGSBILDNINGEN"); write them the dictionary way once.
    var recased = false;
    words = words.map(function (w) {
      var t = ssWordCase(w.text, w.context);
      if (t === w.text) return w;
      recased = true;
      return Object.assign({}, w, { text: t });
    });
    if (recased) chrome.storage.local.set({ words: words });
    cache    = data.cache || {};
    cardInfo = data.cardInfo || {};
    // Folded cards stay folded; ids of removed words are dropped.
    var ids = {};
    words.forEach(function (w) { ids[String(w.id)] = true; });
    (data.foldedIds || []).forEach(function (id) { if (ids[id]) folded[id] = true; });
    level    = normLevel(data.level);
    applyLevel();
    var hasKey = !!(data.claudeApiKey && data.claudeApiKey.trim());
    if (!data.onboarded && !hasKey) showOnboarding();
    else if (!data.onboarded) chrome.storage.local.set({ onboarded: true, coachDone: true }); // existing users skip it
    checkAndShowBanner();
    render();
  });

  // ── Onboarding ────────────────────────────────────────────────────
  // 1 Welcome (highlighter demo) → 2 Connect (key is checked) → 3 the real,
  // empty panel with the first-word tip and a coach mark on the EN/SV switch.
  var firstRun   = false;
  var ob         = document.getElementById('onboarding');
  var obScreens  = ob.querySelectorAll('.ob-screen');
  var obKey      = document.getElementById('obKey');
  var obCard     = document.getElementById('obCard');
  var obHelp     = document.getElementById('obHelp');
  var obConnect  = document.getElementById('obConnect');
  var coach      = document.getElementById('coach');
  var levelBar   = document.querySelector('.header');
  var keyOk      = false;
  var HELP_DEFAULT = obHelp.innerHTML;

  function showOnboarding() { ob.hidden = false; obStep(1); }

  // Welcome animation (Prickhopp): plays once each time the welcome shows and
  // holds on the lockup. Reduced motion shows the last frame. It follows the theme.
  var obMarkEl = document.getElementById('obMark');
  var obMarkAnim = null;
  var obMarkData = {};
  function obMarkTheme() { return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }
  function stopObMark() { if (obMarkAnim) { obMarkAnim.destroy(); obMarkAnim = null; } }
  function playObMark(atEnd) {
    stopObMark();
    if (!window.lottie || !obMarkEl) return;
    var theme = obMarkTheme();
    var still = atEnd || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    function start(data) {
      if (ob.hidden || ob.dataset.step !== '1' || theme !== obMarkTheme()) return;
      stopObMark();
      obMarkAnim = lottie.loadAnimation({ container: obMarkEl, renderer: 'svg', loop: false, autoplay: !still,
        animationData: JSON.parse(JSON.stringify(data)) });
      if (still) obMarkAnim.goToAndStop(data.op - 1, true);
    }
    if (obMarkData[theme]) { start(obMarkData[theme]); return; }
    fetch('assets/prickhopp-' + theme + '.json')
      .then(function (r) { return r.json(); })
      .then(function (data) { obMarkData[theme] = data; start(data); })
      .catch(function () { /* the hidden heading still names the screen */ });
  }
  // A theme change while the welcome is open swaps to the matching colours, on the lockup.
  new MutationObserver(function () {
    if (!ob.hidden && ob.dataset.step === '1') playObMark(true);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // From the ⋯ menu, with an empty key field. Change (cancellable: a key is
  // still saved) opens the key step; Remove starts again from the welcome.
  var obCancel = document.getElementById('obCancel');
  var obBack   = document.getElementById('obBack');
  function restartOnboarding(cancellable, byKey) {
    obKey.value = '';
    keyOk = false;
    setObState('', '');
    obConnect.textContent = 'Connect';
    obConnect.classList.remove('ready');
    obConnect.disabled = true;
    obCancel.hidden = !cancellable;
    ob.hidden = false;
    if (cancellable) {
      // Changing a key: straight to the key step, which puts the cursor in the
      // field. Cancel (top right) replaces Back, which would lead to the welcome.
      obBack.hidden = true;
      obStep(2);
    } else {
      obBack.hidden = false;
      obStep(1);
      if (byKey) setTimeout(function () { document.getElementById('obStart').focus(); }, 30);
    }
  }
  obCancel.addEventListener('click', function () {
    ob.hidden = true;
    obCancel.hidden = true;
    obBack.hidden = false;
    btnMenu.focus();
  });
  function obStep(n) {
    obScreens.forEach(function (sc) { sc.hidden = sc.dataset.step !== String(n); });
    ob.dataset.step = String(n);
    if (n === 1) playObMark(); else stopObMark();
    if (n === 2) setTimeout(function () { (keyOk ? obConnect : obKey).focus(); }, 30);
  }
  document.getElementById('obStart').addEventListener('click', function () { obStep(2); });
  document.getElementById('obBack').addEventListener('click', function () { obStep(1); });

  function setObState(state, help) {
    obCard.className = 'ob-card' + (state ? ' ' + state : '');
    obHelp.innerHTML = help || HELP_DEFAULT;
  }
  obKey.addEventListener('input', function () {
    keyOk = false;
    setObState('', '');
    obConnect.textContent = 'Connect';
    obConnect.classList.remove('ready');
    obConnect.disabled = !obKey.value.trim();
  });
  obKey.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !obConnect.disabled) obConnect.click(); });
  obConnect.addEventListener('click', function () {
    if (keyOk) { finishOnboarding(); return; }
    var key = obKey.value.trim();
    if (!key) return;
    obConnect.disabled = true;
    obConnect.textContent = 'Checking\u2026';
    setObState('checking', 'Checking your key\u2026');
    chrome.runtime.sendMessage({ type: 'SS_CHECK_KEY', key: key }, function (res) {
      res = res || { ok: false, error: 'unknown' };
      if (res.ok || res.error === 'unknown') {
        chrome.runtime.sendMessage({ type: 'SS_SAVE_KEY', key: key }, function () {
          keyOk = true;
          setObState('ok', res.ok ? 'Key works. You\u2019re all set.'
            : 'Saved. Claude didn\u2019t answer just now, so the key will be checked with your first word.');
          obConnect.textContent = 'Continue';
          obConnect.disabled = false;
          obConnect.classList.add('ready');
          obConnect.focus();
        });
        return;
      }
      setObState('error', res.error === 'invalid'
        ? 'That key didn\u2019t work. Check that you copied all of it and try again.'
        : 'Couldn\u2019t reach Claude. Check your connection and try again.');
      obConnect.textContent = 'Try again';
      obConnect.disabled = false;
    });
  });

  function finishOnboarding() {
    chrome.storage.local.set({ onboarded: true });
    ob.hidden = true;
    obCancel.hidden = true;
    obBack.hidden = false;
    // Cards that failed for want of a key try again with the new one.
    Object.keys(status).forEach(function (id) { if (status[id].error) delete status[id]; });
    firstRun = true;
    render();
    chrome.storage.local.get({ coachDone: false }, function (d) { if (!d.coachDone) showCoach(); });
  }

  // ── Coach mark on the EN/SV switch ────────────────────────────────
  function showCoach() {
    coach.hidden = false;
    coach.classList.remove('answered');
    levelBar.classList.add('coaching');
    document.body.classList.add('coach-open');
    document.getElementById('coachOk').focus({ preventScroll: true });
  }
  function hideCoach() {
    if (coach.hidden) return;
    coach.hidden = true;
    levelBar.classList.remove('coaching');
    document.body.classList.remove('coach-open');
    chrome.storage.local.set({ coachDone: true });
  }
  function answerCoach() {
    if (coach.hidden || coach.classList.contains('answered')) return;
    coach.classList.add('answered');
    levelBar.classList.remove('coaching');
    setTimeout(hideCoach, 1500);
  }
  document.getElementById('coachOk').addEventListener('click', hideCoach);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hideCoach(); });

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== 'local') return;
    if (changes.words)    words    = changes.words.newValue || [];
    // While this panel's own lookup saves are still on their way, an event can
    // carry an older copy (two lookups finishing close together). Keep what is
    // in memory then, so a finished word doesn't look unlooked-up, flash back
    // to its skeleton and get a second, paid lookup.
    if (changes.cache)    cache    = fresher(changes.cache.newValue, cache);
    if (changes.cardInfo) cardInfo = fresher(changes.cardInfo.newValue, cardInfo);
    if (changes.syncedWords) synced = changes.syncedWords.newValue || {};
    if (changes.level && normLevel(changes.level.newValue) !== level) {
      level = normLevel(changes.level.newValue); trShown = {}; applyLevel();
    }
    if (changes.claudeApiKey) {
      if (changes.claudeApiKey.newValue && changes.claudeApiKey.newValue.trim()) hideBanner();
      else showBanner();
    }
    render();
    if (changes.ssFocus && changes.ssFocus.newValue) focusCard(changes.ssFocus.newValue.id);
  });

  // ── Render ────────────────────────────────────────────────────────
  function render() {
    var area = document.getElementById('scrollArea');
    var bar  = document.getElementById('bottomBar');

    if (!words.length) {
      bar.className = 'bottom-bar';
      foldAllBtn.hidden = true;
      // The empty panel teaches the next step: highlight a word on a page.
      // Right after onboarding it also shows the step dots (step 3 of 3).
      area.innerHTML =
        '<div class="empty-state tipcard">' +
          (firstRun ? '<div class="ob-dots" aria-hidden="true"><i></i><i></i><i class="on"></i></div>' : '') +
          '<h2>Select a Swedish word on any page</h2>' +
          '<div class="ob-demo" aria-hidden="true"><p lang="sv">Vi <mark>köpte</mark> en ny soffa.</p><span class="ob-pill"><svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="5" cy="8.7" r="2.4"/><circle cx="11" cy="7.3" r="2.4"/></svg>Learn</span></div>' +
          '<p class="ob-alt">Tap Learn to see what it means, and add the ones you want to keep. Or type one in the field above.</p>' +
        '</div>';
      return;
    }

    bar.className = 'bottom-bar visible';
    updateDeckCount();

    var emptyEl = area.querySelector('.empty-state');
    if (emptyEl) { area.innerHTML = ''; firstRun = false; }

    // Keep existing card nodes; rebuild a card only when its data changed.
    var existing = {};
    area.querySelectorAll('.word-card[data-id]').forEach(function (el) {
      existing[el.dataset.id] = el;
    });
    Object.keys(existing).forEach(function (id) {
      if (!words.some(function (w) { return String(w.id) === id; })) existing[id].remove();
    });

    var eolEl = area.querySelector('.eol');
    words.forEach(function (w, i) {
      var card = existing[String(w.id)];
      if (!card) {
        card = mk('div', 'word-card');
        card.dataset.id = String(w.id);
      }
      if (area.children[i] !== card) area.insertBefore(card, area.children[i] || null);
      updateCard(card, w);
      ensureData(w);
    });
    // The list ends with a small celebration.
    if (!eolEl) {
      eolEl = mk('p', 'eol');
      eolEl.innerHTML = '<span class="burst" aria-hidden="true">' + svgSpark() + '</span><span class="eol-t"></span>';
    }
    area.appendChild(eolEl);
    updateEol();
    updateFoldAll();
  }
  function updateEol() {
    var t = document.querySelector('.eol .eol-t');
    if (!t) return;
    var n = words.length;
    if (level === 'intermediate') {
      t.lang = 'sv';
      t.textContent = 'Slut p\u00e5 listan. ' + n + ' ord, bra jobbat!';
    } else {
      t.lang = 'en';
      t.textContent = 'That\u2019s the whole list. ' + n + (n === 1 ? ' word' : ' words') + ', bra jobbat!';
    }
  }

  function cardSig(w) {
    return JSON.stringify([w, cache[keyOf(w)] || null, cardInfo[w.id] || null, status[w.id] || null,
      !!moreOpen[w.id], moreOpen[w.id] ? level : '', !!trShown[w.id], exStatus[w.id + '|' + level] || null,
      isSent(w), !!noteEdit[w.id]]);
  }
  // Which side the card is showing right now: 'sv' when its turn is past
  // halfway. Read from the old card before it is rebuilt, so only a card
  // that was really mid-turn (the language just changed) turns again.
  function shownSide(inner) {
    if (!inner) return '';
    var t = getComputedStyle(inner).transform;
    if (!t || t === 'none') return 'en';
    var a = parseFloat(t.replace(/^matrix(3d)?\(/, ''));
    return a < 0 ? 'sv' : 'en';
  }

  function updateCard(card, w) {
    // The EN/SV flip is CSS on <body>, so the language is left out of the
    // signature unless "More" (whose explanation depends on it) is open.
    // That way existing cards animate the flip instead of being rebuilt.
    var sig = cardSig(w);
    if (card.dataset.sig === sig) return;
    card.dataset.sig = sig;
    // A card that was showing the "Looking up…" skeleton glows once when it fills in.
    var hasDef = !!readDef(cache[keyOf(w)]);
    // A typed word the lookup didn't recognize stays a skeleton card that
    // asks what to do, until the learner keeps it or types a new word.
    var unknown = hasDef && isUnrecognized(w);
    var wasLoading = card.dataset.loading === '1';
    card.dataset.loading = hasDef && !unknown ? '0' : '1';
    if (wasLoading && hasDef && !unknown) card.dataset.freshUntil = String(Date.now() + 1600);
    var fresh = Number(card.dataset.freshUntil || 0) > Date.now();
    card.className = 'word-card' + (fresh ? ' fresh' : '');
    if (hasDef) card.removeAttribute('aria-busy'); else card.setAttribute('aria-busy', 'true');
    var oldInner = card.querySelector('.fc-in');
    var oldH = oldInner ? oldInner.offsetHeight : 0;
    var shown = shownSide(oldInner);
    card.innerHTML = '';
    if (!hasDef) { card.appendChild(buildLoadingFace(w, card)); return; }
    if (unknown) { card.removeAttribute('aria-busy'); card.appendChild(buildUnknownFace(w, card)); return; }
    if (w.own) { card.appendChild(buildOwnFace(w, card)); return; }
    var inner = mk('div', 'fc-in');
    inner.appendChild(buildFace(w, card, 'front'));
    inner.appendChild(buildFace(w, card, 'back'));
    card.appendChild(inner);
    // A card with "More" open is rebuilt when the language changes (its
    // explanation depends on it). Start the new one on the side the old one
    // showed, so it still turns over like the others.
    var side = level === 'intermediate' ? 'sv' : 'en';
    if (shown && shown !== side && !folded[String(w.id)] && !(reduceMotion && reduceMotion.matches)) {
      inner.style.transform = shown === 'sv' ? 'rotateY(180deg)' : 'rotateY(0deg)';
      if (oldH) inner.style.height = oldH + 'px';   // ease from the old height, like the others
      void inner.offsetWidth;
      requestAnimationFrame(function () { inner.style.transform = ''; });
    }
    card.classList.add('foldable');
    card.classList.toggle('folded', !!folded[String(w.id)]);
    setFaces(card);
    syncFoldLabel(card);
    if (faceObserver) inner.querySelectorAll('.face').forEach(function (f) { faceObserver.observe(f); });
    requestAnimationFrame(function () { fitCard(card); });
  }

  // ── Click to fold ─────────────────────────────────────────────────
  // A click on a card folds it to its header line; another click opens it.
  // Buttons, links and fields inside keep their own job, and a click that
  // ends a text selection doesn't fold. New words arrive open. Only open
  // cards animate the EN/SV flip (CSS: .word-card.folded .fc-in).
  var foldAllBtn = document.getElementById('btnFoldAll');
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  function saveFolded() { chrome.storage.local.set({ foldedIds: Object.keys(folded) }); }
  function syncFoldLabel(card) {
    var open = !card.classList.contains('folded');
    card.querySelectorAll('.word-title-group[role="button"]').forEach(function (g) {
      g.setAttribute('aria-expanded', open ? 'true' : 'false');
      g.title = open ? 'Fold this card' : 'Open this card';
    });
  }
  // Folding animates the visible face's height (the card keeps its border
  // and corners the whole way) while the content fades: out first when
  // folding, in last when opening. Scroll anchoring is off meanwhile:
  // otherwise Chrome scrolls the list to hold a card further down in place
  // and the card you clicked jumps away.
  var scrollArea = document.getElementById('scrollArea');
  var FOLD_MS = 380, FOLD_EASE = 'cubic-bezier(.32,.72,0,1)';
  var anchorHolds = 0;   // cards animating; scroll anchoring stays off until all finish
  function holdAnchor() { anchorHolds++; scrollArea.style.overflowAnchor = 'none'; }
  function releaseAnchor() { anchorHolds = Math.max(0, anchorHolds - 1); if (!anchorHolds) scrollArea.style.overflowAnchor = ''; }
  function setFolded(card, on, animate, delay) {
    if (!!folded[card.dataset.id] === on && !card._foldAnims) return;
    if (on) folded[card.dataset.id] = true; else delete folded[card.dataset.id];
    var inner = card.querySelector('.fc-in');
    var face = card.querySelector(level === 'intermediate' ? '.face.back' : '.face.front');
    var from = face ? face.offsetHeight : 0;   // mid-animation too: reversing starts from where it is
    (card._foldAnims || []).forEach(function (x) { x.cancel(); });
    card.classList.toggle('folded', on);
    syncFoldLabel(card);
    fitCard(card);
    var to = face ? face.offsetHeight : 0;
    if (!animate || !face || !inner || (reduceMotion && reduceMotion.matches) || !card.animate || from === to) return;
    if (on) { card.classList.remove('folded'); fitCard(card); }   // keep the open content while it closes
    var body = Array.prototype.filter.call(face.children, function (el) { return !el.classList.contains('card-header'); });
    delay = delay || 0;
    var opts = { duration: FOLD_MS, easing: FOLD_EASE, delay: delay, fill: 'backwards' };
    face.style.overflow = 'hidden'; face.style.boxSizing = 'border-box';
    holdAnchor();
    var anims = [
      face.animate([{ height: from + 'px' }, { height: to + 'px' }], opts),
      inner.animate([{ height: from + 'px' }, { height: to + 'px' }], opts)
    ];
    body.forEach(function (el) {
      anims.push(el.animate(on ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1 }],
        on ? { duration: FOLD_MS * 0.45, delay: delay, easing: 'ease-out', fill: 'both' }
           : { duration: FOLD_MS * 0.6, delay: delay + FOLD_MS * 0.3, easing: 'ease-out', fill: 'backwards' }));
    });
    card._foldAnims = anims;
    var released = false;
    function done() {
      face.style.overflow = ''; face.style.boxSizing = '';
      if (!released) { released = true; releaseAnchor(); }
      card._foldAnims = null;
    }
    anims[0].oncancel = done;
    anims[0].onfinish = function () {
      anims.forEach(function (x) { x.cancel(); });
      if (on && folded[card.dataset.id]) {
        card.classList.add('folded'); fitCard(card);
        var g = face.querySelector('.fold-gloss');
        if (g) g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
      }
      done();
    };
  }
  function updateFoldAll() {
    var cards = document.querySelectorAll('#scrollArea .word-card.foldable');
    foldAllBtn.hidden = !cards.length;
    var all = cards.length > 0 && Array.prototype.every.call(cards, function (c) { return !!folded[c.dataset.id]; });   // the map, not the class: a folding card keeps its open look until it's short
    foldAllBtn.classList.toggle('all-folded', all);
    var label = all ? 'Open all cards' : 'Fold all cards';
    foldAllBtn.title = label;
    foldAllBtn.setAttribute('aria-label', label);
  }
  // A mouse click on the header switch or fold-all keeps focus where it was.
  // Otherwise Chrome carries the focus ring over from the word field (which
  // has focus when the panel opens) and draws it on the button.
  [foldAllBtn, document.getElementById('langFlip')].forEach(function (b) {
    b.addEventListener('mousedown', function (e) { e.preventDefault(); });
  });
  foldAllBtn.addEventListener('click', function () {
    // Cards on screen animate (a slight cascade from the top); the rest change
    // at once. The first card on screen keeps its place while the list
    // changes above and below it.
    var cards = Array.prototype.slice.call(document.querySelectorAll('#scrollArea .word-card.foldable'));
    var fold = !foldAllBtn.classList.contains('all-folded');
    var view = scrollArea.getBoundingClientRect();
    var onScreen = cards.filter(function (c) { var r = c.getBoundingClientRect(); return r.bottom > view.top && r.top < view.bottom; });
    var anchor = onScreen[0], anchorTop = anchor ? anchor.getBoundingClientRect().top : 0;
    holdAnchor();
    cards.forEach(function (c) { if (onScreen.indexOf(c) === -1) setFolded(c, fold, false); });
    if (anchor) scrollArea.scrollTop += anchor.getBoundingClientRect().top - anchorTop;
    onScreen.forEach(function (c, i) { setFolded(c, fold, true, Math.min(i, 8) * 28); });
    setTimeout(releaseAnchor, FOLD_MS + 8 * 28 + 50);
    saveFolded();
    updateFoldAll();
  });
  (function () {
    var area = document.getElementById('scrollArea');
    function toggle(card) { setFolded(card, !folded[card.dataset.id], true); saveFolded(); updateFoldAll(); }
    area.addEventListener('click', function (e) {
      var card = e.target.closest('.word-card.foldable');
      if (!card || !e.target.closest('.face')) return;
      if (e.target.closest('button, a, input, textarea, select, summary, label, [contenteditable]')) return;
      var sel = window.getSelection && String(window.getSelection());
      if (sel) return;
      toggle(card);
    });
    // A mouse click shouldn't focus the word (Chrome then draws a focus ring);
    // the keyboard still can.
    area.addEventListener('mousedown', function (e) {
      if (e.target.closest('.word-card.foldable .word-title-group[role="button"]')) e.preventDefault();
    });
    area.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var g = e.target.closest('.word-title-group[role="button"]');
      if (!g) return;
      e.preventDefault();
      toggle(g.closest('.word-card'));
    });
  })();

  // ── Card B: two faces, EN (front) and SV (back) ──────────────────
  // Front: English gloss. Back: Swedish rows (Är / Liknar / Sägs / Ton).
  // Both: "form of", an example with the word underlined, and "More".
  // Interface words on a card. The SV face is Swedish throughout, so the
  // switch keeps the learner in Swedish; the EN face stays in English.
  var UI = {
    front: { formOf: 'form of', more: 'More', less: 'Less', forms: 'Forms', showEn: 'Show English',
             parts: 'Word parts', definite: 'Definite forms',
             verb: ['Infinitive', 'Present', 'Past', 'Supine', 'Imperative'],
             unverified: 'Written by AI, not checked against a dictionary.',
             pos: {} },
    back:  { formOf: 'b\u00f6jning av', more: 'Mer', less: 'Mindre', forms: 'B\u00f6jningar', showEn: 'Visa engelska',
             parts: 'Ordled', definite: 'Best\u00e4md form',
             verb: ['Infinitiv', 'Presens', 'Preteritum', 'Supinum', 'Imperativ'],
             unverified: 'Skrivet av AI, inte kontrollerat mot en ordbok.',
             pos: { noun: 'substantiv', verb: 'verb', adjective: 'adjektiv', adverb: 'adverb', phrase: 'uttryck', other: '\u00f6vrigt' } }
  };
  function ui(side) { return side === 'back' ? UI.back : UI.front; }

  function buildFace(w, card, side) {
    var t = ui(side);
    var def  = readDef(cache[keyOf(w)]);
    var info = cardInfo[w.id] || null;
    var face = mk('div', 'face ' + side);
    face.appendChild(buildHeader(w, card, side));
    // A failed refresh (e.g. while fetching the Swedish rows) is one quiet line.
    var st = status[w.id];
    if (st && st.error) face.appendChild(makeCardNote(w, st.error));

    // "form of" describes the word, so it sits right under it on both faces.
    if (def.baseForm && def.baseForm.toLowerCase() !== keyOf(w)) {
      var fo = mk('p', 'form-of');
      var nf = getForms(w, def);
      var gender = nf && nf.kind === 'noun' && nf.gender ? nf.gender + ' ' : '';
      fo.innerHTML = esc(t.formOf) + ' <strong lang="sv">' + esc(gender + def.baseForm) + '</strong>';
      face.appendChild(fo);
    }

    if (side === 'front') {
      if (def.translation) face.appendChild(textEl('p', 'gloss', def.translation));
    } else {
      face.appendChild(makeSvRows(w, def, info));
      // The English is one tap away on this card, without flipping the panel.
      if (def.translation) {
        if (trShown[w.id]) face.appendChild(textEl('p', 'gloss', def.translation));
        else {
          var showEn = mk('button', 'text-btn show-en');
          showEn.type = 'button';
          showEn.textContent = t.showEn;
          showEn.setAttribute('aria-label', 'Show the English translation of ' + w.text);
          showEn.addEventListener('click', function () { revealEnglish(w, card, face, showEn, def.translation); });
          face.appendChild(showEn);
        }
      }
    }
    if (def.example) face.appendChild(makeExample(def.example, exampleCandidates(w, def)));

    var more = buildMore(w, def, info, side);
    if (more.childNodes.length) {
      // Forms are usually all there is behind the toggle: then it is called
      // "Forms" and opens straight onto the rows.
      var onlyForms = more.childNodes.length === 1 && more.firstChild.classList.contains('forms');
      var forms = getForms(w, def);
      face.appendChild(makeMoreToggle(w, side, onlyForms, forms && !forms.verified));
      if (moreOpen[w.id]) face.appendChild(more);
    }
    return face;
  }

  // "Visa engelska" opens the English right where the button was, on the
  // same card: no rebuild, so the card doesn't turn over. The line grows
  // from the button's height and fades in; the card's height follows.
  function revealEnglish(w, card, face, btn, text) {
    trShown[w.id] = true;
    var gl = textEl('p', 'gloss en-reveal', text);
    gl.lang = 'en';
    var inner = card.querySelector('.fc-in');
    var from = face.offsetHeight, btnH = btn.offsetHeight;
    var hadFocus = btn.matches(':focus-visible');
    btn.replaceWith(gl);
    if (hadFocus) { gl.tabIndex = -1; gl.focus({ preventScroll: true }); }
    card.dataset.sig = cardSig(w);   // the card now matches its data: render() leaves it be
    fitCard(card);
    var to = face.offsetHeight, glH = gl.offsetHeight;
    if (!gl.animate || (reduceMotion && reduceMotion.matches)) return;
    var opts = { duration: 420, easing: FOLD_EASE };
    holdAnchor();
    var anims = [
      gl.animate([{ height: btnH + 'px', overflow: 'hidden' }, { height: glH + 'px', overflow: 'hidden' }], opts),
      gl.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }],
        { duration: 360, delay: 60, easing: 'ease-out', fill: 'backwards' })
    ];
    if (from !== to) {
      face.style.overflow = 'hidden';
      anims.push(face.animate([{ height: from + 'px' }, { height: to + 'px' }], opts));
      if (inner) anims.push(inner.animate([{ height: from + 'px' }, { height: to + 'px' }], opts));
    }
    var left = anims.length;
    anims.forEach(function (a) {
      a.onfinish = a.oncancel = function () { if (--left) return; face.style.overflow = ''; releaseAnchor(); };
    });
  }

  function makeSvRows(w, def, info) {
    var rows = [];
    var sv = def.sv;
    if (sv) {
      if (sv.is) rows.push(['\u00c4r', esc(sv.is)]);
      if (sv.similar) rows.push(['Liknar', esc(sv.similar)]);
      if (sv.said.length) rows.push(['S\u00e4gs', sv.said.map(function (x) { return boldWord(x, w.text); }).join(' <span class="sep">\u00b7</span> ')]);
      if (sv.tone) rows.push(['Ton', esc(sv.tone)]);
    }
    if (!rows.length) {
      // Saved before the Swedish rows existed: use the Swedish explanation
      // while a fresh lookup fills the rows in.
      var ex = explainFor(info);
      if (ex && ex.sv) rows.push(['Betyder', esc(ex.sv)]);
      else {
        var sk = mk('div', 'definition-loading');
        sk.innerHTML = '<div class="skeleton w2"></div><div class="skeleton w3"></div>';
        return sk;
      }
    }
    var dl = mk('dl', 'svl');
    dl.lang = 'sv';
    rows.forEach(function (r) {
      var d = mk('div');
      d.innerHTML = '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>';
      dl.appendChild(d);
    });
    return dl;
  }

  // While a word is looked up: the word, "Looking up…", and shimmer bars.
  function buildLoadingFace(w, card) {
    var st = status[w.id];
    var face = mk('div', 'face solo');
    var hdr = mk('div', 'card-header');
    var ttl = mk('div', 'word-title');
    ttl.lang = 'sv';
    ttl.textContent = w.text;
    hdr.appendChild(ttl);
    var pk = w.peek && w.peek.meaning ? w.peek : null;
    if (st && st.error) {
      // The full lookup failed: keep what the peek card already showed, and
      // say what's missing in one quiet line instead of a red block.
      // Word and type together on the left, like a finished card.
      var grp = mk('div', 'word-title-group');
      grp.appendChild(ttl);
      if (pk && pk.pos && pk.pos !== 'other') grp.appendChild(makePosTag(pk.pos, 'front'));
      hdr.appendChild(grp);
      var cls = mk('button', 'icon-btn close-btn');
      cls.setAttribute('aria-label', 'Remove ' + w.text);
      cls.innerHTML = svgClose();
      cls.addEventListener('click', function () { dismissCard(w.id, card); });
      hdr.appendChild(cls);
      face.appendChild(hdr);
      if (pk) {
        var eg = mk('p', 'gloss peek-gloss');
        eg.textContent = pk.meaning;
        face.appendChild(eg);
      }
      face.appendChild(makeCardNote(w, st.error));
      return face;
    }
    var s = mk('span', 'sk-st');
    s.setAttribute('role', 'status');
    s.innerHTML = '<span class="dot" aria-hidden="true"></span>Looking up\u2026';
    hdr.appendChild(s);
    face.appendChild(hdr);
    // Added from the peek card: its meaning shows while the full lookup runs.
    if (pk) {
      var gl = mk('p', 'gloss peek-gloss');
      gl.textContent = pk.meaning;
      face.appendChild(gl);
    }
    var sk = mk('div', 'definition-loading');
    sk.setAttribute('aria-hidden', 'true');
    sk.innerHTML = (pk ? '' : '<div class="skeleton w2"></div>') + '<div class="skeleton w3"></div><div class="skeleton block"></div>';
    face.appendChild(sk);
    return face;
  }

  function isUnrecognized(w) {
    var def = readDef(cache[keyOf(w)]);
    return !!(w.typed && !w.keep && def && def.recognized === false);
  }

  // A typed word that isn't Swedish: the word, a short note and two choices.
  // No skeleton bars: they would say "still loading".
  function buildUnknownFace(w, card) {
    var face = mk('div', 'face solo unknown');
    var hdr = mk('div', 'card-header');
    var ttl = mk('div', 'word-title');
    ttl.lang = 'sv';
    ttl.textContent = w.text;
    hdr.appendChild(ttl);
    face.appendChild(hdr);
    var msg = mk('p', 'unknown-msg');
    msg.setAttribute('role', 'status');
    msg.textContent = 'This doesn\u2019t look like a Swedish word. Check the spelling?';
    face.appendChild(msg);
    var acts = mk('div', 'unknown-actions');
    var retype = mk('button', 'unknown-btn primary');
    retype.type = 'button';
    retype.textContent = 'Type a new word';
    retype.addEventListener('click', function () {
      collapseCard(w.id, card);
      setAddOpen(true);
    });
    var keep = mk('button', 'unknown-btn');
    keep.type = 'button';
    keep.textContent = 'Keep it anyway';
    keep.addEventListener('click', function () {
      noteEdit[w.id] = true;   // open the "your own meaning" field right away
      chrome.storage.local.get({ words: [] }, function (data) {
        chrome.storage.local.set({ words: (data.words || []).map(function (x) {
          return x.id === w.id ? Object.assign({}, x, { keep: true, own: true }) : x;
        }) });
      });
    });
    acts.appendChild(retype);
    acts.appendChild(keep);
    face.appendChild(acts);
    return face;
  }

  // A kept word the lookup didn't recognize: the word, and the learner's own
  // meaning under it (or a field to write one). It doesn't flip.
  function buildOwnFace(w, card) {
    var face = mk('div', 'face solo own');
    face.appendChild(buildHeader(w, card));
    if (noteEdit[w.id]) {
      var row = mk('div', 'own-edit');
      var inp = mk('input', 'own-input');
      inp.type = 'text';
      inp.value = w.note || '';
      inp.placeholder = 'Write your own meaning\u2026';
      inp.setAttribute('aria-label', 'Your own meaning of ' + w.text);
      inp.autocomplete = 'off';
      var save = mk('button', 'unknown-btn primary');
      save.type = 'button';
      save.textContent = 'Save';
      var done = false;
      function finish(keepText) {
        if (done) return;
        done = true;
        delete noteEdit[w.id];
        var note = keepText ? inp.value.trim() : (w.note || '');
        chrome.storage.local.get({ words: [] }, function (data) {
          chrome.storage.local.set({ words: (data.words || []).map(function (x) {
            if (x.id !== w.id) return x;
            var y = Object.assign({}, x);
            if (note) y.note = note; else delete y.note;
            return y;
          }) });
        });
        if (note === (w.note || '')) { card.dataset.sig = ''; render(); }
      }
      save.addEventListener('mousedown', function (e) { e.preventDefault(); });
      save.addEventListener('click', function () { finish(true); });
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') finish(true);
        if (e.key === 'Escape') finish(false);
      });
      inp.addEventListener('blur', function () { finish(true); });
      row.appendChild(inp);
      row.appendChild(save);
      face.appendChild(row);
      setTimeout(function () { inp.focus(); }, 30);
      return face;
    }
    var open = function () { noteEdit[w.id] = true; card.dataset.sig = ''; render(); };
    if (w.note) {
      var n = mk('button', 'own-note');
      n.type = 'button';
      n.title = 'Edit your meaning';
      n.textContent = w.note;
      n.addEventListener('click', open);
      face.appendChild(n);
    } else {
      var add = mk('button', 'own-add');
      add.type = 'button';
      add.textContent = '+ Add your own meaning';
      add.addEventListener('click', open);
      face.appendChild(add);
    }
    return face;
  }

  // Remove a card smoothly: it fades and slides away, then its space closes
  // so the cards below glide up.
  function collapseCard(id, cardEl) {
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function drop() {
      chrome.storage.local.get({ words: [], cardInfo: {} }, function (data) {
        var info = data.cardInfo || {};
        delete info[id];
        chrome.storage.local.set({
          words: (data.words || []).filter(function (x) { return x.id !== id; }),
          cardInfo: info
        });
      });
    }
    if (reduce || !cardEl.animate) { dismissCard(id, cardEl); return; }
    cardEl.style.pointerEvents = 'none';
    var h = cardEl.offsetHeight;
    var fade = cardEl.animate([
      { opacity: 1, transform: 'translateX(0) scale(1)' },
      { opacity: 0, transform: 'translateX(-24px) scale(0.98)' }
    ], { duration: 220, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
    fade.onfinish = function () {
      cardEl.style.overflow = 'hidden';
      var shut = cardEl.animate([
        { height: h + 'px', marginBottom: '0px', opacity: 0 },
        { height: '0px', marginBottom: '-12px', opacity: 0 }   // -12px eats the list gap
      ], { duration: 260, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
      shut.onfinish = drop;
    };
  }

  // The face that is not showing is hidden from screen readers and the keyboard.
  function setFaces(card) {
    var sv = level === 'intermediate';
    var f = card.querySelector('.face.front'), b = card.querySelector('.face.back');
    if (!f || !b) return;
    f.inert = sv; b.inert = !sv;
    f.setAttribute('aria-hidden', sv ? 'true' : 'false');
    b.setAttribute('aria-hidden', sv ? 'false' : 'true');
  }
  // Both faces share one grid cell; the card takes the height of the face
  // that is showing, and animates when it flips.
  function fitCard(card) {
    var inner = card.querySelector('.fc-in');
    if (!inner) return;
    var face = card.querySelector(level === 'intermediate' ? '.face.back' : '.face.front');
    inner.style.height = face.offsetHeight + 'px';
  }
  function fitAll() { document.querySelectorAll('.word-card').forEach(fitCard); }
  window.addEventListener('resize', fitAll);
  // Faces can change height without a window resize (fonts loading, text
  // reflowing as the panel is dragged wider or narrower): refit then too.
  var faceObserver = window.ResizeObserver ? new ResizeObserver(function (entries) {
    var seen = [];
    entries.forEach(function (e) {
      var card = e.target.closest('.word-card');
      if (card && seen.indexOf(card) === -1) { seen.push(card); fitCard(card); }
    });
  }) : null;
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitAll);

  // ── Card parts ────────────────────────────────────────────────────
  // Read a cached lookup defensively. Entries saved before the v2 response
  // only have translation/definition/example/pos; anything missing or of the
  // wrong type comes back empty, which hides that section.
  function readDef(raw) {
    if (!raw || typeof raw !== 'object') return null;
    function str(x) { return typeof x === 'string' ? x.trim() : ''; }
    var forms = raw.forms && typeof raw.forms === 'object' ? raw.forms : null;
    var parts = Array.isArray(raw.word_parts) ? raw.word_parts.filter(function (p) {
      return p && typeof p.lemma === 'string' && p.lemma.trim();
    }) : [];
    return {
      recognized:  raw.recognized !== false,
      written:     str(raw.written),
      translation: str(raw.translation),
      definition:  str(raw.definition),
      example:     str(raw.example),
      pos:         str(raw.pos),
      baseForm:    str(raw.base_form),
      forms:       forms,
      parts:       parts,
      sv:          readSv(raw.sv)
    };
  }
  // Swedish rows for the SV face (lookup v3). null for older entries.
  function readSv(x) {
    if (!x || typeof x !== 'object') return null;
    function str(v) { return typeof v === 'string' ? v.trim() : ''; }
    var tone = str(x.tone);
    if (/^neutral/i.test(tone)) tone = '';
    return {
      is:      str(x.is),
      similar: str(x.similar),
      said:    Array.isArray(x.said) ? x.said.map(str).filter(Boolean).slice(0, 2) : [],
      tone:    tone
    };
  }

  function buildHeader(w, card, side) {
    // A kept word the lookup didn't recognize shows none of the lookup's guesses.
    var def = w.own ? null : readDef(cache[keyOf(w)]);
    var hdr = mk('div', 'card-header');
    var grp = mk('div', 'word-title-group');
    var ttl = mk('div', 'word-title');
    var forms = getForms(w, def);
    // "en bil", but not "en bilarna": an inflected noun shows its gender in
    // the "Form of en bil" line instead.
    var isBase = !(def && def.baseForm && def.baseForm.toLowerCase() !== keyOf(w));
    if (forms && forms.kind === 'noun' && forms.gender && isBase) {
      var g = mk('span', 'gender');
      g.textContent = forms.gender;
      g.title = forms.gender === 'en' ? 'en-word (common gender)' : 'ett-word (neuter)';
      ttl.appendChild(g);
    }
    ttl.lang = 'sv';
    ttl.appendChild(document.createTextNode(shownText(w, def)));
    grp.appendChild(ttl);
    if (def && def.pos) grp.appendChild(makePosTag(def.pos, side));
    // Shown only while the card is folded: the English, on the EN side.
    if (!w.own && def && def.translation && side === 'front') grp.appendChild(textEl('span', 'fold-gloss', def.translation));
    if (!w.own && def) { grp.setAttribute('role', 'button'); grp.tabIndex = 0; }

    var acts = mk('div', 'card-actions');
    var spk = mk('button', 'speak-btn');
    spk.setAttribute('aria-label', 'Pronounce ' + w.text);
    spk.innerHTML = svgSpeaker();
    spk.addEventListener('click', function () { speak(w.text, card); });

    var cls = mk('button', 'close-btn');
    cls.setAttribute('aria-label', 'Remove ' + w.text);
    cls.innerHTML = svgClose();
    cls.addEventListener('click', function () { dismissCard(w.id, card); });

    acts.appendChild(spk); acts.appendChild(cls);
    hdr.appendChild(grp); hdr.appendChild(acts);
    return hdr;
  }

  // Default view: meaning and the word's own sentence. Everything else sits
  // behind "More" so cards stay short.

  function buildMore(w, def, info, side) {
    // The page sentence, its translation and the source link were removed
    // from the card by design; More holds forms and parts only.
    var more = mk('div', 'more');
    var forms = getForms(w, def);
    var withParts = def.parts.length > 1;
    if (forms) more.appendChild(makeFormsBlock(w, forms, side, withParts));
    if (withParts) more.appendChild(makePartsBlock(def.parts, side));
    return more;
  }

  // ── Forms ─────────────────────────────────────────────────────────
  // The single place forms come from. Today they come from the model and
  // are marked unverified; a dictionary source can replace this function
  // later (build order step 13) without touching the rendering.
  // Returns null, or { kind: 'verb'|'noun', verified, rows..., gender }.
  function getForms(w, def) {
    if (!def || !def.forms) return null;
    var f = def.forms;
    function v(x) { return typeof x === 'string' && x.trim() ? x.trim() : ''; }
    // Dictionary forms (SALDO) carry their own kind, so a phrase such as
    // "gå bort" shows verb forms too.
    var kind = f.kind === 'verb' || f.kind === 'noun' ? f.kind : def.pos;
    var verified = f.source === 'saldo';
    if (kind === 'verb') {
      var verb = {
        kind: 'verb', verified: verified,
        infinitive: v(f.infinitive), present: v(f.present), past: v(f.past),
        supine: v(f.supine), imperative: v(f.imperative)
      };
      return verb.infinitive || verb.present || verb.past || verb.supine ? verb : null;
    }
    if (kind === 'noun') {
      var noun = {
        kind: 'noun', verified: verified,
        gender: f.gender === 'en' || f.gender === 'ett' ? f.gender : '',
        singular: v(f.singular), singularDefinite: v(f.singular_definite),
        plural: v(f.plural), pluralDefinite: v(f.plural_definite)
      };
      return noun.gender || noun.singular || noun.plural ? noun : null;
    }
    return null;
  }

  // withTitle: only when word parts follow; otherwise the toggle above
  // already says "Forms".
  function makeFormsBlock(w, forms, side, withTitle) {
    var t = ui(side);
    var box = mk('div', 'forms');
    if (withTitle) box.appendChild(textEl('span', 'forms-title', t.forms));

    var current = keyOf(w);
    function row(label, value, prefix) {
      if (!value) return;
      var r = mk('div', 'forms-row');
      r.appendChild(textEl('span', 'forms-label', label));
      var val = mk('span', 'forms-value' + (value.toLowerCase() === current ? ' is-current' : ''));
      val.textContent = (prefix || '') + value;
      r.appendChild(val);
      box.appendChild(r);
    }

    if (forms.kind === 'verb') {
      row(t.verb[0], forms.infinitive, 'att ');
      row(t.verb[1], forms.present);
      row(t.verb[2], forms.past);
      row(t.verb[3], forms.supine, 'har ');
      row(t.verb[4], forms.imperative);
    } else {
      row('Singular', forms.singular, forms.gender ? forms.gender + ' ' : '');
      row('Plural', forms.plural);
      if (forms.singularDefinite || forms.pluralDefinite) {
        var det = mk('details', 'forms-detail');
        var sum = mk('summary');
        sum.textContent = t.definite;
        det.appendChild(sum);
        var line = [forms.singular, forms.singularDefinite, forms.plural, forms.pluralDefinite]
          .filter(Boolean).join(' \u00b7 ');
        det.appendChild(textEl('p', 'forms-definite', line));
        box.appendChild(det);
      }
    }
    return box;
  }

  // Compound parts, each a button that looks the part up as its own card.
  function makePartsBlock(parts, side) {
    var box = mk('div', 'parts');
    box.appendChild(textEl('span', 'forms-title', ui(side).parts));
    var row = mk('div', 'parts-row');
    parts.forEach(function (p, i) {
      if (i) row.appendChild(textEl('span', 'parts-plus', '+'));
      var b = mk('button', 'part-chip');
      b.textContent = p.lemma;
      b.title = p.part !== p.lemma ? '\u201c' + p.part + '\u201d in the compound' : '';
      b.setAttribute('aria-label', 'Look up ' + p.lemma);
      b.addEventListener('click', function () { addWordText(p.lemma); });
      row.appendChild(b);
    });
    box.appendChild(row);
    return box;
  }

  // "Forms ▾" (or "More ▾" when word parts are there too), with an ⓘ on the
  // right while forms are AI-written: hover or focus says so.
  function makeMoreToggle(w, side, onlyForms, unverified) {
    var t = ui(side);
    var open = !!moreOpen[w.id];
    var rowEl = mk('div', 'more-row');
    var btn = mk('button', 'more-toggle');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    var label = onlyForms ? t.forms : (open ? t.less : t.more);
    btn.innerHTML = esc(label) + svgChevron(open);
    btn.addEventListener('click', function () {
      if (moreOpen[w.id]) delete moreOpen[w.id]; else moreOpen[w.id] = true;
      render();
    });
    rowEl.appendChild(btn);
    if (unverified && open) {
      var info = mk('span', 'ai-note');
      info.tabIndex = 0;
      info.setAttribute('role', 'img');
      info.setAttribute('aria-label', t.unverified);
      info.title = t.unverified;
      info.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="12" y1="11" x2="12" y2="16.5"/><circle cx="12" cy="7.8" r="0.6" fill="currentColor"/></svg>';
      rowEl.appendChild(info);
    }
    return rowEl;
  }

  function textEl(tag, cls, text) {
    var el = mk(tag, cls);
    el.textContent = text;
    return el;
  }

  // The explanation for this card at the current level: Swedish first, the
  // English underneath or behind "Show translation".
  function explainFor(info) {
    if (!info) return null;
    if (info.explain && info.explain[level]) return info.explain[level];
    // Saved before levels existed: written in plain Swedish, closest to Intermediate.
    if (level === 'intermediate' && info.explainSv) return { sv: info.explainSv, en: info.inContext || '' };
    return null;
  }

  function makeExplainBlock(w, info, def) {
    var wrap = mk('div', 'explain');
    wrap.appendChild(textEl('span', 'context-label', w.context ? 'In this sentence' : 'Explanation'));
    var ex = explainFor(info);
    var exs = exStatus[w.id + '|' + level];
    var hidden = false;

    if (ex && ex.sv) {
      wrap.appendChild(textEl('p', 'explain-sv', ex.sv));
      if (ex.en) {
        if (showsExplainEn() || trShown[w.id]) wrap.appendChild(textEl('p', 'explain-en', ex.en));
        else hidden = true;
      }
    } else if (exs && exs.error) {
      wrap.appendChild(makeErrorBlock(w, exs.error, function () {
        delete exStatus[w.id + '|' + level];
        render();
      }));
    } else {
      var sk = mk('div', 'explain-loading');
      sk.innerHTML = '<div class="skeleton w2"></div><div class="skeleton w3"></div>';
      wrap.appendChild(sk);
    }

    if (!showsGloss() && !trShown[w.id] && def.translation) hidden = true;
    if (hidden) {
      var show = mk('button', 'text-btn show-tr');
      show.textContent = 'Show translation';
      show.setAttribute('aria-label', 'Show English translation for ' + w.text);
      show.addEventListener('click', function () { trShown[w.id] = true; render(); });
      wrap.appendChild(show);
    }
    return wrap;
  }

  function makeExample(text, candidates) {
    var ex = mk('p', 'example ex');
    ex.lang = 'sv';
    ex.innerHTML = markExampleWord(text, candidates);
    return ex;
  }

  // Every spelling the word can take in the example: what was saved, the
  // base form, and the forms the lookup returned ("strypa" → "strypte").
  function exampleCandidates(w, def) {
    var out = [w.text, def.baseForm];
    var f = def.forms || {};
    // "gender" holds "en"/"ett", not a spelling of the word (nor do "kind"
    // and "source", set on dictionary forms): it would mark the article ("Hon kände en stor besvikelse").
    Object.keys(f).forEach(function (k) { if (k !== 'gender' && k !== 'kind' && k !== 'source' && typeof f[k] === 'string') out.push(f[k]); });
    var seen = {};
    // A saved phrase ("tvivel om", "ge upp") is marked as a whole, so its
    // spellings keep their spaces. A single word's two-word forms ("har köpt")
    // are left out, apart from the part after the helper word.
    var phrase = /\s/.test(String(w.text || '').replace(/^(att|en|ett)\s+/i, '').trim());
    return out.map(function (x) { return String(x || '').replace(/^(att|har|en|ett)\s+/i, '').trim().replace(/\s+/g, ' '); })
      .filter(function (x) { var k = x.toLowerCase(); if (!x || (!phrase && x.indexOf(' ') !== -1) || seen[k]) return false; seen[k] = 1; return true; })
      .sort(function (a, b) { return b.length - a.length; });
  }

  // Marks the first place the word appears in the example. Falls back to a
  // shared stem (strypa → stryp…) when no listed form matches.
  function markExampleWord(text, candidates) {
    var e = esc(text);
    var B = '(?<![\\p{L}\\p{N}])', A = '(?![\\p{L}\\p{N}])';
    // Spaces in a phrase match any run of spaces in the sentence.
    function re(c) { return escRe(esc(c)).replace(/ /g, '\\s+'); }
    var parts = candidates.map(re);
    var m = parts.length ? new RegExp(B + '(' + parts.join('|') + ')' + A, 'iu').exec(e) : null;
    if (!m) {
      var stem = candidates.reduce(function (s, c) { return !s || c.length < s.length ? c : s; }, '');
      // A phrase bends its first word ("ge upp" → "gav upp"): the rest must match as is.
      var sp = stem.indexOf(' ');
      var rest = sp === -1 ? '' : stem.slice(sp + 1);
      stem = (sp === -1 ? stem : stem.slice(0, sp)).replace(/[aeiouyåäö]+$/i, '');
      if (stem && rest) m = new RegExp(B + '(' + escRe(esc(stem)) + '\\p{L}*\\s+' + re(rest) + ')' + A, 'iu').exec(e);
      else if (stem.length >= 3) m = new RegExp(B + '(' + escRe(esc(stem)) + '\\p{L}*)', 'iu').exec(e);
    }
    if (!m) return e;
    return e.slice(0, m.index) + '<strong>' + m[0] + '</strong>' + e.slice(m.index + m[0].length);
  }

  // ── Errors ────────────────────────────────────────────────────────
  var CONSOLE_BILLING_URL = 'https://console.anthropic.com/settings/billing';
  var CONSOLE_LIMITS_URL  = 'https://console.anthropic.com/settings/limits';
  var ERROR_TEXT = {
    NO_API_KEY:      'Add your Claude API key above to look this up.',
    INVALID_API_KEY: 'Your Claude API key was not accepted. Check it and save it again above.',
    NO_CREDIT:       'Your Claude API account is out of credit.',
    SPEND_LIMIT:     'Your Claude API monthly spend limit has been reached.',
    RATE_LIMIT:      'Too many lookups at once. Wait a moment.',
    BUSY:            'Claude is busy right now. Wait a moment.',
    NETWORK:         'No internet connection. Check your connection.',
    BAD_RESPONSE:    'The answer could not be read.',
    API_ERROR:       'The lookup did not work.'
  };
  var ERROR_LINK = {
    NO_CREDIT:   { href: CONSOLE_BILLING_URL, text: 'Add credit' },
    SPEND_LIMIT: { href: CONSOLE_LIMITS_URL,  text: 'Check limits' }
  };

  function makeErrorBlock(w, code, onRetry) {
    var box = mk('div', 'card-error');
    box.setAttribute('role', 'status');
    var msg = mk('p', 'card-error-text');
    msg.textContent = ERROR_TEXT[code] || ERROR_TEXT.API_ERROR;
    box.appendChild(msg);
    var actions = mk('div', 'card-error-actions');
    var retry = mk('button', 'pill-btn');
    retry.textContent = 'Try again';
    retry.setAttribute('aria-label', 'Try looking up ' + w.text + ' again');
    retry.addEventListener('click', function () { if (onRetry) onRetry(); else retryCard(w.id); });
    actions.appendChild(retry);
    var link = ERROR_LINK[code];
    if (link) {
      var a = mk('a', 'text-link');
      a.href = link.href; a.target = '_blank'; a.rel = 'noopener';
      a.textContent = link.text;
      actions.appendChild(a);
    }
    box.appendChild(actions);
    return box;
  }

  // Short versions for a card. API key problems are explained once, in the
  // banner at the top, so the card only says it's waiting.
  var KEY_ERRORS = { NO_API_KEY: 1, INVALID_API_KEY: 1 };
  var NOTE_TEXT = {
    NO_CREDIT:   'Out of credit',
    SPEND_LIMIT: 'Spend limit reached',
    RATE_LIMIT:  'Claude is busy',
    BUSY:        'Claude is busy',
    NETWORK:     'No connection'
  };
  function makeCardNote(w, code) {
    var p = mk('p', 'card-note');
    p.setAttribute('role', 'status');
    if (KEY_ERRORS[code]) {
      p.appendChild(document.createTextNode('Waiting for your API key'));
      return p;
    }
    p.appendChild(document.createTextNode(NOTE_TEXT[code] || 'Details didn\u2019t load'));
    var link = ERROR_LINK[code];
    if (link) {
      p.appendChild(sepDot());
      var a = mk('a', 'text-link');
      a.href = link.href; a.target = '_blank'; a.rel = 'noopener';
      a.textContent = link.text;
      p.appendChild(a);
    }
    p.appendChild(sepDot());
    var retry = mk('button', 'text-btn');
    retry.type = 'button';
    retry.textContent = 'Try again';
    retry.setAttribute('aria-label', 'Try looking up ' + w.text + ' again');
    retry.addEventListener('click', function () { retryCard(w.id); });
    p.appendChild(retry);
    return p;
  }
  function sepDot() { var s = mk('span', 'sep'); s.setAttribute('aria-hidden', 'true'); s.textContent = '\u00b7'; return s; }

  function retryCard(id) {
    delete status[id];
    words.forEach(function (x) { if (x.id === id) delete svRefresh[keyOf(x)]; });
    render();
  }

  // ── Pronunciation ─────────────────────────────────────────────────
  // Voices load asynchronously; until they have, we cannot tell whether a
  // Swedish one exists, so we just try with lang sv-SE.
  function swedishVoice() {
    var voices = speechSynthesis.getVoices() || [];
    if (!voices.length) return undefined;
    return voices.filter(function (v) { return /^sv([-_]|$)/i.test(v.lang); })[0] || null;
  }
  try { speechSynthesis.getVoices(); speechSynthesis.addEventListener('voiceschanged', function () {}); } catch (e) {}

  function speak(text, card) {
    var voice = swedishVoice();
    if (voice === null) { showVoiceNote(card); return; }
    var u = new SpeechSynthesisUtterance(text);
    u.lang = 'sv-SE'; u.rate = 0.85;
    if (voice) u.voice = voice;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }

  function showVoiceNote(card) {
    if (!card || card.querySelector('.voice-note')) return;
    var note = mk('p', 'voice-note');
    note.setAttribute('role', 'status');
    note.textContent = 'No Swedish voice is installed on this device. Add one in your system\u2019s speech settings.';
    // Card B has no .card-body: put the note on the face that is showing, under its header.
    var face = card.querySelector('.face:not([inert])') || card.querySelector('.face');
    if (face) face.insertBefore(note, face.children[1] || null);
    setTimeout(function () { if (note.parentNode) note.remove(); }, 7000);
  }

  // Scroll to a card and pulse it (used when a word is saved twice).
  function focusCard(id) {
    var card = document.querySelector('.word-card[data-id="' + id + '"]');
    if (!card) return;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.remove('flash');
    void card.offsetWidth;
    card.classList.add('flash');
    setTimeout(function () { card.classList.remove('flash'); }, 1600);
  }

  // ── Sent to the Google Doc ────────────────────────────────────────
  // The sync records each word under the day it was added (background.js dayKey).
  function dayOf(w) { return w.added ? w.added.slice(0, 10) : new Date().toISOString().slice(0, 10); }
  function isSent(w) {
    var d = synced[dayOf(w)];
    return !!(d && d.words && d.words.indexOf(keyOf(w)) !== -1);
  }

  // ── Dismiss card ──────────────────────────────────────────────────
  // Removing is still one tap, but an Undo toast keeps it for a few seconds:
  // the word, its place in the list and its sentence results come back.
  var lastRemoved = null, toastTimer = null;
  var toast = document.getElementById('toast');
  var toastText = document.getElementById('toastText');
  function dismissCard(id, cardEl) {
    cardEl.classList.add('dismissing');
    setTimeout(function () {
      chrome.storage.local.get({ words: [], cardInfo: {} }, function (data) {
        var list = data.words || [];
        var info = data.cardInfo || {};
        var idx = -1;
        list.some(function (x, i) { if (x.id === id) { idx = i; return true; } return false; });
        if (idx !== -1) lastRemoved = { word: list[idx], index: idx, info: info[id] || null };
        delete info[id];
        chrome.storage.local.set({
          words: list.filter(function (x) { return x.id !== id; }),
          cardInfo: info
        });
        if (idx !== -1) showUndo(list[idx]);
      });
    }, 300);
  }
  function showUndo(w) {
    toastText.textContent = 'Removed \u201c' + w.text + '\u201d';
    var bar = document.getElementById('bottomBar');
    // Sit above the footer while it shows; it hides when the last card goes.
    toast.style.bottom = (bar.classList.contains('visible') && words.length > 1 ? bar.offsetHeight + 8 : 16) + 'px';
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideUndo, 6000);
  }
  function hideUndo() { toast.hidden = true; lastRemoved = null; clearTimeout(toastTimer); }

  // ── Delete all words (⋯ menu) ─────────────────────────────────────
  // The cards fade out one after another from the top, then the list is
  // emptied: the words, their sentence results and which ones were folded.
  // Word lookups (cache), the key, settings and the Google Doc stay.
  // Undo in the toast brings the whole list back.
  function clearAllWords() {
    var cards = document.querySelectorAll('#scrollArea .word-card');
    var still = reduceMotion && reduceMotion.matches;
    var step = cards.length > 1 ? Math.min(40, 240 / (cards.length - 1)) : 0;
    var shown = 0;
    cards.forEach(function (c) {
      var r = c.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) return;   // off screen: no wait
      c.style.animationDelay = (still ? 0 : shown++ * step) + 'ms';
      c.classList.add('dismissing');
    });
    var eol = document.querySelector('#scrollArea .eol');
    if (eol) { eol.style.transition = 'opacity 0.3s ease'; eol.style.opacity = '0'; }
    var wait = still ? 0 : 300 + Math.max(0, shown - 1) * step;
    setTimeout(function () {
      chrome.storage.local.get({ words: [], cardInfo: {}, foldedIds: [] }, function (data) {
        var list = data.words || [];
        if (!list.length) { if (eol) eol.style.opacity = ''; render(); return; }
        folded = {};
        chrome.storage.local.set({ words: [], cardInfo: {}, foldedIds: [] }, function () {
          lastRemoved = { all: list, info: data.cardInfo || {}, foldedIds: data.foldedIds || [] };
          toastText.textContent = 'Deleted ' + (list.length === 1 ? '1 word' : 'all ' + list.length + ' words');
          toast.style.bottom = '16px';
          toast.hidden = false;
          clearTimeout(toastTimer);
          toastTimer = setTimeout(hideUndo, 6000);
        });
      });
    }, wait);
  }

  document.getElementById('toastUndo').addEventListener('click', function () {
    var r = lastRemoved;
    hideUndo();
    if (!r) return;
    if (r.all) {
      chrome.storage.local.get({ words: [] }, function (data) {
        // Words added since the delete stay on top.
        var now = data.words || [];
        var ids = {};
        now.forEach(function (x) { ids[x.id] = true; });
        var list = now.concat(r.all.filter(function (x) { return !ids[x.id]; }));
        r.foldedIds.forEach(function (id) { folded[id] = true; });
        chrome.storage.local.set({ words: list, cardInfo: Object.assign({}, r.info, cardInfo), foldedIds: Object.keys(folded) });
      });
      return;
    }
    chrome.storage.local.get({ words: [], cardInfo: {} }, function (data) {
      var list = data.words || [];
      if (list.some(function (x) { return x.id === r.word.id; })) return;
      list.splice(Math.min(r.index, list.length), 0, r.word);
      var info = data.cardInfo || {};
      if (r.info) info[r.word.id] = r.info;
      chrome.storage.local.set({ words: list, cardInfo: info });
    });
  });

  // ── Lookups via the background service worker ─────────────────────
  // A card needs a lookup when its word has no cached result, or when it has
  // a sentence that has not been looked up yet. Errors are not retried
  // automatically, so a failing request cannot loop.
  // Lookup results (cache, cardInfo) are saved through saveLookups, which
  // counts saves still in flight; fresher() reads that count.
  var lookupSaves = 0;
  function saveLookups(extra) {
    lookupSaves++;
    chrome.storage.local.set(Object.assign({ cache: cache, cardInfo: cardInfo }, extra || {}), function () {
      lookupSaves = Math.max(0, lookupSaves - 1);
    });
  }
  function fresher(stored, mine) {
    stored = stored || {};
    return lookupSaves ? Object.assign({}, stored, mine) : stored;
  }

  function ensureData(w) {
    var st = status[w.id];
    if (st) return;
    if (!cache[keyOf(w)] && fromBase(w)) return;
    var needWord = !cache[keyOf(w)];
    var needCard = !!w.context && !cardInfo[w.id];
    if (needWord || needCard) { requestLookup(w); return; }
    var def = readDef(cache[keyOf(w)]);
    // Older lookups lack the Swedish rows or the dictionary spelling ("written",
    // which keeps names capitalised): fetch them again, once per word per session.
    if (def && (!def.written || (level === 'intermediate' && !def.sv)) && !svRefresh[keyOf(w)]) {
      svRefresh[keyOf(w)] = true;   // once per word per session
      requestLookup(w);
      return;
    }
  }

  // An inflected word whose dictionary form is already saved ("strypte" when
  // "strypa" is in the list): its card is built from that word's lookup,
  // with no new call. Its own meaning from the peek card is kept.
  function fromBase(w) {
    var bk = w.base ? String(w.base).toLowerCase() : '';
    var bd = bk && bk !== keyOf(w) ? cache[bk] : null;
    if (!bd || !bd.translation) return false;
    var def = Object.assign({}, bd, {
      written: w.text,
      base_form: bd.written || w.base,
      translation: (w.peek && w.peek.meaning) || bd.translation,
      word_parts: []
    });
    cache[keyOf(w)] = def;
    if (!cardInfo[w.id]) cardInfo[w.id] = { unit: 'word', phrase: null, explain: {} };
    saveLookups();
    return true;
  }

  // Merge new per-card results into what is saved, keeping explanations
  // already generated for other levels.
  function mergeInfo(old, card) {
    var out = Object.assign({}, old || {}, card || {});
    out.explain = Object.assign({}, (old && old.explain) || {}, (card && card.explain) || {});
    return out;
  }

  function requestExplain(w, lvl) {
    var k = w.id + '|' + lvl;
    exStatus[k] = { loading: true };
    enqueue(function (done) {
      chrome.runtime.sendMessage({ type: 'SS_EXPLAIN', word: w.text, context: w.context || null, level: lvl }, function (res) {
        done();
        if (chrome.runtime.lastError || !res || !res.ok) {
          exStatus[k] = { error: (res && res.error) || 'BAD_RESPONSE' };
          render();
          return;
        }
        delete exStatus[k];
        var add = { explain: {} };
        add.explain[lvl] = res.explain;
        cardInfo[w.id] = mergeInfo(cardInfo[w.id], add);
        saveLookups();
      });
    });
  }

  function requestLookup(w) {
    status[w.id] = { loading: true };
    enqueue(function (done) {
    chrome.runtime.sendMessage({ type: 'SS_DEFINE', word: w.text, context: w.context || null, level: level }, function (res) {
      done();
      if (chrome.runtime.lastError) {
        console.warn('[SS] sendMessage error:', chrome.runtime.lastError.message);
        status[w.id] = { error: 'BAD_RESPONSE' };
        render();
        return;
      }
      if (!res || !res.ok) {
        var code = (res && res.error) || 'BAD_RESPONSE';
        if (code === 'NO_API_KEY' || code === 'INVALID_API_KEY') showBanner();
        else console.warn('[SS] Lookup error:', code, res && res.detail);
        status[w.id] = { error: code };
        render();
        return;
      }
      delete status[w.id];
      var card = res.card || {};
      var phrase = (card.phrase || '').trim();
      if (phrase && phrase.toLowerCase() !== keyOf(w)) {
        adoptPhrase(w, phrase, res.def, card);
        return;
      }
      cache[keyOf(w)] = res.def;
      cardInfo[w.id] = mergeInfo(cardInfo[w.id], card);
      saveLookups();
    });
    });
  }

  // The selection was part of a larger phrase (e.g. "ge" in "ge upp"): the
  // card becomes the phrase, and remembers what was selected. If the phrase
  // is already saved, this card is dropped and the saved one is shown.
  function adoptPhrase(w, phrase, def, card) {
    chrome.storage.local.get({ words: [] }, function (data) {
      var list = data.words || [];
      cache[phrase.toLowerCase()] = def;
      var dup = list.filter(function (x) { return x.id !== w.id && x.text.toLowerCase() === phrase.toLowerCase(); })[0];
      if (dup) {
        delete cardInfo[w.id];
        saveLookups({
          words: list.filter(function (x) { return x.id !== w.id; }),
          ssFocus: { id: dup.id, at: Date.now() }
        });
        return;
      }
      list = list.map(function (x) {
        return x.id === w.id ? Object.assign({}, x, { text: phrase, selected: x.selected || x.text }) : x;
      });
      cardInfo[w.id] = mergeInfo(cardInfo[w.id], card);
      saveLookups({ words: list });
    });
  }

  // ── Manual add ────────────────────────────────────────────────────
  var addRow     = document.getElementById('addRow');
  var addInput   = document.getElementById('addInput');
  var addEnter   = document.getElementById('addEnter');

  // The field is always there under the header. setAddOpen(true) puts the
  // cursor in it; setAddOpen(false) clears it.
  function setAddOpen(open) {
    if (open) setTimeout(function () { addInput.focus(); }, 30);
    else { addInput.value = ''; addInput.parentNode.classList.remove('has-text'); }
  }
  addEnter.addEventListener('mousedown', function (e) { e.preventDefault(); }); // keep focus in the field
  addEnter.addEventListener('click', doManualAdd);
  addInput.addEventListener('input', function () {
    addInput.parentNode.classList.toggle('has-text', !!addInput.value.trim());
  });
  addInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter')  doManualAdd();
    if (e.key === 'Escape') { setAddOpen(false); addInput.blur(); }
  });
  function doManualAdd() {
    var v = (addInput.value || '').trim();
    if (!v) { addInput.focus(); return; }
    addWordText(v, true);
    setAddOpen(false);
  }

  // Add a word with no sentence (typed in, or a tapped word part).
  // A word that is already saved is shown instead. typed: it came from the
  // add field, so a word the lookup doesn't recognize asks before it stays.
  function addWordText(v, typed) {
    v = ssWordCase(v);
    chrome.storage.local.get({ words: [] }, function (data) {
      var list = data.words || [];
      var dup = list.filter(function (x) { return x.text.toLowerCase() === v.toLowerCase(); })[0];
      if (dup) { focusCard(dup.id); return; }
      var w = { text: v, id: Date.now(), added: new Date().toISOString() };
      if (typed) w.typed = true;
      list.unshift(w);
      chrome.storage.local.set({ words: list });
      setTimeout(function () { document.getElementById('scrollArea').scrollTop = 0; }, 50);
    });
  }

  // ── Google Doc — push deck to persistent doc via Docs API ─────────
  var docBtn   = document.getElementById('btnGoogleDoc');
  var docLabel = document.getElementById('docLabel');
  var barError = document.getElementById('barError');
  var docBusy  = false, docSentTimer = null;
  // Progress and errors stay in the footer, next to the button that caused them.
  function showBarError(text) {
    document.getElementById('barErrorText').textContent = text;
    barError.hidden = false;
  }
  document.getElementById('barClose').addEventListener('click', function () {
    barError.hidden = true;
    docBtn.focus();
  });
  function sendToDoc() {
    // Every word that has its meaning goes; the sync only appends words not
    // sent yet. Words still loading (or failed) wait for the next send, so the
    // Doc never gets an empty row that would then count as sent.
    var deckWords = words.filter(isReady);
    if (!deckWords.length || docBusy) return;
    docBusy = true;
    barError.hidden = true;
    clearTimeout(docSentTimer);
    docBtn.disabled = true;
    docLabel.textContent = 'Syncing\u2026';

    chrome.runtime.sendMessage(
      { type: 'SS_GDOC_PUSH', words: deckWords, cache: docCache(deckWords) },
      function (res) {
        docBusy = false;
        if (chrome.runtime.lastError) res = { ok: false, error: chrome.runtime.lastError.message };
        if (res && res.ok) {
          docLabel.textContent = 'Synced';
          docBtn.disabled = false;
          docSentTimer = setTimeout(updateDeckCount, 2500);
          chrome.tabs.create({ url: res.url });
        } else {
          updateDeckCount();
          showBarError('Couldn\u2019t sync to Google Doc. ' + ((res && res.error) || 'Something went wrong.'));
        }
      }
    );
  }
  docBtn.addEventListener('click', sendToDoc);
  document.getElementById('barRetry').addEventListener('click', sendToDoc);

  // Kept words the lookup didn't recognize go out with the learner's own
  // meaning, not the lookup's guesses.
  function docCache(list) {
    var out = Object.assign({}, cache);
    list.forEach(function (w) {
      if (w.own) out[keyOf(w)] = { v: 3, written: w.text, translation: w.note || '', definition: '', example: '', pos: '' };
    });
    return out;
  }

  // ── Download ──────────────────────────────────────────────────────
  // Every word in the list as a CSV file, newest first, one row per word:
  // Swedish ; English ; Similar ; Word type ; Base form ; Example ; Added.
  // Semicolons, because Excel set to Swedish reads commas as part of the
  // text; Sheets, Numbers, Anki and Quizlet detect them on their own. Swedish
  // and English come first so Anki or Quizlet can make flashcards from it.
  var CSV_HEAD = ['Swedish', 'English', 'Similar', 'Word type', 'Base form', 'Example', 'Added'];

  function csvCell(v) {
    v = String(v == null ? '' : v).replace(/\s*\r?\n\s*/g, ' ').trim();
    return /[;"]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }

  function csvRow(w) {
    var added = (w.added || '').slice(0, 10);
    // A word kept with "Keep it anyway": the learner's own meaning only.
    if (w.own) return [w.text, w.note || '', '', '', '', '', added];
    var def = readDef(cache[keyOf(w)]);
    if (!def) return [w.text, '', '', '', '', '', added];
    // en/ett stays with the noun, as in the Google Doc ("en skolgård").
    var g = def.forms && def.pos === 'noun' && (def.forms.gender === 'en' || def.forms.gender === 'ett') ? def.forms.gender + ' ' : '';
    var base = def.baseForm && def.baseForm.toLowerCase() !== keyOf(w) ? def.baseForm : '';
    return [g + shownText(w, def), def.translation, (def.sv && def.sv.similar) || '', def.pos,
            base, def.example, added];
  }

  document.getElementById('btnExport').addEventListener('click', function () {
    var list = words.slice();
    if (!list.length) return;
    var text = [CSV_HEAD].concat(list.map(csvRow))
      .map(function (r) { return r.map(csvCell).join(';'); }).join('\r\n');
    // The byte-order mark tells Excel the file is UTF-8, so å, ä and ö show.
    var blob = new Blob(['\ufeff' + text + '\r\n'], { type: 'text/csv;charset=utf-8' });
    var url  = URL.createObjectURL(blob);
    var a    = document.createElement('a'); a.href = url;
    var d = new Date(), pad = function (n) { return (n < 10 ? '0' : '') + n; };
    a.download = 'swedish-sidekick-' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  // ── Deck count / footer state ─────────────────────────────────────
  function isReady(w) { return !!(w.own || cache[keyOf(w)]); }
  function updateDeckCount() {
    var n = words.length;
    var fresh = words.filter(function (w) { return !isSent(w); }).length;
    var waiting = words.filter(function (w) { return !isSent(w) && !isReady(w); }).length;
    // "Google" drops on narrow panels (CSS) so the label never clips.
    if (!docBusy) docLabel.innerHTML = 'Sync to <span class="wide">Google </span>Doc';
    var sum = document.getElementById('listSum');
    if (sum) {
      var count = '<strong>' + n + (n === 1 ? ' word' : ' words') + '</strong>';
      sum.innerHTML = waiting ? count + ' \u00b7 ' + waiting + ' not ready yet'
        : fresh === n ? count
        : fresh ? count + ' \u00b7 ' + fresh + ' not synced yet'
        : count + ' \u00b7 all in your Google Doc';
    }
    document.getElementById('btnExport').disabled = n === 0;
    if (!docBusy) docBtn.disabled = !words.some(isReady);
    if (!n) barError.hidden = true;
  }

  // ── Helpers ───────────────────────────────────────────────────────
  function mk(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }
  function esc(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  function escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function boldWord(text, word) {
    var e = esc(text);
    var w = esc(word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return e.replace(new RegExp('(' + w + ')', 'gi'), '<strong>$1</strong>');
  }
  function makePosTag(pos, side) {
    var p = (pos || '').toLowerCase();
    var cls = 'pos-other';
    // 'adv' before 'verb': "adverb" contains "verb"
    if (p.indexOf('adv') !== -1)         cls = 'pos-adv';
    else if (p.indexOf('adj') !== -1)    cls = 'pos-adj';
    else if (p.indexOf('noun') !== -1)   cls = 'pos-noun';
    else if (p.indexOf('verb') !== -1)   cls = 'pos-verb';
    else if (p.indexOf('phrase') !== -1) cls = 'pos-phrase';
    var tag = mk('span', 'pos-tag ' + cls);
    var key = cls === 'pos-other' ? 'other' : { 'pos-adv': 'adverb', 'pos-adj': 'adjective', 'pos-noun': 'noun', 'pos-verb': 'verb', 'pos-phrase': 'phrase' }[cls];
    tag.textContent = ui(side).pos[key] || pos;
    return tag;
  }
  function skeletonHTML() {
    return '<div class="sk-st" role="status"><span class="dot" aria-hidden="true"></span>Looking up\u2026</div>' +
      '<div class="definition-loading" aria-hidden="true">' +
      '<div class="skeleton w2"></div><div class="skeleton w3"></div><div class="skeleton block"></div></div>';
  }
  function svgPlus() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
  }
  function svgChevron(up) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (up ? '<polyline points="18 15 12 9 6 15"/>' : '<polyline points="6 9 12 15 18 9"/>') + '</svg>';
  }
  function svgClose() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
  }

  function svgSpark() {
    return '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z"/></svg>';
  }
  function svgSpeaker() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>' +
      '<path d="M19.07 4.93a10 10 0 010 14.14M15.54 8.46a5 5 0 010 7.07"/></svg>';
  }

})();
