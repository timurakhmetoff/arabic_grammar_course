/**
 * app.js — Arabic Grammar Course single-page app (no build step, no deps).
 *
 * Routing (hash-based, so it works on GitHub Pages without server rewrites):
 *   #/{locale}/                      home
 *   #/{locale}/{level}/              level overview
 *   #/{locale}/{level}/{lessonId}    lesson
 *
 * Data:
 *   content/syllabus.json                        level + lesson order, status
 *   content/references.json                      bibliography (language-neutral)
 *   content/lessons/{level}/{id}.json            Arabic examples, tables, structure
 *   locales/index.json                           available UI languages
 *   locales/{lang}/ui.json                       UI strings
 *   locales/{lang}/syllabus.json                 level + lesson titles/summaries
 *   locales/{lang}/lessons/{level}/{id}.json     explanations, translations, notes
 *
 * Adding a language = adding locales/{lang}/… files and a line in index.json.
 * Missing translations fall back to the default locale, file by file and key by key.
 */
(function () {
  'use strict';

  var AT = window.ArabicText;
  var MD = window.MiniMarkdown;

  // ---------- storage (every access guarded: private mode may throw) ----------
  var store = {
    get: function (k, d) {
      try { var v = localStorage.getItem('agc.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; }
    },
    set: function (k, v) {
      try { localStorage.setItem('agc.' + k, JSON.stringify(v)); } catch (e) { /* ignore */ }
    }
  };

  var state = {
    localeIndex: null,
    locale: null,
    defaultLocale: 'en',
    ui: {}, uiFallback: {},
    syllabus: null,
    syl: {}, sylFallback: {},
    refs: {},
    mode: 'overlay',
    progress: store.get('progress', {}),
    collapsed: store.get('collapsed', {}),
    cache: {}
  };

  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var esc = AT.escapeHtml;

  // ---------- data loading ----------
  function getJSON(url) {
    if (!state.cache[url]) {
      state.cache[url] = fetch(url, { cache: 'no-cache' }).then(function (r) {
        if (!r.ok) throw new Error(r.status + ' ' + url);
        return r.json();
      });
      state.cache[url].catch(function () { delete state.cache[url]; });
    }
    return state.cache[url];
  }

  /** Load locales/{locale}/{path}; fall back to the default locale. */
  function getLocalized(path) {
    return getJSON('locales/' + state.locale + '/' + path)
      .then(function (data) { return { data: data, fallback: false }; })
      .catch(function (err) {
        if (state.locale === state.defaultLocale) throw err;
        return getJSON('locales/' + state.defaultLocale + '/' + path)
          .then(function (data) { return { data: data, fallback: true }; });
      });
  }

  function deepGet(obj, key) {
    return key.split('.').reduce(function (o, k) { return o && o[k] != null ? o[k] : undefined; }, obj);
  }

  /** Translate a UI key with {placeholders}. */
  function t(key, params) {
    var s = deepGet(state.ui, key);
    if (s == null) s = deepGet(state.uiFallback, key);
    if (s == null) return key;
    return String(s).replace(/\{(\w+)\}/g, function (m, p) { return params && params[p] != null ? params[p] : m; });
  }
  function sylText(path) {
    var v = deepGet(state.syl, path);
    return v != null ? v : deepGet(state.sylFallback, path);
  }

  // ---------- rendering helpers ----------
  function ar(text, block, cls) { return AT.renderArabic(text, { mode: state.mode, block: !!block, className: cls }); }
  function md(text) { return MD.render(text, { mode: state.mode, resolveLesson: lessonHref }); }
  function mdInline(text) { return MD.inline(text, { mode: state.mode, resolveLesson: lessonHref }); }

  function href(level, lesson) {
    return '#/' + state.locale + '/' + (level ? level + '/' : '') + (lesson || '');
  }
  function lessonHref(id) {
    var l = findLesson(id);
    return l ? href(l.level, id) : '#';
  }
  function findLesson(id) {
    var found = null;
    state.syllabus.levels.forEach(function (lv) {
      lv.lessons.forEach(function (ls, i) { if (ls.id === id) found = { level: lv.id, index: i, lesson: ls }; });
    });
    return found;
  }
  function readyLessons() {
    var out = [];
    state.syllabus.levels.forEach(function (lv) {
      lv.lessons.forEach(function (ls) { if (ls.status === 'ready') out.push({ level: lv.id, id: ls.id }); });
    });
    return out;
  }
  function levelStats(lv) {
    var ready = lv.lessons.filter(function (l) { return l.status === 'ready'; });
    var done = ready.filter(function (l) { return state.progress[l.id]; });
    return { total: lv.lessons.length, ready: ready.length, done: done.length };
  }
  function lessonTitle(id) { return sylText('lessons.' + id + '.title') || id; }
  function lessonSummary(id) { return sylText('lessons.' + id + '.summary') || ''; }

  // ---------- shell ----------
  function applyStaticI18n() {
    document.documentElement.lang = state.locale;
    var meta = state.localeIndex.locales.filter(function (l) { return l.code === state.locale; })[0];
    document.documentElement.dir = (meta && meta.dir) || 'ltr';
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (el) {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    $('#sidebar').setAttribute('aria-label', t('nav.course'));
    $('#brand').setAttribute('href', href());
    var sel = $('#locale-select');
    sel.innerHTML = state.localeIndex.locales.map(function (l) {
      return '<option value="' + l.code + '"' + (l.code === state.locale ? ' selected' : '') + '>' + esc(l.name) + '</option>';
    }).join('');
    $('#locale-wrap').hidden = state.localeIndex.locales.length < 2;
  }

  function renderSidebar(route) {
    var html = '<a class="side-home" href="' + href() + '"' + (!route.level ? ' aria-current="page"' : '') + '>' + esc(t('nav.home')) + '</a>';
    state.syllabus.levels.forEach(function (lv) {
      var st = levelStats(lv);
      var open = route.level === lv.id || state.collapsed[lv.id] === false;
      var pct = st.ready ? Math.round((st.done / st.ready) * 100) : 0;
      html += '<section class="level">' +
        '<button class="level__toggle" aria-expanded="' + open + '" data-level="' + lv.id + '">' +
        '<span class="level__code">' + lv.id.toUpperCase() + '</span>' +
        '<span class="level__name">' + esc(sylText('levels.' + lv.id + '.name')) + '</span>' +
        '<span class="level__count" title="' + esc(t('progress.completedOf', { done: st.done, total: st.ready })) + '">' +
        (st.ready ? st.done + '/' + st.ready : esc(t('nav.soon'))) + '</span>' +
        '<svg class="level__chev" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        '</button>' +
        (st.ready ? '<div class="level__bar" aria-hidden="true"><span style="width:' + pct + '%"></span></div>' : '') +
        '<ul class="level__lessons"' + (open ? '' : ' hidden') + '>' +
        lv.lessons.map(function (ls, i) {
          var cur = route.lesson === ls.id;
          var done = !!state.progress[ls.id];
          var cls = (ls.status !== 'ready' ? 'planned' : '') + (done ? ' done' : '');
          return '<li class="' + cls + '"><a href="' + href(lv.id, ls.id) + '"' + (cur ? ' aria-current="page"' : '') + '>' +
            '<span class="num">' + (done ? '✓' : (i + 1)) + '</span>' +
            '<span>' + esc(lessonTitle(ls.id)) + '</span>' +
            (ls.status !== 'ready' ? '<span class="tag">' + esc(t('nav.soon')) + '</span>' : '') +
            '</a></li>';
        }).join('') +
        '</ul></section>';
    });
    $('#sidebar').innerHTML = html;
  }

  // ---------- pages ----------
  function renderHome() {
    var resume = store.get('last', null);
    var first = readyLessons()[0];
    var target = resume && findLesson(resume) ? resume : (first && first.id);
    var sample = state.syllabus.sample || {};   // Arabic lives in content; translation in ui.json
    var html = '<div class="page page--narrow"><div class="content">' +
      '<section class="hero">' +
      '<div class="eyebrow">' + esc(t('home.eyebrow')) + '</div>' +
      '<h1 id="page-title" tabindex="-1">' + esc(t('home.title')) + '</h1>' +
      '<p class="lede">' + esc(t('home.lede')) + '</p>' +
      '<div class="hero__actions">' +
      (target ? '<a class="btn btn--primary" href="' + lessonHref(target) + '">' + esc(resume ? t('home.continue') : t('home.start')) + ' →</a>' : '') +
      '<a class="btn" href="' + href('a1') + '">' + esc(t('home.syllabus')) + '</a>' +
      '</div></section>' +
      '<section class="legend">' +
      '<h2>' + esc(t('home.howToRead')) + '</h2>' +
      '<div class="prose">' + md(t('home.howToReadBody')) + '</div>' +
      (sample.ar ? ar(sample.ar, true) +
        '<p class="example__tl">' + esc(sample.tl || '') + '</p>' +
        '<p class="example__tr">' + esc(t('home.sampleTr')) + '</p>' : '') +
      '</section>' +
      '<h2 class="section-title" style="margin-top:8px">' + esc(t('home.levels')) + '</h2>' +
      '<div class="levels-grid">' +
      state.syllabus.levels.map(function (lv) {
        var st = levelStats(lv);
        var pct = st.ready ? Math.round((st.done / st.ready) * 100) : 0;
        return '<a class="level-card" href="' + href(lv.id) + '">' +
          '<span class="chip">' + lv.id.toUpperCase() + '</span>' +
          '<h3>' + esc(sylText('levels.' + lv.id + '.title')) + '</h3>' +
          '<p>' + esc(sylText('levels.' + lv.id + '.description')) + '</p>' +
          '<div class="progress" aria-hidden="true"><span style="width:' + pct + '%"></span></div>' +
          '<div class="meta">' + esc(st.ready
            ? t('progress.completedOf', { done: st.done, total: st.ready })
            : t('progress.lessonsPlanned', { total: st.total })) + '</div>' +
          '</a>';
      }).join('') +
      '</div></div></div>';
    return Promise.resolve(html);
  }

  function renderLevel(levelId) {
    var lv = state.syllabus.levels.filter(function (l) { return l.id === levelId; })[0];
    if (!lv) return renderNotFound();
    var st = levelStats(lv);
    var html = '<div class="page page--narrow"><div class="content">' +
      '<div class="eyebrow"><span class="chip">' + lv.id.toUpperCase() + '</span>' + esc(sylText('levels.' + lv.id + '.name')) + '</div>' +
      '<h1 class="title" id="page-title" tabindex="-1">' + esc(sylText('levels.' + lv.id + '.title')) + '</h1>' +
      '<p class="lede">' + esc(sylText('levels.' + lv.id + '.description')) + '</p>' +
      (st.ready ? '<div class="progress" style="max-width:320px"><span style="width:' + Math.round(st.done / st.ready * 100) + '%"></span></div>' +
        '<div class="meta">' + esc(t('progress.completedOf', { done: st.done, total: st.ready })) + '</div>' : '') +
      '<ol class="lesson-list">' +
      lv.lessons.map(function (ls, i) {
        var inner = '<span class="num">' + lv.id.toUpperCase() + '.' + (i + 1) + '</span>' +
          '<span><span class="t">' + esc(lessonTitle(ls.id)) + '</span>' +
          '<span class="s">' + esc(lessonSummary(ls.id)) + '</span></span>' +
          (state.progress[ls.id] ? '<span class="check" aria-label="' + esc(t('progress.done')) + '">✓</span>' : '');
        return '<li>' + (ls.status === 'ready'
          ? '<a href="' + href(lv.id, ls.id) + '">' + inner + '</a>'
          : '<a class="planned-item" href="' + href(lv.id, ls.id) + '">' + inner + '<span class="tag" style="margin-left:auto">' + esc(t('nav.soon')) + '</span></a>') +
          '</li>';
      }).join('') + '</ol></div></div>';
    return Promise.resolve(html);
  }

  function renderPlanned(levelId, lessonId, idx) {
    return Promise.resolve('<div class="page page--narrow"><div class="content">' +
      '<div class="eyebrow"><span class="chip">' + levelId.toUpperCase() + '</span>' + esc(t('lesson.lessonN', { n: idx + 1 })) + '</div>' +
      '<h1 class="title" id="page-title" tabindex="-1">' + esc(lessonTitle(lessonId)) + '</h1>' +
      '<p class="lede">' + esc(lessonSummary(lessonId)) + '</p>' +
      '<p class="notice">' + esc(t('lesson.planned')) + '</p>' +
      '<a class="btn" href="' + href(levelId) + '">← ' + esc(t('lesson.backToLevel', { level: levelId.toUpperCase() })) + '</a>' +
      '</div></div>');
  }

  function renderTable(tbl, l10n) {
    l10n = l10n || {};
    var headers = l10n.headers || {};
    var lrows = l10n.rows || [];
    var rows = tbl.rows.map(function (r, i) { return Object.assign({}, r, lrows[i] || {}); });
    return '<div class="table-wrap"><table class="grid">' +
      (l10n.caption ? '<caption>' + mdInline(l10n.caption) + '</caption>' : '') +
      '<thead><tr>' + tbl.columns.map(function (c) {
        return '<th' + (c.type === 'tl' ? ' class="tl-col"' : '') + (c.type === 'ar' || c.type === 'ar-letter' ? ' style="text-align:right"' : '') + '>' +
          esc(headers[c.key] || '') + '</th>';
      }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr>' + tbl.columns.map(function (c) {
          var v = r[c.key] == null ? '' : r[c.key];
          if (c.type === 'ar') return '<td class="cell-ar">' + ar(v, false) + '</td>';
          if (c.type === 'ar-letter') return '<td class="cell-ar cell-letter">' + ar(v, false) + '</td>';
          if (c.type === 'tl') return '<td class="tl-col"><i class="tl">' + esc(v) + '</i></td>';
          return '<td>' + mdInline(String(v)) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function renderExamples(exs, l10n) {
    l10n = l10n || {};
    return '<ol class="examples">' + exs.map(function (ex) {
      var lx = l10n[ex.id] || {};
      return '<li class="example">' +
        ar(ex.ar, true) +
        (ex.tl ? '<p class="example__tl">' + esc(ex.tl) + '</p>' : '') +
        '<p class="example__tr">' + mdInline(lx.tr || '') + '</p>' +
        (lx.note ? '<p class="example__note"><span class="label">' + esc(t('lesson.grammar')) + '</span>' + mdInline(lx.note) + '</p>' : '') +
        '</li>';
    }).join('') + '</ol>';
  }

  function renderLesson(levelId, lessonId) {
    var found = findLesson(lessonId);
    if (!found || found.level !== levelId) return renderNotFound();
    if (found.lesson.status !== 'ready') return renderPlanned(levelId, lessonId, found.index);

    return Promise.all([
      getJSON('content/lessons/' + levelId + '/' + lessonId + '.json'),
      getLocalized('lessons/' + levelId + '/' + lessonId + '.json')
    ]).then(function (res) {
      var c = res[0], loc = res[1].data, L = loc.sections || {};
      store.set('last', lessonId);

      var toc = '<nav class="toc" aria-label="' + esc(t('lesson.onThisPage')) + '"><h2>' + esc(t('lesson.onThisPage')) + '</h2><ol>' +
        c.sections.map(function (s, i) {
          return '<li><a href="#" data-scroll="sec-' + s.id + '">' + (i + 1) + '. ' + esc((L[s.id] || {}).title || s.id) + '</a></li>';
        }).join('') + '</ol></nav>';

      var body = c.sections.map(function (s, i) {
        var ls = L[s.id] || {};
        return '<section aria-labelledby="sec-' + s.id + '">' +
          '<h2 class="section-title" id="sec-' + s.id + '"><span class="sec-num">' + (i + 1) + '.</span>' + esc(ls.title || s.id) + '</h2>' +
          (ls.body ? '<div class="prose">' + md(ls.body) + '</div>' : '') +
          (s.tables || []).map(function (tb) { return renderTable(tb, (ls.tables || {})[tb.id]); }).join('') +
          (ls.afterTable ? '<div class="prose">' + md(ls.afterTable) + '</div>' : '') +
          (s.examples && s.examples.length ? renderExamples(s.examples, ls.examples) : '') +
          (ls.after ? '<div class="prose">' + md(ls.after) + '</div>' : '') +
          '</section>';
      }).join('');

      var all = readyLessons();
      var pos = all.map(function (x) { return x.id; }).indexOf(lessonId);
      var prev = all[pos - 1], next = all[pos + 1];
      var done = !!state.progress[lessonId];

      var sources = (c.sources || []).map(function (s) {
        var r = state.refs[s.ref];
        return r ? '<li>' + esc(r.author) + ', <i>' + esc(r.title) + '</i> (' + esc(String(r.year)) + ')' + (s.loc ? ' — ' + esc(s.loc) : '') + '</li>' : '';
      }).join('');

      return '<div class="page"><article class="content">' +
        (res[1].fallback ? '<p class="notice">' + esc(t('lesson.fallbackNotice')) + '</p>' : '') +
        '<div class="eyebrow"><span class="chip">' + levelId.toUpperCase() + '</span>' + esc(t('lesson.lessonN', { n: found.index + 1 })) + '</div>' +
        '<h1 class="title" id="page-title" tabindex="-1">' + esc(loc.title || lessonTitle(lessonId)) + '</h1>' +
        (loc.summary ? '<p class="lede">' + mdInline(loc.summary) + '</p>' : '') +
        (loc.intro ? '<div class="prose">' + md(loc.intro) + '</div>' : '') +
        body +
        (loc.takeaways && loc.takeaways.length ? '<aside class="takeaways"><h2>' + esc(t('lesson.keyPoints')) + '</h2><ul>' +
          loc.takeaways.map(function (k) { return '<li>' + mdInline(k) + '</li>'; }).join('') + '</ul></aside>' : '') +
        (sources ? '<details class="sources"><summary>' + esc(t('lesson.sources')) + '</summary><ul>' + sources + '</ul></details>' : '') +
        '<div class="complete-row"><button class="btn" id="complete-btn" aria-pressed="' + done + '">' +
        (done ? '✓ ' + esc(t('progress.done')) : esc(t('progress.markDone'))) + '</button></div>' +
        '<nav class="pager" aria-label="' + esc(t('lesson.pager')) + '">' +
        (prev ? '<a class="prev" href="' + href(prev.level, prev.id) + '"><span class="dir">← ' + esc(t('lesson.previous')) + '</span><span class="name">' + esc(lessonTitle(prev.id)) + '</span></a>' : '<span></span>') +
        (next ? '<a class="next" href="' + href(next.level, next.id) + '"><span class="dir">' + esc(t('lesson.next')) + ' →</span><span class="name">' + esc(lessonTitle(next.id)) + '</span></a>' : '') +
        '</nav></article>' + toc + '</div>';
    });
  }

  function renderNotFound() {
    return Promise.resolve('<div class="page page--narrow"><div class="content"><h1 class="title" id="page-title" tabindex="-1">' +
      esc(t('errors.notFound')) + '</h1><p><a href="' + href() + '">' + esc(t('nav.home')) + '</a></p></div></div>');
  }

  // ---------- after-render behaviour ----------
  var spy = null;
  function enhance(route) {
    var btn = $('#complete-btn');
    if (btn) btn.addEventListener('click', function () {
      if (state.progress[route.lesson]) delete state.progress[route.lesson];
      else state.progress[route.lesson] = Date.now();
      store.set('progress', state.progress);
      var done = !!state.progress[route.lesson];
      btn.setAttribute('aria-pressed', done);
      btn.textContent = done ? '✓ ' + t('progress.done') : t('progress.markDone');
      renderSidebar(route);
    });

    if (spy) { spy.disconnect(); spy = null; }
    var links = document.querySelectorAll('.toc a[data-scroll]');
    if (links.length && 'IntersectionObserver' in window) {
      spy = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          Array.prototype.forEach.call(links, function (a) {
            a.classList.toggle('active', a.getAttribute('data-scroll') === en.target.id);
          });
        });
      }, { rootMargin: '-15% 0px -70% 0px' });
      Array.prototype.forEach.call(links, function (a) {
        var el = document.getElementById(a.getAttribute('data-scroll'));
        if (el) spy.observe(el);
      });
    }
  }

  // ---------- router ----------
  function parseRoute() {
    var parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    return { locale: parts[0], level: parts[1], lesson: parts[2] };
  }

  function pickLocale() {
    var codes = state.localeIndex.locales.map(function (l) { return l.code; });
    var saved = store.get('locale', null);
    if (saved && codes.indexOf(saved) >= 0) return saved;
    var nav = (navigator.languages || [navigator.language || '']).map(function (l) { return String(l).slice(0, 2); });
    for (var i = 0; i < nav.length; i++) if (codes.indexOf(nav[i]) >= 0) return nav[i];
    return state.defaultLocale;
  }

  function loadLocale(code) {
    state.locale = code;
    store.set('locale', code);
    return Promise.all([
      getJSON('locales/' + state.defaultLocale + '/ui.json'),
      getLocalized('ui.json'),
      getJSON('locales/' + state.defaultLocale + '/syllabus.json'),
      getLocalized('syllabus.json')
    ]).then(function (r) {
      state.uiFallback = r[0]; state.ui = r[1].data;
      state.sylFallback = r[2]; state.syl = r[3].data;
      applyStaticI18n();
    });
  }

  var currentLocaleLoaded = null;
  function route() {
    var r = parseRoute();
    var codes = state.localeIndex.locales.map(function (l) { return l.code; });
    if (!r.locale || codes.indexOf(r.locale) < 0) {
      location.replace('#/' + pickLocale() + '/');
      return;
    }
    var ready = currentLocaleLoaded === r.locale ? Promise.resolve() : loadLocale(r.locale).then(function () { currentLocaleLoaded = r.locale; });
    ready.then(function () {
      renderSidebar(r);
      var page = r.lesson ? renderLesson(r.level, r.lesson) : r.level ? renderLevel(r.level) : renderHome();
      return page.then(function (html) {
        var main = $('#main');
        main.innerHTML = html;
        var title = $('#page-title');
        document.title = (title ? title.textContent + ' · ' : '') + t('site.title');
        window.scrollTo(0, 0);
        if (title && document.activeElement && document.activeElement !== document.body) title.focus({ preventScroll: true });
        enhance(r);
        closeMenu();
      });
    }).catch(function (err) {
      console.error(err);
      $('#main').innerHTML = '<div class="page page--narrow"><div class="content"><h1 class="title">' + esc(t('errors.load')) +
        '</h1><p class="mono">' + esc(String(err.message || err)) + '</p></div></div>';
    });
  }

  // ---------- global UI ----------
  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    store.set('theme', theme);
  }
  function currentTheme() {
    var attr = document.documentElement.getAttribute('data-theme');
    if (attr) return attr;
    return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function applyTl(on) {
    document.body.classList.toggle('no-tl', !on);
    $('#tl-btn').setAttribute('aria-pressed', String(on));
  }
  function openMenu() { $('#sidebar').classList.add('open'); $('#scrim').hidden = false; $('#menu-btn').setAttribute('aria-expanded', 'true'); }
  function closeMenu() { $('#sidebar').classList.remove('open'); $('#scrim').hidden = true; $('#menu-btn').setAttribute('aria-expanded', 'false'); }

  function bindGlobal() {
    $('#theme-btn').addEventListener('click', function () { setTheme(currentTheme() === 'dark' ? 'light' : 'dark'); });
    var tl = store.get('tl', true);
    applyTl(tl);
    $('#tl-btn').addEventListener('click', function () { tl = !tl; store.set('tl', tl); applyTl(tl); });
    $('#menu-btn').addEventListener('click', function () { $('#sidebar').classList.contains('open') ? closeMenu() : openMenu(); });
    $('#scrim').addEventListener('click', closeMenu);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMenu(); });
    $('#locale-select').addEventListener('change', function (e) {
      var r = parseRoute();
      location.hash = '#/' + e.target.value + '/' + (r.level ? r.level + '/' : '') + (r.lesson || '');
    });

    // Sidebar level collapse (event delegation)
    $('#sidebar').addEventListener('click', function (e) {
      var btn = e.target.closest('.level__toggle');
      if (!btn) return;
      var id = btn.getAttribute('data-level');
      var list = btn.parentNode.querySelector('.level__lessons');
      var open = btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', String(open));
      list.hidden = !open;
      state.collapsed[id] = !open;
      store.set('collapsed', state.collapsed);
    });

    // On-page TOC: smooth scroll without touching the route hash
    $('#main').addEventListener('click', function (e) {
      var a = e.target.closest('a[data-scroll]');
      if (!a) return;
      e.preventDefault();
      var el = document.getElementById(a.getAttribute('data-scroll'));
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // Copy: the selectable layer contains a CGJ inside alif-maddah; restore آ.
    document.addEventListener('copy', function (e) {
      var sel = String(window.getSelection ? window.getSelection() : '');
      if (sel.indexOf('͏') < 0 || !e.clipboardData) return;
      e.clipboardData.setData('text/plain', AT.denormalize(sel));
      e.preventDefault();
    });

    window.addEventListener('hashchange', route);
  }

  // ---------- boot ----------
  function fontsReady() {
    if (!document.fonts || !document.fonts.ready) return Promise.resolve();
    return Promise.race([document.fonts.ready, new Promise(function (r) { setTimeout(r, 1500); })]);
  }

  function boot() {
    var forced = new URLSearchParams(location.search).get('render');
    Promise.all([
      getJSON('locales/index.json'),
      getJSON('content/syllabus.json'),
      getJSON('content/references.json'),
      fontsReady()
    ]).then(function (r) {
      state.localeIndex = r[0];
      state.defaultLocale = r[0]['default'] || 'en';
      state.syllabus = r[1];
      state.refs = r[2];
      state.mode = forced === 'span' || forced === 'overlay' ? forced : AT.detectRenderMode(document);
      document.documentElement.setAttribute('data-render', state.mode);
      bindGlobal();
      route();
    }).catch(function (err) {
      console.error(err);
      $('#main').innerHTML = '<div class="page page--narrow"><div class="content"><h1 class="title">Could not load the course</h1>' +
        '<p>If you opened index.html directly from disk, serve the <code>docs/</code> folder over HTTP instead ' +
        '(e.g. <code>npm run serve</code>).</p><p class="mono">' + esc(String(err.message || err)) + '</p></div></div>';
    });
  }

  boot();
})();
