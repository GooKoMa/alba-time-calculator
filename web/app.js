// 알바시간계산기 화면과 계산.
// 근무시간은 캘린더 일정의 "제목"에서 읽습니다. 예: "9~18시 레이크", "12-18시 신성점".
// 폰 앱에서는 window.AlbaNative 로 캘린더를 읽고/고치고/추가하며, 브라우저에서는 예시 일정으로 미리보기합니다.
(function () {
  'use strict';

  var WEB_VERSION = '1.3';
  var RELEASES_URL = 'https://github.com/GooKoMa/alba-time-calculator/releases/latest';
  var native = window.AlbaNative || null;
  var WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
  var DAY = 86400000;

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
  function ensure(key, def) { if (settings[key] == null || typeof settings[key] !== typeof def || Array.isArray(def) !== Array.isArray(settings[key])) settings[key] = def; }
  ensure('favorites', []);
  ensure('placeAlias', {});      // {"신성점": "신성"}
  ensure('placeDistinct', []);   // ["신성|신성점"] 다른 곳이라고 답한 쌍
  ensure('ignored', []);         // 근무가 아니라고 한 일정 [{id, title, day}]
  ensure('listView', 'date');    // 목록 보기: date(날짜순) | place(근무지별)
  settings.ignored = settings.ignored.map(function (x) { return typeof x === 'object' ? x : { id: x, title: '', day: '' }; });
  function isIgnored(id) { return settings.ignored.some(function (x) { return x.id === id; }); }
  function ignore(ev, day) {
    if (!isIgnored(ev.id)) settings.ignored.push({ id: ev.id, title: ev.title || '', day: day ? ymd(day) : '' });
    persist();
  }
  function unignore(id) { settings.ignored = settings.ignored.filter(function (x) { return x.id !== id; }); persist(); }
  settings.wage = Number(settings.wage) || 0;
  var MAX_WAGE = 1000000; // 시급이 100만 원을 넘으면 잘못 들어간 값으로 봅니다.
  if (settings.wage > MAX_WAGE || settings.wage < 0) settings.wage = 0;
  function persist() { savePref('settings', settings); }

  var mode = loadPref('mode', 'month');
  var anchor = startOfDay(new Date());
  var customFrom = null, customTo = null;
  var placeFilter = ''; // 누른 근무지만 보기 ('' = 전체)
  var knownPlaces = [];

  // ---------- 날짜 도우미 ----------
  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function startOfWeek(d) { var wd = (d.getDay() + 6) % 7; return addDays(startOfDay(d), -wd); } // 월요일 시작
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseYmd(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function md(d) { return (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; }
  function mdw(d) { return md(d) + ' (' + WEEKDAYS[d.getDay()] + ')'; }

  // 일정이 속한 날짜. 종일 일정은 UTC 자정으로 저장되므로 UTC 날짜를 씁니다.
  function dateOf(ev) {
    if (ev.allDay) {
      var u = new Date(ev.begin);
      return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate());
    }
    return startOfDay(new Date(ev.begin));
  }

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
  function clock(min) { // 분(0~) → "18:00", 24시 넘으면 "익일 02:00"
    var next = min >= 1440 ? '익일 ' : '';
    min = min % 1440;
    return next + pad(Math.floor(min / 60)) + ':' + pad(min % 60);
  }

  // ---------- 제목 읽기 ----------
  // "9~18시", "12-18시", "9시~18시", "9:30~18", "9시반-18시", "9시30분~18시 30분"
  var TIME_RE = /(\d{1,2})(?:\s*(?::|시)\s*(\d{1,2}|반)\s*분?)?\s*시?\s*[~\-–—〜～]\s*(\d{1,2})(?:\s*(?::|시)\s*(\d{1,2}|반)\s*분?)?\s*시?/;

  function parseTitle(title) {
    title = title || '';
    var m = TIME_RE.exec(title);
    if (!m) return null;
    var sh = +m[1], sm = m[2] === '반' ? 30 : (m[2] ? +m[2] : 0);
    var eh = +m[3], em = m[4] === '반' ? 30 : (m[4] ? +m[4] : 0);
    if (sh > 24 || eh > 24 || sm > 59 || em > 59) return null;
    var start = sh * 60 + sm, end = eh * 60 + em;
    if (end <= start) {
      // "12~6시" 처럼 쓴 건 오후 6시로 보고, "22~6시" 처럼 밤을 넘기면 다음날로 봅니다.
      if (eh < 12 && end + 720 > start) end += 720;
      else end += 1440;
    }
    if (end - start > 20 * 60) return null;
    var after = title.slice(m.index + m[0].length).replace(/^[\s,.:·\-]+/, '').trim();
    var before = title.slice(0, m.index).replace(/[\s,.:·\-]+$/, '').trim();
    var rest = after || before;
    var words = rest ? rest.split(/\s+/) : [];
    var sep = /-/.test(m[0]) ? '-' : '~';
    return { start: start, end: end, place: words[0] || '', memo: words.slice(1).join(' '), sep: sep };
  }

  function canonicalPlace(p) {
    var seen = 0;
    while (p && settings.placeAlias[p] && seen++ < 5) p = settings.placeAlias[p];
    return p;
  }

  // 9 → "9", 9:30 → "9시반", 9:10 → "9시10분" (끝 시간은 "18시")
  function hm(min, isEnd) {
    var h = Math.floor(min / 60), m = min % 60;
    if (m === 30) return h + '시반';
    if (m) return h + '시' + m + '분';
    return isEnd ? h + '시' : String(h);
  }
  // 이용자가 쓰는 형식으로 제목 만들기: "9~18시 레이크 메모"
  function buildTitle(start, end, place, memo, sep) {
    var t = hm(start, false) + (sep || '~') + hm(end % 1440, true);
    if (place) t += ' ' + place;
    if (memo) t += ' ' + memo;
    return t;
  }

  // ---------- 캘린더 읽기 ----------
  function hasPermission() { return native ? native.hasPermission() : true; }

  function readEvents(from, to) {
    if (!native) return demoEvents(from, to);
    try {
      var r = JSON.parse(native.getEvents(from.getTime(), to.getTime()));
      return Array.isArray(r) ? r : [];
    } catch (e) { return []; }
  }

  function readCalendars() {
    if (!native) return [{ id: 2, name: '내 캘린더', account: 'samsung', writable: true }];
    try { var r = JSON.parse(native.getCalendars()); return Array.isArray(r) ? r : []; }
    catch (e) { return []; }
  }

  // 일정 → 근무(shift) 또는 확인 필요(check) 또는 무시
  function classify(events) {
    var shifts = [], unknown = [];
    events.forEach(function (ev) {
      if (isIgnored(ev.id)) return;
      var p = parseTitle(ev.title);
      var day = dateOf(ev);
      if (p) {
        shifts.push({
          ev: ev, day: day, start: p.start, end: p.end, min: p.end - p.start,
          rawPlace: p.place, place: canonicalPlace(p.place) || '(근무지 없음)', memo: p.memo, sep: p.sep
        });
      } else {
        unknown.push({ ev: ev, day: day });
      }
    });
    // 확인 필요: 숫자가 들어있거나 아는 근무지 이름이 들어있는데 시간을 못 읽은 일정
    var places = {};
    shifts.forEach(function (s) { if (s.rawPlace) { places[s.rawPlace] = 1; places[s.place] = 1; } });
    knownPlaces.forEach(function (p) { places[p] = 1; });
    var names = Object.keys(places).filter(function (p) { return p.length >= 2; });
    var checks = unknown.filter(function (u) {
      var t = u.ev.title || '';
      if (/\d/.test(t)) return true;
      return names.some(function (n) { return t.indexOf(n) >= 0 || t.indexOf(n.replace(/점$/, '')) >= 0; });
    });
    return { shifts: shifts, checks: checks };
  }

  // ---------- 그리기 ----------
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function render() {
    var permitted = hasPermission();
    $('permCard').hidden = permitted;

    Array.prototype.forEach.call(document.querySelectorAll('.seg button[data-mode]'), function (b) {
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

    if (!permitted) {
      $('sumHours').textContent = '-';
      $('sumCount').textContent = '';
      $('sumPay').textContent = '권한을 허용하면 계산해요';
      $('sumPay').className = 'sum-pay empty';
      $('placeSums').innerHTML = '';
      $('calendar').innerHTML = '';
      $('checkCard').hidden = true;
      $('mergeCard').hidden = true;
      $('dayList').innerHTML = '<div class="empty-msg">캘린더 권한을 허용하면 근무 일정이 여기 나와요.</div>';
      return;
    }

    // 달력에 앞뒤 날짜도 보여주고, 종일 일정의 시간대 차이도 감안해 넉넉히 읽습니다.
    var grid = gridRange(range);
    var from = addDays(grid.start < range.start ? grid.start : range.start, -1);
    var to = addDays(grid.end > range.end ? grid.end : range.end, 1);
    var res = classify(readEvents(from, to));

    var inRange = function (x) { return x.day >= range.start && x.day < range.end; };
    var rangePlaces = {};
    res.shifts.forEach(function (s) { if (inRange(s)) rangePlaces[s.place] = (rangePlaces[s.place] || 0) + s.min; });
    if (placeFilter && !rangePlaces[placeFilter]) rangePlaces[placeFilter] = 0;
    renderPlaceFilter(Object.keys(rangePlaces).sort(function (a, b) { return rangePlaces[b] - rangePlaces[a]; }));
    var allShifts = res.shifts.filter(function (s) { return !placeFilter || s.place === placeFilter; })
      .sort(function (a, b) { return a.day - b.day || a.start - b.start; });
    var shifts = allShifts.filter(inRange);
    var checks = res.checks.filter(inRange).sort(function (a, b) { return a.day - b.day; });

    rememberPlaces(res.shifts);
    var calCount = {};
    res.shifts.forEach(function (s) { calCount[s.ev.calendarId] = (calCount[s.ev.calendarId] || 0) + 1; });
    var topCal = Object.keys(calCount).sort(function (a, b) { return calCount[b] - calCount[a]; })[0];
    if (topCal != null) lastCalendarGuess = Number(topCal);

    var wage = settings.wage;
    var totalMin = 0, days = {}, order = [], byPlace = {};
    shifts.forEach(function (s) {
      totalMin += s.min;
      var key = ymd(s.day);
      if (!days[key]) { days[key] = { date: s.day, min: 0, items: [] }; order.push(key); }
      days[key].min += s.min;
      days[key].items.push(s);
      byPlace[s.place] = (byPlace[s.place] || { min: 0, n: 0 });
      byPlace[s.place].min += s.min; byPlace[s.place].n += 1;
    });

    $('searchNote').textContent = placeFilter ? '· ' + placeFilter + '만' : '';
    $('sumHours').textContent = fmtMinutes(totalMin);
    $('sumCount').textContent = shifts.length ? '근무 ' + order.length + '일 · ' + shifts.length + '번' : '';
    if (wage > 0) {
      $('sumPay').textContent = fmtWon(totalMin / 60 * wage);
      $('sumPay').className = 'sum-pay';
    } else {
      $('sumPay').textContent = '시급을 넣으면 나와요';
      $('sumPay').className = 'sum-pay empty';
    }

    renderPlaceSums(byPlace, wage);
    renderMerge(res.shifts);
    renderChecks(checks);
    renderCalendar(range, grid, allShifts, res.checks);
    renderList(shifts, days, order, wage);
  }

  function rememberPlaces(shifts) {
    var changed = false;
    shifts.forEach(function (s) {
      if (s.place && s.place.charAt(0) !== '(' && knownPlaces.indexOf(s.place) < 0) { knownPlaces.push(s.place); changed = true; }
    });
    if (changed) savePref('places', knownPlaces);
  }

  var PALETTE = ['#2F6FEB', '#E8590C', '#2B8A3E', '#AE3EC9', '#C2255C', '#0C8599', '#5F3DC4', '#B08900'];
  function colorFor(place) {
    var list = knownPlaces.filter(function (p) { return !settings.placeAlias[p]; });
    var i = list.indexOf(place);
    return i < 0 ? '#868E96' : PALETTE[i % PALETTE.length];
  }
  function tint(hex) { return hex + '1F'; } // 12% 투명도
  function placeTag(place) {
    var t = el('span', 'ptag', place);
    var c = colorFor(place);
    t.style.color = c; t.style.background = tint(c);
    return t;
  }

  function renderPlaceSums(byPlace, wage) {
    var box = $('placeSums');
    box.innerHTML = '';
    var names = Object.keys(byPlace).sort(function (a, b) { return byPlace[b].min - byPlace[a].min; });
    if (names.length < 2) return;
    names.forEach(function (n) {
      var row = el('div', 'place-row');
      row.style.borderLeftColor = colorFor(n);
      var l = el('div', 'pl-left');
      l.appendChild(el('div', 'pl-name', n));
      l.appendChild(el('div', 'pl-sub', byPlace[n].n + '번 근무'));
      var r = el('div', 'pl-right');
      r.appendChild(el('div', 'pl-hours', fmtMinutes(byPlace[n].min)));
      if (wage > 0) r.appendChild(el('div', 'pl-sub', fmtWon(byPlace[n].min / 60 * wage)));
      row.appendChild(l); row.appendChild(r);
      row.style.cursor = 'pointer';
      row.addEventListener('click', function () { placeFilter = n; render(); });
      box.appendChild(row);
    });
  }

  // 비슷한 근무지 이름(예: 신성 / 신성점)을 찾아 합칠지 물어봅니다.
  function normPlace(p) { return p.replace(/\s/g, '').replace(/(지점|점)$/, '').toLowerCase(); }
  function renderMerge(shifts) {
    var card = $('mergeCard');
    var count = {};
    shifts.forEach(function (s) { if (s.place.charAt(0) !== '(') count[s.place] = (count[s.place] || 0) + 1; });
    var names = Object.keys(count);
    var pair = null;
    for (var i = 0; i < names.length && !pair; i++) {
      for (var j = i + 1; j < names.length && !pair; j++) {
        var a = names[i], b = names[j], na = normPlace(a), nb = normPlace(b);
        var similar = na === nb || (na.length >= 2 && nb.length >= 2 && (na.indexOf(nb) === 0 || nb.indexOf(na) === 0));
        var key = [a, b].sort().join('|');
        if (similar && settings.placeDistinct.indexOf(key) < 0) pair = [a, b];
      }
    }
    if (!pair) { card.hidden = true; return; }
    // 더 많이 쓴 이름(같으면 짧은 이름)으로 합칩니다.
    pair.sort(function (x, y) { return (count[y] - count[x]) || (x.length - y.length); });
    var keep = pair[0], drop = pair[1];
    card.innerHTML = '';
    var q = el('p', 'merge-q');
    q.innerHTML = '';
    q.appendChild(el('b', null, '"' + keep + '"'));
    q.appendChild(document.createTextNode('과 '));
    q.appendChild(el('b', null, '"' + drop + '"'));
    q.appendChild(document.createTextNode(', 같은 근무지인가요? 같으면 "' + keep + '"(으)로 합쳐서 계산할게요. 캘린더 제목은 바뀌지 않아요.'));
    card.appendChild(q);
    var btns = el('div', 'row-btns');
    var yes = el('button', 'btn primary', '같은 곳이에요');
    yes.addEventListener('click', function () { settings.placeAlias[drop] = keep; persist(); render(); });
    var no = el('button', 'btn', '다른 곳이에요');
    no.addEventListener('click', function () { settings.placeDistinct.push([keep, drop].sort().join('|')); persist(); render(); });
    btns.appendChild(yes); btns.appendChild(no);
    card.appendChild(btns);
    card.hidden = false;
  }

  function renderChecks(checks) {
    $('checkCard').hidden = !checks.length;
    $('checkCount').textContent = checks.length;
    var box = $('checkList');
    box.innerHTML = '';
    checks.forEach(function (c) {
      var row = el('div', 'check-item');
      var t = el('div', 'ct');
      t.appendChild(el('span', 'd', mdw(c.day)));
      t.appendChild(document.createTextNode(c.ev.title || '(제목 없음)'));
      var fix = el('button', 'btn primary', '고치기');
      fix.addEventListener('click', function () { openEdit(c.ev, null, c.day); });
      var ign = el('button', 'btn', '근무 아님');
      ign.addEventListener('click', function () { ignore(c.ev, c.day); render(); });
      row.appendChild(t); row.appendChild(fix); row.appendChild(ign);
      box.appendChild(row);
    });
  }

  function renderList(shifts, days, order, wage) {
    var list = $('dayList');
    list.innerHTML = '';
    Array.prototype.forEach.call(document.querySelectorAll('#viewSeg button'), function (b) {
      b.classList.toggle('on', b.dataset.view === settings.listView);
    });
    if (!shifts.length) {
      list.innerHTML = '<div class="empty-msg">이 기간에 ' + (placeFilter ? placeFilter + ' ' : '') + '근무가 없어요.<br>아래 ＋ 버튼으로 바로 넣을 수 있어요.</div>';
      return;
    }
    if (settings.listView === 'place') { renderByPlace(list, shifts, wage); return; }
    var seen = {};
    shifts.forEach(function (s) {
      var card = shiftCard(s, true, wage);
      var key = ymd(s.day);
      if (!seen[key]) { card.id = 'day-' + key; seen[key] = true; }
      list.appendChild(card);
    });
    fitCards();
  }

  // 폰 글자 크기 설정이 커서 카드가 비좁으면 오른쪽 숫자를 모든 카드에서 똑같이 조금 줄입니다.
  function fitCards() {
    var cards = document.querySelectorAll('.scard');
    var list = $('dayList');
    list.classList.remove('tight', 'tighter');
    var cramped = function () {
      return Array.prototype.some.call(cards, function (c) {
        var info = c.querySelector('.info');
        return info.scrollWidth > info.clientWidth + 1 || c.scrollWidth > c.clientWidth + 1;
      });
    };
    if (cramped()) list.classList.add('tight');
    if (cramped()) list.classList.add('tighter');
  }

  // "7시간 30분" → "7시간"은 크게, "30분"은 한 단계 작게 같은 줄에
  function bigHours(min) {
    var h = Math.floor(min / 60), m = Math.round(min % 60);
    if (m === 60) { h += 1; m = 0; }
    var box = el('div', 'big');
    if (h > 0) box.appendChild(document.createTextNode(h + '시간'));
    if (m > 0) box.appendChild(el('span', 'bigm', (h > 0 ? ' ' : '') + m + '분'));
    return box;
  }

  // 근무 하나 = 카드 하나. 근무시간을 크게 보여줍니다.
  function shiftCard(s, showPlace, wage) {
    var card = el('div', 'scard');
    card.setAttribute('role', 'button');
    card.style.borderLeftColor = colorFor(s.place);
    var info = el('div', 'info');
    var wd = s.day.getDay();
    info.appendChild(el('div', 'date' + (wd === 6 ? ' sat' : wd === 0 ? ' sun' : ''), mdw(s.day)));
    info.appendChild(el('div', 'tm', clock(s.start) + ' ~ ' + clock(s.end)));
    if (showPlace || s.memo) {
      var pl = el('div', 'pl');
      if (showPlace) pl.appendChild(placeTag(s.place));
      if (s.memo) pl.appendChild(el('span', 'memo', s.memo));
      info.appendChild(pl);
    }
    var right = el('div', 'hours');
    right.appendChild(bigHours(s.min));
    if (wage > 0) right.appendChild(el('div', 'pay', fmtWon(s.min / 60 * wage)));
    card.appendChild(info); card.appendChild(right);
    card.addEventListener('click', function () { openEdit(s.ev, s, s.day); });
    return card;
  }

  // 근무지별로 묶어서 보기
  function renderByPlace(list, shifts, wage) {
    var groups = {}, names = [];
    shifts.forEach(function (s) {
      if (!groups[s.place]) { groups[s.place] = { min: 0, items: [] }; names.push(s.place); }
      groups[s.place].min += s.min;
      groups[s.place].items.push(s);
    });
    names.sort(function (a, b) { return groups[b].min - groups[a].min; });
    names.forEach(function (n) {
      var g = groups[n];
      var head = el('div', 'group-head');
      var l = el('span'); var dot = el('span', 'pdot'); dot.style.background = colorFor(n);
      l.appendChild(dot); l.appendChild(document.createTextNode(n + ' · ' + g.items.length + '번'));
      var r = el('span', null, fmtMinutes(g.min) + (wage > 0 ? ' · ' + fmtWon(g.min / 60 * wage) : ''));
      head.appendChild(l); head.appendChild(r);
      list.appendChild(head);
      g.items.forEach(function (s) { list.appendChild(shiftCard(s, false, wage)); });
    });
    fitCards();
  }

  // ---------- 분류 관리 (별도 화면) ----------
  function openManage() {
    $('mainView').hidden = true;
    $('addBtn').hidden = true;
    $('manageView').hidden = false;
    renderManage();
    window.scrollTo(0, 0);
    // 폰의 뒤로가기 버튼으로 이 화면만 닫히도록 기록을 하나 남깁니다.
    history.pushState({ alba: 'manage' }, '');
  }
  function closeManage() {
    if (history.state && history.state.alba === 'manage') history.back(); // popstate 에서 닫힘
    else hideManage();
  }
  function hideManage() {
    if ($('manageView').hidden) return;
    $('manageView').hidden = true;
    $('mainView').hidden = false;
    $('addBtn').hidden = false;
    render();
  }
  function manageItem(box, title, sub, btnText, onClick) {
    var row = el('div', 'manage-item');
    var t = el('div', 'ct');
    if (sub) t.appendChild(el('span', 'd', sub));
    t.appendChild(document.createTextNode(title));
    var b = el('button', 'btn', btnText);
    b.addEventListener('click', onClick);
    row.appendChild(t); row.appendChild(b);
    box.appendChild(row);
  }
  function renderManage() {
    var ig = $('mgIgnored'); ig.innerHTML = '';
    if (!settings.ignored.length) ig.appendChild(el('p', 'muted', '없어요.'));
    settings.ignored.slice().reverse().forEach(function (x) {
      var sub = x.day ? mdw(parseYmd(x.day)) : '';
      manageItem(ig, x.title || '(예전에 뺀 일정)', sub, '되돌리기', function () { unignore(x.id); renderManage(); });
    });
    var al = $('mgAlias'); al.innerHTML = '';
    var aliases = Object.keys(settings.placeAlias);
    if (!aliases.length) al.appendChild(el('p', 'muted', '없어요.'));
    aliases.forEach(function (from) {
      manageItem(al, '"' + from + '" → "' + settings.placeAlias[from] + '"', '', '따로 계산', function () {
        var to = settings.placeAlias[from];
        delete settings.placeAlias[from];
        var key = [from, to].sort().join('|');
        if (settings.placeDistinct.indexOf(key) < 0) settings.placeDistinct.push(key);
        persist(); renderManage();
      });
    });
    var ds = $('mgDistinct'); ds.innerHTML = '';
    if (!settings.placeDistinct.length) ds.appendChild(el('p', 'muted', '없어요.'));
    settings.placeDistinct.forEach(function (key) {
      var pr = key.split('|');
      manageItem(ds, '"' + pr[0] + '"와 "' + pr[1] + '"', '', '합치기', function () {
        settings.placeDistinct = settings.placeDistinct.filter(function (k) { return k !== key; });
        // 이름이 짧은 쪽으로 합칩니다.
        var keep = pr[0].length <= pr[1].length ? pr[0] : pr[1], drop = keep === pr[0] ? pr[1] : pr[0];
        settings.placeAlias[drop] = keep;
        persist(); renderManage();
      });
    });
  }

  // ---------- 달력 ----------
  function gridRange(range) {
    var first = new Date(range.start.getFullYear(), range.start.getMonth(), 1);
    var start = addDays(first, -first.getDay());
    var lastOfMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0);
    var end = addDays(lastOfMonth, 7 - lastOfMonth.getDay());
    return { start: start, end: end, month: first };
  }

  function renderCalendar(range, grid, shifts, checks) {
    var box = $('calendar');
    box.innerHTML = '';
    var perDay = {}, warnDay = {};
    var dayPlaces = {};
    shifts.forEach(function (s) {
      var k = ymd(s.day); perDay[k] = (perDay[k] || 0) + s.min;
      dayPlaces[k] = dayPlaces[k] || {};
      dayPlaces[k][s.place] = (dayPlaces[k][s.place] || 0) + s.min;
    });
    checks.forEach(function (c) { warnDay[ymd(c.day)] = true; });
    var head = el('div', 'cal-head');
    head.appendChild(el('span', 'cal-title', grid.month.getFullYear() + '년 ' + (grid.month.getMonth() + 1) + '월'));
    head.appendChild(el('span', 'muted small', '! = 확인 필요'));
    box.appendChild(head);
    var g = el('div', 'cal-grid');
    WEEKDAYS.forEach(function (w, i) { g.appendChild(el('div', 'cal-wd' + (i === 0 ? ' sun' : i === 6 ? ' sat' : ''), w)); });
    var todayKey = ymd(new Date());
    for (var d = grid.start; d < grid.end; d = addDays(d, 1)) {
      (function (day) {
        var k = ymd(day);
        var inR = day >= range.start && day < range.end;
        var cls = ['cal-day'];
        if (!inR) cls.push('out');
        if (perDay[k] && inR) cls.push('work');
        if (k === todayKey) cls.push('today');
        if (day.getDay() === 0) cls.push('sun');
        if (day.getDay() === 6) cls.push('sat');
        var cell = el('button', cls.join(' '));
        cell.appendChild(el('span', 'n', day.getDate()));
        var label = inR && perDay[k] ? fmtShort(perDay[k]) : '';
        if (inR && perDay[k]) {
          // 그날 가장 오래 일한 근무지 색으로 칠하고, 여러 곳이면 점으로 같이 보여줍니다.
          var ps = Object.keys(dayPlaces[k]).sort(function (a, b) { return dayPlaces[k][b] - dayPlaces[k][a]; });
          var c0 = colorFor(ps[0]);
          cell.style.background = tint(c0);
          cell.style.boxShadow = 'inset 0 -3px 0 ' + c0;
          cell.dataset.color = c0;
          if (ps.length > 1) {
            var dots = el('span', 'cdots');
            ps.forEach(function (p) { var d = el('span', 'cdot'); d.style.background = colorFor(p); dots.appendChild(d); });
            cell.dots = dots;
          }
        }
        var h = el('span', 'h', label);
        if (inR && warnDay[k]) { var w = el('span', 'warn', (label ? ' ' : '') + '!'); w.style.color = '#DC2626'; h.appendChild(w); }
        if (cell.dataset.color) h.style.color = cell.dataset.color;
        cell.appendChild(h);
        if (cell.dots) cell.appendChild(cell.dots);
        cell.addEventListener('click', function () {
          if (!inR) { if (mode !== 'custom') { anchor = day; render(); } return; }
          if (settings.listView === 'place' && perDay[k]) { settings.listView = 'date'; persist(); render(); }
          var target = $('day-' + k);
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            target.classList.remove('flash'); void target.offsetWidth; target.classList.add('flash');
          } else {
            openAdd(day); // 근무 없는 날을 누르면 그날 근무 추가
          }
        });
        g.appendChild(cell);
      })(d);
    }
    box.appendChild(g);
  }

  // ---------- 근무지 골라 보기 ----------
  function renderPlaceFilter(names) {
    var box = $('chips');
    box.innerHTML = '';
    $('placeFilterCard').hidden = names.length < 2 && !placeFilter;
    var all = el('button', 'chip pchip' + (!placeFilter ? ' on' : ''), '전체');
    all.addEventListener('click', function () { placeFilter = ''; render(); });
    box.appendChild(all);
    names.forEach(function (n) {
      var c = el('button', 'chip pchip' + (placeFilter === n ? ' on' : ''));
      var dot = el('span', 'pdot'); dot.style.background = colorFor(n);
      c.appendChild(dot); c.appendChild(document.createTextNode(n));
      if (placeFilter === n) { c.style.borderColor = colorFor(n); c.style.background = tint(colorFor(n)); c.style.color = colorFor(n); }
      c.addEventListener('click', function () { placeFilter = placeFilter === n ? '' : n; render(); });
      box.appendChild(c);
    });
  }

  // ---------- 근무 추가 / 고치기 ----------
  var sheet = null; // { kind: 'add'|'edit', ev, shift, sep }
  var pendingSave = false, deleteArmed = false;

  function minutesOf(v) { var p = v.split(':'); return (+p[0]) * 60 + (+p[1]); }
  function timeVal(min) { min = min % 1440; return pad(Math.floor(min / 60)) + ':' + pad(min % 60); }

  function sheetTimes() {
    var s = $('edStart').value, e = $('edEnd').value;
    if (!s || !e) return null;
    var start = minutesOf(s), end = minutesOf(e);
    if (end <= start) end += 1440;
    return { start: start, end: end };
  }

  function updatePreview() {
    var t = sheetTimes();
    var place = $('edPlace').value.trim();
    $('edPreview').textContent = t ? buildTitle(t.start, t.end, place, $('edMemo').value.trim(), sheet && sheet.sep) : '-';
    renderPlaceChips();
  }

  function renderPlaceChips() {
    var box = $('edPlaceChips');
    box.innerHTML = '';
    var cur = $('edPlace').value.trim();
    knownPlaces.filter(function (p) { return !settings.placeAlias[p]; }).slice(0, 8).forEach(function (p) {
      var col = colorFor(p);
      var c = el('button', 'chip pchip ed-chip');
      var dot = el('span', 'pdot'); dot.style.background = col;
      c.appendChild(dot); c.appendChild(document.createTextNode(p));
      if (canonicalPlace(cur) === p) {
        c.classList.add('on');
        c.style.borderColor = col; c.style.background = tint(col); c.style.color = col;
      }
      c.addEventListener('click', function () { $('edPlace').value = p; updatePreview(); });
      box.appendChild(c);
    });
    // 고르는 근무지 색을 창 위쪽 줄과 입력칸에도 보여줍니다.
    var col0 = cur ? colorFor(canonicalPlace(cur)) : '';
    var known = cur && knownPlaces.indexOf(canonicalPlace(cur)) >= 0;
    $('sheet').style.borderTop = known ? '6px solid ' + col0 : '';
    $('edPlace').style.borderColor = known ? col0 : '';
    $('edPlace').style.color = known ? col0 : '';
    $('edPlace').style.fontWeight = known ? '700' : '';
  }

  function openSheetCommon(title) {
    $('sheetTitle').textContent = title;
    $('edMsg').hidden = true;
    deleteArmed = false;
    $('edDelete').textContent = '삭제';
    $('sheetBg').hidden = false;
    $('sheet').hidden = false;
    updatePreview();
    history.pushState({ alba: 'sheet' }, '');
  }

  function setSaveEnabled(ok) { $('edSave').disabled = !ok; $('edSave').style.opacity = ok ? 1 : 0.4; }

  function openAdd(day) {
    sheet = { kind: 'add', sep: '~' };
    $('edOriginal').textContent = '';
    $('edDate').value = ymd(day || startOfDay(new Date()));
    var last = settings.lastShift || { start: 9 * 60, end: 18 * 60, place: knownPlaces[0] || '' };
    $('edStart').value = timeVal(last.start);
    $('edEnd').value = timeVal(last.end);
    $('edPlace').value = last.place || '';
    $('edMemo').value = '';
    $('edDelete').hidden = true;
    $('edNotWork').hidden = true;
    // 저장할 캘린더
    var cals = readCalendars().filter(function (c) { return c.writable !== false; });
    var sel = $('edCal');
    sel.innerHTML = '';
    cals.forEach(function (c) {
      var o = el('option', null, c.name + (c.account ? ' (' + c.account + ')' : ''));
      o.value = c.id; sel.appendChild(o);
    });
    var pick = settings.saveCalendarId || guessCalendarId() || (cals.filter(function (c) { return c.primary; })[0] || cals[0] || {}).id;
    if (pick != null) sel.value = String(pick);
    $('edCalRow').hidden = cals.length < 2;
    if (native && typeof native.insertEvent !== 'function') {
      $('edHint').innerHTML = '';
      $('edHint').appendChild(document.createTextNode('근무 추가는 새 앱 버전에서 돼요. '));
      var a = el('a', null, '새 APK 받기'); a.href = RELEASES_URL;
      $('edHint').appendChild(a);
      setSaveEnabled(false);
    } else {
      $('edHint').textContent = '저장하면 삼성 캘린더에 위 제목으로 일정이 생겨요.';
      setSaveEnabled(true);
    }
    openSheetCommon('근무 추가');
  }

  var lastCalendarGuess = null;
  function guessCalendarId() { return lastCalendarGuess; }

  function openEdit(ev, shift, day) {
    sheet = { kind: 'edit', ev: ev, shift: shift, sep: shift ? shift.sep : '~' };
    $('edOriginal').textContent = '지금 제목: ' + (ev.title || '(제목 없음)');
    $('edDate').value = ymd(day);
    $('edCalRow').hidden = true;
    if (shift) {
      $('edStart').value = timeVal(shift.start);
      $('edEnd').value = timeVal(shift.end);
      $('edPlace').value = shift.rawPlace;
      $('edMemo').value = shift.memo;
    } else {
      // 못 읽은 일정: 근무지로 보이는 단어를 찾아 미리 넣어 둡니다.
      $('edStart').value = '';
      $('edEnd').value = '';
      var t = ev.title || '';
      var hit = knownPlaces.filter(function (p) { return t.indexOf(p) >= 0 || t.indexOf(p.replace(/점$/, '')) >= 0; })[0];
      $('edPlace').value = hit || '';
      $('edMemo').value = '';
    }
    $('edDelete').hidden = !(native ? typeof native.deleteEvent === 'function' : true) || ev.recurring;
    $('edNotWork').hidden = false;
    if (ev.recurring) {
      $('edHint').textContent = '반복 일정이라 여기서 고치면 다른 날까지 바뀔 수 있어요. 삼성 캘린더에서 고쳐 주세요.';
      setSaveEnabled(false);
    } else if (native && typeof native.updateEvent !== 'function') {
      $('edHint').innerHTML = '';
      $('edHint').appendChild(document.createTextNode('고치기는 새 앱 버전에서 돼요. '));
      var a = el('a', null, '새 APK 받기'); a.href = RELEASES_URL;
      $('edHint').appendChild(a);
      setSaveEnabled(false);
    } else {
      $('edHint').textContent = '저장하면 삼성 캘린더의 원래 일정 제목과 날짜가 바뀌어요.';
      setSaveEnabled(true);
    }
    openSheetCommon(shift ? '근무 고치기' : '확인 필요 고치기');
  }

  function closeSheet() {
    if (history.state && history.state.alba === 'sheet') history.back(); // popstate 에서도 한 번 더 닫힘(무해)
    hideSheet();
  }
  function hideSheet() {
    $('sheetBg').hidden = true;
    $('sheet').hidden = true;
    sheet = null;
    pendingSave = false;
  }

  function showSheetMsg(text, ok) {
    $('edMsg').textContent = text;
    $('edMsg').className = 'small msg' + (ok ? ' ok' : '');
    $('edMsg').hidden = false;
  }

  function needWrite() {
    if (!native || native.hasWritePermission()) return false;
    pendingSave = true;
    showSheetMsg('캘린더에 저장하려면 수정 권한이 필요해요. 허용해 주세요.');
    native.requestWritePermission();
    return true;
  }

  function explain(res) {
    if (res.error === 'recurring') return '반복 일정은 삼성 캘린더에서 고쳐 주세요.';
    if (res.error === 'no-permission') return '수정 권한이 없어요. 휴대폰 설정 > 애플리케이션 > 알바시간계산기 > 권한에서 캘린더를 허용해 주세요.';
    return '저장하지 못했어요. (' + (res.error || '알 수 없는 오류') + ')';
  }

  function call(fn) {
    try { return JSON.parse(fn()); } catch (err) { return { error: String(err) }; }
  }

  function saveSheet() {
    if (!sheet) return;
    var date = $('edDate').value;
    var t = sheetTimes();
    var place = $('edPlace').value.trim();
    if (!date || !t) { showSheetMsg('날짜와 시작·종료 시간을 넣어 주세요.'); return; }
    if (!place) { showSheetMsg('근무지를 넣어 주세요.'); return; }
    var day = parseYmd(date);
    var title = buildTitle(t.start, t.end, place, $('edMemo').value.trim(), sheet.sep);
    settings.lastShift = { start: t.start, end: t.end, place: place };
    persist();

    if (sheet.kind === 'add') {
      var begin = day.getTime() + t.start * 60000, end = day.getTime() + t.end * 60000;
      var calId = Number($('edCal').value);
      if (!native) {
        demoAdded.push({ id: 900000 + demoAdded.length, calendarId: calId, allDay: false, title: title, begin: begin, end: end });
        closeSheet(); render(); return;
      }
      if (needWrite()) return;
      settings.saveCalendarId = calId; persist();
      var r = call(function () { return native.insertEvent(calId, begin, end, title); });
      if (r.ok) { closeSheet(); render(); } else showSheetMsg(explain(r));
      return;
    }

    // 고치기: 일정의 원래 시각/종일 여부는 그대로 두고 날짜만 옮기고 제목을 바꿉니다.
    var ev = sheet.ev;
    var delta = Math.round((day - dateOf(ev)) / DAY) * DAY;
    var nb = ev.begin + delta, ne = ev.end + delta;
    if (!native) {
      demoEdits[ev.id] = { begin: nb, end: ne, title: title };
      closeSheet(); render(); return;
    }
    if (needWrite()) return;
    var r2 = call(function () { return native.updateEvent(ev.id, nb, ne, title); });
    if (r2.ok) {
      unignore(ev.id); closeSheet(); render();
    } else showSheetMsg(explain(r2));
  }

  function deleteSheet() {
    if (!sheet || sheet.kind !== 'edit') return;
    if (!deleteArmed) {
      deleteArmed = true;
      $('edDelete').textContent = '한 번 더 누르면 삭제';
      showSheetMsg('삼성 캘린더에서도 이 일정이 지워져요.');
      return;
    }
    var ev = sheet.ev;
    if (!native) { demoEdits[ev.id] = { deleted: true }; closeSheet(); render(); return; }
    if (needWrite()) return;
    var r = call(function () { return native.deleteEvent(ev.id); });
    if (r.ok) { closeSheet(); render(); } else showSheetMsg(explain(r));
  }

  // ---------- 입력 연결 ----------
  function bind() {
    var wageEl = $('wage');
    wageEl.value = settings.wage ? settings.wage.toLocaleString('ko-KR') : '';
    // 입력 중에는 글자를 건드리지 않습니다. (입력 중에 쉼표를 넣으면 삼성 키보드에서 숫자가 중복될 수 있음)
    wageEl.addEventListener('input', function () {
      var digits = this.value.replace(/[^0-9]/g, '').replace(/^0+/, '');
      var n = digits ? Number(digits) : 0;
      var bad = n > MAX_WAGE;
      $('wageWarn').hidden = !bad;
      settings.wage = bad ? 0 : n;
      persist(); render();
    });
    wageEl.addEventListener('focus', function () { this.value = this.value.replace(/[^0-9]/g, ''); });
    wageEl.addEventListener('blur', function () {
      this.value = settings.wage ? settings.wage.toLocaleString('ko-KR') : '';
      $('wageWarn').hidden = true;
    });

    Array.prototype.forEach.call(document.querySelectorAll('.seg button[data-mode]'), function (b) {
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
    // 새로고침: 화면 파일까지 새로 받아서 다시 엽니다 (캘린더도 다시 읽음).
    $('refreshBtn').addEventListener('click', function () {
      $('refreshBtn').classList.add('spin');
      try { sessionStorage.setItem('alba.refreshed', '1'); } catch (e) { /* 무시 */ }
      if (location.protocol === 'https:') location.replace(location.pathname + '?t=' + Date.now());
      else location.reload();
    });

    $('addBtn').addEventListener('click', function () { openAdd(null); });
    Array.prototype.forEach.call(document.querySelectorAll('#viewSeg button'), function (b) {
      b.addEventListener('click', function () { settings.listView = b.dataset.view; persist(); render(); });
    });
    $('manageBtn').addEventListener('click', openManage);
    $('manageBack').addEventListener('click', closeManage);
    // 폰 뒤로가기: 열린 창(고치기/분류 관리)을 먼저 닫습니다.
    window.addEventListener('popstate', function () {
      if (!$('sheet').hidden) { hideSheet(); return; }
      if (!$('manageView').hidden) hideManage();
    });
    ['edStart', 'edEnd', 'edPlace', 'edMemo'].forEach(function (id) { $(id).addEventListener('input', updatePreview); });
    $('edCancel').addEventListener('click', closeSheet);
    $('sheetBg').addEventListener('click', closeSheet);
    $('edSave').addEventListener('click', saveSheet);
    $('edDelete').addEventListener('click', deleteSheet);
    $('edNotWork').addEventListener('click', function () {
      if (!sheet || !sheet.ev) return;
      ignore(sheet.ev, sheet.shift ? sheet.shift.day : parseYmd($('edDate').value)); closeSheet(); render();
    });

    var asked = false;
    $('permBtn').addEventListener('click', function () { if (native) { asked = true; native.requestPermission(); } });
    $('settingsBtn').addEventListener('click', function () { if (native) native.openSettings(); });

    window.onAlbaPermission = function (ok, write) {
      if (!ok && asked) $('settingsBtn').hidden = false;
      if (pendingSave) {
        pendingSave = false;
        if (write) saveSheet();
        else showSheetMsg('수정 권한이 없어서 저장하지 못했어요.');
        return;
      }
      render();
    };
    window.onAlbaResume = function () { if (!sheet) render(); };
  }

  function step(dir) {
    if (mode === 'week') anchor = addDays(anchor, 7 * dir);
    else anchor = new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1);
    render();
  }

  // ---------- 미리보기용 예시 ----------
  var demoEdits = {}, demoAdded = [];
  function demoEvents(from, to) {
    var out = [];
    var titles = ['9~18시 레이크', '9~16시 신성', '12-18시 신성점', '9-16시 신성', '9~16시 레이크 오픈'];
    for (var d = new Date(from); d < to; d = addDays(d, 1)) {
      var wd = d.getDay(), id = Number(ymd(d).replace(/-/g, ''));
      var base = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 10).getTime();
      if (wd >= 1 && wd <= 5) {
        var title = titles[(d.getDate() + wd) % titles.length];
        if (d.getDate() === 17) title = '9~ 레이크';       // 오타 예시
        if (d.getDate() === 19) title = '신성 오전';         // 시간 빠진 예시
        out.push({ id: id, calendarId: 2, allDay: false, title: title, begin: base, end: base + 3600000 });
      }
      if (wd === 2 && d.getDate() < 8) out.push({ id: id + 50000000, calendarId: 2, allDay: false, title: '3시 치과', begin: base, end: base + 3600000 });
    }
    return out.concat(demoAdded).map(function (ev) {
      var e = demoEdits[ev.id];
      return e ? Object.assign({}, ev, e) : ev;
    }).filter(function (ev) { return !ev.deleted; });
  }

  function toast(text) {
    var t = el('div', 'toast', text);
    document.body.appendChild(t);
    setTimeout(function () { t.classList.add('hide'); }, 1400);
    setTimeout(function () { t.remove(); }, 1900);
  }

  // ---------- 시작 ----------
  function start() {
    knownPlaces = loadPref('places', []);
    if (!Array.isArray(knownPlaces)) knownPlaces = [];
    $('previewBanner').hidden = !!native;
    var appV = native && native.appVersion ? ' · 앱 ' + native.appVersion() : '';
    $('footer').textContent = '화면 ' + WEB_VERSION + appV;
    bind();
    render();
    try {
      if (sessionStorage.getItem('alba.refreshed')) {
        sessionStorage.removeItem('alba.refreshed');
        toast('새로고침했어요');
      }
    } catch (e) { /* 무시 */ }
    if (native && !native.hasPermission()) native.requestPermission();
  }

  start();
})();
