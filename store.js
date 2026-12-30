/*
 * store.js — 모임·회원 명단·설정의 저장과 계산 (CLAUDE.md 개정 15의 4.0, _work\plan_w2_1.md 3.1–3.5). 화면(DOM)은 건드리지 않는다.
 * 저장소는 이 기기의 이 브라우저 안뿐이고, 어디로도 보내지 않는다.
 *   w_badminton_groups          모임 목록·회원·모임별 설정 (이 파일만 씀)
 *   w_badminton_groups_broken   읽을 수 없게 된 옛 값 (버리지 않고 옮겨 둠)
 *   w_badminton_draft           대진을 만들기 전의 출석 표시 하나 (Q9)
 *   w_badminton_last_roster     2.2.0까지의 지난 명단 — 읽기만 한다 (Q3)
 *   w_badminton_records_<모임id>  경기 기록 (개정 18, _work\plan_w2_2.md 3.1): 하루 = 날짜 하나, 점수는 여기에만 둔다.
 *                                깨진 값은 같은 이름 뒤에 _broken을 붙여 옮긴다
 * 고칠 때는 모두 commit()을 지난다: 저장된 글자가 마지막으로 읽은 것과 다르면(다른 창에서 바뀜) 덮어쓰지 않는다.
 */
var Store = (function () {
  "use strict";

  var KEY = "w_badminton_groups", BROKEN_KEY = "w_badminton_groups_broken";
  var DRAFT_KEY = "w_badminton_draft", LAST_KEY = "w_badminton_last_roster";
  var FORMAT = 1, BACKUP_FORMAT = 2;      // 백업 2: 경기 기록 시트 3개 (개정 18). 1도 복원된다
  var MODE = "friendly-single", MODE_LABEL = "친선 — 개인전";
  var GENDERS = ["남", "여"], GRADES = ["A", "B", "C", "D", "초심"];
  var NAME_MAX = 30;

  var data = empty();      // 마지막으로 읽었거나 저장한 값
  var lastRaw = null;      // 그때 저장소에 있던 글자
  var recs = Object.create(null);   // 모임 id → 마지막으로 읽은 경기 기록 {raw, data, status}
  var status = "empty";    // ok | empty | blocked(저장소를 못 씀) | newer(더 새 버전의 값) | stuck(깨진 값을 옮기지 못함)

  function empty() { return { format: FORMAT, rev: 0, currentId: null, groups: [] }; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function pad2(v) { return (v < 10 ? "0" : "") + v; }
  function str(v) { return String(v == null ? "" : v).trim(); }
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

  // ── 읽기 ───────────────────────────────────────────────
  function shapeOk(d) {
    return !!d && Array.isArray(d.groups) && d.groups.every(function (g) {
      return !!g && typeof g.id === "string" && typeof g.name === "string" && Array.isArray(g.members) &&
        g.members.every(function (m) { return !!m && typeof m.name === "string" && checkMember([], m).length === 0; });
    });
  }

  function load() {
    var raw;
    data = empty();
    lastRaw = null;
    recs = Object.create(null);
    try { raw = window.localStorage.getItem(KEY); } catch (e) { status = "blocked"; return status; }
    lastRaw = raw;
    if (raw === null) { status = "empty"; return status; }
    var d = null;
    try { d = JSON.parse(raw); } catch (e) { d = null; }
    if (d && typeof d.format === "number" && d.format > FORMAT) { status = "newer"; return status; }
    if (!d || d.format !== FORMAT || !shapeOk(d)) { if (moveBroken(KEY, BROKEN_KEY, raw)) { lastRaw = null; status = "empty"; } else status = "stuck"; return status; }
    if (typeof d.rev !== "number") d.rev = 0;
    data = d;
    status = "ok";
    return status;
  }

  // 깨진 값은 지우지 않고 옮긴다. 이미 옮겨 둔 다른 값이 있으면 그것도 남긴다
  function moveBroken(from, to, raw) {
    try {
      var key = to, old = window.localStorage.getItem(key);
      if (old !== null && old !== raw) key += "_" + Date.now();
      window.localStorage.setItem(key, raw);
      if (window.localStorage.getItem(key) !== raw) return false;
      window.localStorage.removeItem(from);
      return true;
    } catch (e) {
      return false;
    }
  }

  function hasBroken() { try { return window.localStorage.getItem(BROKEN_KEY) !== null; } catch (e) { return false; } }

  // ── 쓰기 ───────────────────────────────────────────────
  // fn(사본)이 글을 돌려주면 그 이유로 그만둔다. 돌려주는 값: {ok, reason: "" | "conflict" | "blocked" | "newer" | "input", msg}
  function commit(fn) {
    var raw;
    if (status === "newer") return fail("newer", "이 기기의 모임 자료는 더 새 버전의 앱이 만들었습니다. 화면을 새로 고친 뒤 다시 해 주세요");
    if (status === "stuck") return fail("blocked", "저장된 모임 자료를 읽지 못해 그대로 두었습니다. 이 브라우저에서는 저장하지 못했습니다");
    try { raw = window.localStorage.getItem(KEY); } catch (e) { return blocked(); }
    if (raw !== lastRaw) return fail("conflict", "다른 창에서 바뀌었습니다. 지금 것은 저장하지 않았습니다");
    var d = clone(data);
    var why = fn(d);
    if (why) return fail("input", why);
    d.rev = data.rev + 1;
    var next = JSON.stringify(d);
    try { window.localStorage.setItem(KEY, next); } catch (e) { return blocked(); }
    data = d;
    lastRaw = next;
    status = "ok";
    return { ok: true, reason: "", msg: "" };
  }
  function fail(reason, msg) { return { ok: false, reason: reason, msg: msg }; }
  function blocked() { return fail("blocked", "이 브라우저에서는 저장하지 못했습니다 (저장 공간이 없거나 막혀 있습니다)"); }

  function find(d, id) { return d.groups.filter(function (g) { return g.id === id; })[0] || null; }
  function inGroup(id, fn) {
    return commit(function (d) {
      var g = find(d, id);
      return g ? fn(g, d) : "모임을 찾지 못했습니다";
    });
  }

  // 같은 모임 안에서는 뒤에 일어난 일이 늘 더 큰 시각이 되게 (기기 시계가 뒤로 가도 순서가 지켜짐)
  function stamp(g, also) {
    var last = Math.max.apply(null, [g.changedAt, g.backupAt, g.hintHiddenAt, also].map(function (v) { return v ? Date.parse(v) || 0 : 0; }));
    return new Date(Math.max(Date.now(), last + 1)).toISOString();
  }

  // ── 모임 ───────────────────────────────────────────────
  function checkGroupName(name, exceptId) {
    name = str(name);
    if (!name) return "모임 이름을 넣어 주세요";
    if (Array.from(name).length > NAME_MAX) return "모임 이름은 " + NAME_MAX + "자까지 쓸 수 있습니다";
    if (data.groups.some(function (g) { return g.id !== exceptId && g.name === name; })) return "같은 이름의 모임이 있습니다";
    return "";
  }

  function newId(d) {
    var id;
    do {
      var a = new Uint32Array(2);
      window.crypto.getRandomValues(a);
      id = "g_" + (a[0].toString(36) + a[1].toString(36)).slice(0, 10);
    } while (find(d, id));
    return id;
  }

  // opts: {members, settings, fromBackup}. 만든 모임이 지금 모임이 된다
  function addGroup(name, opts) {
    opts = opts || {};
    var id = null;
    var res = commit(function (d) {
      var why = checkGroupName(name);
      if (why) return why;
      var g = { id: newId(d), name: str(name), changedAt: null, backupAt: null, hintHiddenAt: null,
        settings: cleanSettings(opts.settings), members: sortMembers((opts.members || []).map(plainMember)) };
      if (g.members.length) g.changedAt = stamp(g);
      if (opts.fromBackup) g.backupAt = g.changedAt;    // 방금 백업에서 가져온 것이므로 다시 백업하라고 하지 않는다
      d.groups.push(g);
      d.currentId = id = g.id;
    });
    res.id = res.ok ? id : null;
    return res;
  }

  function renameGroup(id, name) {
    return inGroup(id, function (g) {
      var why = checkGroupName(name, id);
      if (why) return why;
      g.name = str(name);
    });
  }

  function removeGroup(id) {
    var res = inGroup(id, function (g, d) {
      d.groups.splice(d.groups.indexOf(g), 1);
      if (d.currentId === id) d.currentId = d.groups.length ? d.groups[0].id : null;
    });
    if (res.ok) {                                        // 그 모임의 경기 기록도 함께
      try { window.localStorage.removeItem(REC_KEY + id); window.localStorage.removeItem(REC_KEY + id + "_broken"); } catch (e) { /* 방금 쓴 저장소이므로 실패하지 않는다 */ }
      delete recs[id];
    }
    return res;
  }

  function select(id) {
    if (data.currentId === id && find(data, id)) return { ok: true, reason: "", msg: "" };
    return inGroup(id, function (g, d) { d.currentId = id; });
  }

  function saveSettings(id, s) { return inGroup(id, function (g) { g.settings = cleanSettings(s); }); }

  // 날짜·대진 번호는 기억하지 않는다 (Q11). 말이 안 되는 값이면 null (화면은 기본값을 씀)
  function cleanSettings(s) {
    if (!s) return null;
    var hm = /^([01]\d|2[0-3]):[0-5]\d$/;
    var pos = function (v) { return typeof v === "number" && isFinite(v) && Math.floor(v) === v && v >= 1; };
    if (!hm.test(s.start) || !hm.test(s.end) || !pos(s.minutes) || !pos(s.courts)) return null;
    return { mode: MODE, start: s.start, end: s.end, minutes: s.minutes, courts: s.courts, maxGames: pos(s.maxGames) ? s.maxGames : null };
  }

  // ── 회원 ───────────────────────────────────────────────
  // 허용된 자동 처리는 공백 제거와 a–d 대문자뿐 (4절)
  function plainMember(p) {
    var grade = str(p.grade);
    if (/^[a-d]$/.test(grade)) grade = grade.toUpperCase();
    return { name: str(p.name), gender: str(p.gender), grade: grade };
  }
  function sortMembers(list) { return list.slice().sort(function (a, b) { return cmp(a.name, b.name); }); }

  function valueWarn(m) {
    var msgs = [];
    if (!m.gender) msgs.push("성별을 골라 주세요");
    else if (GENDERS.indexOf(m.gender) < 0) msgs.push("'" + m.gender + "'는 쓸 수 없는 성별입니다 (남/여)");
    if (!m.grade) msgs.push("급수를 골라 주세요");
    else if (GRADES.indexOf(m.grade) < 0) msgs.push("'" + m.grade + "'는 쓸 수 없는 급수입니다 (A/B/C/D/초심)");
    return msgs;
  }

  // ⚠ 목록 (비었으면 저장할 수 있음). exceptName: 고치는 중인 그 사람의 원래 이름
  function checkMember(members, p, exceptName) {
    var m = plainMember(p), msgs = [];
    if (!m.name) msgs.push("이름을 넣어 주세요");
    else if (members.some(function (o) { return o.name === m.name && o.name !== exceptName; })) msgs.push("같은 이름이 있습니다. " + m.name + "(1)처럼 구분해 주세요");
    return msgs.concat(valueWarn(m));
  }

  function setMembers(g, list) { g.members = sortMembers(list); g.changedAt = stamp(g); }

  function addMember(id, p) {
    return inGroup(id, function (g) {
      var w = checkMember(g.members, p);
      if (w.length) return w.join(" / ");
      setMembers(g, g.members.concat([plainMember(p)]));
    });
  }

  function updateMember(id, oldName, p) {
    return inGroup(id, function (g) {
      if (!g.members.some(function (m) { return m.name === oldName; })) return "회원을 찾지 못했습니다";
      var w = checkMember(g.members, p, oldName);
      if (w.length) return w.join(" / ");
      setMembers(g, g.members.map(function (m) { return m.name === oldName ? plainMember(p) : m; }));
    });
  }

  function removeMember(id, name) {
    return inGroup(id, function (g) { setMembers(g, g.members.filter(function (m) { return m.name !== name; })); });
  }

  // ── 회원 가져오기 (3.4) ─────────────────────────────────
  /*
   * rows: [{line(파일의 줄 번호), name, gender, grade}] (빈 줄은 뺀다). 돌려주는 값:
   *   news 새 회원, same 같은 이름(정보도 같음), differ [{name, cur, file}] 같은 이름·다른 정보, warns [{line, name, msgs}] ⚠, gone 파일에 (쓸 수 있는 줄로) 없는 회원
   */
  function compareImport(members, rows) {
    var list = rows.map(function (r) { var m = plainMember(r); m.line = r.line; return m; })
      .filter(function (m) { return m.name || m.gender || m.grade; });
    var count = Object.create(null), cur = Object.create(null), used = Object.create(null);
    list.forEach(function (m) { if (m.name) count[m.name] = (count[m.name] || 0) + 1; });
    members.forEach(function (m) { cur[m.name] = m; });
    var out = { total: list.length, news: [], same: [], differ: [], warns: [], gone: [] };
    list.forEach(function (m) {
      var msgs = checkMember([], m);
      if (m.name && count[m.name] > 1) msgs.unshift("파일 안에 같은 이름이 " + count[m.name] + "줄 있습니다");
      if (msgs.length) { out.warns.push({ line: m.line, name: m.name, msgs: msgs }); return; }
      used[m.name] = true;
      var c = cur[m.name], p = plainMember(m);
      if (!c) out.news.push(p);
      else if (c.gender === p.gender && c.grade === p.grade) out.same.push(p);
      else out.differ.push({ name: p.name, cur: plainMember(c), file: p });
    });
    out.gone = members.filter(function (m) { return !used[m.name]; }).map(function (m) { return m.name; });
    return out;
  }

  // 합치기: picks = {이름: "file"}인 사람만 파일 값 (처음은 모두 지금 값, Q4). 파일에 없는 회원은 그대로
  function mergeImport(id, c, picks) {
    return inGroup(id, function (g) {
      var file = Object.create(null);
      c.differ.forEach(function (x) { if (picks[x.name] === "file") file[x.name] = x.file; });
      setMembers(g, g.members.map(function (m) { return file[m.name] || m; }).concat(c.news));
    });
  }

  // 바꾸기: 파일의 (⚠가 아닌) 사람들로
  function replaceImport(id, c) {
    return inGroup(id, function (g) {
      setMembers(g, c.news.concat(c.same, c.differ.map(function (x) { return x.file; })));
    });
  }

  // ── 경기 기록 (개정 18, 8.2.1) ─────────────────────────────
  /*
   * 하루 = {date, seed, version, settings: {start, end, minutes, courts, maxGames}, rest: null | {n, T},
   *   people: [[이름, 성별, 급수, 참가("" = 정시), 퇴장("" = 끝까지), 게스트 0/1]], games: [[시간대, 코트, 종류, 팀1, 팀1, 팀2, 팀2, 점수1, 점수2]]}
   * 사람은 people의 번호, 점수가 없으면 두 칸 모두 null
   */
  var REC_KEY = "w_badminton_records_", REC_FORMAT = 1, SCORE_MAX = 99;
  var TYPES = ["남복", "여복", "혼복"];

  function realDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var d = new Date(s + "T00:00:00Z");
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
  }
  function isInt(v, lo, hi) { return typeof v === "number" && Math.floor(v) === v && v >= lo && v <= hi; }
  // 점수 두 칸: 모두 비었거나, 모두 0–99 정수이고 서로 다름
  function scoreOk(a, b) { return (a === null && b === null) || (isInt(a, 0, SCORE_MAX) && isInt(b, 0, SCORE_MAX) && a !== b); }

  function dayOk(d) {
    return !!d && realDate(d.date) && !!d.settings && Array.isArray(d.people) && Array.isArray(d.games) &&
      d.people.every(function (p) { return Array.isArray(p) && typeof p[0] === "string" && GRADES.indexOf(p[2]) >= 0; }) &&
      d.games.every(function (g) {
        return Array.isArray(g) && g.length === 9 && [3, 4, 5, 6].every(function (i) { return isInt(g[i], 0, d.people.length - 1); }) && scoreOk(g[7], g[8]);
      });
  }

  function emptyRec() { return { format: REC_FORMAT, rev: 0, changedAt: null, days: [] }; }
  function readRec(id) {
    var key = REC_KEY + id, raw, d = null;
    try { raw = window.localStorage.getItem(key); } catch (e) { return { raw: null, data: emptyRec(), status: "blocked" }; }
    if (raw === null) return { raw: null, data: emptyRec(), status: "empty" };
    try { d = JSON.parse(raw); } catch (e) { d = null; }
    if (d && typeof d.format === "number" && d.format > REC_FORMAT) return { raw: raw, data: emptyRec(), status: "newer" };
    if (!d || d.format !== REC_FORMAT || !Array.isArray(d.days) || !d.days.every(dayOk)) {
      return moveBroken(key, key + "_broken", raw) ? { raw: null, data: emptyRec(), status: "empty" } : { raw: raw, data: emptyRec(), status: "stuck" };
    }
    return { raw: raw, data: d, status: "ok" };
  }
  function recOf(id) { return recs[id] || (recs[id] = readRec(id)); }
  function rereadRecords(id) { delete recs[id]; return recOf(id).status; }

  // commit()과 같은 방식: 저장된 글자가 마지막으로 읽은 것과 다르면 덮어쓰지 않는다
  function commitRec(id, fn) {
    var g = find(data, id), r = recOf(id), raw;
    if (!g) return fail("input", "모임을 찾지 못했습니다");
    if (r.status === "newer") return fail("newer", "이 모임의 경기 기록은 더 새 버전의 앱이 만들었습니다. 화면을 새로 고친 뒤 다시 해 주세요");
    if (r.status === "stuck") return fail("blocked", "저장된 경기 기록을 읽지 못해 그대로 두었습니다. 이 브라우저에서는 저장하지 못했습니다");
    try { raw = window.localStorage.getItem(REC_KEY + id); } catch (e) { return blocked(); }
    if (raw !== r.raw) return fail("conflict", "다른 창에서 바뀌었습니다. 지금 것은 저장하지 않았습니다");
    var d = clone(r.data), why = fn(d);
    if (why) return fail("input", why);
    d.rev = r.data.rev + 1;
    d.changedAt = stamp(g, r.data.changedAt);
    return putRec(id, d);
  }
  function putRec(id, d) {
    var next = JSON.stringify(d);
    try { window.localStorage.setItem(REC_KEY + id, next); } catch (e) { return blocked(); }
    recs[id] = { raw: next, data: d, status: "ok" };
    return { ok: true, reason: "", msg: "" };
  }

  function dayIn(d, date) { return d.days.filter(function (x) { return x.date === date; })[0] || null; }
  function sortDays(days) { return days.slice().sort(function (a, b) { return cmp(a.date, b.date); }); }
  function saveDay(id, day) {
    return commitRec(id, function (d) { d.days = sortDays(d.days.filter(function (x) { return x.date !== day.date; }).concat([clone(day)])); });
  }
  function removeDay(id, date) { return commitRec(id, function (d) { d.days = d.days.filter(function (x) { return x.date !== date; }); }); }

  function gameNames(day, g) { return [3, 4, 5, 6].map(function (i) { return day.people[g[i]][0]; }); }
  // 점수 하나 저장. 시간대·코트뿐 아니라 네 사람도 같을 때만. a·b가 null이면 점수 없음으로
  function setScore(id, date, slot, court, names, a, b) {
    if (!scoreOk(a, b)) return fail("input", "점수는 0–" + SCORE_MAX + "의 서로 다른 두 수입니다");
    return commitRec(id, function (d) {
      var day = dayIn(d, date);
      var g = day && day.games.filter(function (x) { return x[0] === slot && x[1] === court && gameNames(day, x).join("\n") === names.join("\n"); })[0];
      if (!g) return "저장된 기록과 다른 대진입니다";
      g[7] = a; g[8] = b;
    });
  }

  // 대진(이름 행)과 기록의 대진이 같은지
  function sameGames(day, rows) {
    return !!day && day.games.length === rows.length && day.games.every(function (g, i) {
      var r = rows[i];
      return g[0] === r.slot && g[1] === r.court && g[2] === r.type && gameNames(day, g).join("\n") === r.t1.concat(r.t2).join("\n");
    });
  }

  // 점수가 있는 경기 → 옮겨 적을 수 있는 모양 (pick(시간대)이 참인 것만)
  function scoresOf(day, pick) {
    return day.games.filter(function (g) { return g[7] !== null && (!pick || pick(g[0])); })
      .map(function (g) { return { slot: g[0], court: g[1], names: gameNames(day, g), s: [g[7], g[8]] }; });
  }
  // 점수를 다른 대진(day)으로 옮긴다: 시간대·코트가 같고 두 팀의 네 사람이 같은 경기만. 팀 순서가 바뀌었으면 점수도 바꾼다. 옮긴 수를 돌려준다
  function putScores(day, scores) {
    function team(a, b) { return [a, b].sort().join("\n"); }
    var n = 0;
    scores.forEach(function (x) {
      var g = day.games.filter(function (y) { return y[0] === x.slot && y[1] === x.court; })[0];
      if (!g) return;
      var m = gameNames(day, g), a = team(m[0], m[1]), b = team(m[2], m[3]), p = team(x.names[0], x.names[1]), q = team(x.names[2], x.names[3]);
      if (a === p && b === q) { g[7] = x.s[0]; g[8] = x.s[1]; n++; }
      else if (a === q && b === p) { g[7] = x.s[1]; g[8] = x.s[0]; n++; }
    });
    return n;
  }

  // ── 백업 (3.5) ──────────────────────────────────────────
  function safeName(name) { return String(name).replace(/[\\\/:*?"<>|\u0000-\u001f\u007f\u2028\u2029]/g, "_").replace(/^[\s.]+|[\s.]+$/g, "") || "모임"; }
  function backupFileName(name, date) {
    return "대진앱백업_" + safeName(name) + "_" + date.getFullYear() + pad2(date.getMonth() + 1) + pad2(date.getDate()) + ".xlsx";
  }

  function timeLabel(date) {
    return date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" + pad2(date.getDate()) + " " + pad2(date.getHours()) + ":" + pad2(date.getMinutes());
  }

  var DAY_HEAD = ["날짜", "대진 번호", "앱 버전", "시작", "종료", "경기 시간", "코트 수", "1인당 최대", "재편성 회차", "재편성 기준", "참가 인원", "경기 수", "점수 입력 수"];
  var PEOPLE_HEAD = ["날짜", "이름", "성별", "급수", "참가 시각", "퇴장 시각", "게스트"];
  var GAME_HEAD = ["날짜", "시작 시간", "코트 번호", "경기 종류", "팀1 선수1", "팀1 선수2", "팀2 선수1", "팀2 선수2", "팀1 점수", "팀2 점수"];

  function toMin(t) { var m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
  function toHM(v) { return pad2(Math.floor(v / 60)) + ":" + pad2(v % 60); }
  function slotHM(s, t) { return toHM(toMin(s.start) + t * s.minutes); }

  // 경기 기록 → 시트 3개의 글자 표. 기록이 없어도 머리글은 있다
  function recordSheets(days) {
    var out = { days: [DAY_HEAD], people: [PEOPLE_HEAD], games: [GAME_HEAD] };
    days.forEach(function (d) {
      var s = d.settings;
      out.days.push([d.date, d.seed, d.version, s.start, s.end, s.minutes, s.courts, s.maxGames || "제한 없음", d.rest ? d.rest.n : 0, d.rest ? slotHM(s, d.rest.T) : "",
        d.people.length, d.games.length, d.games.filter(function (g) { return g[7] !== null; }).length]);
      d.people.forEach(function (p) { out.people.push([d.date, p[0], p[1], p[2], p[3] || s.start, p[4] || s.end, p[5] ? "게스트" : ""]); });
      d.games.forEach(function (g) { out.games.push([d.date, slotHM(s, g[0]), g[1], g[2]].concat(gameNames(d, g), [g[7] === null ? "" : g[7], g[8] === null ? "" : g[8]])); });
    });
    return out;
  }

  /*
   * 시트 3개의 글자 표 → 하루 기록들. 하나라도 어긋나면 msgs에 이유를 넣는다 (조용히 빼지 않음)
   */
  function parseRecords(rec, msgs) {
    var ok = true;
    [["days", "경기 기록 날짜", DAY_HEAD], ["people", "경기 기록 참가자", PEOPLE_HEAD], ["games", "경기 기록", GAME_HEAD]].forEach(function (x) {
      var t = rec && rec[x[0]];
      if (!t) { msgs.push("백업 파일에 '" + x[1] + "' 시트가 없습니다"); ok = false; return; }
      var head = (t[0] || []).map(str);
      if (x[2].some(function (h, i) { return head[i] !== h; })) { msgs.push("'" + x[1] + "' 시트의 첫 줄이 다릅니다"); ok = false; }
    });
    if (!ok) return null;
    var by = Object.create(null), days = [], num = function (v) { return /^\d+$/.test(v) ? parseInt(v, 10) : NaN; };
    function lines(table, name, fn) {
      table.slice(1).forEach(function (r, i) {
        var v = (r || []).map(str);
        if (!v.some(function (c) { return c; })) return;
        var why = fn(function (k) { return v[k] || ""; });
        if (why) msgs.push(name + " " + (i + 2) + "번째 줄: " + why);
      });
    }
    lines(rec.days, "경기 기록 날짜", function (c) {
      if (!realDate(c(0))) return "날짜 '" + c(0) + "'를 알아볼 수 없습니다";
      if (by[c(0)]) return c(0) + "이 두 번 있습니다";
      var max = c(7) === "제한 없음" || c(7) === "" ? null : num(c(7));
      var s = { start: c(3), end: c(4), minutes: num(c(5)), courts: num(c(6)), maxGames: max };
      if (!cleanSettings(s) || (max !== null && !(max >= 1))) return "시작·종료·경기 시간·코트 수가 맞지 않습니다";
      var n = num(c(8)), T = null;
      if (isNaN(n)) return "재편성 회차가 숫자가 아닙니다";
      if (n > 0) {
        T = toMin(c(9)) === null ? NaN : (toMin(c(9)) - toMin(s.start)) / s.minutes;
        if (!(T >= 0) || T !== Math.floor(T)) return "재편성 기준 시각이 맞지 않습니다";
      }
      var d = { date: c(0), seed: c(1), version: c(2), settings: s, rest: n > 0 ? { n: n, T: T } : null, people: [], games: [] };
      by[d.date] = { d: d, no: Object.create(null), spot: Object.create(null), want: [num(c(10)), num(c(11)), num(c(12))] };
      days.push(d);
    });
    lines(rec.people, "경기 기록 참가자", function (c) {
      var x = by[c(0)], w = valueWarn({ gender: c(2), grade: c(3) }), s;
      if (!x) return "'" + c(0) + "'은 '경기 기록 날짜'에 없는 날짜입니다";
      if (!c(1)) return "이름이 비었습니다";
      if (c(1) in x.no) return c(0) + "에 " + c(1) + "이(가) 두 번 있습니다";
      if (w.length) return c(1) + ": " + w.join(" / ");
      if (toMin(c(4)) === null || toMin(c(5)) === null) return c(1) + ": 참가·퇴장 시각이 시:분이 아닙니다";
      if (c(6) && c(6) !== "게스트") return c(1) + ": 게스트 칸에 '" + c(6) + "'이 있습니다";
      s = x.d.settings;
      x.no[c(1)] = x.d.people.length;
      x.d.people.push([c(1), c(2), c(3), c(4) === s.start ? "" : c(4), c(5) === s.end ? "" : c(5), c(6) ? 1 : 0]);
    });
    lines(rec.games, "경기 기록", function (c) {
      var x = by[c(0)], court = num(c(2));
      if (!x) return "'" + c(0) + "'은 '경기 기록 날짜'에 없는 날짜입니다";
      var s = x.d.settings, at = toMin(c(1)), slot = at === null ? NaN : (at - toMin(s.start)) / s.minutes;
      if (!(slot >= 0) || slot !== Math.floor(slot) || at + s.minutes > toMin(s.end)) return "시작 시간 '" + c(1) + "'이 그날의 시간대에 없습니다";
      if (!(court >= 1 && court <= s.courts)) return "코트 번호 '" + c(2) + "'가 맞지 않습니다";
      if (TYPES.indexOf(c(3)) < 0) return "경기 종류 '" + c(3) + "'를 알아볼 수 없습니다";
      if (x.spot[slot + ":" + court]) return "같은 시간·코트에 경기가 두 번 있습니다";
      var who = [c(4), c(5), c(6), c(7)], miss = who.filter(function (n) { return !(n in x.no); });
      if (miss.length) return "참가자에 없는 이름입니다 — " + miss.map(function (n) { return n || "(빈칸)"; }).join(", ");
      if (who.some(function (n, i) { return who.indexOf(n) !== i; })) return "한 경기에 같은 사람이 두 번 있습니다";
      var a = c(8) === "" ? null : num(c(8)), b = c(9) === "" ? null : num(c(9));
      if (a !== null && a === b) return "두 팀의 점수가 같습니다 (" + a + " : " + b + ")";
      if (!scoreOk(a, b)) return "점수 '" + c(8) + " : " + c(9) + "'가 맞지 않습니다 (0–" + SCORE_MAX + ", 두 칸 모두)";
      x.spot[slot + ":" + court] = true;
      x.d.games.push([slot, court, c(3)].concat(who.map(function (n) { return x.no[n]; }), [a, b]));
    });
    days.forEach(function (d) {
      d.games.sort(function (a, b) { return (a[0] - b[0]) || (a[1] - b[1]); });
      var got = [d.people.length, d.games.length, d.games.filter(function (g) { return g[7] !== null; }).length];
      ["참가 인원", "경기 수", "점수 입력 수"].forEach(function (k, i) {
        if (by[d.date].want[i] !== got[i]) msgs.push(d.date + ": 파일에 적힌 " + k + "(" + (isNaN(by[d.date].want[i]) ? "없음" : by[d.date].want[i]) + ")와 실제 줄 수(" + got[i] + ")가 다릅니다");
      });
    });
    return sortDays(days);
  }

  // 백업 파일의 시트 내용 (머리글 포함): 모임, 회원 명단, 경기 기록 3개
  function backupSheets(g, appVersion, date) {
    var s = g.settings, info = [["항목", "값"], ["모임 이름", g.name], ["앱 버전", appVersion], ["저장 시각", timeLabel(date)],
      ["회원 수", g.members.length], ["백업 형식", BACKUP_FORMAT]];
    if (s) info.push(["경기 방식", MODE_LABEL], ["시작 시각", s.start], ["종료 시각", s.end], ["경기 시간(분)", s.minutes], ["코트 수", s.courts],
      ["1인당 최대 경기 수", s.maxGames || "제한 없음"]);
    return Object.assign({ info: info, members: [["이름", "성별", "급수"]].concat(sortMembers(g.members).map(function (m) { return [m.name, m.gender, m.grade]; })) },
      recordSheets(recOf(g.id).data.days));
  }

  /*
   * 백업 파일 검사. info·members: 시트의 글자 표 (없으면 null). 조금이라도 어긋나면 복원하지 않고 이유를 돌려준다(조용히 빼지 않음).
   * rec: {days, people, games} 경기 기록 시트 3개의 글자 표 (형식 2부터).
   * 돌려주는 값: {ok: false, msgs} | {ok: true, name, savedAt, version, settings, members, days: null(형식 1, 기록 없음) | [하루 기록]}
   */
  function parseBackup(info, members, rec) {
    var no = function (msgs) { return { ok: false, msgs: msgs }; };
    if (!info) return no(["앱 백업 파일이 아닙니다 — 회원 명단 가져오기를 쓰세요"]);
    var v = Object.create(null);
    info.forEach(function (r) { if (r && str(r[0])) v[str(r[0])] = str(r[1]); });
    var f = v["백업 형식"];
    if (!v["모임 이름"] || !/^\d+$/.test(f || "")) return no(["앱 백업 파일이 아닙니다 — 회원 명단 가져오기를 쓰세요"]);
    if (parseInt(f, 10) > BACKUP_FORMAT) return no(["더 새 버전의 앱이 만든 백업입니다. 앱을 새로 고친 뒤 다시 해 주세요"]);
    if (!members) return no(["백업 파일에 '회원 명단' 시트가 없습니다"]);
    var msgs = [];
    if (Array.from(v["모임 이름"]).length > NAME_MAX) msgs.push("모임 이름이 " + NAME_MAX + "자를 넘습니다");
    var head = (members[0] || []).map(str);
    if (head[0] !== "이름" || head[1] !== "성별" || head[2] !== "급수") return no(["'회원 명단' 시트의 첫 줄이 이름·성별·급수가 아닙니다"]);
    var c = compareImport([], members.slice(1).map(function (r, i) { r = r || []; return { line: i + 2, name: r[0], gender: r[1], grade: r[2] }; }));
    if (v["회원 수"] !== String(c.total)) msgs.push("파일에 적힌 회원 수(" + (v["회원 수"] || "없음") + ")와 회원 명단의 줄 수(" + c.total + ")가 다릅니다");
    c.warns.forEach(function (w) { msgs.push("회원 명단 " + w.line + "번째 줄 " + (w.name || "(이름 없음)") + ": " + w.msgs.join(" / ")); });
    var days = parseInt(f, 10) >= 2 ? parseRecords(rec, msgs) : null;
    if (msgs.length) return no(msgs);
    return { ok: true, days: days, name: v["모임 이름"], savedAt: v["저장 시각"] || "", version: v["앱 버전"] || "", members: sortMembers(c.news),
      settings: cleanSettings({ start: v["시작 시각"], end: v["종료 시각"], minutes: Number(v["경기 시간(분)"]), courts: Number(v["코트 수"]), maxGames: Number(v["1인당 최대 경기 수"]) }) };
  }

  // 같은 이름의 모임을 백업 내용으로: id는 그대로 (W2-2 기록과 이어지게)
  function overwriteGroup(id, b) {
    return inGroup(id, function (g, d) {
      setMembers(g, b.members.map(plainMember));
      if (b.settings) g.settings = b.settings;
      g.backupAt = g.changedAt;
      d.currentId = id;
    });
  }

  /*
   * 복원: 모임과 경기 기록은 저장 자리가 달라 둘 중 하나만 저장될 수 있다. 그때는 앞의 것을 되돌린다.
   * 파일에 기록이 없으면(형식 1) 이 기기의 기록은 그대로 둔다 (Q13). changedAt은 비워 둔다 — 방금 백업에서 온 것이므로 다시 백업하라고 하지 않는다
   */
  function writeDays(id, days) { return putRec(id, { format: REC_FORMAT, rev: recOf(id).data.rev + 1, changedAt: null, days: clone(days) }); }
  function putBack(key, raw) { try { if (raw === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, raw); } catch (e) { /* 줄어드는 값이라 실패하지 않는다 */ } }

  function restoreNew(name, b) {
    var before = lastRaw, res = addGroup(name, { members: b.members, settings: b.settings, fromBackup: true });
    if (!res.ok || !b.days || !b.days.length) return res;
    var w = writeDays(res.id, b.days);
    if (w.ok) return res;
    putBack(KEY, before);
    load();
    w.id = null;
    return w;
  }
  function restoreOver(id, b) {
    if (!b.days) return overwriteGroup(id, b);
    var r = recOf(id), raw;
    if (r.status === "newer" || r.status === "stuck") return commitRec(id, function () {});
    try { raw = window.localStorage.getItem(REC_KEY + id); } catch (e) { return blocked(); }
    if (raw !== r.raw) return fail("conflict", "다른 창에서 바뀌었습니다. 지금 것은 저장하지 않았습니다");
    var w = writeDays(id, b.days);
    if (!w.ok) return w;
    var res = overwriteGroup(id, b);
    if (!res.ok) { putBack(REC_KEY + id, raw); delete recs[id]; }
    return res;
  }

  function freeName(name) {
    for (var i = 2; ; i++) {
      var tail = " (" + i + ")";
      var n = Array.from(name).slice(0, NAME_MAX - tail.length).join("") + tail;
      if (!checkGroupName(n)) return n;
    }
  }

  function markBackup(id) { return inGroup(id, function (g) { g.backupAt = stamp(g, recOf(id).data.changedAt); }); }
  function hideHint(id) { return inGroup(id, function (g) { g.hintHiddenAt = stamp(g, recOf(id).data.changedAt); }); }

  // 백업 권유: 마지막 백업 뒤에 명단이 바뀌었고, 그 뒤로 [나중에]를 누르지 않았을 때만
  function needsBackup(g) { return !!g && newerThanBackup(g, g.changedAt); }
  // 경기 기록이 바뀐 뒤 (개정 18, Q14)
  function needsRecordBackup(g) { return !!g && newerThanBackup(g, recOf(g.id).data.changedAt); }
  function newerThanBackup(g, at) {
    if (!at) return false;
    var t = Date.parse(at);
    return !(g.backupAt && Date.parse(g.backupAt) >= t) && !(g.hintHiddenAt && Date.parse(g.hintHiddenAt) >= t);
  }

  // ── 지난 명단 (읽기만) · 표시하던 출석 ───────────────────────
  function lastRoster() {
    try {
      var d = JSON.parse(window.localStorage.getItem(LAST_KEY));
      if (!d || !Array.isArray(d.roster)) return null;
      var c = compareImport([], d.roster.map(function (p, i) { p = p || {}; return { line: i + 1, name: p.name, gender: p.gender, grade: p.grade }; }));
      return c.news.length ? { members: sortMembers(c.news), skipped: c.warns.length, savedAt: str(d.savedAt), settings: cleanSettings(d.settings) } : null;
    } catch (e) {
      return null;
    }
  }

  function saveDraft(d) { try { window.localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); return true; } catch (e) { return false; } }
  function clearDraft() { try { window.localStorage.removeItem(DRAFT_KEY); } catch (e) { /* 저장소를 못 쓰면 지울 것도 없다 */ } }
  // today와 날짜가 다르거나 그 모임이 없으면 버린다
  function loadDraft(today) {
    try {
      var raw = window.localStorage.getItem(DRAFT_KEY);
      if (!raw) return null;
      var d = JSON.parse(raw);
      if (d && d.date === today && Array.isArray(d.entries) && find(data, d.groupId)) return d;
    } catch (e) { /* 아래에서 버림 */ }
    if (status === "ok" || status === "empty") clearDraft();
    return null;
  }

  return {
    KEY: KEY, MODE: MODE, MODE_LABEL: MODE_LABEL, GENDERS: GENDERS, GRADES: GRADES,
    load: load, status: function () { return status; }, hasBroken: hasBroken,
    groups: function () { return data.groups; }, byId: function (id) { return find(data, id); },
    current: function () { return find(data, data.currentId) || data.groups[0] || null; },
    checkGroupName: checkGroupName, addGroup: addGroup, renameGroup: renameGroup, removeGroup: removeGroup, select: select, saveSettings: saveSettings,
    checkMember: checkMember, plainMember: plainMember, addMember: addMember, updateMember: updateMember, removeMember: removeMember,
    compareImport: compareImport, mergeImport: mergeImport, replaceImport: replaceImport,
    backupFileName: backupFileName, backupSheets: backupSheets, parseBackup: parseBackup, overwriteGroup: overwriteGroup, freeName: freeName,
    timeLabel: timeLabel, markBackup: markBackup, hideHint: hideHint, needsBackup: needsBackup,
    records: function (id) { return recOf(id).data.days; }, recordStatus: function (id) { return recOf(id).status; }, rereadRecords: rereadRecords,
    recordBroken: function (id) { try { return window.localStorage.getItem(REC_KEY + id + "_broken") !== null; } catch (e) { return false; } },
    day: function (id, date) { return dayIn(recOf(id).data, date); }, saveDay: saveDay, removeDay: removeDay, setScore: setScore, gameNames: gameNames, slotHM: slotHM,
    sameGames: sameGames, scoresOf: scoresOf, putScores: putScores, restoreNew: restoreNew, restoreOver: restoreOver, needsRecordBackup: needsRecordBackup, safeName: safeName,
    lastRoster: lastRoster, saveDraft: saveDraft, loadDraft: loadDraft, clearDraft: clearDraft
  };
})();
