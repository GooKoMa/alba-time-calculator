// 알바시간계산기 화면과 계산.
// 폰 앱에서는 window.AlbaNative 로 캘린더를 읽고, 브라우저에서는 예시 일정으로 미리보기합니다.
(function () {
  'use strict';

  var WEB_VERSION = '1.0';
  var native = window.AlbaNative || null;
  var DAY = 24 * 60 * 60 * 1000;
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

  var settings = loadPref('settings', { calendarIds: [], keyword: '', wage: 0 });
  var mode = loadPref('mode', 'month');
  var anchor = startOfDay(new Date());
  var customFrom = null, customTo = null;
  var calendars = [];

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
  function fmtWon(n) { return Math.round(n).toLocaleString('ko-KR') + '원'; }

  // ---------- 캘린더 읽기 ----------
  function hasPermission() { return native ? native.hasPermission() : true; }

  function readCalendars() {
    if (!native) return demoCalendars();
    try { var r = JSON.parse(native.getCalendars()); return Array.isArray(r) ? r : []; }
    catch (e) { return []; }
  }

  function readEvents(range) {
    if (!native) return demoEvents(range);
    try {
      var r = JSON.parse(native.getEvents(range.start.getTime(), range.end.getTime()));
      return Array.isArray(r) ? r : [];
    } catch (e) { return []; }
  }

  // 어떤 일정을 근무로 셀지
  function isShift(ev) {
    if (ev.allDay) return false;
    if (ev.end <= ev.begin) return false;
    if (settings.calendarIds.length && settings.calendarIds.indexOf(ev.calendarId) < 0) return false;
    var words = keywords();
    if (words.length) {
      var title = (ev.title || '').toLowerCase();
      if (!words.some(function (w) { return title.indexOf(w) >= 0; })) return false;
    }
    return true;
  }
  function keywords() {
    return (settings.keyword || '').split(',').map(function (s) { return s.trim().toLowerCase(); })
      .filter(function (s) { return s; });
  }

  // ---------- 그리기 ----------
  var $ = function (id) { return document.getElementById(id); };

  function render() {
    var permitted = hasPermission();
    $('permCard').hidden = permitted;

    // 기간 탭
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

    renderSetupSummary();

    if (!permitted) {
      $('sumHours').textContent = '-';
      $('sumCount').textContent = '';
      $('sumPay').textContent = '권한을 허용하면 계산해요';
      $('sumPay').className = 'sum-pay empty';
      $('dayList').innerHTML = '<div class="empty-msg">캘린더 권한을 허용하면 근무 일정이 여기 나와요.</div>';
      return;
    }

    // 기간 안에서 "시작한" 근무만 셉니다. 자정을 넘긴 근무는 시작한 날에 들어갑니다.
    var shifts = readEvents(range).filter(isShift).filter(function (ev) {
      return ev.begin >= range.start.getTime() && ev.begin < range.end.getTime();
    }).sort(function (a, b) { return a.begin - b.begin; });

    var wage = Number(settings.wage) || 0;
    var totalMin = 0;
    var days = {};
    var order = [];
    shifts.forEach(function (ev) {
      var b = new Date(ev.begin), e = new Date(ev.end);
      var min = (ev.end - ev.begin) / 60000;
      totalMin += min;
      var key = ymd(b);
      if (!days[key]) { days[key] = { date: startOfDay(b), min: 0, items: [] }; order.push(key); }
      days[key].min += min;
      days[key].items.push({ title: ev.title || '(제목 없음)', b: b, e: e, min: min });
    });

    $('sumHours').textContent = fmtMinutes(totalMin);
    $('sumCount').textContent = shifts.length
      ? '근무 ' + order.length + '일 · 일정 ' + shifts.length + '개'
      : '';
    if (wage > 0) {
      $('sumPay').textContent = fmtWon(totalMin / 60 * wage);
      $('sumPay').className = 'sum-pay';
    } else {
      $('sumPay').textContent = '시급을 입력하면 예상 급여가 나와요';
      $('sumPay').className = 'sum-pay empty';
    }

    var list = $('dayList');
    list.innerHTML = '';
    if (!shifts.length) {
      list.innerHTML = '<div class="empty-msg">이 기간에 근무 일정이 없어요.' +
        (settings.calendarIds.length || keywords().length ? '<br>① 설정의 캘린더나 키워드를 확인해 보세요.' : '') +
        '</div>';
      return;
    }
    order.forEach(function (key) {
      var d = days[key];
      var wd = d.date.getDay();
      var el = document.createElement('div');
      el.className = 'day';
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
      d.items.forEach(function (it) {
        var row = document.createElement('div');
        row.className = 'shift';
        var t = document.createElement('span');
        t.className = 't';
        var nextDay = ymd(it.e) !== ymd(it.b) ? '익일 ' : '';
        t.textContent = hm(it.b) + '~' + nextDay + hm(it.e) + '  ' + it.title;
        var v = document.createElement('span');
        v.className = 'v';
        v.textContent = fmtMinutes(it.min);
        row.appendChild(t); row.appendChild(v);
        el.appendChild(row);
      });
      list.appendChild(el);
    });
  }

  function renderSetupSummary() {
    var parts = [];
    if (settings.calendarIds.length) parts.push('캘린더 ' + settings.calendarIds.length + '개');
    if (keywords().length) parts.push('"' + keywords().join(', ') + '"');
    if (Number(settings.wage) > 0) parts.push('시급 ' + Number(settings.wage).toLocaleString('ko-KR'));
    $('setupSummary').textContent = parts.length ? parts.join(' · ') : '전체 일정';
  }

  function renderCalendars() {
    var box = $('calList');
    box.innerHTML = '';
    if (!hasPermission()) {
      box.innerHTML = '<span class="muted small">권한을 허용하면 캘린더 목록이 나와요.</span>';
      return;
    }
    calendars = readCalendars();
    if (!calendars.length) {
      box.innerHTML = '<span class="muted small">폰에 캘린더가 없어요.</span>';
      return;
    }
    calendars.forEach(function (c) {
      var label = document.createElement('label');
      label.className = 'cal-item';
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = settings.calendarIds.indexOf(c.id) >= 0;
      cb.addEventListener('change', function () {
        var ids = settings.calendarIds.filter(function (x) { return x !== c.id; });
        if (cb.checked) ids.push(c.id);
        settings.calendarIds = ids;
        savePref('settings', settings);
        render();
      });
      var dot = document.createElement('span');
      dot.className = 'cal-dot';
      dot.style.background = colorOf(c.color);
      var name = document.createElement('span');
      name.className = 'cal-name';
      name.textContent = c.name || '(이름 없음)';
      var acc = document.createElement('span');
      acc.className = 'cal-acc';
      acc.textContent = c.account || '';
      name.appendChild(acc);
      label.appendChild(cb); label.appendChild(dot); label.appendChild(name);
      box.appendChild(label);
    });
  }

  function colorOf(argb) {
    if (!argb) return '#9CA3AF';
    var rgb = (argb >>> 0) & 0xFFFFFF;
    return '#' + ('000000' + rgb.toString(16)).slice(-6);
  }

  // ---------- 입력 연결 ----------
  function bind() {
    $('setupToggle').addEventListener('click', function () {
      var open = $('setupBody').hidden;
      $('setupBody').hidden = !open;
      $('setupToggle').setAttribute('aria-expanded', String(open));
    });

    $('keyword').value = settings.keyword || '';
    $('keyword').addEventListener('input', function () {
      settings.keyword = this.value;
      savePref('settings', settings);
      render();
    });

    var wageEl = $('wage');
    wageEl.value = settings.wage ? Number(settings.wage).toLocaleString('ko-KR') : '';
    wageEl.addEventListener('input', function () {
      var digits = this.value.replace(/[^0-9]/g, '');
      settings.wage = digits ? Number(digits) : 0;
      this.value = digits ? Number(digits).toLocaleString('ko-KR') : '';
      savePref('settings', settings);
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

    $('refreshBtn').addEventListener('click', function () { renderCalendars(); render(); });

    var asked = false;
    $('permBtn').addEventListener('click', function () {
      if (native) { asked = true; native.requestPermission(); }
    });
    $('settingsBtn').addEventListener('click', function () { if (native) native.openSettings(); });

    window.onAlbaPermission = function (ok) {
      if (!ok && asked) $('settingsBtn').hidden = false;
      renderCalendars();
      render();
    };
    window.onAlbaResume = function () { renderCalendars(); render(); };
  }

  function step(dir) {
    if (mode === 'week') anchor = addDays(anchor, 7 * dir);
    else anchor = new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1);
    render();
  }

  // ---------- 미리보기용 예시 ----------
  function demoCalendars() {
    return [
      { id: 1, name: '개인', account: 'samsung', color: 0xFF9CA3AF },
      { id: 2, name: '알바', account: 'samsung', color: 0xFF2F6FEB }
    ];
  }
  function demoEvents(range) {
    var out = [];
    var patterns = [[18, 0, 23, 0], [10, 0, 15, 30], [12, 0, 20, 0], [19, 0, 26, 0]];
    for (var d = new Date(range.start), i = 0; d < range.end; d = addDays(d, 1), i++) {
      var wd = d.getDay();
      if (wd === 1 || wd === 3 || wd === 5 || wd === 6) {
        var p = patterns[(d.getDate() + wd) % patterns.length];
        out.push({
          id: i, calendarId: 2, allDay: false, title: '카페 알바',
          begin: new Date(d.getFullYear(), d.getMonth(), d.getDate(), p[0], p[1]).getTime(),
          end: new Date(d.getFullYear(), d.getMonth(), d.getDate(), p[2], p[3]).getTime()
        });
      }
      if (wd === 2) {
        out.push({ id: 1000 + i, calendarId: 1, allDay: false, title: '치과',
          begin: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 14).getTime(),
          end: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 15).getTime() });
      }
    }
    return out;
  }

  // ---------- 시작 ----------
  function start() {
    $('previewBanner').hidden = !!native;
    var appV = native && native.appVersion ? ' · 앱 ' + native.appVersion() : '';
    $('footer').textContent = '화면 ' + WEB_VERSION + appV;
    bind();
    // 처음 쓰는 경우 설정을 펼쳐 둡니다.
    if (!settings.wage && !settings.keyword && !settings.calendarIds.length) {
      $('setupBody').hidden = false;
      $('setupToggle').setAttribute('aria-expanded', 'true');
    }
    renderCalendars();
    render();
    // 처음 열었을 때 권한이 없으면 바로 물어봅니다.
    if (native && !native.hasPermission()) native.requestPermission();
  }

  start();
})();
