/*
 * app.js — 화면 동작. 대진 생성 규칙은 scheduler.js, 자기 점검은 checker.js, 실패 안내는 advice.js에 있다.
 * 명단은 이 브라우저 안에서만 다루고, 외부로 보내지 않는다.
 * 개정 18 (W2-2): ④에 [점수 입력]·[오늘 통계], ① [기록·통계](club.js)에서 여는 지난 기록. 점수는 store.js의 하루 기록에만, 계산은 stats.js.
 *                 8.3: 대진을 계산하는 방법은 화면에 쓰지 않고 결과만 보인다 (Excel은 그대로)
 * 개정 16 (W2-1b): ① 모임(첫 화면) → ② 설정 → ③ 명단 → ④ 결과. 1인당 경기 수는 입력하지 않고 참여 시간에 비례해 계산한다.
 * 개정 15 (W2-1): ③ 명단은 모임 회원의 오늘 명단(이름 버튼·사람 카드·게스트). 모임·회원 저장은 store.js, 그 화면은 club.js.
 * 개정 10 (W7): ④ 결과의 [진행 중 변경] → 진행 중 재편성 화면(8.1). 오늘 대진은 이 기기에만 저장한다(plan_w7.md 2.2).
 */
(function () {
  "use strict";

  var TODAY_KEY = "w_badminton_today";            // 재편성용 오늘 대진 (plan_w7.md 2.2, 이 기기 안에만)
  var TODAY_FORMAT = 1;
  var CHANGE_LABEL = { same: "그대로", absent: "불참", arrival: "참가 시각 변경", leave: "일찍 감", "new": "새로 옴" };
  var GENDERS = ["남", "여"];
  var GRADES = ["A", "B", "C", "D", "초심"];
  var COLUMN_ALIASES = { name: ["이름", "성명"], gender: ["성별"], grade: ["급수", "출전급수"] };
  // 4절: 참가·퇴장 시각 열. 없어도 열 고르기 상자를 띄우지 않는다
  var ARRIVAL_ALIASES = ["참가시각", "참가 시각", "도착시각", "도착 시각"];
  var LEAVE_ALIASES = ["퇴장시각", "퇴장 시각", "종료시각", "종료 시각"];
  var TIME_FORMAT_MSG = { arrival: "참가 시각은 19:30처럼 시:분으로 넣어 주세요", leave: "퇴장 시각은 21:00처럼 시:분으로 넣어 주세요" };
  var NO_SLOT_MSG = "이 참가·퇴장 시각으로는 경기할 시간대가 없습니다";
  var PICK_WINDOW_MIN = 120;   // 4.1: 참가·퇴장 시각 풀다운은 시작 후·종료 전 2시간 이내
  var MIN_PLAYERS = 8;
  var STEP_BUDGET_MS = 40;     // 한 번에 계산하는 시간. 그 사이에 화면을 다시 그린다
  // 화면 수정일 (12절: 다시 올린 뒤 새 화면이 보이는지 확인용). 생성 결과와 관계없으므로 SCHEDULER_VERSION과 따로 둔다.
  // 바꿀 때 index.html의 ?v= 날짜도 함께 바꾼다
  var UI_BUILD = "2026-12-30 W2-2";
  var STALE_MSG = "명단·설정이 바뀌었습니다. [다시 만들기]를 눌러야 반영됩니다";
  // 카톡 안 브라우저 (4.3). 브라우저 정보는 이 기기 안에서 읽기만 한다
  var IN_KAKAO = /KAKAOTALK/i.test(navigator.userAgent || "");

  var state = {
    groupId: null,          // 이 화면의 오늘 명단이 어느 모임 것인지 (지금 모임과 보통 같음). 모임 정보가 없는 옛 오늘 대진이면 null
    groupName: "",
    entries: null,          // 오늘 명단 [{name, gender, grade, arrival, leave, xa, xl, absent, guest, join, day}]. null = 아직 시작 안 함 (newEntry 참고)
    settings: null,         // 마지막으로 확인한 올바른 설정 {date, start, end, minutes, courts, maxGames}
    replaySeed: "",         // "대진 번호로 다시 보기"로 들어온 번호
    fileSettings: null,     // 불러온 Excel의 '대진표 생성 기준' 값 (이 앱이 저장한 파일일 때)
    fileNotice: [],
    fresh: true,            // 화면을 연 뒤 아직 시작하거나 모임을 바꾸지 않음 (표시하던 출석을 ②·③에서 이어서 열지)
    draftLive: false,       // 임시 저장된 출석이 지금 이 화면의 오늘 명단에서 온 것인지 ([이어서]가 다시 읽지 않게)
    result: null,
    rtab: "grid",           // ④에서 보고 있는 탭 (grid | mine | score)
    running: null,
    today: null,            // 오늘 대진 {format, savedAt, appVersion, date, settings, current, rounds} (저장소와 같은 내용, 저장이 안 되는 브라우저에서도 이 화면 동안은 씀)
    restForm: null          // 진행 중 변경 화면의 입력 (newRestForm). edits: {이름: {absent, arrival, leave}}, newcomers, 열린 카드·이름 버튼, showAll: 미리보기 사람별 표 [전체 보기]
  };

  // ── 작은 도우미 ─────────────────────────────────────────
  function $(id) { return document.getElementById(id); }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "text") node.textContent = attrs[k];
      else if (k === "class") node.className = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) {
      node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return node;
  }

  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  function pad2(v) { return (v < 10 ? "0" : "") + v; }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function dateLabel(s) {
    var d = new Date(s + "T00:00:00");
    if (isNaN(d)) return s;
    return s + " (" + "일월화수목금토".charAt(d.getDay()) + ")";
  }

  function defaultSettings() {
    return { date: todayStr(), start: "19:00", end: "21:30", minutes: 15, courts: 3, maxGames: null };
  }

  // "4경기 27명 · 3경기 4명" (많은 경기부터)
  function distText(values) {
    var d = {};
    values.forEach(function (v) { d[v] = (d[v] || 0) + 1; });
    return Object.keys(d).map(Number).sort(function (a, b) { return b - a; }).map(function (k) { return k + "경기 " + d[k] + "명"; }).join(" · ");
  }

  // ── 화면 전환 ───────────────────────────────────────────
  var VIEWS = ["home", "groups", "members", "settings", "roster", "result", "rest", "stats", "day", "past"];
  var currentView = "home";

  function show(view) {
    if (currentView === "roster" && view !== "roster") closeAttCard();   // 카드를 닫을 때 하는 일(회원 명단에도 추가)을 빠뜨리지 않게
    currentView = view;
    VIEWS.forEach(function (v) { $("view-" + v).hidden = v !== view; });
    if (view === "result") { updateStale(); refreshResultButtons(); setResultTab(state.rtab); }
    refreshSteps();
    window.scrollTo(0, 0);
  }

  // ── 진행 표시를 눌러 단계 이동 (8절) ─────────────────────
  function rosterStatus() {
    var warn = validate(state.entries || []).filter(function (m) { return m.length; }).length;
    var n = validPlayers().length;
    return { n: n, warn: warn, ok: warn === 0 && n >= MIN_PLAYERS };
  }

  // 단계마다 누를 수 없으면 그 이유, 누를 수 있으면 ""
  function stepLock(step) {
    if (state.running) return "대진을 찾는 중입니다. 끝나거나 [멈추기]를 누른 뒤 옮길 수 있습니다";
    if (step === "home") return "";                    // ①은 언제든 (개정 16)
    if (!state.entries && !Store.current() && step !== "result") return "먼저 모임을 만드세요";
    if (step === "roster" && waitingDraft()) return "";
    if (step === "roster" && readSettings().errors.length) return "② 설정을 먼저 마쳐 주세요 (" + readSettings().errors[0] + ")";
    if (step === "result" && !state.result) return "아직 만든 대진표가 없습니다. ③ 명단에서 [대진 만들기]를 눌러 주세요";
    return "";
  }

  function refreshSteps() {
    $("step-msg").textContent = "";
    // 모임 관리·회원 명단·기록·통계·지난 기록은 ① 안의 화면, 진행 중 변경·오늘 통계는 ④ 결과 위에 겹친 화면
    var over = { rest: "result", groups: "home", members: "home", stats: "home", past: "home", day: dv && dv.from === "result" ? "result" : "home" };
    var idx = VIEWS.indexOf(over[currentView] || currentView);
    $("roster-home").disabled = !!state.running;       // 찾는 중에는 ①로 갈 수 없다 (안내 글은 화면 맨 위라 아래 버튼에서는 안 보임)
    document.querySelectorAll(".steps [data-step]").forEach(function (b) {
      var step = b.getAttribute("data-step");
      var i = VIEWS.indexOf(step);
      var locked = i !== idx && !!stepLock(step);   // 지금 보고 있는 단계는 흐리게 하지 않는다
      b.classList.toggle("active", i === idx);
      b.classList.toggle("done", i < idx);
      b.classList.toggle("locked", locked);
      b.setAttribute("aria-disabled", locked ? "true" : "false");
      if (i === idx) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
    });
  }

  function goStep(step) {
    var why = stepLock(step);
    if (why) { $("step-msg").textContent = why; return; }
    if (step === currentView) { $("step-msg").textContent = ""; return; }   // 앞서 막힌 단계의 안내 글은 지운다
    if (currentView === "rest" && state.running) return;
    if (step === "home") { goHome(); return; }         // 아무것도 지우지 않는다. 다시 ②·③·④를 누르면 이어진다
    if (!state.entries && step !== "result") {         // ①에서 단계를 바로 누름 = 표시하던 출석이 있으면 이어서, 없으면 새 대진표
      if (waitingDraft()) { continueDraft(step === "settings"); return; }
      if (!startNew("")) return;
    }
    if (step === "settings") enterSettings();
    else if (step === "roster") enterRoster();
    else if (step === "result") show("result");
  }

  // ── 결과가 지금 명단·설정과 맞는지 (8절) ─────────────────
  function snapshot(roster, s, seed) {
    return JSON.stringify({
      // 시작 = 정시, 종료 = 끝까지는 빈 값과 같은 것으로 본다 (재편성 결과의 "21:30"과 카드의 [끝까지])
      roster: roster.map(function (p) { return [p.name, p.gender, p.grade, p.arrival === s.start ? "" : p.arrival, p.leave === s.end ? "" : p.leave]; }),
      settings: [s.date, s.start, s.end, s.minutes, s.courts, s.maxGames, seed]
    });
  }

  function currentSnapshot() {
    var rs = readSettings();
    if (rs.errors.length) return "(설정 오류)";
    return snapshot(Scheduler.sortRoster(validPlayers()), rs.s, $("set-seed").value.trim());
  }

  function isStale() { return !!state.result && currentSnapshot() !== state.result.snapshot; }
  function updateStale() { $("result-stale").hidden = !isStale(); }

  function confirmIfStale(what) {
    if (!isStale()) return true;
    return window.confirm(STALE_MSG + "\n\n이전 결과로 " + what + "할까요?");
  }

  // ── ② 설정 (5절) ───────────────────────────────────────
  function fillSettingsInputs(s) {
    $("set-date").value = s.date;
    $("set-start").value = s.start;
    $("set-end").value = s.end;
    $("set-minutes").value = s.minutes;
    $("set-courts").value = s.courts;
    $("set-max").value = s.maxGames ? String(s.maxGames) : "";
  }

  function readSettings() {
    var errors = [];
    var maxRaw = $("set-max").value.trim();
    var s = {
      date: $("set-date").value,
      start: $("set-start").value.slice(0, 5),
      end: $("set-end").value.slice(0, 5),
      minutes: Number($("set-minutes").value),
      courts: Number($("set-courts").value),
      maxGames: maxRaw === "" ? null : Number(maxRaw)
    };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date)) errors.push("날짜를 골라 주세요.");
    var st = Scheduler.parseHM(s.start), en = Scheduler.parseHM(s.end);
    if (st === null) errors.push("시작 시각을 넣어 주세요.");
    if (en === null) errors.push("종료 시각을 넣어 주세요.");
    if (!(Number.isInteger(s.minutes) && s.minutes >= 1)) errors.push("경기 시간은 1 이상의 정수(분)로 넣어 주세요.");
    if (!(Number.isInteger(s.courts) && s.courts >= 1)) errors.push("코트 수는 1 이상의 정수로 넣어 주세요.");
    if (s.maxGames !== null && !(Number.isInteger(s.maxGames) && s.maxGames >= 1)) errors.push("1인당 최대 경기 수는 1 이상의 정수로 넣거나 비워 주세요.");
    var S = 0;
    if (st !== null && en !== null) {
      if (en <= st) errors.push("종료 시각은 시작 시각보다 늦어야 합니다.");
      else if (errors.length === 0) {
        S = Scheduler.slots(s).S;
        if (S < 2) errors.push("시간대가 " + S + "개뿐입니다. 경기 시간 2번 이상이 들어가도록 시각이나 경기 시간을 바꿔 주세요.");
      }
    }
    return { s: s, errors: errors, S: S };
  }

  function enterSettings() {
    fillSettingsInputs(state.settings || defaultSettings());
    renderSettingsNotice();
    refreshSettings();
    show("settings");
  }

  function renderSettingsNotice() {
    var box = $("settings-notice");
    clear(box);
    var lines = [];
    if (state.replaySeed) lines.push("대진 번호 " + state.replaySeed + "로 다시 봅니다. 그날의 설정을 확인하고, 다음 화면에서 그날 온 사람과 시각을 맞춰 주세요.");
    lines = lines.concat(state.fileNotice || []);
    lines.forEach(function (t) { box.appendChild(el("p", { text: t })); });
    box.hidden = lines.length === 0;
  }

  // 경기 방식 (5절 개정 15): 친선 개인전만 고를 수 있고 나머지는 흐리게. 눌러도 안내만 보이고 선택은 그대로
  function renderModes() {
    var box = $("set-mode");
    clear(box);
    [[Store.MODE, Store.MODE_LABEL], ["friendly-team", "친선 — 팀전(2~4팀)"], ["league", "리그"], ["tournament", "토너먼트"]].forEach(function (x) {
      var on = x[0] === Store.MODE;
      var b = el("button", { type: "button", class: "choice " + (on ? "on" : "soon"), "data-value": x[0], "aria-pressed": on ? "true" : "false", text: x[1] });
      if (!on) b.setAttribute("aria-disabled", "true");
      b.addEventListener("click", function () { $("mode-msg").textContent = on ? "" : "준비 중입니다. 지금은 친선 — 개인전만 만들 수 있습니다"; });
      box.appendChild(b);
    });
  }

  function refreshSettings() {
    var rs = readSettings();
    $("settings-error").textContent = rs.errors.join(" ");
    $("settings-next").disabled = rs.errors.length > 0;
    var box = $("settings-preview");
    clear(box);
    if (!rs.errors.length) {
      var s = rs.s;
      state.settings = s;
      var used = rs.S * s.minutes;
      var t = el("table", { class: "preview-table" });
      [["시간대 수", rs.S + "개 (" + s.start + "–" + Scheduler.slotTime(s.start, s.minutes, rs.S) + ", " + s.minutes + "분씩)"],
       ["최대 경기 수", (s.courts * rs.S) + "경기 (코트 " + s.courts + "면 × " + rs.S + "개 시간대)"]].forEach(function (it) {
        t.appendChild(el("tr", null, [el("th", { text: it[0] }), el("td", { class: "left", text: it[1] })]));
      });
      box.appendChild(t);
      var gap = Scheduler.parseHM(s.end) - Scheduler.parseHM(s.start) - used;
      if (gap > 0) box.appendChild(el("p", { class: "hint", text: "마지막 " + gap + "분은 경기 시간보다 짧아 쓰지 않습니다 (마지막 경기 종료 " + Scheduler.slotTime(s.start, s.minutes, rs.S) + ")." }));
    }
    box.appendChild(el("p", { class: "hint", text: "예: 19:00–21:30, 15분, 3면 → 10개 시간대, 최대 30경기" }));
    refreshSteps();
  }

  // ── ③ 명단: 정리와 확인 (4절) ────────────────────────────
  function normalize(p) {
    var name = String(p.name == null ? "" : p.name).trim();
    var gender = String(p.gender == null ? "" : p.gender).trim();
    var grade = String(p.grade == null ? "" : p.grade).trim();
    var arrival = String(p.arrival == null ? "" : p.arrival).trim();   // 앞뒤 공백 제거만
    var leave = String(p.leave == null ? "" : p.leave).trim();
    if (/^[a-d]$/.test(grade)) grade = grade.toUpperCase();   // 허용된 자동 처리는 공백 제거와 a–d 대문자뿐
    return { name: name, gender: gender, grade: grade, arrival: arrival, leave: leave, xa: !!p.xa, xl: !!p.xl };
  }

  function isBlank(p) { return !p.name && !p.gender && !p.grade; }

  // 대진을 만들 사람 = 오늘 명단에서 참가인 사람만. 생성 코드에 넘기는 명단은 여기 한 곳에서 만든다
  function validPlayers() {
    return (state.entries || []).filter(function (e) { return !e.absent; }).map(normalize);
  }

  function goodSettings() {
    var rs = readSettings();
    return rs.errors.length ? null : rs.s;
  }

  // 사람마다 ⚠ 내용의 목록. 불참인 사람은 세지 않는다 (이름 중복은 불참인 회원과도 견줌)
  function validate(entries) {
    var counts = Object.create(null);
    var rows = entries.map(normalize);
    rows.forEach(function (p) { if (p.name) counts[p.name] = (counts[p.name] || 0) + 1; });
    var s = goodSettings();
    return rows.map(function (p, i) {
      if (entries[i].absent) return [];
      var msgs = [];
      if (!p.name) msgs.push("이름을 넣어 주세요");
      else if (counts[p.name] > 1) msgs.push("같은 이름이 있습니다. " + p.name + "(1)처럼 구분해 주세요");
      if (!p.gender) msgs.push("성별을 골라 주세요");
      else if (GENDERS.indexOf(p.gender) < 0) msgs.push("'" + p.gender + "'는 쓸 수 없는 성별입니다 (남/여)");
      if (!p.grade) msgs.push("급수를 골라 주세요");
      else if (GRADES.indexOf(p.grade) < 0) msgs.push("'" + p.grade + "'는 쓸 수 없는 급수입니다 (A/B/C/D/초심)");
      var badA = p.arrival && Scheduler.parseHM(p.arrival) === null;
      var badL = p.leave && Scheduler.parseHM(p.leave) === null;
      if (badA) msgs.push(TIME_FORMAT_MSG.arrival);
      if (badL) msgs.push(TIME_FORMAT_MSG.leave);
      if (!badA && !badL && s && Scheduler.intervals([p], s).people[0].m <= 0) msgs.push(NO_SLOT_MSG);   // 4.1 참여 구간 확인
      return msgs;
    });
  }

  // ── ③ 오늘 명단 (4.0.4): 사람 목록 ─────────────────────────
  /*
   * absent 불참 / guest 게스트(그날만) / join "회원 명단에도 추가" / day 성별·급수가 회원 명단과 다른 그날 값 / xa·xl Excel에서 온 시각.
   * 불참으로 해도 고른 시각은 남겨 둔다 — 다시 누르면 되살아난다 (Q8)
   */
  function newEntry(p, more) {
    return Object.assign({ name: p.name, gender: p.gender, grade: p.grade, arrival: p.arrival || "", leave: p.leave || "", xa: false, xl: false,
      absent: false, guest: false, join: false, day: false }, more || {});
  }

  function sessionGroup() { return state.groupId ? Store.byId(state.groupId) : null; }

  function membersByName(g) {
    var m = Object.create(null);
    if (g) g.members.forEach(function (x) { m[x.name] = x; });
    return m;
  }

  function differs(e, m) { var p = normalize(e); return p.gender !== m.gender || p.grade !== m.grade; }

  /*
   * 대진의 명단(오늘 대진·재편성 결과·그날 Excel) → 오늘 명단. 명단에 있으면 참가, 회원인데 없으면 불참, 회원이 아니면 게스트.
   * info: 그 대진의 모임 정보 (없으면 모임 표시가 없던 옛 대진 — 게스트를 가르지 않는다)
   */
  function entriesFrom(roster, info) {
    var mem = membersByName(sessionGroup()), hasGroup = !!sessionGroup(), have = Object.create(null);
    var out = roster.map(function (p) {
      var m = !have[p.name] && mem[p.name];
      have[p.name] = true;
      var e = newEntry(p, { xa: !!p.xa, xl: !!p.xl, guest: hasGroup ? !m : !!info && info.guests.indexOf(p.name) >= 0 });
      if (m) e.day = differs(e, m);
      return e;
    });
    Object.keys(mem).forEach(function (n) { if (!have[n]) out.push(newEntry(mem[n], { absent: true })); });
    return out;
  }

  /*
   * 회원 명단 관리에서 고친 것을 오늘 명단에 맞춘다. 이미 만든 대진이 있으면 참가한 사람은 그대로 두고(그날 값) 새 회원은 불참으로 넣는다 —
   * 회원 명단을 고쳤다고 진행 중인 대진이 낡은 결과가 되지 않게
   */
  function syncEntries() {
    var g = sessionGroup();
    if (!g || !state.entries) return;
    var mem = membersByName(g), have = Object.create(null), made = !!state.result;
    state.entries = state.entries.filter(function (e) {
      if (e.guest) return true;
      var m = mem[e.name];
      if (!m) return made && !e.absent;
      have[e.name] = true;
      if (!e.day && differs(e, m)) {
        if (made && !e.absent) e.day = true;
        else { e.gender = m.gender; e.grade = m.grade; }
      }
      return true;
    });
    state.entries.forEach(function (e) {
      if (!e.guest || !mem[e.name] || have[e.name]) return;
      e.guest = false; e.join = false; e.day = differs(e, mem[e.name]);      // 게스트로 넣은 사람을 회원 명단에서 추가함
      have[e.name] = true;
    });
    g.members.forEach(function (m) { if (!have[m.name]) state.entries.push(newEntry(m, { absent: made })); });
  }

  // 대진에 함께 저장할 모임 정보 (plan_w2_1 3.3)
  function infoNow() {
    if (!state.groupId) return null;
    var names = function (f) { return state.entries.filter(f).map(function (e) { return normalize(e).name; }).sort(cmpName); };
    return { groupId: state.groupId, groupName: state.groupName, mode: Store.MODE, absent: names(function (e) { return e.absent; }), guests: names(function (e) { return e.guest && !e.absent; }) };
  }

  // 표시하던 출석을 임시로 저장 (Q9). 만든 대진과 같은 상태로 돌아왔으면 둘 필요가 없다
  function touchDraft() {
    if (!state.groupId) return;
    if (state.result && !isStale()) { dropDraft(); return; }
    state.draftLive = Store.saveDraft({ date: todayStr(), groupId: state.groupId, entries: state.entries, settings: state.settings, seed: $("set-seed").value.trim() });
  }

  function dropDraft() { Store.clearDraft(); state.draftLive = false; }

  // 화면을 막 열었을 때 지금 모임의 표시하던 출석. 모임을 바꾼 뒤에는 새로 시작한다 (개정 16)
  function waitingDraft() {
    if (state.entries || !state.fresh || !Store.current()) return null;
    var d = Store.loadDraft(todayStr());
    return d && d.groupId === Store.current().id ? d : null;
  }

  // "회원 명단에도 추가"를 켠 게스트를 회원으로 저장. ⚠가 있으면 하지 않는다
  function joinGuests() {
    var g = sessionGroup();
    if (!g || !state.entries) return;
    var checks = validate(state.entries);
    state.entries.forEach(function (e, i) {
      if (!e.guest || !e.join || checks[i].length) return;
      if (report(Store.addMember(g.id, normalize(e)))) { e.guest = false; e.join = false; }
    });
  }

  // ── ③ 화면: 이름 버튼과 사람 카드 ─────────────────────────
  // nodes: [{e, b, name, when}] 이름 버튼 (가나다순), open: 카드가 열린 사람, card: 카드 상자, time: 시각 입력을 켰는지
  var att = { nodes: [], open: null, card: null, time: false };

  function enterRoster() {
    if (!state.entries && !startNew("")) return;
    if (readSettings().errors.length) { enterSettings(); return; }
    closeAttCard();
    syncEntries();
    att.time = false;
    $("att-title").textContent = state.groupName ? "모임: " + state.groupName : "";
    renderAtt();
    renderReplayNotice();
    $("run-status").hidden = !state.running;
    show("roster");
  }

  function paintTimeMode() {
    var b = $("att-time");
    b.classList.toggle("on", att.time);
    b.setAttribute("aria-pressed", att.time ? "true" : "false");
    b.textContent = att.time ? "시각 입력 ●" : "시각 입력 ○";
    $("att-help").textContent = att.time ? "이름을 누르면 시각 카드가 열립니다" : "이름을 누르면 참가 ↔ 불참";
  }

  function renderAtt() {
    var box = $("att-names");
    clear(box);
    att.nodes = state.entries.slice().sort(function (a, b) {   // 이름을 아직 안 넣은 게스트는 맨 뒤
      var x = normalize(a).name, y = normalize(b).name;
      return (x ? 0 : 1) - (y ? 0 : 1) || cmpName(x, y);
    }).map(function (e) {
      var name = el("span", { class: "att-name" }), when = el("span", { class: "att-when" });
      var b = el("button", { type: "button", class: "att" }, [name, when]);
      b.addEventListener("click", function () { tapName(e); });
      box.appendChild(b);
      return { e: e, b: b, name: name, when: when };
    });
    if (!att.nodes.length) box.appendChild(el("p", { class: "hint att-empty", text: "회원이 없습니다. ① 모임의 [회원 명단 관리]에서 넣거나 [＋ 게스트]로 넣어 주세요." }));
    paintTimeMode();
    refreshAtt();
    if (att.open) { drawCard(); placeCard(); }
  }

  function buttonOf(e) { var n = att.nodes.filter(function (x) { return x.e === e; })[0]; return n ? n.b : null; }

  // 정시·끝까지이면 "" (시작·종료 시각과 같은 값도)
  function pickedTime(kind, e, s) { var v = normalize(e)[kind]; return v === (kind === "arrival" ? s.start : s.end) ? "" : v; }

  function paintName(n, warned, s) {
    var e = n.e, a = pickedTime("arrival", e, s), l = pickedTime("leave", e, s), nm = normalize(e).name || "(이름)";
    var when = a || l ? a + "–" + l : "";
    n.name.textContent = nm;
    n.when.textContent = when;
    n.b.className = "att" + (e.absent ? " off" : when ? " shift" : "") + (e.guest ? " guest" : "") + (warned ? " warned" : "") + (att.open === e ? " open" : "");
    n.b.setAttribute("data-name", normalize(e).name);
    n.b.setAttribute("aria-pressed", e.absent ? "false" : "true");
    n.b.setAttribute("aria-label", nm + (e.absent ? " 불참" : " 참가") + (when && !e.absent ? " " + when : "") + (e.guest ? " 게스트" : "") + (warned ? " 확인 필요" : ""));
  }

  // 이름 버튼 누름. 게스트는 언제나 카드를 연다(고치거나 지우려고 누르므로)
  function tapName(e) {
    if (state.running) return;
    holdPos(function () { return buttonOf(e); }, function () {
      var same = att.open === e;
      closeAttCard();
      if (att.time || e.guest) { if (!same) openAttCard(e); }
      else { e.absent = !e.absent; touchDraft(); }
      refreshAtt();
      var b = buttonOf(e);
      if (b) focusNoScroll(b);
    });
  }

  function openAttCard(e) {
    att.open = e;
    att.card = el("div", { class: "rest-card", id: "att-card" });
    drawCard();
    placeCard();
  }

  /*
   * 카드는 누른 이름이 있는 줄의 바로 아래에 (위쪽 내용의 높이가 바뀌지 않게).
   * 휴대폰은 글자 칸을 누르면 키보드가 올라오며 resize가 일어난다. 그때 카드를 떼었다 붙이면 초점이 풀려 키보드가 바로 닫힌다(W2-1 B5) —
   * 그래서 자리는 떼지 않고 열 수로 계산하고, 이미 그 자리이거나 카드 안에서 글자를 치는 중이면 건드리지 않는다
   */
  function placeCard() {
    if (!att.open || !att.card) return;
    var i = att.nodes.map(function (n) { return n.e; }).indexOf(att.open);
    if (i < 0) return;
    var placed = !!att.card.parentNode;
    if (placed && typingInCard()) return;
    var box = $("att-names"), cols = window.getComputedStyle(box).gridTemplateColumns.split(" ").length;
    var last = att.nodes[Math.min(att.nodes.length, (Math.floor(i / cols) + 1) * cols) - 1].b;
    if (placed && last.nextSibling === att.card) return;
    box.insertBefore(att.card, last.nextSibling);
  }

  // 키보드가 올라와 치고 있는 이름 칸이 가려졌으면 보이는 만큼만 움직인다 (브라우저가 이미 옮겼으면 그대로)
  function showTyping() {
    if (!att.card || !typingInCard()) return;
    var r = document.activeElement.getBoundingClientRect();
    var over = r.top < 8 ? r.top - 8 : Math.max(0, r.bottom + 8 - window.innerHeight);   // 끝에 딱 붙지 않게 8px
    if (over) window.scrollBy(0, over);
  }

  function typingInCard() {
    var a = document.activeElement;
    return !!a && a.tagName === "INPUT" && a.type === "text" && att.card.contains(a);
  }

  // 카드 닫기: 아무것도 안 넣은 게스트는 지우고, "회원 명단에도 추가"를 켠 게스트는 회원으로 저장한다
  function closeAttCard() {
    var e = att.open;
    if (!e) return;
    if (att.card && att.card.parentNode) att.card.parentNode.removeChild(att.card);
    att.open = null;
    att.card = null;
    if (!e.guest || !state.entries) return;
    if (isBlank(normalize(e))) state.entries.splice(state.entries.indexOf(e), 1);
    else joinGuests();
    touchDraft();
    renderAtt();          // 이름이 바뀌었을 수 있으므로 가나다순으로 다시
  }

  function addGuest() {
    if (state.running) return;
    holdPos(function () { return null; }, function () {
      closeAttCard();
      var e = newEntry({ name: "", gender: "", grade: "" }, { guest: true });
      state.entries.push(e);
      renderAtt();
      openAttCard(e);
      refreshAtt();
    });
    var card = att.card, r = card.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) card.scrollIntoView({ block: "nearest" });
    focusNoScroll(card.querySelector("input"));
  }

  /*
   * 4.1 시각 버튼: 참가 = 시작 + i × 경기 시간 (2시간 이내, 마지막 시간대까지), 퇴장 = 종료 − i × 경기 시간 (2시간 이내, 첫 시간대 끝까지). 이른 시각부터.
   * 지금 값이 항목에 없으면 버리거나 반올림하지 않고 끝에 "(Excel 값)"·"(이전 값)"으로 덧붙인다
   */
  function timeOptions(kind, s, e) {
    var S = Scheduler.slots(s).S, st = Scheduler.parseHM(s.start), en = Scheduler.parseHM(s.end), d = s.minutes, out = [], i;
    if (kind === "arrival") {
      out.push({ value: "", text: s.start + " 정시" });
      for (i = 1; i * d <= PICK_WINDOW_MIN && i < S; i++) out.push({ value: Scheduler.fmtHM(st + i * d), text: Scheduler.fmtHM(st + i * d) });
    } else {
      out.push({ value: "", text: s.end + " 끝까지" });
      for (i = 1; i * d <= PICK_WINDOW_MIN && en - i * d >= st + d; i++) out.unshift({ value: Scheduler.fmtHM(en - i * d), text: Scheduler.fmtHM(en - i * d) });
    }
    var v = pickedTime(kind, e, s);
    if (v && !out.some(function (o) { return o.value === v; })) {
      out.push({ value: v, text: Scheduler.parseHM(v) === null ? v + " ⚠" : v + ((kind === "arrival" ? e.xa : e.xl) ? " (Excel 값)" : " (이전 값)") });
    }
    return out;
  }

  // 사람 카드 (모양은 진행 중 변경의 카드와 같고, 규칙이 달라 따로 만든다 — plan_w2_1 2.2)
  function drawCard() {
    var card = att.card, e = att.open, s = goodSettings() || defaultSettings(), g = sessionGroup();
    clear(card);

    // 카드 안의 버튼을 누른 뒤: 다시 그리고 누른 버튼에 초점을 돌려준다 (화면 위치 그대로)
    function changed(sel) {
      holdPos(function () { return att.card && att.card.querySelector(sel); }, function () {
        touchDraft();
        drawCard();
        refreshAtt();
        placeCard();
        var b = att.card.querySelector(sel);
        if (b) focusNoScroll(b);
      });
    }
    function row(label, key, opts, value, onPick) {
      var c = choiceButtons(opts, value, function (v) { onPick(v); changed('[data-row="' + key + '"] button[data-value="' + v + '"]'); }, label);
      c.setAttribute("data-row", key);
      card.appendChild(el("div", { class: "card-row" }, [el("span", { class: "card-label", text: label }), c]));
    }

    var p = normalize(e), locked = !e.guest && !e.day;
    var head = el("p", { class: "card-head" });
    if (e.guest) {
      var inp = el("input", { type: "text", placeholder: "이름", "aria-label": "게스트 이름" });
      inp.value = e.name;
      inp.addEventListener("input", function () {
        holdPos(function () { return inp; }, function () { e.name = inp.value; touchDraft(); refreshAtt(); placeCardIfMoved(); });
      });
      head.appendChild(inp);
      head.appendChild(document.createTextNode(" · 게스트"));
    } else {
      head.textContent = p.name;
    }
    card.appendChild(head);
    row("성별", "gender", GENDERS.map(function (x) { return { value: x, text: x, disabled: locked }; }), p.gender, function (v) { e.gender = v; });
    row("급수", "grade", GRADES.map(function (x) { return { value: x, text: x, disabled: locked }; }), p.grade, function (v) { e.grade = v; });
    if (locked) card.appendChild(el("p", { class: "card-lock", text: g ? "성별·급수는 회원 명단 관리에서 고침" : "성별·급수는 바꿀 수 없음" }));
    else if (e.day) card.appendChild(el("p", { class: "card-lock", text: "성별·급수는 그날 값 (회원 명단과 다름, 회원 명단은 바뀌지 않음)" }));

    var a = pickedTime("arrival", e, s), l = pickedTime("leave", e, s);
    var am = Scheduler.parseHM(a || s.start), lm = Scheduler.parseHM(l || s.end);
    row("참가", "arrival", timeOptions("arrival", s, e).map(function (o) { var m = Scheduler.parseHM(o.value || s.start); o.disabled = e.absent || (o.value !== a && lm !== null && m !== null && m >= lm); return o; }),
      a, function (v) { e.arrival = v; if (v !== a) e.xa = false; });
    row("퇴장", "leave", timeOptions("leave", s, e).map(function (o) { var m = Scheduler.parseHM(o.value || s.end); o.disabled = e.absent || (o.value !== l && am !== null && m !== null && m <= am); return o; }),
      l, function (v) { e.leave = v; if (v !== l) e.xl = false; });

    if (!e.guest) {
      var ab = el("button", { type: "button", class: "choice" + (e.absent ? " on" : ""), "data-key": "absent", "aria-pressed": e.absent ? "true" : "false", text: "불참" });
      ab.addEventListener("click", function () { e.absent = !e.absent; changed('[data-key="absent"]'); });
      card.appendChild(el("div", { class: "card-row" }, [ab]));
    } else if (g) {
      var ck = el("input", { type: "checkbox", "data-key": "join" });
      ck.checked = e.join;
      ck.addEventListener("change", function () { e.join = ck.checked; touchDraft(); });
      card.appendChild(el("label", { class: "check-line" }, [ck, "회원 명단에도 추가 (카드를 닫을 때 저장)"]));
    }
    card.appendChild(el("div", { id: "att-card-warn" }));

    var undo = el("button", { type: "button", "data-key": "undo", text: e.guest ? "게스트 지우기" : "원래대로" });
    undo.addEventListener("click", function () {
      if (e.guest) {
        keepScroll(function () {
          state.entries.splice(state.entries.indexOf(e), 1);
          att.open = null; att.card = null;
          touchDraft();
          renderAtt();
        });
        return;
      }
      e.absent = false; e.arrival = ""; e.leave = ""; e.xa = e.xl = false;
      changed('[data-key="undo"]');
    });
    var close = el("button", { type: "button", "data-key": "close", text: "닫기" });
    close.addEventListener("click", function () {
      holdPos(function () { return buttonOf(e); }, function () { closeAttCard(); refreshAtt(); var b = buttonOf(e); if (b) focusNoScroll(b); });
    });
    card.appendChild(el("div", { class: "card-actions" }, [undo, close]));
  }

  // 이름을 치는 동안에는 카드를 옮기지 않는다(옮기면 키보드가 닫힘). 버튼이 다른 줄로 가는 일은 칸 크기가 고정이라 없다
  function placeCardIfMoved() { if (!att.card.parentNode) placeCard(); }

  // 버튼 모양·요약·⚠·막는 이유·예상 정보를 다시 (버튼은 새로 만들지 않는다)
  function refreshAtt() {
    if (!state.entries) return;
    var checks = validate(state.entries), s = goodSettings() || defaultSettings();
    att.nodes.forEach(function (n) { paintName(n, checks[state.entries.indexOf(n.e)].length > 0, s); });
    var warnCount = checks.filter(function (m) { return m.length; }).length;
    var players = validPlayers();
    renderSummary(players, s);
    var wb = $("att-warn");
    clear(wb);
    state.entries.forEach(function (e, i) {
      if (checks[i].length) wb.appendChild(el("p", { class: "error", text: "⚠ " + (normalize(e).name || "(이름 없음)") + ": " + checks[i].join(" / ") }));
    });
    var cw = $("att-card-warn");
    if (cw && att.open) {
      clear(cw);
      checks[state.entries.indexOf(att.open)].forEach(function (m) { cw.appendChild(el("p", { class: "error", text: "⚠ " + m })); });
    }
    var reasons = [];
    if (warnCount > 0) reasons.push("⚠ 표시가 " + warnCount + "명 있습니다. 고친 뒤 대진을 만들 수 있습니다.");
    if (players.length < MIN_PLAYERS) reasons.push("8명 이상이어야 합니다 (지금 " + players.length + "명)");
    var seed = $("set-seed").value.trim();
    if (seed && !/^\d{6}$/.test(seed)) reasons.push("대진 번호는 6자리 숫자입니다 (비우면 새 번호).");
    $("roster-run").disabled = reasons.length > 0 || !!state.running;
    $("roster-block").textContent = reasons.join(" ");
    renderPreview(warnCount === 0 && players.length >= MIN_PLAYERS ? players : null);
    refreshSteps();
  }

  function renderSummary(players, s) {
    var men = players.filter(function (p) { return p.gender === "남"; }).length;
    var women = players.filter(function (p) { return p.gender === "여"; }).length;
    var late = 0, early = 0;
    var ok = players.filter(function (p) { return (!p.arrival || Scheduler.parseHM(p.arrival) !== null) && (!p.leave || Scheduler.parseHM(p.leave) !== null); });
    Scheduler.intervals(ok, s).people.forEach(function (x) { if (x.late) late++; if (x.early) early++; });
    $("att-sum").textContent = "참가 " + players.length + "명 · 불참 " + (state.entries.length - players.length) + " · 늦게 " + late + " · 일찍 " + early +
      " · 게스트 " + state.entries.filter(function (e) { return e.guest && !e.absent; }).length + " · 남 " + men + " · 여 " + women;
    var box = $("roster-summary");
    clear(box);
    var t = el("table");
    var head = el("tr", null, [el("th", { text: "급수" })]);
    var rowM = el("tr", null, [el("th", { text: "남" })]);
    var rowW = el("tr", null, [el("th", { text: "여" })]);
    GRADES.forEach(function (g) {
      head.appendChild(el("th", { text: g }));
      rowM.appendChild(el("td", { text: String(players.filter(function (p) { return p.gender === "남" && p.grade === g; }).length) }));
      rowW.appendChild(el("td", { text: String(players.filter(function (p) { return p.gender === "여" && p.grade === g; }).length) }));
    });
    t.appendChild(head); t.appendChild(rowM); t.appendChild(rowW);
    box.appendChild(el("div", { class: "table-wrap" }, [t]));
  }

  function lastEndText(s, loads) {
    var last = -1;
    loads.forEach(function (k, t) { if (k > 0) last = t; });
    return last >= 0 ? Scheduler.slotTime(s.start, s.minutes, last + 1) : null;
  }

  function intervalLabel(s, f, l) {
    return Scheduler.slotTime(s.start, s.minutes, f) + "–" + Scheduler.slotTime(s.start, s.minutes, l + 1);
  }

  // 빈 코트가 생기는 이유 (계산으로 정해지는 것만)
  function emptyReasons(pl, s) {
    var ub = pl.ub, out = [];
    if (ub.byH < ub.full && ub.byH === ub.M) {
      out.push(s.maxGames ? "1인당 최대 경기 수 " + s.maxGames + "경기 때문에 전원이 뛰어도 " + ub.byH + "경기까지입니다"
        : "참여 시간대가 짧은 사람이 많아 " + ub.byH + "경기까지입니다");
    }
    if (ub.bySlot < ub.full) out.push("와 있는 사람이 적은 시간대는 코트를 다 채울 수 없습니다");
    if (ub.byWindow < ub.bySlot) out.push("인원에 비해 코트가 많아 다 채울 수 없습니다");
    if (pl.parityDrops.length) out.push("남녀 인원 구성 때문에 코트를 다 채울 수 없습니다");
    return out;
  }

  // 5.1 ③ 명단 화면의 예상 정보 (생성 전, 6.4–6.5 계산값)
  function renderPreview(players) {
    var box = $("roster-preview");
    clear(box);
    var s = goodSettings();
    if (!players || !s) {
      box.appendChild(el("p", { class: "hint", text: "명단을 완성하면(8명 이상, ⚠ 0개) 예상 경기 수를 보여 드립니다." }));
      return;
    }
    var roster = Scheduler.sortRoster(players);
    var seedTxt = $("set-seed").value.trim();
    var pl = Scheduler.plan(roster, s, /^\d{6}$/.test(seedTxt) ? parseInt(seedTxt, 10) : 0);
    var S = pl.iv.S;
    box.appendChild(el("p", null, [el("b", { text: "예상 (대진을 만들기 전 계산)" })]));
    if (pl.M <= 0) {
      box.appendChild(el("p", { text: "이 명단·설정으로는 만들 수 있는 경기가 없습니다." }));
      emptyReasons(pl, s).forEach(function (r) { box.appendChild(el("p", { class: "hint", text: "· " + r })); });
      return;
    }
    var empty = s.courts * S - pl.M;
    var items = [
      ["예상 총 경기 수", pl.M + "경기 (최대 " + (s.courts * S) + "경기 중, 빈 코트 " + empty + "칸)"],
      ["시간대별 경기 수", pl.loads.join(" / ")],
      ["1인당 경기 수", distText(pl.quota.target)]
    ];
    var end = lastEndText(s, pl.loads);
    if (end && end !== Scheduler.slotTime(s.start, s.minutes, S)) items.push(["실제 마지막 경기 종료", end]);
    var t = el("table", { class: "preview-table" });
    items.forEach(function (it) { t.appendChild(el("tr", null, [el("th", { text: it[0] }), el("td", { class: "left", text: it[1] })])); });
    box.appendChild(el("div", { class: "table-wrap" }, [t]));

    // 참여 구간별 경기 수
    var groups = {}, order = [];
    pl.iv.people.forEach(function (p) {
      var k = p.f + "-" + p.l;
      if (!groups[k]) { groups[k] = { f: p.f, l: p.l, m: p.m, g: [] }; order.push(k); }
      groups[k].g.push(pl.quota.target[p.index]);
    });
    order.sort(function (a, b) { return (groups[a].f - groups[b].f) || (groups[b].l - groups[a].l); });
    var gt = el("table", { class: "preview-table" });
    gt.appendChild(el("tr", null, ["참여 구간", "시간대", "인원", "경기 수"].map(function (h) { return el("th", { text: h }); })));
    order.forEach(function (k) {
      var g = groups[k];
      gt.appendChild(el("tr", null, [intervalLabel(s, g.f, g.l), g.m + "개", g.g.length + "명", distText(g.g)].map(function (v) { return el("td", { text: String(v) }); })));
    });
    box.appendChild(el("div", { class: "table-wrap" }, [gt]));

    var why = emptyReasons(pl, s);
    if (empty > 0 && why.length) {
      box.appendChild(el("p", { text: "빈 코트가 생기는 이유:" }));
      why.forEach(function (r) { box.appendChild(el("p", { class: "hint", text: "· " + r })); });
    }
    if (Scheduler.needsDoubles(pl.iv, pl.quota.target, pl.loads).length) {
      box.appendChild(el("p", { class: "late-line", text: "코트를 모두 채우려면 일부 참가자가 2연속 경기를 합니다." }));
    }
    var zero = pl.iv.people.filter(function (p) { return pl.quota.q[p.index] < 1; }).map(function (p) { return roster[p.index].name; });
    if (zero.length) box.appendChild(el("p", { class: "late-line", text: zero.join(", ") + " 님은 참여 시간이 짧아 경기가 없을 수 있습니다." }));
    box.appendChild(el("p", { class: "hint", text: "실제 대진이 이 값과 다르면 결과 화면에 그 이유를 보여 드립니다." }));
  }

  // ── 오늘 대진 (plan_w7.md 2.2: 이름으로 저장, 재편성 회차마다 직전 바탕을 함께) ─────
  function loadToday() {
    try {
      var raw = window.localStorage.getItem(TODAY_KEY);
      if (!raw) return null;
      var d = JSON.parse(raw);
      if (!d || d.format !== TODAY_FORMAT || !d.current || !Array.isArray(d.current.rows) || !Array.isArray(d.rounds)) return null;
      return d;
    } catch (e) {
      return null;
    }
  }

  function saveToday(d) {
    state.today = d;
    try {
      d.savedAt = new Date().toISOString();
      window.localStorage.setItem(TODAY_KEY, JSON.stringify(d));
      return true;
    } catch (e) {
      return false;
    }
  }

  function todayData() { return state.today || loadToday(); }

  function plainRoster(roster) {
    return roster.map(function (p) { return { name: p.name, gender: p.gender, grade: p.grade, arrival: p.arrival || "", leave: p.leave || "" }; });
  }

  function plainRows(rows) {
    return rows.map(function (r) { return { slot: r.slot, court: r.court, type: r.type, t1: r.t1.slice(), t2: r.t2.slice() }; });
  }

  // 결과(state.result)를 저장할 수 있는 모양으로
  function currentOf(R) {
    var c = { seed: R.seed, version: R.version, roster: plainRoster(R.roster), rows: plainRows(R.rows), meta: R.meta };
    if (R.info) c.info = R.info;      // 개정 15: 모임·불참·게스트. 2.2.0 W7c2까지의 화면은 읽지 않는다(format은 1 그대로)
    return c;
  }

  // ── ① 모임 = 첫 화면 (8절 개정 15·16) ─────────────────────────────
  function renderHome() {
    var g = Store.current(), st = Store.status();
    $("home-group").hidden = !g;
    Club.renderPicker(false);
    $("home-empty").hidden = !!g;
    $("home-new").disabled = !g;
    $("home-members").disabled = !g;
    $("home-stats").disabled = !g;
    $("home-members").textContent = "회원 명단 관리" + (g ? " (" + g.members.length + "명)" : "");
    $("home-replay").disabled = !g;
    $("home-replay-excel").disabled = !g;
    var last = g ? null : Store.lastRoster();
    $("home-from-last").hidden = !last;
    if (last) $("home-from-last").textContent = "지난 명단으로 첫 모임 만들기 (" + last.members.length + "명" + (last.savedAt ? ", " + last.savedAt + " 저장" : "") + ")";

    // 저장소 상태 (3.1)
    var note = st === "blocked" ? "이 브라우저에서는 저장할 수 없어 모임을 만들 수 없습니다. 삼성 인터넷·Chrome의 보통 창으로 열어 주세요."
      : st === "newer" ? "이 기기의 모임 자료는 더 새 버전의 앱이 만들었습니다. 화면을 새로 고쳐 주세요. 자료는 그대로 두었습니다."
      : st === "stuck" ? "저장된 모임 자료를 읽지 못했습니다. 자료는 그대로 두었습니다. 다른 브라우저에서 백업 파일로 복원해 주세요."
      : !g && Store.hasBroken() ? "저장된 모임 자료를 읽지 못해 따로 옮겨 두었습니다. [백업 파일에서 복원]을 눌러 되살려 주세요." : "";
    $("home-store-notice").textContent = note;
    $("home-store-notice").hidden = !note;
    $("home-store-hint").textContent = "회원 명단은 이 휴대폰의 이 브라우저 안에만 있습니다. 늘 같은 브라우저로 여세요." +
      (IN_KAKAO ? " 카톡 안의 명단은 삼성 인터넷·Chrome과 따로 저장됩니다." : "");
    var hb = $("home-backup-hint"), hint = Club.backupHint(g, "home");
    clear(hb);
    if (hint) hb.appendChild(hint);

    // 표시하던 출석 (Q9)
    var dr = Store.loadDraft(todayStr());
    $("home-draft").hidden = !dr;
    if (dr) {
      var off = dr.entries.filter(function (e) { return e.absent; }).length;
      $("home-draft-text").textContent = "표시하던 출석이 있습니다 — " + Store.byId(dr.groupId).name + " (참가 " + (dr.entries.length - off) + " · 불참 " + off + ")";
    }

    var td = loadToday(), tb = $("home-today"), on = !!td && td.date === todayStr();
    tb.hidden = !on;
    $("home-today-hint").hidden = !on;
    if (on) {
      var info = td.current.info, tg = info && Store.byId(info.groupId);
      tb.textContent = "오늘 대진 이어서" + (info ? " — " + (tg ? tg.name : info.groupName) : "");
      $("home-today-hint").textContent = "오늘 대진: 대진 번호 " + td.current.seed + " · " + td.current.roster.length + "명" +
        (td.rounds.length ? " · 진행 중 변경 " + td.rounds.length + "회" : "");
    }
  }

  // 열린 카드를 먼저 닫는다 — "회원 명단에도 추가"를 켠 게스트가 ①의 회원 수에 들어가게
  function goHome() { closeAttCard(); renderHome(); show("home"); }

  // 표시한 것이 있는지 (모두 정시 그대로면 잃을 것이 없다)
  function hasMarks(entries) { return entries.some(function (e) { return e.absent || e.guest || e.arrival || e.leave; }); }

  /*
   * 새로 시작하기 전에: 표시한 출석이나 이 화면의 대진이 있으면 무엇이 어떻게 되는지 알리고 묻는다 (개정 16, plan_w2_1b 4절).
   * 임시 저장은 하나뿐이라 다른 모임에서 표시하던 출석도 센다. [확인]이면 임시 저장도 지운다(문구와 실제가 같게)
   */
  function okToRestart() {
    var lines = [], d = Store.loadDraft(todayStr()), R = state.result;
    if (d && hasMarks(d.entries)) {
      var off = d.entries.filter(function (e) { return e.absent; }).length;
      lines.push("표시하던 출석이 있습니다 — " + Store.byId(d.groupId).name + " (참가 " + (d.entries.length - off) + " · 불참 " + off + "). 새로 시작하면 지워집니다.");
    }
    if (R) {
      var td = loadToday(), back = !!td && td.date === todayStr() && td.current.seed === R.seed;
      lines.push("만든 대진이 있습니다 — " + (state.groupName ? state.groupName + ", " : "") + "대진 번호 " + R.seed + ". 새로 시작하면 화면에서 사라집니다. " +
        (back ? "새 대진을 만들기 전까지는 [오늘 대진 이어서]로 다시 열 수 있습니다."
          : R.settings.date !== todayStr() ? "날짜가 오늘이 아니어서 [오늘 대진 이어서]로는 열 수 없습니다." : "이 기기에 저장되지 않아 [오늘 대진 이어서]로는 열 수 없습니다."));
    }
    if (lines.length && !window.confirm(lines.join("\n") + "\n\n새로 시작할까요?")) return false;
    dropDraft();
    return true;
  }

  // 화면의 오늘 명단·결과를 비운다 (모임이 섞이지 않게). 저장된 오늘 대진은 그대로
  function resetSession() {
    if (state.running) state.running.cancelled = true;
    state.fresh = false; state.draftLive = false;
    att.open = null; att.card = null; att.nodes = [];
    state.groupId = null; state.groupName = ""; state.entries = null;
    state.settings = null; state.result = null;
    state.replaySeed = ""; state.fileSettings = null; state.fileNotice = [];
    $("set-seed").value = "";
  }

  // 지금 모임으로 새로 시작: 회원 전원 정시, 그 모임의 마지막 설정, 날짜는 오늘 (4.0.4, Q11). 화면은 부르는 쪽에서
  function startNew(seed) {
    var g = Store.current();
    if (!g) { goHome(); return false; }
    resetSession();
    state.groupId = g.id;
    state.groupName = g.name;
    state.entries = g.members.map(function (m) { return newEntry(m); });
    useSettings(g.settings);
    $("set-seed").value = seed || "";
    return true;
  }

  function useSettings(x) {
    var s = defaultSettings();
    if (x) ["start", "end", "minutes", "courts", "maxGames"].forEach(function (k) { if (x[k] !== undefined) s[k] = x[k]; });
    state.settings = s;
    fillSettingsInputs(s);
  }

  /*
   * [이어서]: 표시하던 출석으로 ③을 연다(toSettings면 ②). 그사이 바뀐 회원 명단은 enterRoster가 맞춘다.
   * 그 출석이 지금 화면에 살아 있으면 다시 읽지 않는다 — 다시 읽으면 그 뒤에 바꾼 설정과 만든 대진이 사라진다
   */
  function continueDraft(toSettings) {
    if (state.entries && state.draftLive) { if (toSettings) enterSettings(); else enterRoster(); return; }
    var d = Store.loadDraft(todayStr());
    if (!d) { renderHome(); return; }
    if (!report(Store.select(d.groupId)) || !startNew("")) return;
    state.entries = d.entries.map(function (e) { return newEntry(e, { xa: !!e.xa, xl: !!e.xl, absent: !!e.absent, guest: !!e.guest, join: !!e.join, day: !!e.day }); });
    if (d.settings) useSettings(d.settings);
    $("set-seed").value = /^\d{6}$/.test(d.seed || "") ? d.seed : "";
    state.draftLive = true;
    if (toSettings) enterSettings(); else enterRoster();
  }

  // 저장 결과를 알린다. 저장됐으면 true (저장하지 못한 것을 저장된 것처럼 보이지 않게)
  function report(res) {
    $("store-msg").hidden = res.ok;
    if (!res.ok) {
      $("store-msg-text").textContent = res.msg;
      $("store-reload").hidden = res.reason !== "conflict";
    }
    return res.ok;
  }

  // [새로 읽기]: 다른 창에서 바뀐 모임 자료를 다시 읽는다
  function reloadStore() {
    Store.load();
    $("store-msg").hidden = true;
    if (state.groupId && !Store.byId(state.groupId)) { resetSession(); goHome(); return; }
    if (currentView === "home") renderHome();
    else if (currentView === "roster") { closeAttCard(); syncEntries(); renderAtt(); }
    else if (currentView === "result") setResultTab(state.rtab);
    else if (currentView === "past") { if (Store.day(pv.gid, pv.date)) openPast(pv.gid, pv.date); else Club.openStats(true); }
    else if (currentView === "day") { if (Store.day(dv.gid, dv.date)) renderDay(); else if (dv.from === "result") show("result"); else Club.openStats(true); }
    else Club.refresh(currentView);
  }

  // club.js에 건네는 도우미와 알림
  function clubHost() {
    return {
      $: $, el: el, clear: clear, show: show, goHome: goHome, renderHome: renderHome, keepScroll: keepScroll, holdPos: holdPos, choiceButtons: choiceButtons,
      readWorkbook: readWorkbook, sheetTable: sheetTable, findColumns: findColumns, colLetter: colLetter, download: download, report: report,
      today: todayStr, dateLabel: dateLabel, openPast: openPast, sharePng: sharePng, tabBar: tabBar,
      inKakao: IN_KAKAO, versionText: Scheduler.SCHEDULER_VERSION + " · 화면 " + UI_BUILD,
      copyBox: copyBox,
      onGroupChanged: function () { resetSession(); renderHome(); },
      onRestored: function () { resetSession(); renderHome(); },
      onGroupRenamed: function () { var g = sessionGroup(); if (g) { state.groupName = g.name; if (state.result && state.result.info) { state.result.info = Object.assign({}, state.result.info, { groupName: g.name }); renderResult(); } } },
      onGroupRemoved: function (id) {
        var td = loadToday();
        if (td && td.current.info && td.current.info.groupId === id) { try { window.localStorage.removeItem(TODAY_KEY); } catch (e) { /* 이미 지울 수 없는 저장소 */ } }
        state.today = null;
        Store.loadDraft(todayStr());                 // 없어진 모임의 표시하던 출석은 여기서 버려진다
        resetSession();
        renderHome();
      }
    };
  }

  // ── Excel 불러오기 (4절) ─────────────────────────────────
  function cellText(v) {
    if (v == null) return "";
    if (typeof v === "object") {
      if (Array.isArray(v.richText)) return v.richText.map(function (r) { return r.text; }).join("");
      if ("result" in v) return cellText(v.result);
      if ("text" in v) return cellText(v.text);
      if (v instanceof Date) return v.toISOString().slice(0, 10);
      return "";
    }
    return String(v);
  }

  function colLetter(i) {   // 1 → A
    var s = "";
    while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }

  /*
   * 4.2 시각 칸 → 글자. Excel 시각 셀(ExcelJS가 1899-12-30·31 날짜로 줌)은 "HH:MM"으로 바꾼다.
   * 초가 있으면 "HH:MM:SS", 날짜가 붙은 값은 "YYYY-MM-DD HH:MM"으로 그대로 보여 ⚠를 붙이게 한다 (추측하지 않음)
   */
  function timeText(v) {
    if (v instanceof Date) {
      var d = new Date(Math.round(v.getTime() / 1000) * 1000);   // 소수 오차로 19:29:59.999가 되는 것만 바로잡음
      var hms = pad2(d.getUTCHours()) + ":" + pad2(d.getUTCMinutes()) + (d.getUTCSeconds() ? ":" + pad2(d.getUTCSeconds()) : "");
      if (d.getUTCFullYear() === 1899 && d.getUTCMonth() === 11 && d.getUTCDate() >= 30) return hms;
      return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate()) + " " + hms;
    }
    if (v && typeof v === "object" && "result" in v) return timeText(v.result);
    return cellText(v).trim();
  }

  // Excel 파일 → ExcelJS 통합 문서
  function readWorkbook(file) {
    if (typeof ExcelJS === "undefined") return Promise.reject(new Error("Excel 기능을 불러오지 못했습니다. lib 폴더가 index.html 옆에 있는지 확인해 주세요."));
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error("파일을 읽지 못했습니다.")); };
      reader.onload = function () {
        var wb = new ExcelJS.Workbook();
        wb.xlsx.load(reader.result).then(function () { resolve(wb); }, reject);
      };
      reader.readAsArrayBuffer(file);
    });
  }

  // 시트 → {table: 글자 표 [[...], ...], raw: 같은 표의 셀 값 그대로 (시각 셀용)}
  function sheetTable(ws) {
    var table = [], raw = [], width = ws.columnCount;
    ws.eachRow({ includeEmpty: true }, function (row, r) {
      var vals = [], raws = [];
      for (var c = 1; c <= width; c++) {
        var v = row.getCell(c).value;
        vals.push(cellText(v).trim());
        raws.push(v);
      }
      table[r - 1] = vals;
      raw[r - 1] = raws;
    });
    for (var i = 0; i < table.length; i++) if (!table[i]) { table[i] = []; raw[i] = []; }
    return { table: table, raw: raw };
  }

  // 머리글에서 열 찾기 (4절). 못 찾은 열은 넣지 않는다
  function findColumns(header) {
    var found = {};
    [["name", COLUMN_ALIASES.name], ["gender", COLUMN_ALIASES.gender], ["grade", COLUMN_ALIASES.grade], ["arrival", ARRIVAL_ALIASES], ["leave", LEAVE_ALIASES]].forEach(function (x) {
      for (var j = 0; j < x[1].length; j++) {
        var idx = header.indexOf(x[1][j]);
        if (idx >= 0) { found[x[0]] = idx; break; }
      }
    });
    return found;
  }

  /*
   * 그날 대진표 Excel로 다시 보기 (plan_w2_1 3.7, Q10): 파일의 참가자 = 참가(시각 포함), 회원인데 파일에 없음 = 불참, 회원이 아님 = 게스트.
   * 성별·급수가 지금 회원과 다르면 그날만 파일 값(회원 명단은 바꾸지 않음). 설정·번호 판정은 applyFileSettings (7절) 그대로
   */
  function readReplay(file) {
    var err = $("home-seed-error");
    err.textContent = "";
    readWorkbook(file).then(function (wb) {
      var fs = readFileSettings(wb), ws = wb.worksheets[0];
      if (!fs || !ws) throw new Error("이 앱이 저장한 대진표 파일이 아닙니다.");
      var t = sheetTable(ws), cols = findColumns(t.table[0] || []);
      if (!("name" in cols && "gender" in cols && "grade" in cols)) throw new Error("참가자 명단에서 이름·성별·급수 열을 찾지 못했습니다.");
      var rows = t.table.slice(1).map(function (r, i) {
        var a = cols.arrival != null ? timeText(t.raw[i + 1][cols.arrival]) : "";
        var l = cols.leave != null ? timeText(t.raw[i + 1][cols.leave]) : "";
        return { name: r[cols.name] || "", gender: r[cols.gender] || "", grade: r[cols.grade] || "", arrival: a, leave: l, xa: !!a, xl: !!l };
      }).filter(function (p) { return !isBlank(normalize(p)); });
      if (!okToRestart() || !startNew("")) return;
      state.fileSettings = fs;
      applyFileSettings();
      var s = state.settings;
      rows.forEach(function (p) {          // 시작·종료 시각은 정시·끝까지로
        if (p.arrival === s.start) { p.arrival = ""; p.xa = false; }
        if (p.leave === s.end) { p.leave = ""; p.xl = false; }
      });
      state.entries = entriesFrom(rows.map(normalize), null);
      if (fs.groupName && fs.groupName !== state.groupName) {
        state.fileNotice.push("⚠ 이 파일은 '" + fs.groupName + "' 모임의 대진입니다. 지금 모임은 '" + state.groupName + "'입니다. 회원이 아닌 사람은 게스트로 넣었습니다.");
      }
      state.fileNotice.push("파일의 참가자 " + rows.length + "명을 오늘 명단에 채웠습니다: 불참 " + state.entries.filter(function (e) { return e.absent; }).length +
        " · 게스트 " + state.entries.filter(function (e) { return e.guest; }).length + " · 성별·급수가 회원 명단과 다른 사람(그날 값) " + state.entries.filter(function (e) { return e.day; }).length + ".");
      enterSettings();
    }).catch(function (e) {
      err.textContent = "Excel 파일을 읽지 못했습니다. " + (e && e.message ? e.message : "");
    });
  }

  // 이 앱이 저장한 Excel이면 '대진표 생성 기준' 시트에서 설정·대진 번호·앱 버전을 읽는다
  function readFileSettings(wb) {
    var ws = wb.getWorksheet("대진표 생성 기준");
    if (!ws) return null;
    var map = {};
    ws.eachRow(function (row) {
      var key = cellText(row.getCell(2).value).trim();
      if (key) map[key] = cellText(row.getCell(3).value).trim();
    });
    if (!map["앱 버전"]) return null;
    return {
      version: map["앱 버전"], groupName: map["모임 이름"] || "", seed: map["대진 번호"] || "", date: map["날짜"] || "", start: map["시작 시각"] || "",
      end: map["종료 시각"] || "", minutes: map["경기 시간(분)"] || "", courts: map["코트 수"] || "",
      maxGames: map["1인당 최대 경기 수"] || "", slots: map["시간대 수"] || "",
      M: map["총 경기 수"] || "", upper: map["상한"] || "",                 // 7절 다시 보기 판정 (plan_w7b 3.1)
      rest: !!wb.getWorksheet("재편성 기록"), firstSeed: map["처음 대진 번호"] || ""   // 재편성 결과 파일 (Q6)
    };
  }

  /*
   * 7절: 불러온 파일의 설정을 ② 설정에 채운다. 같은 앱 버전이면 대진 번호도 채운다.
   * 1.x 파일은 종료 시각이 없으므로 시작 + 시간대 수 × 경기 시간으로 채우고, 대진 번호는 채우지 않는다 (명단·설정만)
   */
  function applyFileSettings() {
    var fs = state.fileSettings;
    state.fileNotice = [];
    if (!fs) return;
    var s = Object.assign({}, goodSettings() || state.settings || defaultSettings());
    var hm = function (v) { return /^\d{1,2}:\d{2}$/.test(v) ? pad2(parseInt(v, 10)) + v.slice(v.indexOf(":")) : null; };
    if (/^\d{4}-\d{2}-\d{2}$/.test(fs.date)) s.date = fs.date;
    if (hm(fs.start)) s.start = hm(fs.start);
    if (/^\d+$/.test(fs.minutes)) s.minutes = parseInt(fs.minutes, 10);
    if (/^\d+$/.test(fs.courts)) s.courts = parseInt(fs.courts, 10);
    // 2.0.0·2.1.0 파일은 경기 수를 줄이지 않았으면(총 경기 수 = 상한) 2.2.0에서도 같은 대진 (plan_w7b 3.1).
    // 재편성 결과 파일은 번호로 다시 만들 수 없다 (plan_w7 Q6)
    var sameRule = Scheduler.REPLAY_VERSIONS.indexOf(fs.version) >= 0;
    var same = !fs.rest && Scheduler.replaySame(fs.version, fs.M, fs.upper);
    var v1 = /^1\./.test(fs.version);
    if (hm(fs.end)) s.end = hm(fs.end);
    else if (v1 && /^\d+$/.test(fs.slots)) s.end = Scheduler.slotTime(s.start, s.minutes, parseInt(fs.slots, 10));
    s.maxGames = /^\d+$/.test(fs.maxGames) ? parseInt(fs.maxGames, 10) : null;
    fillSettingsInputs(s);
    state.settings = s;
    if (same && /^\d{6}$/.test(fs.seed)) $("set-seed").value = fs.seed;
    // 같은 대진이 나오지 않는 파일(재편성·경기 수를 줄인 2.x·1.x): 앞의 번호가 남아 다른 대진이 만들어지지 않게 비운다 (Q6, W7 결함 1, plan_w7b 3.1)
    else $("set-seed").value = "";
    state.fileNotice.push("불러온 파일의 설정(" + s.start + "–" + s.end + ", " + s.minutes + "분, " + s.courts + "면" +
      (s.maxGames ? ", 1인당 최대 " + s.maxGames + "경기" : "") + ")을 ② 설정에 채웠습니다." +
      (same && /^\d{6}$/.test(fs.seed) ? " 대진 번호 " + fs.seed + "도 채웠습니다." : ""));
    if (fs.rest) {
      state.fileNotice.push("⚠ 진행 중에 바꾼 대진은 파일로 다시 만들 수 없습니다(대진을 만든 기기에서만 이어서 바꿀 수 있습니다). 명단과 설정만 불러왔습니다." +
        (/^\d{6}$/.test(fs.firstSeed) ? " 처음 대진은 대진 번호 " + fs.firstSeed + "로 다시 볼 수 있습니다" +
          (fs.version !== Scheduler.SCHEDULER_VERSION ? "(앱 버전이 바뀌어 다를 수 있음)." : ".") : ""));
    } else if (same && fs.version !== Scheduler.SCHEDULER_VERSION) {
      state.fileNotice.push("이 파일은 앱 버전 " + fs.version + "으로 만들었습니다. 이 대진은 지금 앱에서도 같게 나옵니다.");
    } else if (sameRule) {
      state.fileNotice.push("⚠ 이 파일은 앱 버전 " + fs.version + "으로 만들었습니다. 앱 버전이 달라 같은 대진이 나오지 않을 수 있습니다. 명단과 설정만 불러왔습니다.");
    } else if (!same) {
      state.fileNotice.push("⚠ 이 파일은 앱 버전 " + fs.version + "로 만들었고 지금은 " + Scheduler.SCHEDULER_VERSION + "입니다. 앱 버전이 달라 같은 대진이 나오지 않습니다. 명단과 설정만 불러왔습니다.");
    }
    state.fileSettings = null;   // 한 번만 채운다
  }

  function renderReplayNotice() {
    var box = $("replay-notice");
    clear(box);
    var lines = [];
    if (state.replaySeed) lines.push("대진 번호 " + state.replaySeed + "로 다시 봅니다. 그날 온 사람과 시각을 똑같이 맞춰야 같은 대진이 나옵니다. 그날 대진표 Excel이 있으면 ① 모임의 [그날 대진표 Excel로]를 쓰세요.");
    lines = lines.concat(state.fileNotice || []);
    lines.forEach(function (t) { box.appendChild(el("p", { text: t })); });
    box.hidden = lines.length === 0;
  }

  // ── 대진 만들기 ─────────────────────────────────────────
  function newSeed() {
    var a = new Uint32Array(1);
    window.crypto.getRandomValues(a);
    return String(100000 + (a[0] % 900000));
  }

  function runGenerate(forceNewSeed) {
    var rs = readSettings();
    if (rs.errors.length) { enterSettings(); return; }
    closeAttCard();
    joinGuests();                                 // "회원 명단에도 추가"를 켠 게스트
    if (!rosterStatus().ok) { enterRoster(); return; }
    // Q1 (검토 반영): 오늘 대진에 진행 중 변경이 있으면 덮어쓰기 전에 묻는다 (생성 전에)
    var td = todayData();
    // 개정 15 (Q2): 오늘 만든 다른 모임의 대진도 덮어쓰기 전에 묻는다
    var ask = [];
    if (td && td.date === todayStr() && td.current.info && td.current.info.groupId !== state.groupId) {
      ask.push("저장된 오늘 대진은 '" + td.current.info.groupName + "' 모임의 것입니다(대진 번호 " + td.current.seed +
        "). 새 대진을 만들면 그 대진은 더 이상 [진행 중 변경]을 할 수 없습니다. 대진표와 점수는 그 모임의 [지난 기록]에 남습니다.");
    }
    if (td && td.rounds.length) ask.push("오늘 대진에 진행 중 변경이 " + td.rounds.length + "회 있습니다. 새 대진을 만들면 그 기록이 지워집니다.");
    var s = rs.s;
    var players = validPlayers();
    var roster = Scheduler.sortRoster(players);   // 7절: 입력 순서와 관계없이 같은 대진
    var seed = $("set-seed").value.trim();
    if (forceNewSeed || !/^\d{6}$/.test(seed)) seed = newSeed();
    // 그날 기록의 점수 (8.2.1): 명단·설정·번호·버전이 모두 같으면 같은 대진이 나오므로 묻지 않고 점수도 그대로
    var old = state.groupId ? Store.day(state.groupId, s.date) : null;
    var keep = !!old && sameInput(old, roster, s, seed);
    if (old && !keep && Stats.scoredCount(old)) ask.push(s.date + " 기록에 점수가 " + Stats.scoredCount(old) + "경기 들어 있습니다. 새 대진을 만들면 그 점수가 지워집니다.");
    if (ask.length && !window.confirm(ask.join("\n") + " 새로 만들까요?")) return;
    var record = !!state.groupId;                 // 지난 날짜인데 기록이 없으면 저장할지 묻는다 (Q8)
    if (record && !old && s.date < todayStr()) record = window.confirm(s.date + "은 지난 날짜입니다. 그날 기록으로 저장할까요? [취소]하면 저장하지 않고 보기만 합니다");
    $("set-seed").value = seed;
    state.settings = s;
    var info = infoNow();
    if (state.groupId) report(Store.saveSettings(state.groupId, s));   // Q11: 모임의 마지막 설정

    var search = Scheduler.createSearch(roster, s, parseInt(seed, 10));
    var run = state.running = { cancelled: false };
    $("run-fail").hidden = true;
    $("run-status").hidden = false;
    $("roster-run").disabled = true;
    $("run-text").textContent = "대진을 찾는 중입니다… (대진 번호 " + seed + ")";
    $("run-progress").value = 0;
    $("roster-block").textContent = "";

    function tick() {
      if (run.cancelled) return finish(null);
      var st = search.step(STEP_BUDGET_MS);
      var pct = Math.max(st.found / Scheduler.SOLUTIONS_TO_COMPARE, st.tries / st.maxTries) * 100;
      $("run-progress").value = Math.min(100, pct);
      if (st.done) finish(search.result());
      else setTimeout(tick, 0);
    }

    function finish(res) {
      state.running = null;
      $("run-status").hidden = true;
      if (!state.entries) return;                 // 찾는 동안 다른 모임으로 바꿈
      refreshAtt();
      if (!res) return;
      if (!res.ok) return showFailure(res, roster, s, seed);
      buildResult(res, roster, s, seed, info);
      if (td && td.date === todayStr() && td.current.info && td.current.info.groupId !== state.groupId) ensureRecord(td);   // W2-1b에서 만들어 기록이 없던 다른 모임의 대진
      if (record) recordResult(keep ? Store.scoresOf(old) : []);
      // 오늘 대진으로 저장 (재편성 기록은 지움, Q1)
      saveToday({ format: TODAY_FORMAT, appVersion: Scheduler.SCHEDULER_VERSION, date: s.date,
        settings: { start: s.start, end: s.end, minutes: s.minutes, courts: s.courts, maxGames: s.maxGames },
        current: currentOf(state.result), rounds: [] });
      dropDraft();
      show("result");
    }

    if (currentView !== "roster") show("roster");   // 진행 상황은 ③ 화면에 보인다
    else refreshSteps();
    setTimeout(tick, 0);
  }

  // 안내 내용은 advice.js가 고른다 (생성 코드와 분리). 규칙을 설명하는 글은 여기서 쉬운 말로 바꿔 보인다 (8.3)
  var FAIL_TITLE = "대진을 만들지 못했습니다.";
  var FAIL_TEXT = { P: "남녀 인원이 맞지 않아 만들 수 없었습니다.", T: "조건에 맞는 대진을 찾지 못했습니다." };
  var REST_FAIL_TEXT = { P: FAIL_TEXT.P, T: "지난 경기를 그대로 두고 남은 대진을 찾지 못했습니다." };
  function showFailure(res, roster, s, seed) {
    var adv = Advice.forFailure(roster, Object.assign({ seed: seed }, s), res);
    var box = $("run-fail");
    clear(box);
    box.appendChild(el("b", { text: FAIL_TITLE }));
    box.appendChild(el("p", { text: FAIL_TEXT[adv.intro.kind] || adv.intro.text }));
    var ul = el("ul");
    adv.items.forEach(function (it) { ul.appendChild(el("li", { "data-kind": it.kind, text: it.text })); });
    box.appendChild(el("p", { text: "바꿔 볼 항목:" }));
    box.appendChild(ul);
    if (adv.offerNewSeed) {
      var again = el("button", { type: "button", id: "fail-new-seed", text: "새 번호로 다시 만들기" });
      again.addEventListener("click", function () { runGenerate(true); });
      box.appendChild(el("div", { class: "row" }, [again]));
    }
    box.hidden = false;
  }

  // ── 결과 (8절 ④) ───────────────────────────────────────
  // 화면과 이미지에서만 혼복 팀은 남자를 먼저 보인다. t1·t2(생성 순서)는 그대로 두고 Excel·자기 점검은 그것을 쓴다
  function shownTeam(team, type, genderOf) {
    if (type !== "혼복" || genderOf[team[0]] === "남") return team.slice();
    return [team[1], team[0]];
  }

  // 생성 결과(번호) → 저장·표시용 이름 행
  function nameRows(matches, roster) {
    return matches.map(function (m) {
      return { slot: m.slot, court: m.court, type: m.type, t1: m.t1.map(function (p) { return roster[p].name; }), t2: m.t2.map(function (p) { return roster[p].name; }) };
    });
  }

  function byNameMap(roster, arr) {
    var o = {};
    roster.forEach(function (p, i) { o[p.name] = arr[i]; });
    return o;
  }

  function textRows(rows, s) {
    return rows.map(function (r, i) {
      return { no: i + 1, time: Scheduler.slotTime(s.start, s.minutes, r.slot), court: r.court, t1: r.t1, t2: r.t2, type: r.type };
    });
  }

  function buildResult(res, roster, s, seed, info) {
    var meta = { M: res.M, upper: res.upper, ub: res.ub, reductions: res.reductions, repeatOpp: res.repeatOpp, found: res.found, tries: res.tries,
      q: byNameMap(roster, res.q), target: byNameMap(roster, res.target),
      relaxed: res.relaxed, gap: res.gap, phase: res.phase, relaxTries: res.relaxTries };
    state.result = makeResult({ settings: s, seed: seed, version: res.version, roster: roster, rows: nameRows(res.matches, roster), meta: meta, info: info });
    renderResult();
  }

  /*
   * 저장된 값(이름 행)으로 결과를 만든다. 새로 만든 대진·재편성·"오늘 대진 이어서" 모두 이 함수를 지난다 (6.8.1: 바탕은 값 자체).
   * o: {settings, seed, version, roster, rows: [{slot, court, type, t1, t2}], meta, rest: null | {n, T, baseSeed, baseRows, history},
   *     info: null | {groupId, groupName, mode, absent: [이름], guests: [이름]} (개정 15)}
   */
  function makeResult(o) {
    var s = o.settings, roster = o.roster, meta = o.meta || {};
    var score = Scheduler.GRADE_SCORE;
    var genderOf = {}, gradeOf = {};
    roster.forEach(function (p) { genderOf[p.name] = p.gender; gradeOf[p.name] = p.grade; });
    var sorted = o.rows.slice().sort(function (a, b) { return (a.slot - b.slot) || (a.court - b.court); });
    var rows = sorted.map(function (m, i) {
      var s1 = m.t1.reduce(function (a, p) { return a + score[gradeOf[p]]; }, 0);
      var s2 = m.t2.reduce(function (a, p) { return a + score[gradeOf[p]]; }, 0);
      return { no: i + 1, slot: m.slot, time: Scheduler.slotTime(s.start, s.minutes, m.slot), court: m.court,
        t1: m.t1.slice(), t2: m.t2.slice(), type: m.type, s1: s1, s2: s2,
        show1: shownTeam(m.t1, m.type, genderOf), show2: shownTeam(m.t2, m.type, genderOf) };   // 화면·이미지용
    });
    var S = Scheduler.slots(s).S;
    var loads = [];
    for (var t = 0; t < S; t++) loads.push(0);
    var games = {}, slotsOf = {};
    roster.forEach(function (p) { games[p.name] = 0; slotsOf[p.name] = {}; });
    rows.forEach(function (r) { loads[r.slot] += 1; r.t1.concat(r.t2).forEach(function (p) { games[p] += 1; slotsOf[p][r.slot] = true; }); });
    var iv = Scheduler.intervals(roster, s);
    var rest = o.rest || null, rm = meta.rest || null;
    function dbl(name, from) {
      var k = 0;
      for (var t2 = from; t2 < S - 1; t2++) if (slotsOf[name][t2] && slotsOf[name][t2 + 1]) k++;
      return k;
    }
    var people = roster.map(function (p, i) {
      var x = iv.people[i];
      var o2 = { name: p.name, gender: p.gender, grade: p.grade, arrival: p.arrival, leave: p.leave,
        arrivalShown: p.arrival || s.start, leaveShown: p.leave || s.end,
        f: x.f, l: x.l, m: x.m, late: x.late, early: x.early, q: (meta.q || {})[p.name], target: (meta.target || {})[p.name],
        games: games[p.name], doubles: dbl(p.name, 0), slots: slotsOf[p.name] };
      if (rest && rm) {
        o2.change = rm.changeOf[p.name] || "same";
        o2.g0 = rm.g0[p.name]; o2.rho = rm.rho[p.name]; o2.r = rm.r[p.name];
        o2.restDoubles = dbl(p.name, rest.T);
        o2.q = o2.g0 + o2.rho;            // 하루 몫 = 지금까지 + 남은 몫
        o2.target = o2.g0 + o2.r;
      }
      return o2;
    });
    var byName = {};
    people.forEach(function (p) { byName[p.name] = p; });
    // relaxed: 생성 코드가 ②에서 ⓗ(ⓗ′)를 완화했다는 기록 — 자기 점검은 차이 2 이상을 위반 대신 참고로 (plan_w7b 2.4)
    var opts = { start: s.start, end: s.end, minutes: s.minutes, courts: s.courts, maxGames: s.maxGames, relaxed: !!meta.relaxed };
    var dayDoubles = people.reduce(function (a, p) { return a + p.doubles; }, 0);
    var R = {
      settings: s,
      seed: o.seed,
      version: o.version,
      roster: roster,
      people: people,
      byName: byName,
      rows: rows,
      games: games,
      S: S,
      M: meta.M,
      upper: meta.upper,
      ub: meta.ub,
      loads: loads,
      reductions: meta.reductions || [],
      totalDoubles: rest ? people.reduce(function (a, p) { return a + p.restDoubles; }, 0) : dayDoubles,
      dayDoubles: dayDoubles,
      repeatOpp: meta.repeatOpp,
      found: meta.found,
      tries: meta.tries,
      meta: meta,
      rest: rest,
      info: o.info || null,
      lateCount: people.filter(function (p) { return p.late; }).length,
      earlyCount: people.filter(function (p) { return p.early; }).length,
      lastEnd: lastEndText(s, loads),
      check: rest ? Checker.checkRest(roster, textRows(rest.baseRows, s), textRows(rows, s), opts, rest.T) : Checker.check(roster, rows, opts),
      snapshot: snapshot(roster, s, o.seed)          // 나중에 명단·설정이 바뀌었는지 비교
    };
    return R;
  }

  function summaryText(R) {
    var s = R.settings;
    if (R.rest) {
      return R.roster.length + "명 · " + s.courts + "면 · 하루 " + R.rows.length + "경기(남은 " + R.M + "경기) · 빈 코트 " + (s.courts * R.S - R.rows.length) +
        " · 남은 2연속 " + R.totalDoubles + "회";
    }
    return R.roster.length + "명 · " + s.courts + "면 · " + R.rows.length + "경기 · 빈 코트 " + (s.courts * R.S - R.rows.length) +
      " · 2연속 " + R.totalDoubles + "회" + (R.lateCount ? " · 늦게 옴 " + R.lateCount + "명" : "") + (R.earlyCount ? " · 일찍 감 " + R.earlyCount + "명" : "");
  }

  // "재편성 N회 · HH:MM 기준" (8.1 결과)
  function restLine(R) {
    var s = R.settings;
    return "재편성 " + R.rest.n + "회 · " + Scheduler.slotTime(s.start, s.minutes, R.rest.T) + " 기준";
  }

  // R1 설명 (Q7 검토 반영: 실패 안내가 아니라 미리보기·결과 화면의 설명)
  function boundaryNoteText(note, s) {
    if (!note) return "";
    return Scheduler.slotTime(s.start, s.minutes, note.slot) + "에는 " + (note.games ? note.games + "경기만" : "경기를 하지 않고") +
      " 합니다. 방금 두 경기를 이어서 한 " + note.rested + "명은 쉬어야 합니다.";
  }

  function renderResult() {
    var R = state.result;
    var s = R.settings;
    var meta = $("result-meta");
    clear(meta);
    var endFull = Scheduler.slotTime(s.start, s.minutes, R.S);
    (R.info ? [["모임", R.info.groupName]] : []).concat([["경기 방식", Store.MODE_LABEL], ["날짜", dateLabel(s.date)], ["대진 번호", R.seed], ["앱 버전", R.version],
     ["시간", s.start + " ~ " + endFull + (R.lastEnd && R.lastEnd !== endFull ? " (실제 마지막 경기 종료 " + R.lastEnd + ")" : "")]]).forEach(function (x) {
      meta.appendChild(el("span", null, [x[0] + " ", el("b", { text: String(x[1]) })]));
    });
    var ri = $("result-rest-info");
    clear(ri);
    if (R.rest) {
      ri.appendChild(el("p", null, [el("b", { text: restLine(R) }), " · 대진 번호 " + R.seed + " (바탕 " + R.rest.baseSeed + ")"]));
      ri.appendChild(el("p", { class: "hint", text: "회색 시간대는 이미 진행된 경기입니다(대진표대로 한 것으로 봅니다). 그 뒤 시간대를 다시 짰습니다." }));
      var nt = boundaryNoteText(R.meta.rest.note, s);
      if (nt) ri.appendChild(el("p", { class: "late-line", text: nt }));
    }
    ri.hidden = !R.rest;
    $("result-summary").textContent = summaryText(R);

    // 6.6 M 줄임 · 계산으로 정해진 빈 코트 이유
    var red = $("result-reduced");
    clear(red);
    var full = s.courts * R.S;
    var empty = full - R.rows.length;
    if (R.rest) {
      if (R.M < R.upper) {
        red.appendChild(el("p", null, [el("b", { text: "남은 시간을 모두 채우는 대진을 찾지 못해 남은 경기를 " + R.M + "경기로 만들었습니다(빈 코트 " + empty + "칸)." })]));
      }
    } else if (R.M < R.upper) {
      red.appendChild(el("p", null, [el("b", { text: "코트를 모두 채우는 대진을 찾지 못해 " + R.M + "경기로 만들었습니다(빈 코트 " + empty + "칸)." })]));
    }
    if (!R.rest && R.upper < full) {
      var pl = { ub: Object.assign({ M: R.upper }, R.ub), parityDrops: R.reductions.filter(function (r) { return r.reason === "parity" && r.from > R.M && R.M === r.to; }).map(function (r) { return r.from; }) };
      var why2 = emptyReasons(pl, s);
      if (why2.length) {
        red.appendChild(el("p", { text: "코트 " + full + "칸 중 " + (full - R.upper) + "칸이 비는 이유:" }));
        why2.forEach(function (w) { red.appendChild(el("p", { class: "hint", text: "· " + w })); });
      }
    }
    if (R.lastEnd && R.lastEnd !== endFull) red.appendChild(el("p", null, [el("b", { text: "실제 마지막 경기 종료 " + R.lastEnd })]));
    red.hidden = !red.firstChild;

    renderCheck(R);

    // 참여 구간이 다른 사람 표 (참가·퇴장·경기 수)
    var ivBox = $("result-iv");
    clear(ivBox);
    var diff = R.people.filter(function (p) { return p.late || p.early; });
    if (R.rest) {
      // 지금까지 g0 + 남은 r = 하루 합계 (변동이 있는 사람·남은 경기 0인 사람을 먼저)
      ivBox.appendChild(el("p", null, [el("b", { text: "사람별 경기 수 (지금까지 + 남은 = 하루 합계)" })]));
      ivBox.appendChild(restTable(R.people, gamesOfRows(R.rest.baseRows)));
      ivBox.hidden = false;
    } else if (diff.length) {
      ivBox.appendChild(el("p", null, [el("b", { text: "늦게 오거나 일찍 가는 사람 " + diff.length + "명" })]));
      var lt = el("table");
      lt.appendChild(el("tr", null, ["이름", "참가", "퇴장", "참여 시간대", "경기 수"].map(function (h) { return el("th", { text: h }); })));
      diff.slice().sort(function (a, b) { return (a.f - b.f) || (a.l - b.l); }).forEach(function (p) {
        lt.appendChild(el("tr", null, [p.name, p.arrivalShown, p.leaveShown, p.m + "개", p.games + "경기"].map(function (v) { return el("td", { text: String(v) }); })));
      });
      ivBox.appendChild(el("div", { class: "table-wrap" }, [lt]));
    }
    if (!R.rest) ivBox.hidden = !diff.length;

    renderMineOptions();
    setResultTab("grid");
    $("result-error").textContent = "";
    $("kakao-result").hidden = true;
  }

  // 2연속 차이 (ⓗ, 재편성은 ⓗ′) — 자기 점검이 다시 센 값
  function fairGap(R) {
    var it = R.check.items.filter(function (x) { return x.code === "ⓗ" || x.code === "ⓗ′"; })[0];
    return it ? it.gap : 0;
  }

  // 규칙 점검 (8.3): 통과면 한 줄만(펼치지 않음), 위반이 있으면 위반한 것만 쉬운 말로. 항목 전체는 Excel의 '앱 자기 점검'에 있다
  var CHECK_TEXT = { "ⓐ": "같은 시간에 두 번 들어간 사람", "ⓑ": "쉬지 못하고 이어서 뛰는 사람", "ⓒ": "같은 파트너를 다시 만나는 팀", "ⓓ": "경기 수가 맞지 않는 사람",
    "ⓔ": "경기 종류가 맞지 않는 경기", "ⓕ": "두 팀의 급수가 맞지 않는 경기", "ⓖ": "오기 전이나 간 뒤의 경기", "ⓗ": "이어서 뛰는 횟수가 고르지 않음", "ⓘ": "이미 진행된 경기가 바뀜" };

  // checker.js의 상세 → 화면 글: 몫·급수 합 숫자는 빼고, "#5"는 그 경기의 시각·코트로
  function checkDetail(R, it) {
    return it.detail.replace(/, 몫 [\d.]+/g, "").replace(/(\d\d:\d\d)\|(\d+)\|([^|]+)\|([^|]+)\|[^,|]+/g, "$1 코트 $2 $3 : $4").replace(/#(\d+)(\([^)]*\))?/g, function (all, no) {
      var r = R.rows[Number(no) - 1];
      return r ? r.time + " 코트 " + r.court : all;
    });
  }

  function renderCheck(R) {
    var chk = $("result-check");
    clear(chk);
    if (R.check.total === 0) { chk.appendChild(el("p", { class: "check-ok" }, [el("b", { text: "✓ 규칙 점검 통과" })])); return; }
    chk.appendChild(el("p", null, [el("b", { class: "fail-text", text: "규칙 점검: 위반 " + R.check.total + "건 — 이 대진표는 쓰지 마세요" })]));
    var ul = el("ul", { class: "warn-lines" });
    R.check.items.filter(function (it) { return it.count > 0; }).forEach(function (it) {
      ul.appendChild(el("li", { text: CHECK_TEXT[it.code.charAt(0)] + " (" + it.count + "건): " + checkDetail(R, it) }));
    });
    chk.appendChild(ul);
  }

  function renderGrid(box, R, day) {
    var s = R.settings, score = {};
    if (day) day.games.forEach(function (g) { if (Stats.hasScore(g)) score[g[0] + ":" + g[1]] = [g[7], g[8]]; });
    clear(box);
    var t = el("table", { class: "grid" });
    var head = el("tr", null, [el("th", { text: "시간" })]);
    for (var c = 1; c <= s.courts; c++) head.appendChild(el("th", { text: "코트 " + c }));
    t.appendChild(head);
    var bySlot = {};
    R.rows.forEach(function (r) { bySlot[r.slot + ":" + r.court] = r; });
    for (var slot = 0; slot < R.S; slot++) {
      var done = R.rest && slot <= R.rest.T;   // 진행된 시간대 (Q2: 회색 + "진행됨")
      var th = el("th", { text: Scheduler.slotTime(s.start, s.minutes, slot) + "~" + Scheduler.slotTime(s.start, s.minutes, slot + 1) });
      if (done) th.appendChild(el("div", { class: "done-tag", text: "진행됨" }));
      var tr = el("tr", done ? { class: "fixed" } : null, [th]);
      if (!R.loads[slot]) {
        // D3: 경기가 하나도 없는 시간대는 줄 전체에 한 문구
        tr.appendChild(el("td", { class: "noslot", colspan: String(s.courts), text: "이 시간에는 경기 없음" }));
      } else {
        for (c = 1; c <= s.courts; c++) {
          var m = bySlot[slot + ":" + c], sc = m && score[slot + ":" + c];
          if (m) {
            tr.appendChild(el("td", { class: "match t-" + m.type }, [
              el("div", { class: "kind", text: m.type }),
              el("div", { class: sc && sc[0] > sc[1] ? "win" : "", text: m.show1.join(" · ") }),
              el("div", { class: sc ? "vs score" : "vs", text: sc ? sc[0] + " : " + sc[1] : "vs" }),
              el("div", { class: sc && sc[1] > sc[0] ? "win" : "", text: m.show2.join(" · ") })
            ]));
          } else {
            tr.appendChild(el("td", { class: "empty", text: "(빈 코트)" }));
          }
        }
      }
      t.appendChild(tr);
    }
    box.appendChild(t);
    var legend = el("div", { class: "legend" });
    ["남복", "여복", "혼복"].forEach(function (k) {
      var cls = { "남복": "--men", "여복": "--women", "혼복": "--mixed" }[k];
      var span = el("span", { text: k });
      span.style.background = "var(" + cls + ")";
      legend.appendChild(span);
    });
    box.appendChild(legend);
  }

  function renderMineOptions() {
    var R = state.result;
    var sel = $("mine-name");
    clear(sel);
    sel.appendChild(el("option", { value: "", text: "이름을 고르세요" }));
    R.roster.forEach(function (p) { sel.appendChild(el("option", { value: p.name, text: p.name })); });
    clear($("mine-list"));
  }

  function renderMine(name) {
    var R = state.result;
    var s = R.settings;
    var box = $("mine-list");
    clear(box);
    if (!name) return;
    var p = R.byName[name];
    var mine = R.rows.filter(function (r) { return r.t1.indexOf(name) >= 0 || r.t2.indexOf(name) >= 0; });
    box.appendChild(el("p", null, [el("b", { text: name }), " 님은 " + mine.length + "경기입니다." + (p.doubles ? " (2연속 " + p.doubles + "회)" : "")]));
    if (R.rest) box.appendChild(el("p", { class: "late-line", text: "지금까지 " + p.g0 + "경기 + 남은 " + p.r + "경기 = 하루 " + (p.g0 + p.r) + "경기" +
      (p.change !== "same" ? " · " + CHANGE_LABEL[p.change === "absent-played" ? "absent" : p.change] : "") }));
    if (p.late || p.early) box.appendChild(el("p", { class: "late-line", text: "참여 " + intervalLabel(s, p.f, p.l) + " (참가 " + p.arrivalShown + " · 퇴장 " + p.leaveShown + ")" }));
    var t = el("table");
    t.appendChild(el("tr", null, ["시간", "코트", "파트너", "상대", "종류"].map(function (h) { return el("th", { text: h }); })));
    mine.forEach(function (r) {
      var myTeam = r.t1.indexOf(name) >= 0 ? r.t1 : r.t2;
      var other = myTeam === r.t1 ? r.show2 : r.show1;
      var partner = myTeam.filter(function (x) { return x !== name; })[0];
      var timeCell = el("td", null, [r.time]);
      if (p.slots[r.slot - 1] || p.slots[r.slot + 1]) timeCell.appendChild(el("span", { class: "dbl", text: "연속" }));   // 2연속인 경기
      var done = R.rest && r.slot <= R.rest.T;
      if (done) timeCell.appendChild(el("span", { class: "done-tag", text: "진행됨" }));
      t.appendChild(el("tr", done ? { class: "fixed" } : null, [
        timeCell, el("td", { text: String(r.court) }),
        el("td", { text: partner }), el("td", { text: other.join(" · ") }), el("td", { text: r.type })
      ]));
    });
    box.appendChild(el("div", { class: "table-wrap" }, [t]));
  }

  function setResultTab(tab) {
    state.rtab = tab;
    if (!state.result) return;
    if (tab === "grid") renderGrid($("rtab-grid"), state.result, dayOfResult(state.result));
    if (tab === "score") renderResultScores();
    else clear($("rtab-score"));
    document.querySelectorAll("[data-rtab]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-rtab") === tab);
    });
    $("rtab-grid").hidden = tab !== "grid";
    $("rtab-mine").hidden = tab !== "mine";
    $("rtab-score").hidden = tab !== "score";
  }

  // ── 하루 기록과 점수 입력 (개정 18, 8.2.1–8.2.2, _work\plan_w2_2.md 3.2–3.3) ─────────
  function plainSettings(s) { return { start: s.start, end: s.end, minutes: s.minutes, courts: s.courts, maxGames: s.maxGames || null }; }
  function plainPeople(roster, s, guests) {
    return roster.map(function (p) {
      return [p.name, p.gender, p.grade, !p.arrival || p.arrival === s.start ? "" : p.arrival, !p.leave || p.leave === s.end ? "" : p.leave, guests.indexOf(p.name) >= 0 ? 1 : 0];
    });
  }

  // 결과 → 하루 기록 (점수 없이)
  function recordOf(R) {
    var no = {};
    R.roster.forEach(function (p, i) { no[p.name] = i; });
    return { date: R.settings.date, seed: String(R.seed), version: R.version, settings: plainSettings(R.settings), rest: R.rest ? { n: R.rest.n, T: R.rest.T } : null,
      people: plainPeople(R.roster, R.settings, R.info ? R.info.guests : []),
      games: R.rows.map(function (r) { return [r.slot, r.court, r.type].concat(r.t1.concat(r.t2).map(function (n) { return no[n]; }), [null, null]); }) };
  }

  // 기록이 이 명단·설정·번호·앱 버전으로 만든 (재편성하지 않은) 대진인지. 게스트 표시만 다른 것은 같은 대진
  function sameInput(day, roster, s, seed) {
    var five = function (list) { return JSON.stringify(list.map(function (p) { return p.slice(0, 5); })); };
    return !day.rest && day.seed === seed && day.version === Scheduler.SCHEDULER_VERSION &&
      JSON.stringify(plainSettings(day.settings)) === JSON.stringify(plainSettings(s)) && five(day.people) === five(plainPeople(roster, s, []));
  }

  // 화면의 대진과 저장된 기록이 같은 대진일 때만 그날 기록 (다른 창에서 새로 만들었거나 보기만 하는 대진이면 null)
  function dayOfResult(R) {
    var d = R && state.groupId ? Store.day(state.groupId, R.settings.date) : null;
    return d && d.seed === String(R.seed) && JSON.stringify(plainSettings(d.settings)) === JSON.stringify(plainSettings(R.settings)) && Store.sameGames(d, R.rows) ? d : null;
  }

  // 지금 결과를 그날 기록으로. scores: 옮겨 적을 점수 (네 사람이 같은 경기에만 붙는다)
  function recordResult(scores) {
    var d = recordOf(state.result), old = Store.day(state.groupId, d.date);
    Store.putScores(d, scores);
    if (JSON.stringify(d) !== JSON.stringify(old)) report(Store.saveDay(state.groupId, d));
  }

  // 오늘 대진에 기록이 없으면(W2-1b에서 만든 대진) 만든다
  function ensureRecord(td) {
    var info = td.current.info;
    if (info && Store.byId(info.groupId) && !Store.day(info.groupId, td.date)) report(Store.saveDay(info.groupId, recordOf(resultFromToday(td))));
  }

  function renderResultScores() {
    var R = state.result, box = $("rtab-score"), day = dayOfResult(R);
    clear(box);
    if (day) { renderScores(box, state.groupId, day, R); return; }
    box.appendChild(el("p", { class: "hint", text: !state.groupId ? "모임이 없는 대진이라 점수를 넣을 수 없습니다." :
      Store.day(state.groupId, R.settings.date) ? "저장된 기록과 다른 대진입니다. 점수는 저장된 기록에만 넣을 수 있습니다." : "기록으로 저장하지 않은 대진입니다. 보기만 할 수 있습니다." }));
  }

  /*
   * 경기마다 점수 칸 두 개. 두 칸이 차고 서로 다르면 치는 즉시 저장하고, 아니면 점수 없음(저장된 것도 지움, Q7).
   * 치는 동안 목록을 다시 그리지 않는다 — 그 줄과 위쪽 숫자만 바꾼다(초점·키보드·화면 위치 유지). ⚠는 줄 머리에 두어 높이가 변하지 않게
   */
  function renderScores(box, gid, day, R) {
    var count = el("p", { class: "score-count", role: "status" }), inputs = [], lines = [], lastTime = null;
    box.appendChild(count);
    if (IN_KAKAO) box.appendChild(el("p", { class: "hint", text: "카톡 안에서 넣은 점수는 삼성 인터넷·Chrome에는 보이지 않습니다" }));
    function paintCount() { count.textContent = "점수 입력 " + lines.filter(function (x) { return x.saved; }).length + " / " + lines.length + "경기"; }

    R.rows.forEach(function (r, i) {
      var g = day.games[i], x = { r: r, saved: Stats.hasScore(g) ? [g[7], g[8]] : null, failed: false };
      if (r.time !== lastTime) { box.appendChild(el("h3", { class: "score-time", text: r.time })); lastTime = r.time; }
      x.note = el("span", { class: "score-note" });
      x.names = [r.show1, r.show2].map(function (t) { return el("div", { class: "score-team" }, t.map(function (n) { return el("span", { text: n }); })); });
      x.inputs = [0, 1].map(function (k) {
        var inp = el("input", { type: "text", inputmode: "numeric", pattern: "[0-9]*", maxlength: "2", autocomplete: "off", enterkeyhint: "next", class: "score",
          "aria-label": r.time + " 코트 " + r.court + " " + (k ? r.show2 : r.show1).join("·") + " 점수" });
        inp.value = x.saved ? String(x.saved[k]) : "";
        inp.addEventListener("focus", function () { inp.select(); showScore(inp); });
        inp.addEventListener("click", function () { inp.select(); });
        inp.addEventListener("input", function () {
          var v = inp.value.replace(/\D/g, "").slice(0, 2);
          if (v !== inp.value) inp.value = v;
          commit(x, false);
          if (v.length === 2 && !x.same) { var n = inputs[inputs.indexOf(inp) + 1]; if (n && n.value === "") n.focus(); }
        });
        inp.addEventListener("blur", function () { if (inp.value !== "") inp.value = String(Number(inp.value)); commit(x, true); });
        inp.addEventListener("keydown", function (e) {
          if (e.key !== "Enter") return;
          e.preventDefault();
          var n = inputs[inputs.indexOf(inp) + 1];
          if (n) n.focus(); else inp.blur();
        });
        inputs.push(inp);
        return inp;
      });
      lines.push(x);
      box.appendChild(el("div", { class: "score-line", "data-no": String(r.no) }, [
        el("p", { class: "score-head" }, ["코트 " + r.court + " · " + r.type, x.note]),
        el("div", { class: "score-row" }, [x.names[0], x.inputs[0], el("span", { class: "score-colon", text: ":" }), x.inputs[1], x.names[1]])
      ]));
      paint(x);
    });
    paintCount();

    // left: 칸을 떠남 — 같은 점수 ⚠는 두 자리를 다 쳤거나 칸을 떠날 때만 (21:2 → 21:21 → … 치는 중에 깜박이지 않게)
    function commit(x, left) {
      var v = x.inputs.map(function (i) { return i.value; }), full = v[0] !== "" && v[1] !== "";
      var a = Number(v[0]), b = Number(v[1]), want = full && a !== b ? [a, b] : null;
      if (String(want) !== String(x.saved)) {
        var res = Store.setScore(gid, day.date, x.r.slot, x.r.court, x.r.t1.concat(x.r.t2), want ? a : null, want ? b : null);
        x.failed = !report(res);
        if (res.ok) x.saved = want;
      } else x.failed = false;
      if (!full || a !== b) x.same = false;
      else if (left || (v[0].length === 2 && v[1].length === 2)) x.same = true;
      paint(x);
      paintCount();
    }
    function paint(x) {
      x.note.textContent = x.failed ? "저장 안 됨" : x.same ? "⚠ 같은 점수" : "";
      x.names[0].classList.toggle("win", !!x.saved && x.saved[0] > x.saved[1]);
      x.names[1].classList.toggle("win", !!x.saved && x.saved[1] > x.saved[0]);
    }
  }

  // 누른 점수 줄이 키보드나 위에 붙은 숫자 줄에 가려졌을 때만 보이는 만큼 움직인다. 키보드가 창 높이를 줄이지 않는 브라우저도 있어 실제로 보이는 높이를 쓴다
  function showScore(inp) {
    var vv = window.visualViewport, top = vv ? vv.offsetTop : 0, bottom = top + (vv ? vv.height : window.innerHeight);
    var line = inp.parentNode.parentNode, r = line.getBoundingClientRect(), head = line.parentNode.querySelector(".score-count").offsetHeight;
    var over = r.top < top + head + 4 ? r.top - top - head - 4 : Math.max(0, r.bottom + 8 - bottom);
    if (over) window.scrollBy(0, over);
  }
  function onViewResize() {
    var a = document.activeElement;
    if (a && a.classList.contains("score")) showScore(a);
  }

  // ── 하루 통계 (8.2.3): ④ [오늘 통계], 지난 기록의 [이 날 통계] ─────────────
  var dv = null;            // {gid, date, from: "result" | "past", tab}

  function openDay(gid, date, from) { dv = { gid: gid, date: date, from: from, tab: Stats.ALL }; renderDay(); show("day"); }

  // 탭 줄. key: 단추에 붙일 data- 이름
  function tabBar(values, on, key, pick) {
    return el("div", { class: "tabs", role: "tablist" }, values.map(function (v) {
      var x = Array.isArray(v) ? v : [v, v], attrs = { type: "button", role: "tab", class: x[0] === on ? "active" : "", text: x[1], "aria-selected": x[0] === on ? "true" : "false" };
      attrs["data-" + key] = x[0];
      var b = el("button", attrs);
      b.addEventListener("click", function () { keepScroll(function () { pick(x[0]); }); });
      return b;
    }));
  }

  function renderDay() {
    var box = $("day-body"), day = Store.day(dv.gid, dv.date), g = Store.byId(dv.gid);
    clear(box);
    if (!day || !g) return;
    var title = day.date === todayStr() ? "오늘 통계" : "하루 통계", rows = Stats.dayRows(day, dv.tab);
    var base = "입력 " + Stats.scoredCount(day) + " / " + day.games.length + "경기 기준";
    box.appendChild(el("h2", { class: "view-title", text: title }));
    box.appendChild(el("p", { text: g.name + " · " + dateLabel(day.date) }));
    box.appendChild(el("p", { class: "summary-line", text: base }));
    box.appendChild(tabBar(Stats.dayTabs(day), dv.tab, "grade", function (t) { dv.tab = t; renderDay(); }));
    var t = el("table", { class: "stats-table" });
    t.appendChild(el("tr", null, ["순위", "이름", "급수", "경기", "승", "패", "승률", "득점", "실점", "득실차"].map(function (h) { return el("th", { text: h }); })));
    rows.forEach(function (x) {
      var name = el("td", { class: "left" }, [x.name].concat(x.guest ? [el("span", { class: "tag", text: "게스트" })] : []));
      t.appendChild(el("tr", null, [el("td", { text: x.rank === null ? "–" : String(x.rank) }), name].concat(
        [x.grade, x.games, x.win, x.loss, Stats.pct(x), x.pf, x.pa, Stats.signed(x.diff)].map(function (v) { return el("td", { text: String(v) }); }))));
    });
    box.appendChild(rows.length ? el("div", { class: "table-wrap" }, [t]) : el("p", { class: "hint", text: "이 급수의 참가자가 없습니다." }));
    var err = el("p", { class: "error" }), note = el("div");
    var img = el("button", { type: "button", class: "primary", "data-act": "day-image", text: "이미지 공유" });
    img.addEventListener("click", function () {
      sharePng(function () {
        return ScheduleImage.statsBlob({ title: title + " — " + dv.tab, sub: g.name + " · " + dateLabel(day.date), base: base,
          rows: rows.map(function (x) { return [x.rank === null ? "–" : String(x.rank), x.name + (x.guest ? " (게스트)" : ""), x.grade, x.games, x.win, x.loss, Stats.pct(x), Stats.signed(x.diff)].map(String); }) });
      }, "통계_" + Store.safeName(g.name) + "_" + day.date.replace(/-/g, "") + "_" + dv.tab + ".png", "배드민턴 통계", err, note);
    });
    var back = el("button", { type: "button", "data-act": "day-back", text: dv.from === "result" ? "결과로" : "지난 기록으로" });
    back.addEventListener("click", function () { if (dv.from === "result") show("result"); else show("past"); });
    box.appendChild(el("div", { class: "actions" }, [back, img]));
    box.appendChild(note);
    box.appendChild(err);
  }

  // ── 지난 기록 열기 (8.2.5): 점수 입력이 먼저, 재편성·새 번호·Excel은 없다 ───────────
  var pv = null;            // {gid, date, R, tab: "score" | "grid", ask: 0 | 1 | 2}

  function openPast(gid, date) {
    var d = Store.day(gid, date), g = Store.byId(gid);
    if (!d || !g) return;
    var R = makeResult({ settings: Object.assign({ date: d.date }, d.settings), seed: d.seed, version: d.version, meta: {}, rest: null,
      roster: d.people.map(function (p) { return { name: p[0], gender: p[1], grade: p[2], arrival: p[3], leave: p[4] }; }),
      rows: d.games.map(function (x) { var n = Store.gameNames(d, x); return { slot: x[0], court: x[1], type: x[2], t1: n.slice(0, 2), t2: n.slice(2) }; }) });
    R.rest = d.rest;                    // 회색 "진행됨" 표시에만 쓴다
    pv = { gid: gid, date: date, R: R, tab: "score", ask: 0 };
    renderPast();
    show("past");
  }

  function renderPast() {
    var box = $("past-body"), day = Store.day(pv.gid, pv.date), g = Store.byId(pv.gid);
    clear(box);
    if (!day || !g) return;
    box.appendChild(el("h2", { class: "view-title", text: "지난 기록 · " + dateLabel(day.date) }));
    box.appendChild(el("p", { text: g.name + " · 참가 " + day.people.length + "명 · 대진 번호 " + day.seed + (day.rest ? " · 재편성 " + day.rest.n + "회" : "") }));
    box.appendChild(tabBar([["score", "점수 입력"], ["grid", "전체 대진표"]], pv.tab, "ptab", function (t) { pv.tab = t; renderPast(); }));
    var body = el("div", pv.tab === "grid" ? { class: "table-wrap" } : null);
    box.appendChild(body);
    if (pv.tab === "grid") renderGrid(body, pv.R, day); else renderScores(body, pv.gid, day, pv.R);
    function button(text, act, fn, cls) { var b = el("button", { type: "button", "data-act": act, class: cls || "", text: text }); b.addEventListener("click", fn); return b; }
    function ask(n) { return function () { keepScroll(function () { pv.ask = n; renderPast(); }); }; }
    if (pv.ask) {
      var td = loadToday(), n = Stats.scoredCount(day), too = isTodayOf(td, pv.gid, pv.date);
      box.appendChild(el("div", { class: "warn-box", "data-box": "day-remove" }, pv.ask === 1 ? [
        el("p", null, [el("b", { text: dateLabel(day.date) + " 기록(" + day.games.length + "경기, 점수 " + n + "경기)을 지웁니다." }),
          " 모임 횟수와 통계에서 빠집니다." + (too ? " 이날의 오늘 대진도 함께 지워져 [진행 중 변경]을 할 수 없습니다." : "")]),
        el("div", { class: "row" }, [button("지우기로 계속", "day-remove-next", ask(2)), button("그만두기", "day-remove-no", ask(0))])
      ] : [
        el("p", null, [el("b", { text: "정말 지울까요? 이 기기에서는 되돌릴 수 없습니다." })]),
        el("div", { class: "row" }, [button(day.date + " 기록 지우기", "day-remove-yes", removePast), button("그만두기", "day-remove-no", ask(0))])
      ]));
    }
    box.appendChild(el("div", { class: "actions wrap" }, [
      button("목록으로", "past-back", function () { Club.openStats(true); }), button("이 날 통계", "past-day", function () { openDay(pv.gid, pv.date, "past"); }, "primary"),
      button("이 날 기록 지우기", "day-remove", ask(1))]));
  }

  function isTodayOf(td, gid, date) { return !!td && td.date === date && !!td.current.info && td.current.info.groupId === gid; }

  function removePast() {
    if (!report(Store.removeDay(pv.gid, pv.date))) return;
    if (isTodayOf(loadToday(), pv.gid, pv.date)) { try { window.localStorage.removeItem(TODAY_KEY); } catch (e) { /* 방금 쓴 저장소 */ } }
    if (isTodayOf(state.today, pv.gid, pv.date)) state.today = null;
    if (state.result && state.groupId === pv.gid && state.result.settings.date === pv.date) state.result = null;   // 화면에 남은 그날 대진도
    Club.openStats(true);
  }

  // ── 진행 중 재편성 (6.8, 8.1, plan_w7.md 2.9) ─────────────────────
  function fracNum(x) { return x && x.d ? x.n / x.d : 0; }

  // Excel에 보일 때만 약분 (계산은 scheduler.js의 분자/분모 그대로)
  function fracText(x) {
    if (!x || !x.d) return "-";
    var a = Math.abs(x.n), b = x.d;
    while (b) { var t = a % b; a = b; b = t; }
    var g = a || 1;
    return (x.n / g) + "/" + (x.d / g);
  }

  // 바탕 대진(이름 행)에서 사람별 하루 경기 수
  function gamesOfRows(rows) {
    var g = {};
    rows.forEach(function (r) { r.t1.concat(r.t2).forEach(function (x) { g[x] = (g[x] || 0) + 1; }); });
    return g;
  }

  /*
   * 미리보기의 동점 표시 (8.1 개정 11, plan_w7b 3.4): 같은 소수점 묶음 중 일부만 ⌈ρ⌉를 받으면 누가 받을지는 대진을 만들 때
   * 정해지므로 그 묶음은 "⌊ρ⌋ 또는 ⌈ρ⌉". 돌려주는 값: 사람마다 null 또는 [⌊ρ⌋, ⌈ρ⌉]
   */
  function tieRanges(rho, r) {
    var groups = {};
    rho.forEach(function (v, i) {
      var lo = Math.floor(v + 1e-9), fr = v - lo;
      if (fr < 1e-9) return;
      var key = Math.round(fr * 1e6);
      (groups[key] = groups[key] || []).push(i);
    });
    var out = rho.map(function () { return null; });
    Object.keys(groups).forEach(function (k) {
      var g = groups[k];
      var got = g.filter(function (i) { return r[i] > Math.floor(rho[i] + 1e-9); }).length;
      if (got > 0 && got < g.length) g.forEach(function (i) { var lo = Math.floor(rho[i] + 1e-9); out[i] = [lo, lo + 1]; });
    });
    return out;
  }

  /*
   * 사람별 "지금까지 + 남은 = 하루 합계" 표 (8.1-3). 변동이 있는 사람 → 남은 경기 0인 사람 → 나머지.
   * 개정 11: 기본은 변동을 입력한 사람 + 하루 합계가 바탕(baseGames)과 달라진(달라질 수 있는) 사람만, [전체 보기]로 모두.
   * 개정 12: view({showAll})를 주면 고른 보기를 거기에 둔다 — 입력 중 미리보기를 다시 그려도 보기가 유지되게(결함 고침)
   * 개정 13 (W7c 1절 (나)): [바뀐 사람만]은 변동을 넣은 사람 + "또는" 범위 **전체가** 바탕과 다른 사람. 범위 안에 바탕 값이 든 사람은
   * 빼고 표 아래 "N명은 한 경기 달라질 수 있습니다" 한 줄. 결과 표는 alt가 없으므로(정수) 실제로 하루 합계가 달라진 사람
   * people: [{name, change, g0, r, alt: null | [lo, hi]}]
   */
  function restTable(people, baseGames, view) {
    var order = people.slice().sort(function (a, b) {
      var ka = a.change !== "same" ? 0 : (a.r === 0 ? 1 : 2), kb = b.change !== "same" ? 0 : (b.r === 0 ? 1 : 2);
      return (ka - kb) || cmpName(a.name, b.name);
    });
    function totals(p) { return p.alt ? [p.g0 + p.alt[0], p.g0 + p.alt[1]] : [p.g0 + p.r]; }
    function changed(p) {
      var b = baseGames[p.name] || 0;
      return p.change !== "same" || totals(p).every(function (v) { return v !== b; });
    }
    function maybe(p) {
      var b = baseGames[p.name] || 0;
      return !changed(p) && totals(p).some(function (v) { return v !== b; });
    }
    var maybeN = order.filter(maybe).length;
    var wrap = el("div", { class: "rest-people-box" });
    view = view || { showAll: false };
    function draw() {
      clear(wrap);
      var showAll = !!view.showAll;
      var list = showAll ? order : order.filter(changed);
      var btn = el("button", { type: "button", class: "subtle rest-toggle", text: showAll ? "바뀐 사람만" : "전체 보기 (" + order.length + "명)" });
      btn.addEventListener("click", function () { keepScroll(function () { view.showAll = !showAll; draw(); }); });
      if (!list.length) {
        wrap.appendChild(el("p", { class: "rest-none", text: "경기 수가 바뀐 사람이 없습니다." }));
      } else {
        var t = el("table", { class: "rest-people" });
        t.appendChild(el("tr", null, ["이름", "변동", "지금까지", "남은", "하루 합계"].map(function (h) { return el("th", { text: h }); })));
        list.forEach(function (p) {
          var ch = p.change === "absent-played" ? "불참(지난 경기 그대로)" : CHANGE_LABEL[p.change] || "그대로";
          var rTxt = p.alt ? p.alt[0] + " 또는 " + p.alt[1] + "경기" : p.r + "경기";
          var dTxt = p.alt ? (p.g0 + p.alt[0]) + " 또는 " + (p.g0 + p.alt[1]) + "경기" : (p.g0 + p.r) + "경기";
          t.appendChild(el("tr", p.change !== "same" ? { class: "changed" } : null,
            [p.name, ch, p.g0 + "경기", rTxt, dTxt].map(function (v) { return el("td", { text: String(v) }); })));
        });
        wrap.appendChild(el("div", { class: "table-wrap" }, [t]));
      }
      if (!showAll && maybeN) wrap.appendChild(el("p", { class: "rest-maybe", text: maybeN + "명은 한 경기 달라질 수 있습니다" }));
      if (!showAll) wrap.appendChild(el("p", { class: "hint", text: "변동을 넣은 사람과 하루 경기 수가 바탕 대진과 확실히 달라지는 사람만 보입니다." }));
      wrap.appendChild(el("div", { class: "row" }, [btn]));
      if (people.some(function (p) { return p.alt; })) wrap.appendChild(el("p", { class: "hint", text: "‘또는’은 대진을 만들 때 정해집니다." }));
    }
    draw();
    return wrap;
  }

  // 다시 그려도 화면 위치가 그대로이게 (8.1 개정 11: 상태를 바꾸면 맨 위로 튀던 문제)
  function keepScroll(fn) {
    var y = window.scrollY;
    fn();
    if (window.scrollY !== y) window.scrollTo(0, y);
  }

  // 누른 것(get이 돌려주는 요소)이 화면의 같은 자리에 있게. 위쪽에 열려 있던 카드가 닫혀 밀릴 때만 스크롤을 그만큼 맞춘다
  function holdPos(get, fn) {
    var n = get(), y = window.scrollY, top = n ? n.getBoundingClientRect().top : 0;
    fn();
    var m = n && get();
    if (!m) { if (window.scrollY !== y) window.scrollTo(0, y); return; }
    var d = m.getBoundingClientRect().top - top;
    if (Math.abs(d) > 0.5) window.scrollBy(0, d);
  }

  function focusNoScroll(node) {
    try { node.focus({ preventScroll: true }); } catch (e) { node.focus(); }
  }

  function cmpName(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

  // [진행 중 변경]을 쓸 수 있는지 (2절: 이 기기에서 만든 대진만)
  function restLock() {
    if (!state.result) return "대진표가 없습니다.";
    if (isStale()) return "명단·설정이 바뀌어 지금 대진과 맞지 않습니다. [다시 만들기]를 누르거나 원래대로 돌려 주세요.";
    if (state.running) return "대진을 찾는 중입니다.";
    return "";
  }

  function refreshResultButtons() {
    var R = state.result;
    if (!R) return;
    $("result-undo").hidden = !R.rest;
    $("result-again").textContent = R.rest ? "같은 변동, 새 번호로 다시 짜기" : "다시 만들기 (새 번호)";
    var why = restLock();
    $("result-rest").disabled = !!why;
    $("result-rest-msg").textContent = why && R ? why : "";
  }

  // 진행 중 변경 화면이 바탕으로 보는 결과 (보통은 지금 결과, "같은 변동으로 다시 짜기"는 마지막 회차의 바탕)
  var restViewBase = null;
  function viewBase() { return restViewBase || state.result; }

  function renderRestView(R) { restViewBase = R; renderRest(); }

  // 바탕 = 지금 결과 자체 (6.8.1)
  function restBase() {
    var R = viewBase();
    return { roster: plainRoster(R.roster), rows: plainRows(R.rows), seed: R.seed };
  }

  function nowMinutes() {
    if (window.__W7_NOW__) return window.__W7_NOW__;      // 시험용으로 시각을 정할 수 있게 (시험 페이지만 씀)
    var d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  }

  // 2.3 기준 시간대 기본값. "" = 기본값 없음(날짜가 오늘이 아님), -1 = 시작 전
  function defaultT(s, minT) {
    if (s.date !== todayStr()) return "";
    var st = Scheduler.parseHM(s.start), S = Scheduler.slots(s).S, now = nowMinutes();
    var T;
    if (now < st) T = -1;
    else T = Math.min(S - 1, Math.floor((now - st) / s.minutes));
    return Math.max(T, minT);
  }

  function enterRest() {
    var why = restLock();
    if (why) { $("result-rest-msg").textContent = why; return; }
    var R = state.result, s = R.settings;
    var minT = R.rest ? R.rest.T : -1;                    // Q14: 직전 회차의 T보다 앞은 고를 수 없음
    restViewBase = null;
    state.restForm = newRestForm(defaultT(s, minT), minT);
    $("rest-seed").value = "";
    $("rest-fail").hidden = true;
    $("rest-status").hidden = true;
    renderRest();
    show("rest");
  }

  function newRestForm(T, minT) {
    return { T: T, minT: minT, edits: {}, newcomers: [], open: null, picker: false, filter: "", seed: "", showAll: false };
  }

  function restT() { var v = state.restForm.T; return v === "" ? null : Number(v); }

  // 기준 시간대 버튼을 누름 (개정 12: 풀다운 대신 버튼 줄)
  function setRestT(v) {
    var F = state.restForm;
    F.T = v === "" ? "" : Number(v);
    // 기준이 바뀌면 조건에 안 맞게 된 값을 고친다: 지난 경기가 생긴 사람의 참가는 원래대로, 바꾼 시각이 새 항목보다 앞이면 첫 값으로
    var g = playedUntil(restT());
    var S = viewBase().S, s = viewBase().settings, T = restT(), who = rosterByName(viewBase());
    Object.keys(F.edits).forEach(function (n) {
      var e = F.edits[n], b = baseTimes(who[n].p, s);
      if (T === null || T < 0 || T >= S - 1) return;
      var first = Scheduler.slotTime(s.start, s.minutes, T + 1);
      if (g[n] > 0) e.arrival = b.arrival;
      ["arrival", "leave"].forEach(function (k) {
        if (Scheduler.parseHM(e[k]) !== Scheduler.parseHM(b[k]) && Scheduler.parseHM(e[k]) < Scheduler.parseHM(first)) e[k] = first;
      });
    });
    F.newcomers.forEach(function (nc) {
      if (T === null || T < 0 || T >= S - 1) return;
      var first = Scheduler.slotTime(s.start, s.minutes, T + 1);
      if (!nc.arrival || Scheduler.parseHM(nc.arrival) < Scheduler.parseHM(first)) nc.arrival = first;
    });
    keepScroll(function () {
      renderRest();
      // 다시 그린 기준 버튼 줄에서 누른 버튼에 초점을 돌려준다 (화면은 움직이지 않게)
      var on = $("rest-T").querySelector("button.choice.on");
      if (on) focusNoScroll(on);
    });
  }

  function slotLabel(s, t) {
    return Scheduler.slotTime(s.start, s.minutes, t) + " 경기 중 (" + Scheduler.slotTime(s.start, s.minutes, t) + "–" + Scheduler.slotTime(s.start, s.minutes, t + 1) + ")";
  }

  function renderRest() {
    var R = viewBase(), s = R.settings, F = state.restForm, S = R.S;
    // 1. 기준 시간대: 버튼 줄 (개정 12). 버튼에는 시작 시각만, 고른 시간대는 아래 한 줄에 풀어 쓴다
    var box = $("rest-T");
    var opts = [];
    if (F.minT < 0) opts.push({ value: "-1", text: "시작 전" });
    for (var t = Math.max(0, F.minT); t < S; t++) opts.push({ value: String(t), text: Scheduler.slotTime(s.start, s.minutes, t), label: slotLabel(s, t) });
    clear(box);
    box.appendChild(choiceButtons(opts, String(F.T), setRestT, "기준 시간대"));
    var T = restT();
    $("rest-T-label").textContent = T === null ? "기준 시간을 고르세요 (지금 하고 있는 경기의 시작 시각)" :
      T < 0 ? "시작 전" : slotLabel(s, T) + " — 이 경기까지는 그대로 둡니다";
    $("rest-round").textContent = R.rest ? "이번이 " + (R.rest.n + 1) + "번째 변경입니다 (직전 기준 " + Scheduler.slotTime(s.start, s.minutes, R.rest.T) + ")." : "";
    renderRestGrid();
    renderRestInput();
    renderRestPreview();
  }

  // 고정되는 시간대를 작은 격자에서 회색으로 (8.1-1)
  function renderRestGrid() {
    var R = viewBase(), s = R.settings, T = restT();
    var box = $("rest-grid");
    clear(box);
    var tbl = el("table", { class: "grid mini" });
    var bySlot = {};
    R.rows.forEach(function (r) { (bySlot[r.slot] = bySlot[r.slot] || []).push(r); });
    for (var slot = 0; slot < R.S; slot++) {
      var fixed = T !== null && slot <= T;
      var cells = (bySlot[slot] || []).map(function (r) { return r.show1.concat(r.show2).join(", "); });
      tbl.appendChild(el("tr", fixed ? { class: "fixed" } : null, [
        el("th", { text: Scheduler.slotTime(s.start, s.minutes, slot) }),
        el("td", { class: "left", text: (fixed ? "진행됨 · " : "") + (cells.length ? cells.join(" / ") : "경기 없음") })
      ]));
    }
    box.appendChild(tbl);
  }

  // 0…T에 뛴 경기 수
  function playedUntil(T) {
    var R = viewBase(), g = {};
    R.roster.forEach(function (p) { g[p.name] = 0; });
    if (T === null) return g;
    R.rows.forEach(function (r) { if (r.slot <= T) r.t1.concat(r.t2).forEach(function (x) { g[x] += 1; }); });
    return g;
  }

  /*
   * 사람 카드의 시각 버튼 (8.1 개정 13, 6.8.2): arrival = t_(T+1)…t_(S−1), leave = t_(T+1)("지금 끝나고")…t_(S−1) + "끝까지"(값 = 종료 시각).
   * orig(원래 값)가 항목에 없으면 시각 순서대로 끼워 넣고, 원래 값 버튼에는 "(원래)"를 붙인다. orig가 없으면(새로 온 사람) 표시 없음
   */
  function cardTimeOptions(kind, s, T, S, orig) {
    var out = [];
    for (var k = T + 1; k < S; k++) {
      var v = Scheduler.slotTime(s.start, s.minutes, k);
      out.push({ value: v, text: v + (kind === "leave" && k === T + 1 ? " 지금 끝나고" : "") });
    }
    if (kind === "leave") out.push({ value: s.end, text: "끝까지" });
    if (orig) {
      var om = Scheduler.parseHM(orig);
      var hit = out.filter(function (o) { return Scheduler.parseHM(o.value) === om; })[0];
      if (!hit) {
        hit = { value: orig, text: orig };
        var at = 0;
        while (at < out.length && Scheduler.parseHM(out[at].value) < om) at++;
        out.splice(at, 0, hit);
      }
      hit.text += "(원래)";
    }
    return out;
  }

  /*
   * 누름 버튼 줄 (8.1 개정 12: 휴대폰 선택 목록 창에 붙는 (이전, 다음) 버튼이 불편해 <select> 대신 씀).
   * opts: [{value, text, disabled, label}]. 누르면 버튼을 지우지 않고 고른 표시만 바꾼 뒤 onPick(value) —
   * 누른 버튼이 그대로 있어 초점·화면 위치가 움직이지 않는다(개정 11의 스크롤 원칙). 흐린 버튼은 누를 수 없다
   */
  function choiceButtons(opts, value, onPick, label) {
    var box = el("div", { class: "choices", role: "group" });
    if (label) box.setAttribute("aria-label", label);
    var btns = opts.map(function (o) {
      var b = el("button", { type: "button", class: "choice", "data-value": o.value, text: o.text });
      if (o.label) b.setAttribute("aria-label", o.label);
      if (o.disabled) b.disabled = true;
      b.addEventListener("click", function () {
        if (b.disabled) return;
        mark(o.value);
        onPick(o.value);
      });
      box.appendChild(b);
      return b;
    });
    function mark(v) {
      btns.forEach(function (b) {
        var on = b.getAttribute("data-value") === v;
        b.className = on ? "choice on" : "choice";
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
    }
    mark(value);
    return box;
  }

  /*
   * 2. 변동 (8.1 개정 13): 이름 칸 → 이름 버튼 → 사람 카드, 아래에 "변동 N명" 요약.
   * 화면 입력 F.edits[이름] = {absent, arrival, leave}(그 사람의 지금 값, 처음엔 원래 값), F.newcomers = [{name, gender, grade, arrival, leave}].
   * F.open = 열린 카드 {name} 또는 {nc: 새로 온 사람}, F.picker = 이름 버튼이 펼쳐졌는지, F.filter = 거르는 글자
   */
  function restInputOk() {
    var R = viewBase(), T = restT();
    return T !== null && T >= 0 && T < R.S - 1;
  }

  function rosterByName(R) {
    var m = {};
    R.roster.forEach(function (p, i) { m[p.name] = { p: p, x: R.people[i] }; });
    return m;
  }

  // 원래(바탕) 참가·퇴장 시각. "" = 정시·끝까지 → 시작·종료 시각으로 (같은 값끼리 비교되게)
  function baseTimes(p, s) { return { arrival: p.arrival || s.start, leave: p.leave || s.end }; }

  function editOf(F, p, s) {
    if (!F.edits[p.name]) { var b = baseTimes(p, s); F.edits[p.name] = { absent: false, arrival: b.arrival, leave: b.leave }; }
    return F.edits[p.name];
  }

  /*
   * 한 사람의 실제 변동 (8.1 개정 13: "바뀐 사람" = 원래 값과 실제로 다른 사람). 불참은 늘 다름(시각 변경은 무시),
   * 참가·퇴장은 원래 값과 다를 때만 — 눌렀다가 원래 값으로 돌아오면 변동이 아니다. 돌려주는 값: Scheduler 변동 목록 모양 [{kind, name, …}]
   */
  function personChanges(p, e, s) {
    if (!e) return [];
    if (e.absent) return [{ kind: "absent", name: p.name }];
    var b = baseTimes(p, s), out = [];
    if (Scheduler.parseHM(e.arrival) !== Scheduler.parseHM(b.arrival)) out.push({ kind: "arrival", name: p.name, arrival: e.arrival });
    if (Scheduler.parseHM(e.leave) !== Scheduler.parseHM(b.leave)) out.push({ kind: "leave", name: p.name, leave: e.leave });
    return out;
  }

  function renderRestInput() {
    var F = state.restForm;
    $("rest-name").setAttribute("aria-expanded", F.picker ? "true" : "false");
    $("rest-picker").hidden = !F.picker;
    if ($("rest-filter").value !== F.filter) $("rest-filter").value = F.filter;
    if (F.picker) renderRestNames();
    if (F.open && F.open.nc && F.newcomers.indexOf(F.open.nc) < 0) F.open = null;
    renderRestCard();
    refreshRestSum();
  }

  // 이름 버튼 (가나다순, 맨 앞 [＋ 새로 온 사람]). 이미 바꾼 사람은 주황 테두리. 글자를 치면 그 글자가 든 이름만
  function renderRestNames() {
    var R = viewBase(), s = R.settings, F = state.restForm;
    var box = $("rest-names");
    clear(box);
    var q = F.filter.trim();
    var add = el("button", { type: "button", class: "choice add", "data-add": "1", text: q ? "＋ 새로 온 사람 \"" + q + "\"" : "＋ 새로 온 사람" });
    if (!restInputOk()) add.disabled = true;
    add.addEventListener("click", function () { if (!add.disabled) addNewcomer(q); });
    box.appendChild(add);
    var items = R.roster.map(function (p) { return { name: p.name, marked: personChanges(p, F.edits[p.name], s).length > 0, open: { name: p.name } }; })
      .concat(F.newcomers.filter(function (nc) { return nc.name; }).map(function (nc) { return { name: nc.name, marked: true, open: { nc: nc }, isNew: true }; }));
    items.sort(function (a, b) { return cmpName(a.name, b.name); });
    items.filter(function (it) { return !q || it.name.indexOf(q) >= 0; }).forEach(function (it) {
      var b = el("button", { type: "button", class: "choice" + (it.marked ? " marked" : ""), "data-name": it.name, text: it.name });
      if (it.isNew) b.setAttribute("data-new", "1");
      b.addEventListener("click", function () { openCard(it.open); });
      box.appendChild(b);
    });
  }

  function toggleNames() {
    var F = state.restForm;
    keepScroll(function () {
      F.picker = !F.picker;
      if (F.picker) F.open = null;            // 이름 버튼을 펼치면 카드는 닫는다
      else F.filter = "";
      renderRestInput();
    });
  }

  // 카드 열기 (이름 버튼·[✎ 고치기]). 이름 버튼은 닫고 글자도 지운다. 화면 위치는 그대로, 카드가 화면 밖이면 그 카드만 보이게
  function openCard(open) {
    var F = state.restForm;
    keepScroll(function () {
      F.picker = false;
      F.filter = "";
      F.open = open;
      renderRestInput();
    });
    var card = $("rest-card"), r = card.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) card.scrollIntoView({ block: "nearest" });
  }

  // [＋ 새로 온 사람]: 친 글자를 이름으로. 이름을 안 쳤으면 카드의 이름 칸에 초점(이때만 키보드)
  function addNewcomer(name) {
    var R = viewBase(), s = R.settings, T = restT();
    var nc = { name: name, gender: "", grade: "", arrival: Scheduler.slotTime(s.start, s.minutes, T + 1), leave: "" };
    state.restForm.newcomers.push(nc);
    openCard({ nc: nc });
    if (!name) { var inp = $("rest-card").querySelector("input"); if (inp) focusNoScroll(inp); }
    keepScroll(renderRestPreview);
  }

  // 새로 온 사람의 이름 ⚠ (4절 규칙: 빈칸·중복). 성별·급수가 비었으면 함께
  function newcomerWarn(nc) {
    var R = viewBase(), msgs = [];
    if (!nc.name) msgs.push("이름을 넣어 주세요");
    else if (R.roster.some(function (p) { return p.name === nc.name; }) ||
      state.restForm.newcomers.some(function (o) { return o !== nc && o.name === nc.name; })) msgs.push("같은 이름이 있습니다. " + nc.name + "(1)처럼 구분해 주세요");
    if (!nc.gender || !nc.grade) msgs.push("성별·급수를 골라 주세요");
    return msgs;
  }

  /*
   * 사람 카드: 이름 · 지금까지, 성별·급수(기존 참가자는 잠금), 참가·퇴장 시각 버튼 줄, [불참], [원래대로]·[닫기].
   * 누르면 바로 반영하고 카드를 다시 그린 뒤 누른 버튼에 초점을 돌려준다(화면 위치 그대로 — 개정 11)
   */
  function renderRestCard() {
    var R = viewBase(), s = R.settings, F = state.restForm, T = restT(), S = R.S;
    var card = $("rest-card");
    clear(card);
    card.hidden = !F.open;
    if (!F.open) return;
    var tOk = restInputOk(), g = playedUntil(T);
    var nc = F.open.nc, who = nc ? null : rosterByName(R)[F.open.name];
    if (!nc && !who) { F.open = null; card.hidden = true; return; }
    var p = who && who.p, e = p ? (F.edits[p.name] || { absent: false, arrival: baseTimes(p, s).arrival, leave: baseTimes(p, s).leave }) : null;
    var played = p ? g[p.name] : 0;

    function changed(focus) {
      keepScroll(function () {
        renderRestCard();
        refreshRestSum();
        renderRestPreview();
        if (state.restForm.picker) renderRestNames();
        if (focus) { var b = $("rest-card").querySelector(focus); if (b) focusNoScroll(b); }
      });
    }
    function row(label, key, opts, value, onPick, lock) {
      var r = el("div", { class: "card-row" }, [el("span", { class: "card-label", text: label })]);
      var box = choiceButtons(opts, value, function (v) { onPick(v); changed('[data-row="' + key + '"] button[data-value="' + v + '"]'); }, label);
      box.setAttribute("data-row", key);
      r.appendChild(box);
      if (lock) r.appendChild(el("span", { class: "card-lock", text: lock }));
      card.appendChild(r);
    }

    // 머리: 이름 · 지금까지 (새로 온 사람은 이름 칸)
    var head = el("p", { class: "card-head" });
    if (nc) {
      var name = el("input", { type: "text", placeholder: "이름", "aria-label": "새로 온 사람 이름" });
      name.value = nc.name;
      name.addEventListener("input", function () {
        nc.name = name.value.trim();
        // 이름 칸은 그대로 두고(초점·키보드 유지) ⚠·요약·미리보기만 다시
        keepScroll(function () { paintWarn(); refreshRestSum(); renderRestPreview(); });
      });
      head.appendChild(name);
      head.appendChild(document.createTextNode(" · 새로 온 사람"));
    } else {
      head.textContent = p.name + " · 지금까지 " + (T === null ? "-" : played + "경기");
    }
    card.appendChild(head);

    // 성별·급수: 기존 참가자는 잠금 (지난 경기는 그때의 급수로 짝을 맞췄으므로)
    var gv = nc ? nc.gender : p.gender, kv = nc ? nc.grade : p.grade;
    row("성별", "gender", GENDERS.map(function (x) { return { value: x, text: x, disabled: !nc }; }), gv, function (v) { nc.gender = v; });
    row("급수", "grade", GRADES.map(function (x) { return { value: x, text: x, disabled: !nc }; }), kv, function (v) { nc.grade = v; });
    if (!nc) card.appendChild(el("p", { class: "card-lock", text: "진행 중에는 성별·급수를 바꾸지 않음" }));

    // 참가·퇴장 시각
    if (!tOk) {
      card.appendChild(el("p", { class: "card-lock", text: "시각은 기준 시간대(뒤에 남은 시간이 있을 때)를 고른 뒤 바꿀 수 있습니다" }));
    } else if (nc) {
      var na = Scheduler.parseHM(nc.arrival), nl = Scheduler.parseHM(nc.leave || s.end);
      row("참가", "arrival", cardTimeOptions("arrival", s, T, S, "").map(function (o) { o.disabled = Scheduler.parseHM(o.value) >= nl; return o; }),
        nc.arrival, function (v) { nc.arrival = v; });
      row("퇴장", "leave", cardTimeOptions("leave", s, T, S, "").map(function (o) { o.disabled = Scheduler.parseHM(o.value) <= na; return o; }),
        nc.leave || s.end, function (v) { nc.leave = v === s.end ? "" : v; });
    } else {
      var b = baseTimes(p, s), ea = Scheduler.parseHM(e.arrival), elv = Scheduler.parseHM(e.leave);
      var gone = who.x.l <= T;                       // 이미 퇴장 시각이 지남
      if (played > 0) {
        row("참가", "arrival", [{ value: b.arrival, text: b.arrival + "(원래)", disabled: true }], b.arrival, function () {}, "지난 경기가 있어 참가 시각은 못 바꿈");
      } else {
        row("참가", "arrival", cardTimeOptions("arrival", s, T, S, b.arrival).map(function (o) { o.disabled = e.absent || Scheduler.parseHM(o.value) >= elv; return o; }),
          e.arrival, function (v) { editOf(F, p, s).arrival = v; });
      }
      if (gone) {
        row("퇴장", "leave", [{ value: b.leave, text: b.leave + "(원래)", disabled: true }], b.leave, function () {}, "이미 퇴장 시각이 지남");
      } else {
        row("퇴장", "leave", cardTimeOptions("leave", s, T, S, b.leave).map(function (o) { o.disabled = e.absent || Scheduler.parseHM(o.value) <= ea; return o; }),
          e.leave, function (v) { editOf(F, p, s).leave = v; });
      }
    }

    // [불참] (기존 참가자): 누르면 켜고 다시 누르면 끈다. 켜면 시각 변경은 지운다. 지난 경기가 있으면 "지금 뒤로 빠짐"(긴 설명은 요약에 한 번)
    if (!nc) {
      var ab = el("button", { type: "button", class: "choice" + (e.absent ? " on" : ""), "data-key": "absent", "aria-pressed": e.absent ? "true" : "false", text: "불참" });
      ab.addEventListener("click", function () {
        var x = editOf(F, p, s), bt = baseTimes(p, s);
        x.absent = !x.absent;
        x.arrival = bt.arrival; x.leave = bt.leave;
        changed('[data-key="absent"]');
      });
      var ar = el("div", { class: "card-row" }, [ab]);
      if (e.absent && played > 0) ar.appendChild(el("span", { class: "rest-short", text: "지금 뒤로 빠짐" }));
      card.appendChild(ar);
    }

    var warn = el("div");
    card.appendChild(warn);
    function paintWarn() {
      clear(warn);
      if (nc) newcomerWarn(nc).forEach(function (m) { warn.appendChild(el("p", { class: "error", text: "⚠ " + m })); });
    }
    paintWarn();

    // [원래대로]: 이 사람 변동 지우기(카드는 열린 채 원래 값), 새로 온 사람이면 지우고 카드 닫기 · [닫기]
    var undo = el("button", { type: "button", "data-key": "undo", text: "원래대로" });
    undo.addEventListener("click", function () {
      if (nc) { F.newcomers.splice(F.newcomers.indexOf(nc), 1); F.open = null; }
      else delete F.edits[p.name];
      changed(nc ? null : '[data-key="undo"]');
    });
    var close = el("button", { type: "button", "data-key": "close", text: "닫기" });
    close.addEventListener("click", function () { keepScroll(function () { F.open = null; renderRestCard(); }); });
    card.appendChild(el("div", { class: "card-actions" }, [undo, close]));
  }

  // "변동 N명" 요약 (8.1 개정 13): 사람마다 한 줄 "남자04 · 일찍 감 20:00 [✎ 고치기]". 지난 경기가 있는 사람의 불참은 긴 설명을 여기 한 번
  function refreshRestSum() {
    var R = viewBase(), s = R.settings, F = state.restForm;
    var lines = [];
    R.roster.slice().sort(function (a, b) { return cmpName(a.name, b.name); }).forEach(function (p) {
      var cs = personChanges(p, F.edits[p.name], s);
      if (cs.length) lines.push({ name: p.name, text: cs.map(function (c) { return partText(c, s.end); }).join(" · "), open: { name: p.name } });
    });
    F.newcomers.forEach(function (nc) {
      lines.push({ name: nc.name || "(이름 없음)", text: partText({ kind: "new", gender: nc.gender || "?", grade: nc.grade || "?", arrival: nc.arrival, leave: nc.leave }, s.end), open: { nc: nc } });
    });
    $("rest-changes-sum").textContent = lines.length ? "변동 " + lines.length + "명" : "변동 없음 (남은 대진을 새 번호로 다시 짭니다)";
    var ul = $("rest-changes-list");
    clear(ul);
    lines.forEach(function (x) {
      var b = el("button", { type: "button", class: "subtle", text: "✎ 고치기" });
      b.addEventListener("click", function () { openCard(x.open); });
      ul.appendChild(el("li", { "data-name": x.name }, [el("span", { text: x.name + " · " + x.text }), b]));
    });
    var g = playedUntil(restT());
    var played = restChanges().filter(function (c) { return c.kind === "absent" && g[c.name] > 0; }).map(function (c) { return c.name; });
    var nt = $("rest-changes-note");
    nt.textContent = played.length ? played.join("·") + " 불참: 지난 경기는 그대로 두고, 지금 경기 뒤로는 빠집니다." : "";
    nt.hidden = !played.length;
  }

  // 화면 입력 → Scheduler 변동 목록. 원래 값과 같은 것은 넣지 않는다(요약·사람별 표·재편성 기록이 모두 이 목록을 씀)
  function restChanges() {
    var F = state.restForm, out = [], R = viewBase();
    R.roster.slice().sort(function (a, b) { return cmpName(a.name, b.name); }).forEach(function (p) {
      out = out.concat(personChanges(p, F.edits[p.name], R.settings));
    });
    F.newcomers.forEach(function (nc) {
      out.push({ kind: "new", name: nc.name, gender: nc.gender, grade: nc.grade, arrival: nc.arrival, leave: nc.leave });
    });
    return out;
  }

  // 변동 하나의 글 (이름 빼고). end = 종료 시각: 퇴장을 종료 시각으로 바꾼 것은 "퇴장 끝까지"
  function partText(c, end) {
    if (c.kind === "absent") return "불참";
    if (c.kind === "arrival") return "참가 " + c.arrival;
    if (c.kind === "leave") return c.leave === end ? "퇴장 끝까지" : "일찍 감 " + c.leave;
    return "새로 옴(" + c.gender + " " + c.grade + ", " + c.arrival + "–" + (c.leave || "끝까지") + ")";
  }

  function changeText(c, end) { return c.name + " " + partText(c, end); }

  // 3. 미리보기 (계산만, 탐색 없음)
  function renderRestPreview() {
    var R = viewBase(), s = R.settings, T = restT();
    var box = $("rest-preview");
    clear(box);
    $("rest-run").disabled = true;
    if (T === null) { box.appendChild(el("p", { class: "hint", text: "기준 시간을 고르면 남은 경기 수를 계산해 보여 드립니다." })); return; }
    if (T < 0) { box.appendChild(el("p", { class: "error", text: "아직 시작 전입니다. 새로 만들기를 쓰세요." })); return; }
    if (T >= R.S - 1) { box.appendChild(el("p", { class: "error", text: "다시 짤 시간대가 없습니다." })); return; }
    var bad = [];
    var names = {};
    R.roster.forEach(function (p) { names[p.name] = true; });
    state.restForm.newcomers.forEach(function (nc) {
      if (!nc.name) bad.push("새로 온 사람의 이름을 넣어 주세요");
      else if (names[nc.name]) bad.push(nc.name + ": 같은 이름이 있습니다. " + nc.name + "(1)처럼 구분해 주세요");
      else names[nc.name] = true;
      if (!nc.gender || !nc.grade) bad.push((nc.name || "새로 온 사람") + ": 성별·급수를 골라 주세요");
    });
    if (bad.length) { bad.forEach(function (b) { box.appendChild(el("p", { class: "error", text: "⚠ " + b })); }); return; }
    var pl = Scheduler.restPlan(restBase(), s, T, restChanges(), 0);
    if (pl.reason === "input") { pl.errors.forEach(function (e) { box.appendChild(el("p", { class: "error", text: "⚠ " + e })); }); return; }
    var S = R.S, full = s.courts * (S - T - 1);
    if (!pl.ok) {
      box.appendChild(el("p", { class: "error", text: pl.reason === "empty" ? "남은 시간에 경기를 할 수 있는 사람이 4명이 안 됩니다." :
        "남은 시간에는 남녀 인원이 맞지 않아 대진을 만들 수 없습니다." }));
      return;
    }
    var rest = pl.loads.slice(T + 1);
    var items = [
      ["남은 경기 수", pl.M + "경기 (" + Scheduler.slotTime(s.start, s.minutes, T + 1) + "부터, 최대 " + full + "경기 중 빈 코트 " + (full - pl.M) + "칸)"],
      ["시간대별", rest.map(function (k, i) { return Scheduler.slotTime(s.start, s.minutes, T + 1 + i) + " " + k; }).join(" / ")]
    ];
    var t = el("table", { class: "preview-table" });
    items.forEach(function (it) { t.appendChild(el("tr", null, [el("th", { text: it[0] }), el("td", { class: "left", text: it[1] })])); });
    box.appendChild(el("div", { class: "table-wrap" }, [t]));
    var nt = boundaryNoteText(pl.rb.note, s);
    if (nt) box.appendChild(el("p", { class: "late-line", text: nt }));
    var alt = tieRanges(pl.quota.q, pl.quota.target);
    var people = pl.roster.map(function (p, i) {
      return { name: p.name, change: pl.changeOf[p.name] || "same", g0: pl.rp[i].g0, r: pl.quota.target[i], alt: alt[i] };
    });
    box.appendChild(restTable(people, R.games, state.restForm));   // 고른 보기는 입력 사이에 유지 (개정 12)
    var dbl = people.some(function (p, i) { return p.r > Math.ceil(pl.rp[i].mRest / 2) || (pl.rp[i].runAtT >= 1 && pl.rp[i].mRest > 0 && p.r >= pl.rp[i].mRest); });
    if (dbl || nt) box.appendChild(el("p", { class: "late-line", text: "남은 시간을 채우려면 일부 참가자가 2연속 경기를 합니다." }));
    box.appendChild(el("p", { class: "hint", text: "실제 대진이 이 값과 다르면 결과 화면에 이유를 보여 드립니다." }));
    $("rest-run").disabled = !!state.running || !!state.restForm.locked;
  }

  // 마지막 회차의 바탕(= 그 회차 전 대진)을 결과 모양으로
  function baseOfLastRound() {
    var td = todayData();
    var last = td.rounds[td.rounds.length - 1];
    return resultFromToday({ date: td.date, settings: td.settings, current: last.before, rounds: td.rounds.slice(0, -1) });
  }

  // 변동 목록 → 화면 입력 (같은 변동으로 다시 짤 때). R = 그 회차의 바탕
  function formFromChanges(R, T, minT, changes) {
    var F = newRestForm(T, minT), who = rosterByName(R);
    changes.forEach(function (c) {
      if (c.kind === "new") { F.newcomers.push({ name: c.name, gender: c.gender, grade: c.grade, arrival: c.arrival, leave: c.leave || "" }); return; }
      if (!who[c.name]) return;
      var e = editOf(F, who[c.name].p, R.settings);
      if (c.kind === "absent") e.absent = true;
      else e[c.kind] = c[c.kind];
    });
    return F;
  }

  /*
   * forceNewSeed: 새 번호. again: {T, changes, replaceLast} — 결과 화면의 "같은 변동, 새 번호로 다시 짜기"(마지막 회차를 그 바탕에서 다시)
   */
  function runRest(forceNewSeed, again) {
    var R = again && again.replaceLast ? baseOfLastRound() : state.result, s = R.settings;
    var T = again ? again.T : restT();
    var changes = again ? again.changes : restChanges();
    var later = scoresNow(function (t) { return t > T; });
    if (later.length && !(again && again.asked) && !window.confirm(Scheduler.slotTime(s.start, s.minutes, T) + " 뒤의 경기에 점수가 " + later.length +
      "경기 들어 있습니다. 다시 짜면 그 점수는 지워집니다. 계속할까요?")) return;
    var seed = again ? "" : $("rest-seed").value.trim();
    if (forceNewSeed || !/^\d{6}$/.test(seed)) { do { seed = newSeed(); } while (seed === R.seed || (again && seed === state.result.seed)); }
    var base = { roster: plainRoster(R.roster), rows: plainRows(R.rows), seed: R.seed };
    var round = { n: (R.rest ? R.rest.n : 0) + 1, T: T, baseSeed: R.seed, seed: seed, changes: changes };
    var search = Scheduler.createRestSearch(base, s, T, changes, parseInt(seed, 10));
    var run = state.running = { cancelled: false };
    if (again && currentView !== "rest") {
      state.restForm = formFromChanges(R, T, R.rest ? R.rest.T : -1, changes);
      state.restForm.locked = true;    // 바탕이 화면의 결과와 다르므로 이 화면에서 입력을 바꿔 다시 짜지 않는다
      show("rest");
      renderRestView(R);
    }
    $("rest-fail").hidden = true;
    $("rest-status").hidden = false;
    $("rest-run").disabled = true;
    $("rest-text").textContent = "남은 대진을 찾는 중입니다… (대진 번호 " + seed + ")";
    $("rest-progress").value = 0;

    function tick() {
      if (run.cancelled) return finish(null);
      var st = search.step(STEP_BUDGET_MS);
      $("rest-progress").value = Math.min(100, Math.max(st.found / Scheduler.SOLUTIONS_TO_COMPARE, st.tries / st.maxTries) * 100);
      if (st.done) finish(search.result());
      else setTimeout(tick, 0);
    }

    function finish(res) {
      state.running = null;
      $("rest-status").hidden = true;
      if (!state.result) return;                  // 찾는 동안 그 모임이 없어짐
      if (!res) { if (!(again && again.replaceLast)) renderRestPreview(); return; }
      if (!res.ok) {
        showRestFailure(res, s, { T: T, changes: changes, replaceLast: !!(again && again.replaceLast), asked: true });
        if (!(again && again.replaceLast)) renderRestPreview();
        return;
      }
      var roster = res.roster;
      var had = dayOfResult(state.result), kept = scoresNow(function (t) { return t <= T; }), lost = scoresNow(function (t) { return t > T; });
      var restMeta = {
        n: round.n, T: T, baseSeed: R.seed, changes: changes, changeOf: res.changeOf,
        g0: byNameMap(roster, res.rp.map(function (p) { return p.g0; })), H: byNameMap(roster, res.rp.map(function (p) { return p.H; })),
        rho: byNameMap(roster, res.q), r: byNameMap(roster, res.target), lambda: res.lambda, Mrest: res.M, upper: res.upper, note: res.note,
        restDoubles: res.totalDoubles, dayDoubles: res.dayDoubles
      };
      var meta = { M: res.M, upper: res.upper, ub: res.ub, reductions: res.reductions, repeatOpp: res.repeatOpp, found: res.found, tries: res.tries,
        q: {}, target: {}, rest: restMeta, relaxed: res.relaxed, gap: res.gap, phase: res.phase, relaxTries: res.relaxTries };
      var td = todayData() || { format: TODAY_FORMAT, appVersion: Scheduler.SCHEDULER_VERSION, date: s.date,
        settings: { start: s.start, end: s.end, minutes: s.minutes, courts: s.courts, maxGames: s.maxGames }, current: currentOf(R), rounds: [] };
      var before = currentOf(R);
      // 개정 15: 진행 중 새로 온 사람은 회원 명단에 없으면 게스트. 불참 인원은 처음 대진을 만들 때 기준 그대로
      var info = null;
      if (R.info) {
        var mem = membersByName(Store.byId(R.info.groupId));
        info = Object.assign({}, R.info, { guests: R.info.guests.concat(changes.filter(function (c) {
          return c.kind === "new" && !mem[c.name] && R.info.guests.indexOf(c.name) < 0;
        }).map(function (c) { return c.name; })) });
      }
      var relax = { relaxed: res.relaxed, gap: res.gap };
      var history = (R.rest ? R.rest.history : []).concat([{ n: round.n, T: T, baseSeed: R.seed, seed: seed, changes: changes,
        lambda: res.lambda, Mrest: res.M, version: res.version, relax: relax }]);
      state.result = makeResult({ settings: s, seed: seed, version: res.version, roster: roster, rows: nameRows(res.matches, roster), meta: meta,
        rest: { n: round.n, T: T, baseSeed: R.seed, baseRows: base.rows, history: history }, info: info });
      td.current = currentOf(state.result);
      // [재편성 취소] 때 되살릴 점수 (Q9). 같은 바탕에서 다시 짠 것이면 바탕의 점수는 앞 회차가 갖고 있다
      if (again && again.replaceLast) lost = td.rounds[td.rounds.length - 1].lost || [];
      var newRound = { n: round.n, T: T, baseSeed: R.seed, seed: seed, changes: changes,
        lambda: res.lambda, Mrest: res.M, version: res.version, relax: relax, before: before };
      if (lost.length) newRound.lost = lost;
      td.rounds = (again && again.replaceLast ? td.rounds.slice(0, -1) : td.rounds).concat([newRound]);
      td.appVersion = Scheduler.SCHEDULER_VERSION;
      saveToday(td);
      // ③ 명단·대진 번호도 바뀐 명단으로 (낡은 결과 판정이 맞도록)
      state.entries = entriesFrom(roster, info);
      dropDraft();
      $("set-seed").value = seed;
      state.result.snapshot = currentSnapshot();
      if (had) recordResult(kept);                // 고정 경기의 점수는 그대로, 남은 경기는 새 경기
      renderResult();
      show("result");
    }
    setTimeout(tick, 0);
  }

  // 지금 화면의 대진에 들어 있는 점수 (기록과 같은 대진일 때만). pick: 시간대로 고름
  function scoresNow(pick) { var d = dayOfResult(state.result); return d ? Store.scoresOf(d, pick) : []; }

  function showRestFailure(res, s, again) {
    var adv = Advice.forRestFailure(res, s);
    var box = $("rest-fail");
    clear(box);
    box.appendChild(el("b", { text: adv.title }));
    box.appendChild(el("p", { text: REST_FAIL_TEXT[adv.intro.kind] || adv.intro.text }));
    if (adv.items.length) {
      var ul = el("ul");
      adv.items.forEach(function (it) { ul.appendChild(el("li", { "data-kind": it.kind, text: it.text })); });
      box.appendChild(ul);
    }
    box.setAttribute("data-kinds", adv.kinds.join(","));
    if (adv.offerNewSeed) {
      var b = el("button", { type: "button", id: "rest-new-seed", text: "새 번호로 다시 짜기" });
      b.addEventListener("click", function () { runRest(true, again); });
      box.appendChild(el("div", { class: "row" }, [b]));
    }
    box.hidden = false;
  }

  // 저장된 오늘 대진 → 결과 (재편성 회차가 있으면 마지막 회차 정보와 함께)
  function resultFromToday(td) {
    var s = Object.assign({ date: td.date }, td.settings);
    var cur = td.current;
    var last = td.rounds.length ? td.rounds[td.rounds.length - 1] : null;
    var rest = null;
    if (last && cur.meta && cur.meta.rest) {
      rest = { n: last.n, T: last.T, baseSeed: last.baseSeed, baseRows: last.before.rows,
        history: td.rounds.map(function (r) { return { n: r.n, T: r.T, baseSeed: r.baseSeed, seed: r.seed, changes: r.changes, lambda: r.lambda, Mrest: r.Mrest, version: r.version, relax: r.relax }; }) };
    }
    return makeResult({ settings: s, seed: cur.seed, version: cur.version, roster: cur.roster, rows: cur.rows, meta: cur.meta, rest: rest, info: cur.info });
  }

  function showToday(td) {
    var info = td.current.info || null, g = info && Store.byId(info.groupId);
    if (g) report(Store.select(g.id));                 // 그 모임이 지금 모임이 된다 (plan_w2_1 3.3)
    resetSession();
    state.groupId = g ? g.id : null;
    state.groupName = g ? g.name : info ? info.groupName : "";
    var s = Object.assign({ date: td.date }, td.settings);
    state.settings = s;
    fillSettingsInputs(s);
    state.entries = entriesFrom(td.current.roster, info);
    $("set-seed").value = td.current.seed;
    state.result = resultFromToday(td);
    if (g && info.groupName !== g.name) state.result.info = Object.assign({}, info, { groupName: g.name });
    state.result.snapshot = currentSnapshot();
    renderResult();
    show("result");
  }

  // [재편성 취소]: 마지막 회차의 바탕으로 되돌린다 (plan 2.2)
  function undoRest() {
    var td = todayData();
    if (!td || !td.rounds.length) return;
    var last = td.rounds[td.rounds.length - 1];
    var had = dayOfResult(state.result), later = scoresNow(function (t) { return t > last.T; });
    var back = scoresNow(function (t) { return t <= last.T; }).concat(last.lost || []);      // 재편성 때 지워진 점수를 되살린다 (Q9)
    if (!window.confirm("마지막 진행 중 변경(" + td.rounds.length + "회)을 취소하고 그 전 대진으로 돌아갈까요?" +
      (later.length ? "\n재편성 뒤에 넣은 점수 " + later.length + "경기는 지워집니다" : ""))) return;
    td.current = last.before;
    td.rounds = td.rounds.slice(0, -1);
    saveToday(td);
    showToday(td);
    if (had) { recordResult(back); setResultTab(state.rtab); }
  }

  // ── Excel 저장 (9절) ───────────────────────────────────
  var XL = {
    font: { name: "Arial", size: 10 },
    head: { type: "pattern", pattern: "solid", fgColor: { argb: "FFDDE4EE" } },
    border: (function () { var b = { style: "thin", color: { argb: "FFA6A6A6" } }; return { top: b, left: b, bottom: b, right: b }; })(),
    type: { "남복": "FFDCE9F7", "여복": "FFFBE3EA", "혼복": "FFE6F2DF" },
    ok: "FFE6F2DF", ng: "FFF8D7DA", empty: "FFF2F2F2"
  };

  function put(ws, r, c, v, opt) {
    opt = opt || {};
    var cell = ws.getCell(r, c);
    cell.value = v;                                     // 수식이 아닌 값만 쓴다
    cell.font = Object.assign({}, XL.font, opt.bold ? { bold: true } : {});
    cell.alignment = { horizontal: opt.left ? "left" : "center", vertical: "middle", wrapText: !!opt.wrap };
    cell.border = XL.border;
    if (opt.fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: opt.fill } };
    if (opt.text) cell.numFmt = "@";
    return cell;
  }

  function header(ws, labels) {
    labels.forEach(function (h, i) {
      var cell = put(ws, 1, i + 1, h, { bold: true });
      cell.fill = XL.head;
    });
  }

  function widths(ws, list) { list.forEach(function (w, i) { ws.getColumn(i + 1).width = w; }); }

  function buildWorkbook(R) {
    var s = R.settings;
    var wb = new ExcelJS.Workbook();
    wb.creator = "배드민턴 대진표 만들기 " + R.version;
    var full = s.courts * R.S;

    // 1) 참가자 명단 — 첫 번째 시트, 1행 머리글 (9절)
    var ws = wb.addWorksheet("참가자 명단", { views: [{ state: "frozen", ySplit: 1 }] });
    header(ws, ["이름", "성별", "급수", "급수 점수", "참가 시각", "퇴장 시각", "참여 시간대 수", "몫", "배정 경기 수", "2연속 횟수"]
      .concat(R.rest ? ["변동", "지금까지 경기", "남은 몫", "남은 배정", "하루 합계"] : [], ["게스트"]));
    var guestCol = R.rest ? 16 : 11;                      // 맨 끝 열 (기존 열의 위치는 그대로)
    R.people.forEach(function (p, i) {
      var r = i + 2;
      put(ws, r, 1, p.name, { text: true });
      put(ws, r, 2, p.gender);
      put(ws, r, 3, p.grade);
      put(ws, r, 4, Scheduler.GRADE_SCORE[p.grade]);
      put(ws, r, 5, p.arrivalShown, { text: true });
      put(ws, r, 6, p.leaveShown, { text: true });
      put(ws, r, 7, p.m);
      put(ws, r, 8, Math.round(p.q * 1000) / 1000);
      put(ws, r, 9, p.games);
      put(ws, r, 10, p.doubles);
      if (R.rest) {
        put(ws, r, 11, p.change === "absent-played" ? "불참(지난 경기 있음)" : CHANGE_LABEL[p.change] || "그대로");
        put(ws, r, 12, p.g0);
        put(ws, r, 13, Math.round(p.rho * 1000) / 1000);
        put(ws, r, 14, p.r);
        put(ws, r, 15, p.g0 + p.r);
      }
      put(ws, r, guestCol, R.info && R.info.guests.indexOf(p.name) >= 0 ? "게스트" : null);
    });
    widths(ws, [14, 8, 8, 11, 11, 11, 15, 9, 13, 11].concat(R.rest ? [20, 13, 10, 10, 10] : [], [9]));

    // 2) 대진표 생성 기준
    ws = wb.addWorksheet("대진표 생성 기준");
    header(ws, ["구분", "항목", "값", "비고"]);
    var men = R.roster.filter(function (p) { return p.gender === "남"; }).length;
    var typeCnt = { "남복": 0, "여복": 0, "혼복": 0 };
    R.rows.forEach(function (r) { typeCnt[r.type] += 1; });
    var endFull = Scheduler.slotTime(s.start, s.minutes, R.S);
    var info = [
      ["기록", "날짜", s.date, ""],
      ["기록", "대진 번호", R.seed, "같은 설정·명단(참가·퇴장 시각 포함)·번호·앱 버전이면 같은 대진"],
      ["기록", "앱 버전", R.version, "scheduler.js의 SCHEDULER_VERSION"],
      ["설정", "시작 시각", s.start, ""],
      ["설정", "종료 시각", s.end, "마지막 경기가 이 시각까지 끝남"],
      ["설정", "경기 시간(분)", s.minutes, "경기 사이 휴식 없음"],
      ["설정", "코트 수", s.courts, ""],
      ["설정", "1인당 최대 경기 수", s.maxGames ? s.maxGames : "제한 없음", "선택 항목"],
      ["계산", "참가 인원", R.roster.length, "남 " + men + " / 여 " + (R.roster.length - men) + " · 늦게 옴 " + R.lateCount + "명 · 일찍 감 " + R.earlyCount + "명"],
      ["계산", "시간대 수", R.S, "⌊(종료 − 시작) ÷ 경기 시간⌋"],
      ["계산", "최대 경기 수", full, "코트 수 × 시간대 수"],
      ["계산", "상한", R.upper, "시간대별 min(코트, ⌊와 있는 인원/4⌋) 합 " + R.ub.bySlot + ", 3칸 창 조건 " + R.ub.byWindow + ", ⌊Σ상한/4⌋ " + R.ub.byH + " 중 작은 값"],
      ["계산", "총 경기 수", R.rows.length, R.rows.length < R.upper ? "상한에서 줄임: " + R.reductions.map(function (x) { return x.from + "→" + x.to + "(" + (x.reason === "parity" ? "성별 짝수" : "탐색") + ")"; }).join(", ") : "상한과 같음"],
      ["계산", "빈 코트", full - R.rows.length, "빈 코트는 뒤쪽 시간대로 (6.5)"],
      ["계산", "시간대별 경기 수", R.loads.join(" / "), ""],
      ["계산", "실제 마지막 경기 종료", R.lastEnd || "-", R.lastEnd && R.lastEnd !== endFull ? "뒤쪽 시간대가 비어 " + endFull + "보다 일찍 끝남" : ""],
      ["계산", "1인당 경기 수", distText(R.people.map(function (p) { return p.games; })), "몫 = 4 × 총 경기 수 × 참여 시간대 수 ÷ Σ참여 시간대 수 (내림 또는 올림, 6.4)"],
      ["계산", "2연속 총 횟수", R.totalDoubles, "사람 간 차이 ≤ 1 (참가자 명단 시트에 사람별 값)"],
      ["계산", "경기 종류별 수", "남복 " + typeCnt["남복"] + " / 여복 " + typeCnt["여복"] + " / 혼복 " + typeCnt["혼복"], "비율은 정하지 않음"],
      ["계산", "같은 상대와 2회 이상 만난 쌍", R.repeatOpp, "참고 지표(규칙 아님). 찾은 대진 " + R.found + "개 중 (시도 " + R.tries + "회)"],
      // 개정 11 (9절): 독립 검증이 ⓗ·ⓗ′를 "위반"과 "참고"로 가르는 근거
      ["계산", "2연속 공평 완화", R.meta.relaxed ? "예" : "아니오", R.meta.relaxed ? "코트를 채우려고 같은 경기 수에서 2연속 차이를 허용함 (6.5 ②)" : "2연속 차이 ≤ 1을 지킴"],
      ["계산", "2연속 차이", fairGap(R), (R.rest ? "남은 시간대 2연속(ⓗ′, 남은 경기 1 이상인 사람)" : "2연속(ⓗ)") + "의 최대 − 최소"],
      ["규칙", "급수 점수", "A=4, B=3, C=2, D=1, 초심=0", ""],
      ["규칙", "방식", "로테이션 복식", "매 경기 파트너·상대 교체"],
      ["규칙", "경기 종류", "남복 vs 남복, 여복 vs 여복, 혼복 vs 혼복", "혼복 팀 = 남 1 + 여 1"],
      ["규칙", "급수 균형", "두 팀 급수 합 차이 ≤ 1", ""],
      ["규칙", "연속 경기", "3연속 금지 (2연속은 코트를 채우는 데 필요할 때만)", "2연속 횟수 사람 간 차이 ≤ 1"],
      ["규칙", "파트너", "같은 파트너 2회 이상 금지", ""],
      R.meta.relaxed ? ["규칙", "완화", "2연속 공평 " + (R.rest ? "(ⓗ′)" : "(ⓗ)"), "코트를 채우려고 차이 " + fairGap(R) + " 허용. 나머지 규칙(3연속 금지 포함)은 완화하지 않음"]
        : ["규칙", "완화", "없음", "규칙을 모두 지키는 대진만 만든다"]
    ];
    if (R.rest) {
      var rm = R.meta.rest, h0 = R.rest.history[0];
      info.splice(3, 0,
        ["기록", "재편성 회차", R.rest.n, "진행 중 변경 횟수 (재편성 기록 시트)"],
        ["기록", "기준 시간대", Scheduler.slotTime(s.start, s.minutes, R.rest.T), "이 시간대까지 진행된 것으로 보고 고정"],
        ["기록", "바탕 대진 번호", R.rest.baseSeed, "이번 재편성의 바탕 대진"],
        ["기록", "처음 대진 번호", h0 ? h0.baseSeed : R.rest.baseSeed, "재편성 전 처음 대진 (대진 번호로 다시 볼 수 있음)"],
        ["계산", "남은 경기 수 M′", R.M, "상한 " + R.upper + (R.M < R.upper ? " (탐색에서 줄임)" : "")],
        ["계산", "λ (참여 시간대 1칸당 경기 수)", fracText(rm.lambda), "≈ " + fracNum(rm.lambda).toFixed(4) + " · 남은 몫 = λ × 참여 시간대 수 − 지금까지 경기"],
        ["계산", "남은 2연속 총 횟수", R.totalDoubles, "남은 경기 1 이상인 사람 간 차이 ≤ 1 (ⓗ′). 하루 전체 " + R.dayDoubles + "회"]);
      info.forEach(function (row) {
        if (row[1] === "상한") { row[2] = R.upper; row[3] = "남은 시간대의 M′ 상한 (6.8.3: 시간대 " + R.ub.bySlot + ", 3칸 창 " + R.ub.byWindow + ", ⌊ΣH′/4⌋ " + R.ub.byH + " 중 작은 값)"; }
        if (row[1] === "총 경기 수") row[3] = "하루 전체 = 진행된 " + (R.rows.length - R.M) + "경기 + 남은 " + R.M + "경기";
        if (row[1] === "1인당 경기 수") row[3] = "하루 합계 = 지금까지 + 남은 배정 (남은 배정은 남은 몫의 내림 또는 올림, 6.8.4)";
        if (row[1] === "2연속 총 횟수") { row[2] = R.dayDoubles; row[3] = "하루 전체 (참고). 판정은 남은 2연속(ⓗ′)"; }
      });
    }
    // 개정 15 (9절): 모임 이름·경기 방식은 날짜 위에, 불참 인원은 참가 인원 아래에. 기존 항목 이름은 그대로
    info.splice(0, 0, ["기록", "경기 방식", Store.MODE_LABEL, ""]);
    if (R.info) {
      info.splice(0, 0, ["기록", "모임 이름", R.info.groupName, ""]);
      var at = info.map(function (r) { return r[1]; }).indexOf("참가 인원");
      info.splice(at + 1, 0, ["계산", "불참 인원", R.info.absent.length, "처음 대진을 만들 때 불참으로 표시한 회원"]);
    }
    info.forEach(function (row, i) {
      put(ws, i + 2, 1, row[0]);
      put(ws, i + 2, 2, row[1], { left: true });
      put(ws, i + 2, 3, row[2], { text: typeof row[2] === "string" });
      put(ws, i + 2, 4, row[3], { left: true });
    });
    widths(ws, [8, 28, 40, 64]);

    // 3) 대진표 — verify_schedule.py·verify_v2.py가 읽는 형식. 표 아래에 다른 내용 없음 (경기가 없는 시간대는 행 없음)
    ws = wb.addWorksheet("대진표", { views: [{ state: "frozen", ySplit: 1 }] });
    header(ws, ["경기 순서", "시작 시간", "코트 번호", "팀1 선수1", "팀1 선수2", "팀2 선수1", "팀2 선수2",
      "경기 종류", "팀1 급수 합", "팀2 급수 합", "급수 합 차이"]);
    R.rows.forEach(function (m, i) {
      var r = i + 2;
      put(ws, r, 1, m.no);
      put(ws, r, 2, m.time, { text: true });            // "19:00" 텍스트
      put(ws, r, 3, m.court);
      m.t1.concat(m.t2).forEach(function (p, j) { put(ws, r, 4 + j, p, { text: true }); });
      put(ws, r, 8, m.type, { fill: XL.type[m.type] });
      put(ws, r, 9, m.s1);
      put(ws, r, 10, m.s2);
      put(ws, r, 11, Math.abs(m.s1 - m.s2));
    });
    widths(ws, [10, 10, 10, 12, 12, 12, 12, 10, 12, 12, 12]);

    // 4) 시간×코트 격자 — 경기가 없는 시간대는 줄 전체에 "이 시간에는 경기 없음"
    ws = wb.addWorksheet("시간×코트 격자");
    header(ws, ["시간"].concat(Array.from({ length: s.courts }, function (_, i) { return "코트 " + (i + 1); })));
    var grid = {};
    R.rows.forEach(function (m) { grid[m.slot + ":" + m.court] = m; });
    for (var t = 0; t < R.S; t++) {
      put(ws, t + 2, 1, Scheduler.slotTime(s.start, s.minutes, t) + "~" + Scheduler.slotTime(s.start, s.minutes, t + 1), { text: true });
      if (!R.loads[t]) {
        ws.getRow(t + 2).height = 24;
        for (var c0 = 2; c0 <= s.courts + 1; c0++) put(ws, t + 2, c0, null, { fill: XL.empty });
        if (s.courts > 1) ws.mergeCells(t + 2, 2, t + 2, s.courts + 1);
        put(ws, t + 2, 2, "이 시간에는 경기 없음", { fill: XL.empty, bold: true });
        continue;
      }
      ws.getRow(t + 2).height = 62;
      for (var c = 1; c <= s.courts; c++) {
        var m = grid[t + ":" + c];
        if (m) put(ws, t + 2, c + 1, "[" + m.type + "]\n" + m.t1.join("·") + "\nvs\n" + m.t2.join("·"), { wrap: true, fill: XL.type[m.type], text: true });
        else put(ws, t + 2, c + 1, "(빈 코트)");
      }
    }
    widths(ws, [14].concat(Array.from({ length: s.courts }, function () { return 18; })));

    // 5) 앱 자기 점검 (verify_schedule.py가 쓰는 '검증 결과'와 다른 이름)
    ws = wb.addWorksheet("앱 자기 점검");
    header(ws, ["구분", "항목", "기준", "위반 건수", "판정", "상세 (최대 5건)"]);
    var r = 2;
    R.check.items.concat(R.check.extra).forEach(function (it) {
      put(ws, r, 1, it.code);
      put(ws, r, 2, it.item, { left: true });
      put(ws, r, 3, it.rule, { left: true });
      put(ws, r, 4, it.count);
      if (it.info) put(ws, r, 5, "참고");
      else if (it.relaxNote && it.count === 0) put(ws, r, 5, "참고(완화)", { bold: true });
      else put(ws, r, 5, it.count === 0 ? "통과" : "실패", { bold: true, fill: it.count === 0 ? XL.ok : XL.ng });
      put(ws, r, 6, it.detail, { left: true, wrap: true });
      r++;
    });
    put(ws, r + 1, 2, R.rest ? "필수 항목(ⓐ ⓑ ⓒ ⓓ′ ⓔ ⓕ ⓖ ⓗ′ ⓘ) 위반 합계" : "필수 항목(ⓐ~ⓗ) 위반 합계", { bold: true, left: true });
    put(ws, r + 1, 4, R.check.total, { bold: true });
    put(ws, r + 1, 5, R.check.total === 0 ? "통과" : "실패", { bold: true, fill: R.check.total === 0 ? XL.ok : XL.ng });
    put(ws, r + 2, 2, "checker.js(대진 생성 코드와 별도)가 명단과 대진표를 다시 읽어 센 값", { left: true });
    widths(ws, [8, 34, 30, 11, 8, 60]);

    // 6) 재편성 기록 (9절 개정 10): 회차마다 한 줄
    if (R.rest) {
      ws = wb.addWorksheet("재편성 기록");
      header(ws, ["회차", "기준 시간대", "변동", "바탕 대진 번호", "새 대진 번호", "앱 버전", "λ", "λ (소수)", "남은 경기 수 M′", "2연속 공평 완화"]);
      R.rest.history.forEach(function (h, i) {
        var rr = i + 2;
        put(ws, rr, 1, h.n);
        put(ws, rr, 2, Scheduler.slotTime(s.start, s.minutes, h.T), { text: true });
        put(ws, rr, 3, h.changes.length ? h.changes.map(function (c) { return changeText(c, s.end); }).join(", ") : "변동 없음", { left: true, wrap: true });
        put(ws, rr, 4, h.baseSeed, { text: true });
        put(ws, rr, 5, h.seed, { text: true });
        put(ws, rr, 6, h.version || R.version, { text: true });
        put(ws, rr, 7, fracText(h.lambda), { text: true });
        put(ws, rr, 8, h.lambda ? Math.round(fracNum(h.lambda) * 10000) / 10000 : "-");
        put(ws, rr, 9, h.Mrest);
        // 맨 끝 열 (기존 열 위치는 그대로, plan_w7b 2.4). 2.1.0에서 한 회차는 기록 없음
        put(ws, rr, 10, !h.relax ? "기록 없음" : h.relax.relaxed ? "예 (차이 " + h.relax.gap + ")" : "아니오", { text: true });
      });
      widths(ws, [6, 12, 60, 14, 14, 10, 10, 10, 14, 16]);
    }

    // 7) 경기 결과 (9절 개정 18): 점수가 하나라도 있을 때만 맨 끝에. 위의 시트들은 그대로
    var day = dayOfResult(R);
    if (day && Stats.scoredCount(day)) {
      ws = wb.addWorksheet("경기 결과", { views: [{ state: "frozen", ySplit: 1 }] });
      header(ws, ["경기 순서", "시작 시간", "코트 번호", "팀1 선수1", "팀1 선수2", "팀2 선수1", "팀2 선수2", "경기 종류", "팀1 점수", "팀2 점수", "승리"]);
      R.rows.forEach(function (m, i) {
        var g = day.games[i], r2 = i + 2;
        put(ws, r2, 1, m.no);
        put(ws, r2, 2, m.time, { text: true });
        put(ws, r2, 3, m.court);
        m.t1.concat(m.t2).forEach(function (p, j) { put(ws, r2, 4 + j, p, { text: true }); });
        put(ws, r2, 8, m.type, { fill: XL.type[m.type] });
        put(ws, r2, 9, g[7]);
        put(ws, r2, 10, g[8]);
        put(ws, r2, 11, !Stats.hasScore(g) ? null : g[7] > g[8] ? "팀1" : "팀2");
      });
      widths(ws, [10, 10, 10, 12, 12, 12, 12, 10, 10, 10, 8]);
    }

    return wb;
  }

  function download(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = el("a", { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
  }

  function saveExcel() {
    var R = state.result;
    $("result-error").textContent = "";
    if (IN_KAKAO) { showKakaoResult(); return; }   // 카톡 안에서는 저장을 시도하지 않는다 (4.3)
    if (!confirmIfStale("저장")) return;
    if (typeof ExcelJS === "undefined") {
      $("result-error").textContent = "Excel 기능을 불러오지 못했습니다. lib 폴더가 index.html 옆에 있는지 확인해 주세요.";
      return;
    }
    var name = "대진표_" + R.settings.date.replace(/-/g, "") + "_" + R.seed + (R.rest ? "_재편성" + R.rest.n : "") + ".xlsx";
    buildWorkbook(R).xlsx.writeBuffer().then(function (buf) {
      download(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), name);
    }).catch(function (e) {
      $("result-error").textContent = "Excel 파일을 만들지 못했습니다. " + (e && e.message ? e.message : "");
    });
  }

  // ── 이미지 공유 (8절) ──────────────────────────────────
  // 휴대폰이 파일 공유를 지원하면 공유 창, 아니면 PNG 내려받기
  function shareBlob(out, name, title) {
    var file = null;
    try { file = new File([out.blob], name, { type: "image/png" }); } catch (e) { file = null; }
    var canShare = false;
    try { canShare = !!(file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] })); } catch (e) { canShare = false; }
    if (!canShare) { download(out.blob, name); return; }
    return navigator.share({ files: [file], title: title }).catch(function (e) {
      if (e && e.name === "AbortError") return;      // 사용자가 공유 창을 닫음
      download(out.blob, name);                        // 그 밖의 이유로 공유가 안 되면 내려받기
    });
  }

  function shareImage() {
    var R = state.result;
    $("result-error").textContent = "";
    if (IN_KAKAO) { showKakaoResult(); return; }   // 카톡 안에서는 공유를 시도하지 않는다 (4.3)
    if (!confirmIfStale("공유")) return;
    ScheduleImage.toPngBlob(R, summaryText(R)).then(function (out) { return shareBlob(out, ScheduleImage.fileName(R), "배드민턴 대진표"); }).catch(function (e) {
      $("result-error").textContent = "이미지를 만들지 못했습니다. " + (e && e.message ? e.message : "");
    });
  }

  // 통계·시상 이미지 (8.2.6). make(): 그림 Promise, err: 오류 글 자리, note: 카톡 안 안내 자리
  function sharePng(make, name, title, err, note) {
    err.textContent = "";
    if (IN_KAKAO) { clear(note); note.appendChild(kakaoBox("이미지 공유")); return; }
    make().then(function (out) { return shareBlob(out, name, title); }).catch(function (e) {
      err.textContent = "이미지를 만들지 못했습니다. " + (e && e.message ? e.message : "");
    });
  }

  function kakaoBox(what) {
    return el("div", { class: "warn-box" }, [el("p", null, [el("b", { text: "카톡 안에서는 " + what + "가 되지 않습니다." }), " 삼성 인터넷·Chrome으로 열어 주세요. 카톡 안의 기록은 삼성 인터넷·Chrome과 따로 저장됩니다."]), copyBox()]);
  }

  function copyBox() {
    var inp = el("input", { class: "kakao-url", readonly: "", "aria-label": "이 화면의 주소" }), msg = el("p", { class: "hint" }), b = el("button", { type: "button", text: "주소 복사" });
    inp.value = $("kakao-url").value;
    b.addEventListener("click", function () { copyUrl(inp, msg); });
    return el("div", null, [el("div", { class: "row" }, [inp, b]), msg]);
  }

  // ── 카톡 안 브라우저 (4.3) ──────────────────────────────
  // ③ 명단 화면 첫머리에 안내. 결과 화면의 안내는 [Excel 저장]·[이미지 공유]를 누를 때 보인다
  function setupKakaoNotice() {
    if (!IN_KAKAO) return;
    var url = String(location.href).split(/[?#]/)[0];
    $("kakao-url").value = url;
    $("kakao-result-url").value = url;
    $("kakao-notice").hidden = false;
  }

  function showKakaoResult() { $("kakao-result").hidden = false; }

  function copyUrl(input, msg) {
    var done = "주소를 복사했습니다. 삼성 인터넷·Chrome 주소창에 붙여 넣어 주세요.";
    function fallback() {
      var ok = false;
      try { input.focus(); input.select(); ok = document.execCommand("copy"); } catch (e) { ok = false; }
      msg.textContent = ok ? done : "주소 칸을 길게 눌러 복사해 주세요.";
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(input.value).then(function () { msg.textContent = done; }, fallback);
    } else {
      fallback();
    }
  }

  // ── 연결 ───────────────────────────────────────────────
  function init() {
    $("app-version").textContent = Scheduler.SCHEDULER_VERSION;
    $("build-info").textContent = "앱 버전 " + Scheduler.SCHEDULER_VERSION + " · 화면 수정 " + UI_BUILD;
    Store.load();
    Club.init(clubHost());
    renderHome();
    setupKakaoNotice();
    $("kakao-copy").addEventListener("click", function () { copyUrl($("kakao-url"), $("kakao-copy-msg")); });
    $("kakao-result-copy").addEventListener("click", function () { copyUrl($("kakao-result-url"), $("kakao-result-msg")); });

    document.querySelectorAll(".steps [data-step]").forEach(function (b) {
      b.addEventListener("click", function () { goStep(b.getAttribute("data-step")); });
    });

    renderModes();
    $("home-new").addEventListener("click", function () { if (okToRestart() && startNew("")) enterSettings(); });
    $("home-draft-go").addEventListener("click", function () { continueDraft(false); });
    $("home-replay").addEventListener("click", function () {
      var v = $("home-seed").value.trim();
      if (!/^\d{6}$/.test(v)) { $("home-seed-error").textContent = "대진 번호는 6자리 숫자입니다."; return; }
      $("home-seed-error").textContent = "";
      if (!okToRestart() || !startNew(v)) return;                      // 그 모임의 마지막 설정도 함께 (8절 0)
      state.replaySeed = v;
      enterSettings();
    });
    $("home-replay-excel").addEventListener("click", function () { $("replay-file").click(); });
    $("replay-file").addEventListener("change", function (e) {
      var f = e.target.files && e.target.files[0];
      if (f) readReplay(f);
      e.target.value = "";
    });
    $("store-reload").addEventListener("click", reloadStore);
    $("store-msg-close").addEventListener("click", function () { $("store-msg").hidden = true; });

    ["set-date", "set-start", "set-end", "set-minutes", "set-courts", "set-max"].forEach(function (id) {
      $(id).addEventListener("input", refreshSettings);
    });
    ["settings-back", "roster-home", "result-home"].forEach(function (id) { $(id).addEventListener("click", goHome); });   // [처음으로] (개정 16)
    $("settings-next").addEventListener("click", enterRoster);

    $("att-time").addEventListener("click", function () {
      keepScroll(function () { closeAttCard(); att.time = !att.time; paintTimeMode(); refreshAtt(); });
    });
    $("att-guest").addEventListener("click", addGuest);
    window.addEventListener("resize", function () { if (currentView === "roster") { placeCard(); showTyping(); } });   // 화면을 돌리면 한 줄의 버튼 수가 바뀜. 키보드가 올라올 때도 일어남
    $("set-seed").addEventListener("input", refreshAtt);
    $("roster-back").addEventListener("click", function () {
      if (state.running) state.running.cancelled = true;
      enterSettings();
    });
    $("roster-run").addEventListener("click", function () { runGenerate(false); });
    $("run-cancel").addEventListener("click", function () { if (state.running) state.running.cancelled = true; });

    document.querySelectorAll("[data-rtab]").forEach(function (b) {
      b.addEventListener("click", function () { setResultTab(b.getAttribute("data-rtab")); });
    });
    $("mine-name").addEventListener("change", function () { renderMine($("mine-name").value); });
    $("result-excel").addEventListener("click", saveExcel);
    $("result-image").addEventListener("click", shareImage);
    $("stale-rerun").addEventListener("click", function () {
      if (readSettings().errors.length) { enterSettings(); return; }   // 설정 오류는 ② 화면에서 보인다
      if (!rosterStatus().ok) { enterRoster(); return; }               // 명단이 덜 고쳐졌으면 ③ 화면에서
      runGenerate(false);
    });
    $("result-again").addEventListener("click", function () {
      var R = state.result;
      if (R && R.rest) {
        var why = restLock();
        if (why) { $("result-rest-msg").textContent = why; return; }
        var h = R.rest.history[R.rest.history.length - 1];
        runRest(true, { T: h.T, changes: h.changes, replaceLast: true });   // 같은 변동, 새 번호 (마지막 회차를 그 바탕에서 다시)
      } else runGenerate(true);
    });
    $("result-roster").addEventListener("click", enterRoster);
    $("result-stats").addEventListener("click", function () {
      if (dayOfResult(state.result)) { openDay(state.groupId, state.result.settings.date, "result"); return; }
      $("result-error").textContent = "저장된 기록과 다른 대진이거나 기록으로 저장하지 않은 대진이라 통계를 낼 수 없습니다.";
    });
    window.addEventListener("resize", onViewResize);
    if (window.visualViewport) window.visualViewport.addEventListener("resize", onViewResize);

    // 진행 중 재편성 (8.1)
    $("home-today").addEventListener("click", function () {
      var td = loadToday();
      if (td) { state.today = td; ensureRecord(td); showToday(td); }
    });
    $("result-rest").addEventListener("click", enterRest);
    $("result-undo").addEventListener("click", undoRest);
    // 2. 변동 (개정 13): 이름 칸을 누르면 이름 버튼, 글자를 치면 거름 (화면 위치 그대로)
    $("rest-name").addEventListener("click", toggleNames);
    $("rest-filter").addEventListener("input", function () {
      state.restForm.filter = $("rest-filter").value;
      keepScroll(renderRestNames);
    });
    $("rest-run").addEventListener("click", function () { runRest(false, null); });
    $("rest-cancel").addEventListener("click", function () { if (state.running) state.running.cancelled = true; });
    $("rest-back").addEventListener("click", function () {
      if (state.running) state.running.cancelled = true;
      restViewBase = null;
      show("result");
    });

    show("home");
  }

  init();
})();
