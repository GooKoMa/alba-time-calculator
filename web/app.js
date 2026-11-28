// 알바시간계산기 화면과 계산.
// 폰 앱에서는 window.AlbaNative 로 캘린더를 읽고/고치고, 브라우저에서는 예시 일정으로 미리보기합니다.
(function () {
  'use strict';

  var WEB_VERSION = '1.1';
  var RELEASES_URL = 'https://github.com/GooKoMa/alba-time-calculator/releases/latest';
  var native = window.AlbaNative || null;
  var WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

  // ---------- 저장 ----------
  function loadPref(key, fallback) {
    try {
      var v = native ? native.getPref(key) : localStorage.getItem('alba.' + key);
      return v == null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  }
  function savePref(key, value) {
    try {
      var s = JSON.stringify(value);
      if (native) native.setPref(key, s); else localStorage.setItem('alba.' + key, s);
    } catch (e) { /* 저장 실패는 무시 */ }
  }

  var settings = loadPref('settings', {});
  if (!Array.isArray(settings.favorites)) settings.favorites = [];
  settings.wage = Number(settings.wage) || 0;
  var mode = loadPref('mode', 'month');
  var anchor = startOfDay(new Date());
  var customFrom = null, customTo = null;
  var query = '';
  var lastShifts = [];

  // ---------- 날짜 도우미 ----------
  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function startOfWeek(d) { var wd = (d.getDay() + 6) % 7; return addDays(startOfDay(d), -wd); } // 월요일 시작
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseYmd(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hm(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function md(d) { return (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; }

  function currentRange() {
    if (mode === 'week') {
      var s = startOfWeek(anchor);
      return { start: s, end: addDays(s, 7) };
    }
    if (mode === 'month') {
      var m = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
      return { start: m, end: new Date(m.getFullYear(), m.getMonth() + 1, 1) };
    }
    var f = customFrom || startOfWeek(anchor);
    var t = customTo || addDays(f, 6);
    if (t < f) { var x = f; f = t; t = x; }
    return { start: f, end: addDays(t, 1) };
  }

  function periodLabel(r) {
    if (mode === 'month') return r.start.getFullYear() + '년 ' + (r.start.getMonth() + 1) + '월';
    var last = addDays(r.end, -1);
    var yr = r.start.getFullYear() !== new Date().getFullYear() ? r.start.getFullYear() + '년 ' : '';
    return yr + md(r.start) + ' ~ ' + md(last);
  }

  // ---------- 시간/돈 표시 ----------
  function fmtMinutes(min) {
    var h = Math.floor(min / 60), m = Math.round(min % 60);
    if (m === 60) { h += 1; m = 0; }
    if (h === 0) return m + '분';
    return m === 0 ? h + '시간' : h + '시간 ' + m + '분';
  }
  function fmtShort(min) {
    var h = Math.floor(min / 60), m = Math.round(min % 60);
    if (m === 0) return h + 'h';
    if (m === 30) return h + '.5h';
    return h + 'h' + m;
  }
  function fmtWon(n) { return Math.round(n).toLocaleString('ko-KR') + '원'; }

  // ---------- 캘린더 읽기 ----------
  function hasPermission() { return native ? native.hasPermission() : true; }

  function readEvents(range) {
    if (!native) return demoEvents(range);
    try {
      var r = JSON.parse(native.getEvents(range.start.getTime(), range.end.getTime()));
      return Array.isArray(r) ? r : [];
    } catch (e) { return []; }
  }

  // 시간이 정해진 일정은 전부 셉니다. 종일 일정만 빠집니다.
  function isShift(ev) {
    return !ev.allDay && ev.end > ev.begin;
  }
  function queryWords() {
    return query.split(',').map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean);
  }
  function matchesQuery(ev) {
    var words = queryWords();
    if (!words.length) return true;
    var title = (ev.title || '').toLowerCase();
    return words.some(function (w) { return title.indexOf(w) >= 0; });
  }

  // ---------- 그리기 ----------
  var $ = function (id) { return document.getElementById(id); };

  function render() {
    var permitted = hasPermission();
    $('permCard').hidden = permitted;

    Array.prototype.forEach.call(document.querySelectorAll('.seg button'), function (b) {
      b.classList.toggle('on', b.dataset.mode === mode);
    });
    var range = currentRange();
    $('navRow').hidden = mode === 'custom';
    $('customRow').hidden = mode !== 'custom';
    $('periodLabel').textContent = periodLabel(range);
    if (mode === 'custom') {
      $('fromDate').value = ymd(range.start);
      $('toDate').value = ymd(addDays(range.end, -1));
    }
    renderChips();

    if (!permitted) {
      $('sumHours').textContent = '-';
      $('sumCount').textContent = '';
      $('sumPay').textContent = '권한을 허용하면 계산해요';
      $('sumPay').className = 'sum-pay empty';
      $('calendar').innerHTML = '';
      $('dayList').innerHTML = '<div class="empty-msg">캘린더 권한을 허용하면 근무 일정이 여기 나와요.</div>';
      return;
    }

    // 달력에 앞뒤 날짜도 보여주려고 조금 넓게 읽습니다.
    var grid = gridRange(range);
    var readFrom = grid.start < range.start ? grid.start : range.start;
    var readTo = grid.end > range.end ? grid.end : range.end;
    var all = readEvents({ start: readFrom, end: readTo }).filter(isShift).filter(matchesQuery)
      .sort(function (a, b) { return a.begin - b.begin; });
    lastShifts = all;

    // 기간 안에서 "시작한" 근무만 셉니다. 자정을 넘긴 근무는 시작한 날에 들어갑니다.
    var shifts = all.filter(function (ev) {
      return ev.begin >= range.start.getTime() && ev.begin < range.end.getTime();
    });

    var wage = settings.wage;
    var totalMin = 0, days = {}, order = [];
    shifts.forEach(function (ev) {
      var b = new Date(ev.begin);
      var min = (ev.end - ev.begin) / 60000;
      totalMin += min;
      var key = ymd(b);
      if (!days[key]) { days[key] = { date: startOfDay(b), min: 0, items: [] }; order.push(key); }
      days[key].min += min;
      days[key].items.push(ev);
    });

    $('searchNote').textContent = queryWords().length ? '· "' + query.trim() + '" 일정만' : '';
    $('sumHours').textContent = fmtMinutes(totalMin);
    $('sumCount').textContent = shifts.length ? '근무 ' + order.length + '일 · 일정 ' + shifts.length + '개' : '';
    if (wage > 0) {
      $('sumPay').textContent = fmtWon(totalMin / 60 * wage);
      $('sumPay').className = 'sum-pay';
    } else {
      $('sumPay').textContent = '시급을 넣으면 나와요';
      $('sumPay').className = 'sum-pay empty';
    }

    renderCalendar(range, grid, all);
    renderList(shifts, days, order, wage);
  }

  function renderList(shifts, days, order, wage) {
    var list = $('dayList');
    list.innerHTML = '';
    if (!shifts.length) {
      list.innerHTML = '<div class="empty-msg">이 기간에 ' + (queryWords().length ? '찾는 ' : '') + '일정이 없어요.</div>';
      return;
    }
    order.forEach(function (key) {
      var d = days[key];
      var wd = d.date.getDay();
      var el = document.createElement('div');
      el.className = 'day';
      el.id = 'day-' + key;
      var head = document.createElement('div');
      head.className = 'day-head';
      var left = document.createElement('span');
      left.textContent = md(d.date) + ' (' + WEEKDAYS[wd] + ')';
      if (wd === 6) left.className = 'sat';
      if (wd === 0) left.className = 'sun';
      var right = document.createElement('span');
      right.textContent = fmtMinutes(d.min) + (wage > 0 ? ' · ' + fmtWon(d.min / 60 * wage) : '');
      head.appendChild(left); head.appendChild(right);
      el.appendChild(head);
      d.items.forEach(function (ev) {
        var b = new Date(ev.begin), e = new Date(ev.end);
        var row = document.createElement('div');
        row.className = 'shift';
        row.setAttribute('role', 'button');
        var t = document.createElement('span');
        t.className = 't';
        var nextDay = ymd(e) !== ymd(b) ? '익일 ' : '';
        t.textContent = hm(b) + '~' + nextDay + hm(e) + '  ' + (ev.title || '(제목 없음)');
        var v = document.createElement('span');
        v.className = 'v';
        v.textContent = fmtMinutes((ev.end - ev.begin) / 60000);
        var pen = document.createElement('span');
        pen.className = 'edit';
        pen.textContent = '✎';
        v.appendChild(pen);
        row.appendChild(t); row.appendChild(v);
        row.addEventListener('click', function () { openSheet(ev); });
        el.appendChild(row);
      });
      list.appendChild(el);
    });
  }

  // ---------- 달력 ----------
  // 기간이 시작하는 달을 일요일 시작 달력으로 보여줍니다.
  function gridRange(range) {
    var first = new Date(range.start.getFullYear(), range.start.getMonth(), 1);
    var start = addDays(first, -first.getDay());
    var lastOfMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0);
    var end = addDays(lastOfMonth, 7 - lastOfMonth.getDay());
    return { start: start, end: end, month: first };
  }

  function renderCalendar(range, grid, shifts) {
    var box = $('calendar');
    box.innerHTML = '';
    var perDay = {};
    shifts.forEach(function (ev) {
      var k = ymd(new Date(ev.begin));
      perDay[k] = (perDay[k] || 0) + (ev.end - ev.begin) / 60000;
    });
    var head = document.createElement('div');
    head.className = 'cal-head';
    head.innerHTML = '<span class="cal-title"></span><span class="muted small">숫자는 근무시간</span>';
    head.firstChild.textContent = grid.month.getFullYear() + '년 ' + (grid.month.getMonth() + 1) + '월';
    box.appendChild(head);
    var g = document.createElement('div');
    g.className = 'cal-grid';
    WEEKDAYS.forEach(function (w, i) {
      var c = document.createElement('div');
      c.className = 'cal-wd' + (i === 0 ? ' sun' : i === 6 ? ' sat' : '');
      c.textContent = w;
      g.appendChild(c);
    });
    var todayKey = ymd(new Date());
    for (var d = grid.start; d < grid.end; d = addDays(d, 1)) {
      (function (day) {
        var k = ymd(day);
        var inRange = day >= range.start && day < range.end;
        var cell = document.createElement('button');
        var cls = ['cal-day'];
        if (!inRange) cls.push('out');
        if (perDay[k] && inRange) cls.push('work');
        if (k === todayKey) cls.push('today');
        if (day.getDay() === 0) cls.push('sun');
        if (day.getDay() === 6) cls.push('sat');
        cell.className = cls.join(' ');
        var n = document.createElement('span');
        n.className = 'n';
        n.textContent = day.getDate();
        cell.appendChild(n);
        var h = document.createElement('span');
        h.className = 'h';
        h.textContent = perDay[k] && inRange ? fmtShort(perDay[k]) : '';
        cell.appendChild(h);
        cell.addEventListener('click', function () {
          if (!inRange) {
            // 다른 달 날짜를 누르면 그 달/주로 이동합니다.
            if (mode !== 'custom') { anchor = day; render(); }
            return;
          }
          var target = $('day-' + k);
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            target.classList.remove('flash'); void target.offsetWidth; target.classList.add('flash');
          }
        });
        g.appendChild(cell);
      })(d);
    }
    box.appendChild(g);
  }

  // ---------- 자주 쓰는 키워드 ----------
  function renderChips() {
    var box = $('chips');
    box.innerHTML = '';
    var q = query.trim();
    $('favBtn').hidden = !q || settings.favorites.indexOf(q) >= 0;
    settings.favorites.forEach(function (word) {
      var chip = document.createElement('span');
      chip.className = 'chip' + (q === word ? ' on' : '');
      var label = document.createElement('span');
      label.textContent = word;
      label.style.cursor = 'pointer';
      label.addEventListener('click', function () {
        query = (q === word) ? '' : word;
        $('search').value = query;
        render();
      });
      var x = document.createElement('button');
      x.className = 'x';
      x.setAttribute('aria-label', word + ' 지우기');
      x.textContent = '×';
      x.addEventListener('click', function () {
        settings.favorites = settings.favorites.filter(function (w) { return w !== word; });
        savePref('settings', settings);
        render();
      });
      chip.appendChild(label); chip.appendChild(x);
      box.appendChild(chip);
    });
    if (!settings.favorites.length && !q) {
      var hint = document.createElement('span');
      hint.className = 'chip-hint';
      hint.textContent = '검색어를 ☆ 저장하면 여기서 바로 눌러 찾을 수 있어요';
      box.appendChild(hint);
    }
  }

  // ---------- 일정 고치기 ----------
  var editing = null, pendingSave = false;

  function openSheet(ev) {
    editing = ev;
    var b = new Date(ev.begin), e = new Date(ev.end);
    $('edTitle').value = ev.title || '';
    $('edDate').value = ymd(b);
    $('edStart').value = hm(b);
    $('edEnd').value = hm(e);
    $('edMsg').hidden = true;
    $('edMsg').className = 'small msg';
    var canEdit = true;
    if (ev.recurring) {
      $('edHint').textContent = '반복 일정이라 여기서 고치면 다른 날까지 바뀔 수 있어요. 삼성 캘린더에서 고쳐 주세요.';
      canEdit = false;
    } else if (native && typeof native.updateEvent !== 'function') {
      $('edHint').innerHTML = '';
      $('edHint').appendChild(document.createTextNode('고치기는 새 앱 버전에서 돼요. '));
      var a = document.createElement('a');
      a.href = RELEASES_URL; a.textContent = '새 APK 받기';
      $('edHint').appendChild(a);
      canEdit = false;
    } else {
      $('edHint').textContent = '저장하면 삼성 캘린더의 원래 일정이 바뀌어요. 종료가 시작보다 이르면 다음날로 봐요.';
    }
    $('edSave').disabled = !canEdit;
    $('edSave').style.opacity = canEdit ? 1 : 0.4;
    $('sheetBg').hidden = false;
    $('sheet').hidden = false;
  }

  function closeSheet() {
    $('sheetBg').hidden = true;
    $('sheet').hidden = true;
    editing = null;
    pendingSave = false;
  }

  function showSheetMsg(text, ok) {
    $('edMsg').textContent = text;
    $('edMsg').className = 'small msg' + (ok ? ' ok' : '');
    $('edMsg').hidden = false;
  }

  function saveEdit() {
    if (!editing) return;
    var date = $('edDate').value, s = $('edStart').value, e = $('edEnd').value;
    if (!date || !s || !e) { showSheetMsg('날짜와 시간을 모두 넣어 주세요.'); return; }
    var day = parseYmd(date);
    var sp = s.split(':'), ep = e.split(':');
    var begin = new Date(day.getFullYear(), day.getMonth(), day.getDate(), +sp[0], +sp[1]);
    var end = new Date(day.getFullYear(), day.getMonth(), day.getDate(), +ep[0], +ep[1]);
    if (end <= begin) end = addDays(end, 1);
    var title = $('edTitle').value.trim() || editing.title || '';

    if (!native) {
      demoEdits[editing.id] = { begin: begin.getTime(), end: end.getTime(), title: title };
      closeSheet(); render();
      return;
    }
    if (!native.hasWritePermission()) {
      pendingSave = true;
      showSheetMsg('캘린더를 고치려면 수정 권한이 필요해요. 허용해 주세요.');
      native.requestWritePermission();
      return;
    }
    var res = {};
    try { res = JSON.parse(native.updateEvent(editing.id, begin.getTime(), end.getTime(), title)); }
    catch (err) { res = { error: String(err) }; }
    if (res.ok) {
      closeSheet(); render();
    } else if (res.error === 'recurring') {
      showSheetMsg('반복 일정은 삼성 캘린더에서 고쳐 주세요.');
    } else if (res.error === 'no-permission') {
      showSheetMsg('수정 권한이 없어요. 휴대폰 설정 > 애플리케이션 > 알바시간계산기 > 권한에서 캘린더를 허용해 주세요.');
    } else {
      showSheetMsg('저장하지 못했어요. (' + (res.error || '알 수 없는 오류') + ')');
    }
  }

  // ---------- 입력 연결 ----------
  function bind() {
    var wageEl = $('wage');
    wageEl.value = settings.wage ? settings.wage.toLocaleString('ko-KR') : '';
    wageEl.addEventListener('input', function () {
      var digits = this.value.replace(/[^0-9]/g, '');
      settings.wage = digits ? Number(digits) : 0;
      this.value = digits ? settings.wage.toLocaleString('ko-KR') : '';
      savePref('settings', settings);
      render();
    });

    $('search').addEventListener('input', function () { query = this.value; render(); });
    $('favBtn').addEventListener('click', function () {
      var q = query.trim();
      if (q && settings.favorites.indexOf(q) < 0) {
        settings.favorites.push(q);
        savePref('settings', settings);
      }
      render();
    });

    Array.prototype.forEach.call(document.querySelectorAll('.seg button'), function (b) {
      b.addEventListener('click', function () {
        if (b.dataset.mode === 'custom' && mode !== 'custom') {
          var r = currentRange();
          customFrom = r.start; customTo = addDays(r.end, -1);
        }
        if (b.dataset.mode !== 'custom') anchor = startOfDay(new Date());
        mode = b.dataset.mode;
        savePref('mode', mode);
        render();
      });
    });

    $('prevBtn').addEventListener('click', function () { step(-1); });
    $('nextBtn').addEventListener('click', function () { step(1); });
    $('fromDate').addEventListener('change', function () { if (this.value) { customFrom = parseYmd(this.value); render(); } });
    $('toDate').addEventListener('change', function () { if (this.value) { customTo = parseYmd(this.value); render(); } });
    $('refreshBtn').addEventListener('click', render);

    $('edCancel').addEventListener('click', closeSheet);
    $('sheetBg').addEventListener('click', closeSheet);
    $('edSave').addEventListener('click', saveEdit);

    var asked = false;
    $('permBtn').addEventListener('click', function () {
      if (native) { asked = true; native.requestPermission(); }
    });
    $('settingsBtn').addEventListener('click', function () { if (native) native.openSettings(); });

    window.onAlbaPermission = function (ok, write) {
      if (!ok && asked) $('settingsBtn').hidden = false;
      if (pendingSave) {
        pendingSave = false;
        if (write) saveEdit();
        else showSheetMsg('수정 권한이 없어서 저장하지 못했어요.');
      }
      render();
    };
    window.onAlbaResume = function () { if (!editing) render(); };
  }

  function step(dir) {
    if (mode === 'week') anchor = addDays(anchor, 7 * dir);
    else anchor = new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1);
    render();
  }

  // ---------- 미리보기용 예시 ----------
  var demoEdits = {};
  function demoEvents(range) {
    var out = [];
    var patterns = [[18, 0, 23, 0], [10, 0, 15, 30], [12, 0, 20, 0], [19, 0, 26, 0]];
    for (var d = new Date(range.start); d < range.end; d = addDays(d, 1)) {
      var wd = d.getDay();
      var id = Number(ymd(d).replace(/-/g, ''));
      if (wd === 1 || wd === 3 || wd === 5 || wd === 6) {
        var p = patterns[(d.getDate() + wd) % patterns.length];
        out.push({
          id: id, calendarId: 2, allDay: false, title: wd === 6 ? '편의점 알바' : '카페 알바',
          begin: new Date(d.getFullYear(), d.getMonth(), d.getDate(), p[0], p[1]).getTime(),
          end: new Date(d.getFullYear(), d.getMonth(), d.getDate(), p[2], p[3]).getTime()
        });
      }
    }
    return out.map(function (ev) {
      var e = demoEdits[ev.id];
      return e ? Object.assign({}, ev, e) : ev;
    });
  }

  // ---------- 시작 ----------
  function start() {
    $('previewBanner').hidden = !!native;
    var appV = native && native.appVersion ? ' · 앱 ' + native.appVersion() : '';
    $('footer').textContent = '화면 ' + WEB_VERSION + appV;
    bind();
    render();
    if (native && !native.hasPermission()) native.requestPermission();
  }

  start();
})();
