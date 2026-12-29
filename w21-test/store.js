/*
 * store.js — 모임·회원 명단·설정의 저장과 계산 (CLAUDE.md 개정 15의 4.0, _work\plan_w2_1.md 3.1–3.5). 화면(DOM)은 건드리지 않는다.
 * 저장소는 이 기기의 이 브라우저 안뿐이고, 어디로도 보내지 않는다.
 *   w_badminton_groups          모임 목록·회원·모임별 설정 (이 파일만 씀)
 *   w_badminton_groups_broken   읽을 수 없게 된 옛 값 (버리지 않고 옮겨 둠)
 *   w_badminton_draft           대진을 만들기 전의 출석 표시 하나 (Q9)
 *   w_badminton_last_roster     2.2.0까지의 지난 명단 — 읽기만 한다 (Q3)
 *   w_badminton_records_<모임id>  W2-2 경기 기록 자리. 아직 만들지 않는다 (Q1)
 * 고칠 때는 모두 commit()을 지난다: 저장된 글자가 마지막으로 읽은 것과 다르면(다른 창에서 바뀜) 덮어쓰지 않는다.
 */
var Store = (function () {
  "use strict";

  var KEY = "w_badminton_groups", BROKEN_KEY = "w_badminton_groups_broken";
  var DRAFT_KEY = "w_badminton_draft", LAST_KEY = "w_badminton_last_roster";
  var FORMAT = 1, BACKUP_FORMAT = 1;
  var MODE = "friendly-single", MODE_LABEL = "친선 — 개인전";
  var GENDERS = ["남", "여"], GRADES = ["A", "B", "C", "D", "초심"];
  var NAME_MAX = 30;

  var data = empty();      // 마지막으로 읽었거나 저장한 값
  var lastRaw = null;      // 그때 저장소에 있던 글자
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
    try { raw = window.localStorage.getItem(KEY); } catch (e) { status = "blocked"; return status; }
    lastRaw = raw;
    if (raw === null) { status = "empty"; return status; }
    var d = null;
    try { d = JSON.parse(raw); } catch (e) { d = null; }
    if (d && typeof d.format === "number" && d.format > FORMAT) { status = "newer"; return status; }
    if (!d || d.format !== FORMAT || !shapeOk(d)) { status = moveBroken(raw) ? "empty" : "stuck"; return status; }
    if (typeof d.rev !== "number") d.rev = 0;
    data = d;
    status = "ok";
    return status;
  }

  // 깨진 값은 지우지 않고 옮긴다. 이미 옮겨 둔 다른 값이 있으면 그것도 남긴다
  function moveBroken(raw) {
    try {
      var key = BROKEN_KEY, old = window.localStorage.getItem(key);
      if (old !== null && old !== raw) key += "_" + Date.now();
      window.localStorage.setItem(key, raw);
      if (window.localStorage.getItem(key) !== raw) return false;
      window.localStorage.removeItem(KEY);
      lastRaw = null;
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
  function stamp(g) {
    var last = Math.max.apply(null, [g.changedAt, g.backupAt, g.hintHiddenAt].map(function (v) { return v ? Date.parse(v) || 0 : 0; }));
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
    return inGroup(id, function (g, d) {
      d.groups.splice(d.groups.indexOf(g), 1);
      if (d.currentId === id) d.currentId = d.groups.length ? d.groups[0].id : null;
    });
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

  // ── 백업 (3.5) ──────────────────────────────────────────
  function backupFileName(name, date) {
    var n = String(name).replace(/[\\\/:*?"<>|\u0000-\u001f\u007f\u2028\u2029]/g, "_").replace(/^[\s.]+|[\s.]+$/g, "");
    return "대진앱백업_" + (n || "모임") + "_" + date.getFullYear() + pad2(date.getMonth() + 1) + pad2(date.getDate()) + ".xlsx";
  }

  function timeLabel(date) {
    return date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" + pad2(date.getDate()) + " " + pad2(date.getHours()) + ":" + pad2(date.getMinutes());
  }

  // 백업 파일의 두 시트 내용 (머리글 포함)
  function backupSheets(g, appVersion, date) {
    var s = g.settings, info = [["항목", "값"], ["모임 이름", g.name], ["앱 버전", appVersion], ["저장 시각", timeLabel(date)],
      ["회원 수", g.members.length], ["백업 형식", BACKUP_FORMAT]];
    if (s) info.push(["경기 방식", MODE_LABEL], ["시작 시각", s.start], ["종료 시각", s.end], ["경기 시간(분)", s.minutes], ["코트 수", s.courts],
      ["1인당 최대 경기 수", s.maxGames || "제한 없음"]);
    return { info: info, members: [["이름", "성별", "급수"]].concat(sortMembers(g.members).map(function (m) { return [m.name, m.gender, m.grade]; })) };
  }

  /*
   * 백업 파일 검사. info·members: 시트의 글자 표 (없으면 null). 조금이라도 어긋나면 복원하지 않고 이유를 돌려준다(조용히 빼지 않음).
   * 돌려주는 값: {ok: false, msgs} | {ok: true, name, savedAt, version, settings, members}
   */
  function parseBackup(info, members) {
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
    if (msgs.length) return no(msgs);
    return { ok: true, name: v["모임 이름"], savedAt: v["저장 시각"] || "", version: v["앱 버전"] || "", members: sortMembers(c.news),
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

  function freeName(name) {
    for (var i = 2; ; i++) {
      var tail = " (" + i + ")";
      var n = Array.from(name).slice(0, NAME_MAX - tail.length).join("") + tail;
      if (!checkGroupName(n)) return n;
    }
  }

  function markBackup(id) { return inGroup(id, function (g) { g.backupAt = stamp(g); }); }
  function hideHint(id) { return inGroup(id, function (g) { g.hintHiddenAt = stamp(g); }); }

  // 백업 권유: 마지막 백업 뒤에 명단이 바뀌었고, 그 뒤로 [나중에]를 누르지 않았을 때만
  function needsBackup(g) {
    if (!g || !g.changedAt) return false;
    var t = Date.parse(g.changedAt);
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
    lastRoster: lastRoster, saveDraft: saveDraft, loadDraft: loadDraft, clearDraft: clearDraft
  };
})();
