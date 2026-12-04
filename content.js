// content.js — Swedish Sidekick
(function () {
  'use strict';

  var SKIP = new Set(['SCRIPT','STYLE','NOSCRIPT','IFRAME','TEXTAREA','INPUT','SELECT','CODE','PRE','SVG','HEAD']);
  var allWords = [];
    var highlightPending = false;

  // ── Safe chrome API wrapper ───────────────────────────────────────
  // After an extension reload the content script's chrome context is
  // invalidated. Any chrome.* call will throw "Extension context
  // invalidated". We catch this and silently stop — the user just
  // needs to refresh the page to get the new content script.
  function isContextValid() {
    try {
      // Accessing chrome.runtime.id throws if context is gone
      return !!(chrome && chrome.runtime && chrome.runtime.id);
    } catch (e) {
      return false;
    }
  }

  function safeStorageGet(keys, cb) {
    if (!isContextValid()) return;
    try { chrome.storage.local.get(keys, cb); }
    catch (e) { handleContextError(e); }
  }

  function safeStorageSet(obj, cb) {
    if (!isContextValid()) return;
    try { chrome.storage.local.set(obj, cb); }
    catch (e) { handleContextError(e); }
  }

  function safeOnChanged(listener) {
    if (!isContextValid()) return;
    try { chrome.storage.onChanged.addListener(listener); }
    catch (e) { handleContextError(e); }
  }

  function handleContextError(e) {
    if (e && e.message && e.message.indexOf('Extension context') !== -1) {
      // Context is gone — disconnect the MutationObserver and stop
      try { observer.disconnect(); } catch (_) {}
    } else {
      console.warn('[SS] chrome API error:', e);
    }
  }

  // ── Load & watch ──────────────────────────────────────────────────
  safeStorageGet({ words: [] }, function (data) {
    allWords = (data && data.words) || [];
    scheduleHighlight();
  });

  safeOnChanged(function (changes, area) {
    if (area !== 'local' || !changes.words) return;
    allWords = changes.words.newValue || [];
    scheduleHighlight();
  });

  // Debounce highlight refreshes
  function scheduleHighlight() {
    if (highlightPending) return;
    highlightPending = true;
    setTimeout(function () {
      highlightPending = false;
      removeHighlights();
      applyHighlights();
    }, 0);
  }

  // ── Peek card ─────────────────────────────────────────────────────
  // Nothing is looked up until the learner asks. Selecting a word (or up to
  // three) shows a "Learn" chip with the Sidekick dots; tapping it opens a
  // small card with the meaning, Liknar and "Add to my words". A longer
  // selection shows a "Translate" chip; tapping it shows the English
  // translation only, with nothing to add.
  // Everything lives in a closed shadow root, so the page's CSS can't reach it.
  var host = null, shadow = null, peek = null, chipOpen = false;
  var ADDED_MS = 1200;   // how long "Added" shows before the card closes itself

  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  // Icons drawn with DOM calls: pages with Trusted Types throw on innerHTML.
  function icon(paths, cls) {
    var NS = 'http://www.w3.org/2000/svg';
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 16 16');
    s.setAttribute('aria-hidden', 'true');
    if (cls) s.setAttribute('class', cls);
    paths.forEach(function (d) {
      var p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      s.appendChild(p);
    });
    return s;
  }
  var ICON = {
    plus:   ['M8 3v10M3 8h10'],
    search: ['M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10z', 'M10.6 10.6 14 14'],
    close:  ['M4 4l8 8M12 4l-8 8'],
    speak:  ['M2.5 6h2.2L8 3.2v9.6L4.7 10H2.5z', 'M10.6 5.6a3.4 3.4 0 0 1 0 4.8', 'M12.4 3.8a6 6 0 0 1 0 8.4'],
    check:  ['M3.5 8.5 6.5 11.5 12.5 4.5'],
    panel:  ['M2.5 3.5h11v9h-11z', 'M9.5 3.5v9']
  };

  // The two dots from the Sidekick mark, for the Learn chip.
  function dotsIcon() {
    var NS = 'http://www.w3.org/2000/svg';
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 16 16');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('class', 'ic dots');
    [[5, 8.7], [11, 7.3]].forEach(function (c) {
      var e = document.createElementNS(NS, 'circle');
      e.setAttribute('cx', c[0]); e.setAttribute('cy', c[1]); e.setAttribute('r', '2.4');
      s.appendChild(e);
    });
    return s;
  }

  function isEditable(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    var t = el.tagName;
    return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT';
  }

  function ensureHost() {
    if (host && host.isConnected) return;
    host = document.createElement('div');
    host.id = 'ss-peek-host';
    host.setAttribute('style', 'all:initial;position:absolute;top:0;left:0;z-index:2147483647;');
    shadow = host.attachShadow({ mode: 'closed' });
    try {
      var sheet = new CSSStyleSheet();
      sheet.replaceSync(PEEK_CSS);
      shadow.adoptedStyleSheets = [sheet];
    } catch (e) {
      var st = document.createElement('style');
      st.textContent = PEEK_CSS;
      shadow.appendChild(st);
    }
    document.documentElement.appendChild(host);
  }

  function themeThen(cb) {
    var sys = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (!isContextValid()) { cb(sys); return; }
    try {
      chrome.storage.local.get({ theme: '' }, function (d) {
        cb(d && d.theme ? d.theme === 'dark' : sys);
      });
    } catch (e) { cb(sys); }
  }

  function clearShadow() {
    if (!shadow) return;
    Array.prototype.slice.call(shadow.childNodes).forEach(function (n) {
      if (n.tagName !== 'STYLE') n.remove();
    });
  }

  // Below the selection, like a note pinned under the word; above it when there's no room.
  function place(el, rect) {
    var w = el.offsetWidth || 280, ht = el.offsetHeight || 150;
    var sx = window.scrollX, sy = window.scrollY;
    var cx = rect.left + rect.width / 2;
    var left = Math.max(sx + 8, Math.min(cx + sx - 28, sx + window.innerWidth - w - 8));
    if (el.classList.contains('chip')) left = Math.max(sx + 6, Math.min(cx + sx - w / 2, sx + window.innerWidth - w - 6));
    var below = rect.bottom + ht + 16 <= window.innerHeight || rect.top < ht + 16;
    var top = below ? rect.bottom + sy + 8 : rect.top + sy - ht - 8;
    el.classList.toggle('above', !below);
    // The little arrow points at the word.
    el.style.setProperty('--arrow-x', Math.max(14, Math.min(w - 24, cx + sx - left - 5)) + 'px');
    host.style.left = left + 'px';
    host.style.top = top + 'px';
  }

  // ── Chip (drag-select) ──
  // word: true for the "+ Learn" chip (word card), false for "Translate".
  function showChip(text, rect, ctx, word) {
    closeAll();
    ensureHost();
    themeThen(function (dark) {
      var chip = h('button', 'chip' + (dark ? ' dark' : ''));
      chip.type = 'button';
      chip.appendChild(word ? dotsIcon() : icon(ICON.search, 'ic'));
      chip.appendChild(document.createTextNode(word ? 'Learn' : 'Translate'));
      chip.addEventListener('mousedown', function (e) { e.stopPropagation(); e.preventDefault(); });
      chip.addEventListener('click', function (e) {
        e.stopPropagation();
        if (word) showPeek(text, rect, ctx);
        else showTranslation(text, rect);
      });
      clearShadow();
      shadow.appendChild(chip);
      chipOpen = true;
      place(chip, rect);
    });
  }

  // ── Translation card (longer selections) ──
  // English only: no word type, no Liknar, no Add.
  function showTranslation(text, rect) {
    closeAll();
    ensureHost();
    var me = { mode: 'tr', text: text, shown: text, rect: rect, status: 'loading', data: null, error: null, dark: false };
    peek = me;
    themeThen(function (dark) {
      if (peek !== me) return;
      me.dark = dark;
      renderPeek();
    });
    translate(me);
  }

  function translate(me) {
    me.status = 'loading'; me.error = null;
    renderPeek();
    if (!isContextValid()) { me.status = 'error'; me.error = 'RELOAD'; renderPeek(); return; }
    try {
      chrome.runtime.sendMessage({ type: 'SS_TRANSLATE', sentence: me.text }, function (res) {
        if (peek !== me) return;
        if (chrome.runtime.lastError || !res) { me.status = 'error'; me.error = 'BAD_RESPONSE'; }
        else if (res.ok) { me.status = 'ok'; me.data = res.result; }
        else { me.status = 'error'; me.error = res.error || 'BAD_RESPONSE'; }
        renderPeek();
      });
    } catch (e) {
      me.status = 'error'; me.error = 'RELOAD';
      renderPeek();
    }
  }

  function renderTranslation(me) {
    var card = h('div', 'card tr' + (me.dark ? ' dark' : ''));
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Sidekick: English translation');
    card.addEventListener('mousedown', function (e) { e.stopPropagation(); });
    // One row: the translation (or its state) and the ×. The selection itself
    // is already highlighted on the page, so it isn't repeated here.
    var hd = h('div', 'hd');
    var body = h('div', 'trb');
    if (me.status === 'loading') {
      var st = h('p', 'st');
      st.setAttribute('role', 'status');
      st.appendChild(h('span', 'dot'));
      st.appendChild(document.createTextNode('Translating\u2026'));
      body.appendChild(st);
      body.appendChild(h('div', 'sk w2'));
    } else if (me.status === 'error') {
      var er = h('p', 'err', ERRORS[me.error] || 'Couldn\u2019t translate this.');
      er.setAttribute('role', 'status');
      body.appendChild(er);
    } else {
      var en = h('p', 'en', (me.data && me.data.translation) || '');
      en.lang = 'en';
      body.appendChild(en);
    }
    hd.appendChild(body);
    var acts = h('div', 'acts');
    var cls = h('button', 'ib');
    cls.type = 'button';
    cls.setAttribute('aria-label', 'Close');
    cls.appendChild(icon(ICON.close));
    cls.addEventListener('click', function () { closeAll(); });
    acts.appendChild(cls);
    hd.appendChild(acts);
    card.appendChild(hd);
    if (me.status === 'error') {
      var btns = h('div', 'btns');
      if (me.error === 'NO_API_KEY' || me.error === 'INVALID_API_KEY') btns.appendChild(btn('Open side panel', 'secondary', null, function () { openPanel(null); }));
      else if (me.error !== 'RELOAD') btns.appendChild(btn('Try again', 'secondary', null, function () { translate(me); }));
      if (btns.childNodes.length) card.appendChild(btns);
    }
    showCard(card, me.rect);
  }

  // ── Card ──
  function showPeek(text, rect, ctx) {
    closeAll();
    ensureHost();
    var shown = ssWordCase(text, ctx && ctx.sentence) || text;
    peek = { text: text, shown: shown, rect: rect, ctx: ctx, status: 'loading', data: null, error: null, addedId: null, dark: false };
    var me = peek;
    themeThen(function (dark) {
      if (peek !== me) return;
      me.dark = dark;
      renderPeek();
    });
    if (!isContextValid()) { me.status = 'error'; me.error = 'RELOAD'; renderPeek(); return; }
    // Already in the list? Then the card says so from the start.
    checkSaved(me, shown);
    lookup(me);
  }

  function checkSaved(me, text) {
    safeStorageGet({ words: [] }, function (d) {
      if (peek !== me || me.addedId) return;
      var k = String(text || '').toLowerCase();
      var hit = ((d && d.words) || []).filter(function (w) { return w.text.toLowerCase() === k; })[0];
      if (hit) { me.addedId = hit.id; renderPeek(); }
    });
  }

  // The dictionary form of an inflected word ("strypte" -> "strypa"), if any.
  // Add keeps it on the word, so the panel can reuse a saved base word's lookup.
  function baseOf(me) {
    var d = me.status === 'ok' ? me.data : null;
    if (!d || !d.recognized || d.phrase || !d.base) return null;
    var b = String(d.base).trim();
    return b && b.toLowerCase() !== me.shown.toLowerCase() ? b : null;
  }

  function lookup(me) {
    me.status = 'loading'; me.error = null;
    renderPeek();
    try {
      chrome.runtime.sendMessage({ type: 'SS_PEEK', word: me.shown, context: me.ctx && me.ctx.sentence }, function (res) {
        if (peek !== me) return;
        if (chrome.runtime.lastError || !res) { me.status = 'error'; me.error = 'BAD_RESPONSE'; }
        else if (res.ok) { me.status = 'ok'; me.data = res.peek; }
        else { me.status = 'error'; me.error = res.error || 'BAD_RESPONSE'; }
        renderPeek();
      });
    } catch (e) {
      me.status = 'error'; me.error = 'RELOAD';
      renderPeek();
    }
  }

  var POS_CLASS = { noun: 'noun', verb: 'verb', adjective: 'adj', adverb: 'adv' };
  var ERRORS = {
    NO_API_KEY:      'Add your Claude API key in the side panel to look up words.',
    INVALID_API_KEY: 'Your Claude API key was not accepted. Check it in the side panel.',
    NO_CREDIT:       'Your Claude account is out of credit.',
    SPEND_LIMIT:     'Your Claude account reached its spend limit.',
    RATE_LIMIT:      'Too many lookups at once. Wait a moment.',
    BUSY:            'Claude is busy right now.',
    NETWORK:         'No connection.',
    RELOAD:          'Sidekick was updated. Refresh this page to use it.'
  };

  function renderPeek() {
    var me = peek;
    if (!me || !shadow) return;
    if (me.mode === 'tr') { renderTranslation(me); return; }
    var d = me.data;
    var card = h('div', 'card' + (me.dark ? ' dark' : ''));
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Sidekick: ' + me.shown);
    card.addEventListener('mousedown', function (e) { e.stopPropagation(); });

    // Header: [en] word [type]   speaker ×
    var hd = h('div', 'hd');
    var tg = h('div', 'tg');
    if (d && d.gender && d.pos === 'noun' && !d.base) tg.appendChild(h('span', 'gender', d.gender));
    var word = h('span', 'word', d && d.written && d.written.toLowerCase() === me.shown.toLowerCase() ? d.written : me.shown);
    word.lang = 'sv';
    tg.appendChild(word);
    if (d && d.pos && d.pos !== 'other') tg.appendChild(h('span', 'pos ' + (POS_CLASS[d.pos] || 'other'), d.pos === 'adjective' ? 'adj' : d.pos));
    hd.appendChild(tg);
    var acts = h('div', 'acts');
    var spk = h('button', 'ib');
    spk.type = 'button';
    spk.setAttribute('aria-label', 'Pronounce ' + me.shown);
    spk.appendChild(icon(ICON.speak));
    spk.addEventListener('click', function () { say(me.shown); });
    var cls = h('button', 'ib');
    cls.type = 'button';
    cls.setAttribute('aria-label', 'Close');
    cls.appendChild(icon(ICON.close));
    cls.addEventListener('click', function () { closeAll(); });
    acts.appendChild(spk); acts.appendChild(cls);
    hd.appendChild(acts);
    card.appendChild(hd);

    if (me.status === 'loading') {
      var st = h('p', 'st');
      st.setAttribute('role', 'status');
      st.appendChild(h('span', 'dot'));
      st.appendChild(document.createTextNode('Looking up…'));
      card.appendChild(st);
      card.appendChild(h('div', 'sk w2'));
      card.appendChild(h('div', 'sk w3'));
    } else if (me.status === 'error') {
      var er = h('p', 'err', ERRORS[me.error] || 'Couldn’t look this up.');
      er.setAttribute('role', 'status');
      card.appendChild(er);
    } else if (d) {
      if (d.meaning) card.appendChild(h('p', 'gloss', d.meaning));
      if (d.phrase && d.phrase.toLowerCase() !== me.shown.toLowerCase()) card.appendChild(line('part of', d.phrase));
      else if (d.base && d.base.toLowerCase() !== me.shown.toLowerCase()) card.appendChild(line('form of', (d.gender && d.pos === 'noun' ? d.gender + ' ' : '') + d.base));
      if (d.similar) {
        var lk = h('p', 'lik');
        lk.lang = 'sv';
        lk.appendChild(h('span', 'k', 'Liknar'));
        lk.appendChild(document.createTextNode(d.similar));
        card.appendChild(lk);
      }
      if (!d.recognized) card.appendChild(h('p', 'note', 'This doesn’t look like a Swedish word.'));
    }

    // Actions
    var btns = h('div', 'btns');
    if (me.status === 'error' && (me.error === 'NO_API_KEY' || me.error === 'INVALID_API_KEY')) {
      btns.appendChild(btn('Open side panel', 'secondary', null, function () { openPanel(null); }));
    } else if (me.status === 'error' && me.error === 'RELOAD') {
      // nothing to do but refresh
    } else if (me.justAdded) {
      // Just added: a short confirmation, then the card closes on its own.
      var ok = h('span', 'done wide');
      ok.setAttribute('role', 'status');
      ok.appendChild(icon(ICON.check, 'ic'));
      ok.appendChild(document.createTextNode(me.justAdded));
      btns.appendChild(ok);
    } else if (me.addedId) {
      // A status pill (not a button) and a real outlined button next to it.
      btns.className = 'btns pair';
      var done = h('span', 'done');
      done.setAttribute('role', 'status');
      done.appendChild(icon(ICON.check, 'ic'));
      done.appendChild(document.createTextNode('In my words'));
      btns.appendChild(done);
      btns.appendChild(btn('Open in panel', 'secondary', ICON.panel, function () { openPanel(me.addedId); }));
    } else {
      var add = btn('Add to my words', 'primary', ICON.plus, function () { addFromPeek(me); });
      add.title = 'Add to my words (Enter)';
      btns.appendChild(add);
      if (me.status === 'error') btns.appendChild(btn('Try again', 'secondary', null, function () { lookup(me); }));
    }
    if (btns.childNodes.length) card.appendChild(btns);

    showCard(card, me.rect);
  }

  // Puts a peek or translation card on the page. A card that replaces one
  // already showing (loading → result, Add → Added) doesn't play the entry
  // animation again, which would blink it out and back in.
  function showCard(card, rect) {
    if (shadow.querySelector('.card')) card.classList.add('still');
    clearShadow();
    shadow.appendChild(card);
    place(card, rect);
  }

  function line(label, value) {
    var p = h('p', 'formof');
    p.appendChild(document.createTextNode(label + ' '));
    var b = h('b', null, value);
    b.lang = 'sv';
    p.appendChild(b);
    return p;
  }

  function btn(label, kind, ic, onClick) {
    var b = h('button', 'btn ' + kind);
    b.type = 'button';
    if (ic) b.appendChild(icon(ic, 'ic'));
    b.appendChild(document.createTextNode(label));
    if (onClick) b.addEventListener('click', function (e) { e.stopPropagation(); onClick(); });
    return b;
  }

  function say(text) {
    try {
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'sv-SE'; u.rate = 0.85;
      var v = speechSynthesis.getVoices().filter(function (x) { return /^sv/i.test(x.lang); })[0];
      if (v) u.voice = v;
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch (e) {}
  }

  function openPanel(focusId) {
    if (!isContextValid()) return;
    try { chrome.runtime.sendMessage({ type: 'SS_OPEN_PANEL', focusId: focusId || null }, function () { void chrome.runtime.lastError; }); }
    catch (e) { handleContextError(e); }
  }

  function addFromPeek(me) {
    if (!isContextValid()) { me.status = 'error'; me.error = 'RELOAD'; renderPeek(); return; }
    addWord(me.text, me.ctx, me.status === 'ok' ? me.data : null, baseOf(me), function (id, dup) {
      me.addedId = id;
      me.justAdded = dup ? 'Already in my words' : 'Added';
      if (peek !== me) return;
      renderPeek();
      setTimeout(function () { if (peek === me) closeAll(); }, ADDED_MS);
    });
  }

  function closeAll() {
    peek = null; chipOpen = false;
    if (shadow) clearShadow();
  }

  // ── Fold handle ──
  // A slim tab on the page's right edge, up near the top. While the panel is
  // closed it shows the extension's mark and opens the panel again. While the
  // panel is open it sits right against the panel's edge with a chevron, so the
  // panel's fold tab looks like it sticks out of the panel (Chrome won't let
  // the panel draw past its own border); clicking it folds the panel.
  var foldHost = null, foldMode = null;
  function setFoldHandle(mode) {
    if (window.top !== window) return;
    if (foldHost && (!mode || mode !== foldMode || !foldHost.isConnected)) { foldHost.remove(); foldHost = null; }
    foldMode = mode || null;
    if (!mode || foldHost) return;
    foldHost = document.createElement('div');
    foldHost.id = 'ss-fold-host';
    foldHost.setAttribute('style', 'all:initial;position:fixed;top:119px;right:0;z-index:2147483646;');
    var root = foldHost.attachShadow({ mode: 'closed' });
    try {
      var sheet = new CSSStyleSheet();
      sheet.replaceSync(FOLD_CSS);
      root.adoptedStyleSheets = [sheet];
    } catch (e) {
      var st = document.createElement('style');
      st.textContent = FOLD_CSS;
      root.appendChild(st);
    }
    var tab = h('button', 'tab');
    tab.type = 'button';
    if (mode === 'open') {
      tab.classList.add('fold');
      tab.setAttribute('aria-label', 'Fold Swedish Sidekick away');
      tab.title = 'Fold the panel away';
      var NS = 'http://www.w3.org/2000/svg';
      var chev = document.createElementNS(NS, 'svg');
      chev.setAttribute('viewBox', '0 0 16 16');
      chev.setAttribute('aria-hidden', 'true');
      chev.setAttribute('class', 'chev');
      var cp = document.createElementNS(NS, 'path');
      cp.setAttribute('d', 'M6 4 10 8 6 12');
      chev.appendChild(cp);
      tab.appendChild(chev);
      tab.addEventListener('click', function () {
        try { chrome.runtime.sendMessage({ type: 'SS_FOLD_PANEL' }, function () { void chrome.runtime.lastError; }); }
        catch (e) { handleContextError(e); }
      });
    } else {
      tab.setAttribute('aria-label', 'Open Swedish Sidekick');
      tab.title = 'Open Swedish Sidekick';
      // At rest: the extension's mark on its ink tile. On hover or press the tab
      // turns teal and the mark's two dots peek out from the edge.
      tab.appendChild(mark());
      var eyes = h('span', 'eyes');
      eyes.setAttribute('aria-hidden', 'true');
      eyes.appendChild(h('i'));
      eyes.appendChild(h('i'));
      tab.appendChild(eyes);
      tab.addEventListener('click', function () { openPanel(null); });
    }
    themeThen(function (dark) { if (dark) tab.classList.add('dark'); });
    root.appendChild(tab);
    document.documentElement.appendChild(foldHost);
  }
  // Same drawing as the panel header's logo (sidepanel.html .logo).
  function mark() {
    var NS = 'http://www.w3.org/2000/svg';
    var tile = h('span', 'logo');
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '3.75 3.8 24 24');
    s.setAttribute('aria-hidden', 'true');
    [[12, 12.6], [20, 11.2]].forEach(function (c) {
      var e = document.createElementNS(NS, 'circle');
      e.setAttribute('cx', c[0]); e.setAttribute('cy', c[1]); e.setAttribute('r', '3');
      e.setAttribute('class', 'dot');
      s.appendChild(e);
    });
    var p = document.createElementNS(NS, 'path');
    p.setAttribute('d', 'M5 15.8L26.5 11.4L25.8 19.6L6 23.2Z');
    p.setAttribute('class', 'swipe');
    s.appendChild(p);
    tile.appendChild(s);
    return tile;
  }
  // Shown while the panel is closed (however it was closed), unless turned
  // off in the panel's ⋯ menu.
  var foldState = { panelFolded: false, showHandle: true, panelOpen: false };
  function foldModeFor(st) {
    if (!st.showHandle) return null;
    if (st.panelFolded) return 'closed';
    return st.panelOpen ? 'open' : null;
  }
  safeStorageGet(foldState, function (d) {
    if (d) foldState = { panelFolded: !!d.panelFolded, showHandle: d.showHandle !== false, panelOpen: !d.panelFolded && !!d.panelOpen };
    setFoldHandle(foldModeFor(foldState));
  });
  safeOnChanged(function (changes, area) {
    if (area !== 'local' || !(changes.panelFolded || changes.showHandle || changes.panelOpen)) return;
    if (changes.panelFolded) foldState.panelFolded = !!changes.panelFolded.newValue;
    if (changes.panelOpen) foldState.panelOpen = !!changes.panelOpen.newValue;
    if (changes.showHandle) foldState.showHandle = changes.showHandle.newValue !== false;
    setFoldHandle(foldModeFor(foldState));
  });
  // The panel asks whether this page shows the tab, to hide its own fallback.
  try {
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (!msg || msg.type !== 'SS_HAS_EDGE_TAB') return;
      sendResponse(window.top === window && foldMode === 'open' && !!foldHost && foldHost.isConnected);
    });
  } catch (e) { handleContextError(e); }
  var FOLD_CSS = [
    ':host{all:initial}',
    '.tab{all:unset;position:relative;box-sizing:border-box;width:36px;height:40px;display:flex;align-items:center;justify-content:center;cursor:pointer;overflow:hidden;',
    '  border-radius:12px 0 0 12px;background:#FFFFFF;border:1px solid #E4E4E7;border-right:none;',
    '  box-shadow:0 1px 2px rgba(17,24,39,.06),0 8px 20px rgba(17,24,39,.12);',
    '  transition:width .22s cubic-bezier(.3,1.3,.5,1),background .18s ease,border-color .18s ease}',
    '.tab.dark{background:#171B22;border-color:#2A313C;box-shadow:0 8px 20px rgba(0,0,0,.4)}',
    '.tab:focus-visible{outline:2px solid #0F766E;outline-offset:1px}',
    '.logo{width:24px;height:24px;border-radius:7px;background:#18181B;display:flex;align-items:center;justify-content:center;transition:opacity .15s ease,transform .2s ease}',
    '.logo svg{width:18px;height:18px}',
    '.logo .dot{fill:#FFFFFF}.logo .swipe{fill:#2DD4BF;fill-opacity:.88}',
    '.tab.dark .logo{background:#E9EDF2}.tab.dark .logo .dot{fill:#0E1116}',
    /* Peeking: teal tab, the two dots slide in from the edge and glance left. */
    '.eyes{position:absolute;top:50%;left:50%;display:flex;gap:5px;opacity:0;transform:translate(2px,-50%);transition:opacity .15s ease,transform .25s cubic-bezier(.3,1.4,.5,1)}',
    '.eyes i{display:block;width:7px;height:7px;border-radius:50%;background:#0E1116}',
    '.eyes i:last-child{margin-top:-3px}',
    '.tab:hover,.tab:focus-visible,.tab:active{width:44px;background:#2DD4BF;border-color:#2DD4BF}',
    '.tab:hover .logo,.tab:focus-visible .logo,.tab:active .logo{opacity:0;transform:scale(.7)}',
    '.tab:hover .eyes,.tab:focus-visible .eyes,.tab:active .eyes{opacity:1;transform:translate(-50%,-50%)}',
    '.tab:active .eyes{transform:translate(calc(-50% - 3px),-50%)}',
    /* Open panel: a chevron tab flush against the panel, folds it on click. */
    '.tab.fold{width:22px;color:#52525B}',
    '.tab.fold.dark{color:#A1A1AA}',
    '.chev{width:12px;height:12px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
    '.tab.fold:hover,.tab.fold:focus-visible,.tab.fold:active{width:28px;color:#0E1116}',
    '@media (prefers-reduced-motion:reduce){.tab,.logo,.eyes{transition:none}}'
  ].join('\n');

  // ── Triggers ──
  document.addEventListener('mouseup', function (e) {
    if (host && e.target === host) return;
    setTimeout(function () {
      var sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) {
        if (chipOpen) closeAll();
        return;
      }
      var text = sel.toString().trim();
      if (!text || text.length > 600) return;
      var range = sel.getRangeAt(0);
      var anchor = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
      if (isEditable(anchor) || isEditable(document.activeElement)) return;
      var rect = endRect(range);
      var ctx = captureContext(range);
      // A word or a short phrase: "+ Learn". Anything longer: "Translate".
      showChip(text, rect, ctx, text.split(/\s+/).length <= 3);
    }, 10);
  });

  // Where the selection ends: the whole selection when it's on one line,
  // otherwise the end of its last line, where the mouse let go.
  function endRect(range) {
    var full = range.getBoundingClientRect();
    var rects = range.getClientRects();
    var last = null;
    for (var i = rects.length - 1; i >= 0; i--) { if (rects[i].width > 0) { last = rects[i]; break; } }
    if (!last || last.top < full.top + 4) return full;
    var w = Math.min(24, last.width);
    return { left: last.right - w, right: last.right, width: w, top: last.top, bottom: last.bottom, height: last.height };
  }

  document.addEventListener('mousedown', function (e) {
    if (host && e.target === host) return;
    if (peek || chipOpen) closeAll();
  });
  document.addEventListener('keydown', function (e) {
    if (!peek && !chipOpen) return;
    if (e.key === 'Escape') { closeAll(); return; }
    if (e.key === 'Enter' && peek && peek.mode !== 'tr' && !peek.addedId && peek.error !== 'RELOAD' &&
        peek.error !== 'NO_API_KEY' && peek.error !== 'INVALID_API_KEY' && !isEditable(document.activeElement)) {
      e.preventDefault();
      addFromPeek(peek);
    }
  }, true);

  // ── Add word to storage ───────────────────────────────────────────
  // A word that is already in the list is not added again; done gets its id.
  // peekData (optional) is the peek result, so the panel card can show the
  // meaning while the full lookup runs. base (optional) is the dictionary
  // form of an inflected word: when that word is saved too, the panel builds
  // this card from its lookup instead of making a new call.
  function addWord(text, ctx, peekData, base, done) {
    text = ssWordCase(text, ctx && ctx.sentence);
    if (!text) return;
    safeStorageGet({ words: [] }, function (data) {
      var list = (data && data.words) || [];
      var k = text.toLowerCase();
      var dup = list.filter(function (w) { return w.text.toLowerCase() === k; })[0];
      if (dup) {
        safeStorageSet({ ssFocus: { id: dup.id, at: Date.now() } });
        if (done) done(dup.id, true);
        return;
      }
      var entry = { text: text, id: Date.now(), added: new Date().toISOString() };
      if (ctx && ctx.sentence) { entry.context = ctx.sentence; entry.source = ctx.source; }
      if (base) entry.base = base;
      if (peekData) entry.peek = { meaning: peekData.meaning || '', pos: peekData.pos || '', gender: peekData.gender || '' };
      list.unshift(entry);
      safeStorageSet({ words: list });
      if (done) done(entry.id, false);
    });
  }

  var PEEK_CSS = [
    ':host{all:initial}',
    '*{box-sizing:border-box}',
    '.card,.chip{--bg:#FFFFFF;--fg:#18181B;--fg2:#52525B;--muted:#6B6B73;--stroke:#E4E4E7;--stroke2:#D4D4D8;--hover:#F4F4F5;',
    '  --ink:#18181B;--on-ink:#FFFFFF;--accent:#0F766E;--accent-soft:rgba(15,118,110,.10);--sk:#F1F1F3;--shine:rgba(15,118,110,.14);--danger:#B91C1C;',
    '  --noun-bg:#F2F3F9;--noun-fg:#5A6399;--verb-bg:#F9F3EE;--verb-fg:#8A5634;--adj-bg:#F6F2F9;--adj-fg:#7D6496;--adv-bg:#EFF5F6;--adv-fg:#3F6970;--oth-bg:#F3F3F4;--oth-fg:#6B6B74;',
    '  --shadow:0 1px 2px rgba(17,24,39,.06),0 12px 28px rgba(17,24,39,.16);',
    "  font-family:'Sidekick Inter',Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:var(--fg);-webkit-font-smoothing:antialiased;text-align:left;letter-spacing:normal;line-height:normal}",
    '.dark{--bg:#171B22;--fg:#E9EDF2;--fg2:#B3BCC8;--muted:#8B95A3;--stroke:#2A313C;--stroke2:#3A4250;--hover:#1F2530;',
    '  --ink:#E9EDF2;--on-ink:#0E1116;--accent:#5EEAD4;--accent-soft:rgba(94,234,212,.12);--sk:#1F2530;--shine:rgba(94,234,212,.16);--danger:#F87171;',
    '  --noun-bg:#1F2130;--noun-fg:#9BA3CF;--verb-bg:#29211B;--verb-fg:#CFA585;--adj-bg:#25202B;--adj-fg:#B8A3CC;--adv-bg:#1A2527;--adv-fg:#8DB5BD;--oth-bg:#232327;--oth-fg:#9A9AA3;',
    '  --shadow:inset 0 1px 0 rgba(255,255,255,.04),0 12px 30px rgba(0,0,0,.45)}',
    '.card{position:relative;width:288px;max-width:calc(100vw - 16px);background:var(--bg);border:1px solid var(--stroke);border-radius:14px;box-shadow:var(--shadow);',
    '  padding:12px 14px 14px;display:flex;flex-direction:column;gap:6px;animation:in .22s cubic-bezier(.3,1.3,.5,1)}',
    '.card::before{content:"";position:absolute;top:-6px;left:var(--arrow-x,28px);width:10px;height:10px;background:var(--bg);border-left:1px solid var(--stroke);border-top:1px solid var(--stroke);transform:rotate(45deg)}',
    '.card.above::before{top:auto;bottom:-6px;transform:rotate(225deg)}',
    '@keyframes in{from{opacity:0;transform:translateY(-4px) scale(.97)}to{opacity:1;transform:none}}',
    '.card.still{animation:none}',
    '.hd{display:flex;align-items:center;gap:6px;min-height:28px}',
    '.tr .hd{align-items:flex-start}',
    '.tg{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;flex:1}',
    '.word{font-weight:600;font-size:16px;line-height:1.2;letter-spacing:-.01em;overflow-wrap:anywhere}',
    '.gender{font-weight:500;font-size:13px;color:var(--muted);margin-right:-4px}',
    '.pos{font-weight:500;font-size:12px;line-height:18px;padding:0 7px;border-radius:6px;background:var(--oth-bg);color:var(--oth-fg)}',
    '.pos.noun{background:var(--noun-bg);color:var(--noun-fg)}.pos.verb{background:var(--verb-bg);color:var(--verb-fg)}',
    '.pos.adj{background:var(--adj-bg);color:var(--adj-fg)}.pos.adv{background:var(--adv-bg);color:var(--adv-fg)}',
    '.acts{display:flex;gap:0;margin:-2px -6px -2px 0;flex:none}',
    '.ib{all:unset;width:28px;height:28px;border-radius:8px;display:flex;align-items:center;justify-content:center;color:var(--muted);cursor:pointer}',
    '.ib:hover{background:var(--hover);color:var(--fg)}',
    '.ib:focus-visible,.btn:focus-visible,.chip:focus-visible{outline:2px solid var(--accent);outline-offset:1px}',
    '.ib svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}',
    'p{margin:0}',
    '.gloss{font-size:13px;line-height:1.45;color:var(--fg2);margin-top:-4px}',
    '.formof{font-size:12px;line-height:1.4;color:var(--muted)}.formof b{font-weight:500;color:var(--fg2)}',
    '.lik{font-size:13px;line-height:1.45;color:var(--fg2)}',
    '.lik .k{font-weight:500;color:var(--muted);margin-right:6px}',
    '.note{font-size:12px;color:var(--muted)}',
    '.card.tr{width:340px}',
    '.trb{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px;padding-top:4px}',
    '.en{font-size:14px;line-height:1.5;color:var(--fg)}',
    '.tr .st{margin-top:2px}',
    /* Errors stay calm on someone else's page: body text with a small red dot. */
    '.err{position:relative;padding-left:13px;font-size:13px;line-height:1.45;color:var(--fg2)}',
    '.err::before{content:"";position:absolute;left:0;top:.5em;width:6px;height:6px;border-radius:50%;background:var(--danger)}',
    '.st{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:500;color:var(--muted);margin-top:-4px}',
    '.dot{width:6px;height:6px;border-radius:50%;background:var(--accent);animation:pulse 1.2s ease-in-out infinite}',
    '@keyframes pulse{50%{opacity:.3}}',
    '.sk{height:10px;border-radius:999px;background:linear-gradient(90deg,var(--sk) 25%,var(--shine) 50%,var(--sk) 75%);background-size:200% 100%;animation:sh 1.4s ease-in-out infinite}',
    '.sk.w2{width:80%}.sk.w3{width:55%}',
    '@keyframes sh{from{background-position:200% 0}to{background-position:-200% 0}}',
    '.btns{display:flex;align-items:center;gap:8px;margin-top:6px}',
    '.btn{all:unset;box-sizing:border-box;height:30px;padding:0 12px;border-radius:999px;display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;line-height:1;cursor:pointer;white-space:nowrap;border:1px solid var(--stroke2);color:var(--fg)}',
    '.btn .ic{width:12px;height:12px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}',
    '.btn.primary{background:var(--ink);border-color:var(--ink);color:var(--on-ink)}',
    '.btn.primary:hover{opacity:.9}',
    '.btns.pair>*{flex:1 1 0;justify-content:center;min-width:0}',
    '.btn.secondary{background:transparent}.btn.secondary:hover{background:var(--hover)}',
    '.btn.secondary .ic{stroke-width:1.6}',
    '.done{box-sizing:border-box;height:30px;padding:0 12px 0 10px;border-radius:999px;display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;line-height:1;white-space:nowrap;background:var(--accent-soft);color:var(--accent)}',
    '.done .ic{width:12px;height:12px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}',
    '.done.wide{flex:1;justify-content:center}',
    ".chip{all:unset;box-sizing:border-box;font-family:'Sidekick Inter',Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased;display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 12px 0 10px;border-radius:999px;cursor:pointer;",
    '  background:var(--bg);color:var(--fg);font-size:12.5px;font-weight:600;line-height:1;white-space:nowrap;border:1px solid var(--stroke);box-shadow:var(--shadow);animation:in .22s cubic-bezier(.3,1.5,.5,1)}',
    '.chip:hover{background:var(--hover)}',
    '.chip .ic{width:12px;height:12px;fill:none;stroke:var(--accent);stroke-width:2;stroke-linecap:round}',
    '.chip .ic.dots{width:14px;height:14px;fill:var(--accent);stroke:none;margin-right:-1px}',
    '@media (prefers-reduced-motion:reduce){.card,.chip{animation:none}.dot,.sk{animation:none}}'
  ].join('\n');

  // ── Sentence around a selection ───────────────────────────────────
  // Finds the nearest block element, then widens the selection to sentence
  // boundaries (. ! ? … followed by a space, or a line break). Returns
  // { sentence, source: { title, url } }, or null when there is no sentence
  // beyond the selection itself.
  var BLOCK_TAGS = /^(P|LI|TD|TH|DD|DT|BLOCKQUOTE|H[1-6]|FIGCAPTION|CAPTION|ARTICLE|SECTION|DIV|BODY)$/;
  var MAX_SENTENCE = 400;

  function captureContext(range) {
    try {
      var el = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
      while (el && !BLOCK_TAGS.test(el.tagName)) el = el.parentElement;
      if (!el) return null;

      var before = document.createRange();
      before.selectNodeContents(el);
      before.setEnd(range.startContainer, range.startOffset);
      var full  = el.textContent || '';
      var start = before.toString().length;
      var end   = start + range.toString().length;

      var a = start;
      while (a > 0) {
        var c = full[a - 1];
        if (c === '\n' || (/[.!?\u2026]/.test(c) && /\s/.test(full[a] || ' '))) break;
        a--;
      }
      var b = end;
      while (b < full.length) {
        var d = full[b];
        if (d === '\n') break;
        b++;
        if (/[.!?\u2026]/.test(d) && (b >= full.length || /\s/.test(full[b]))) break;
      }
      if (b - a > MAX_SENTENCE) {
        var pad = Math.floor((MAX_SENTENCE - (end - start)) / 2);
        var a2 = Math.max(a, start - pad), b2 = Math.min(b, end + pad);
        var clipped = (a2 > a ? '\u2026' : '') + full.slice(a2, b2) + (b2 < b ? '\u2026' : '');
        a = 0; b = 0; full = clipped;
        b = full.length;
      }
      var sentence = full.slice(a, b).replace(/\s+/g, ' ').trim();
      var selected = range.toString().replace(/\s+/g, ' ').trim();
      if (!sentence || sentence.length <= selected.length) return null;
      return {
        sentence: sentence,
        source: { title: (document.title || '').slice(0, 200), url: location.href }
      };
    } catch (e) {
      return null;
    }
  }

  // The right-click menu path runs in the background; it asks for the sentence here.
  try {
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (!msg || msg.type !== 'SS_GET_CONTEXT') return;
      var sel = window.getSelection();
      sendResponse(sel && sel.rangeCount ? captureContext(sel.getRangeAt(0)) : null);
    });
  } catch (e) { handleContextError(e); }

  // ── Highlights ────────────────────────────────────────────────────
  // Each saved word is marked once per page: where it was saved from when
  // that sentence is on this page, otherwise its first appearance. Matches
  // whole words only, so "bil" doesn't light up inside "bilbron".
  function escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function norm(s) { return String(s || '').replace(/…/g, '').replace(/\s+/g, ' ').trim().toLowerCase(); }

  function wordRegex(text, flags) {
    return new RegExp('(?<![\\p{L}\\p{N}])' + escRe(text) + '(?![\\p{L}\\p{N}])', flags);
  }

  function buildRegex() {
    if (!allWords.length) return null;
    var patterns = allWords.map(function (w) { return escRe(w.text); });
    patterns.sort(function (a, b) { return b.length - a.length; });
    return new RegExp('(?<![\\p{L}\\p{N}])(' + patterns.join('|') + ')(?![\\p{L}\\p{N}])', 'giu');
  }

  function markedWords() {
    var seen = new Set();
    document.querySelectorAll('mark.ss-hl').forEach(function (el) {
      seen.add(el.getAttribute('data-ss-word') || el.textContent.toLowerCase());
    });
    return seen;
  }

  function blockText(node) {
    var el = node.parentElement;
    while (el && !BLOCK_TAGS.test(el.tagName)) el = el.parentElement;
    return el ? norm(el.textContent) : '';
  }

  function applyHighlights(root) {
    if (!allWords.length) return;
    var seen = markedWords();
    var todo = allWords.filter(function (w) {
      var k = String(w.text || '').toLowerCase();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (!todo.length) return;
    var nodes = collectTextNodes(root || document.body);
    if (!nodes.length) return;

    // Pick one spot per word, then split each text node once.
    var plans = new Map();
    todo.forEach(function (w) {
      var key = w.text.toLowerCase();
      var re = wordRegex(w.text, 'iu');
      var ctx = norm(w.context);
      var first = null, pick = null;
      for (var i = 0; i < nodes.length && !pick; i++) {
        var m = re.exec(nodes[i].nodeValue);
        if (!m) continue;
        var spot = { node: nodes[i], index: m.index, len: m[0].length, key: key };
        if (!first) first = spot;
        if (!ctx) pick = first;
        else if (ctx.length > 12 && blockText(nodes[i]).indexOf(ctx) !== -1) pick = spot;
      }
      pick = pick || first;
      if (!pick) return;
      var list = plans.get(pick.node) || [];
      var overlaps = list.some(function (o) { return pick.index < o.index + o.len && o.index < pick.index + pick.len; });
      if (!overlaps) { list.push(pick); plans.set(pick.node, list); }
    });
    plans.forEach(function (list, node) { markSpots(node, list); });
  }

  function collectTextNodes(root) {
    var re = buildRegex();
    var results = [];
    if (!re) return results;
    var tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        var el = node.parentElement;
        if (!el) return NodeFilter.FILTER_REJECT;
        var cur = el;
        while (cur && cur !== document.documentElement) {
          if (SKIP.has(cur.tagName))                          return NodeFilter.FILTER_REJECT;
          if (cur.id === 'ss-peek-host')                      return NodeFilter.FILTER_REJECT;
          if (cur.classList && cur.classList.contains('ss-hl')) return NodeFilter.FILTER_REJECT;
          cur = cur.parentElement;
        }
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_SKIP;
        re.lastIndex = 0;
        return re.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    var n;
    while ((n = tw.nextNode())) results.push(n);
    return results;
  }

  function markSpots(node, spots) {
    if (!node.parentNode) return;
    var raw = node.nodeValue;
    spots.sort(function (a, b) { return a.index - b.index; });
    var frag = document.createDocumentFragment();
    var last = 0;
    spots.forEach(function (s) {
      if (s.index > last) frag.appendChild(document.createTextNode(raw.slice(last, s.index)));
      var mark = document.createElement('mark');
      mark.className = 'ss-hl';
      mark.setAttribute('data-ss-word', s.key);
      mark.textContent = raw.slice(s.index, s.index + s.len);
      frag.appendChild(mark);
      last = s.index + s.len;
    });
    if (last < raw.length) frag.appendChild(document.createTextNode(raw.slice(last)));
    node.parentNode.replaceChild(frag, node);
  }

  function removeHighlights() {
    document.querySelectorAll('mark.ss-hl').forEach(function (el) {
      if (el.parentNode) {
        var txt = document.createTextNode(el.textContent);
        el.parentNode.replaceChild(txt, el);
        txt.parentNode && txt.parentNode.normalize();
      }
    });
  }

  // ── SPA: highlight new nodes ──────────────────────────────────────
  var observer = new MutationObserver(function (muts) {
    if (!allWords.length || highlightPending) return;
    if (!isContextValid()) { observer.disconnect(); return; }
    muts.forEach(function (m) {
      m.addedNodes.forEach(function (node) {
        if (node.nodeType === 1 && !SKIP.has(node.tagName) && !(node.classList && node.classList.contains('ss-hl'))) {
          applyHighlights(node);
        }
      });
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });

})();
