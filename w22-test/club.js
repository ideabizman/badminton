/*
 * club.js — 모임 고르기·관리, 회원 명단, Excel 가져오기, 백업·복원 화면 (CLAUDE.md 개정 15의 4.0.1–4.0.3, _work\plan_w2_1.md 3.2–3.5),
 * 기록·통계 화면 (개정 18의 8.2.4–8.2.5, _work\plan_w2_2.md 3.4). 통계 계산은 stats.js.
 * 저장과 계산은 store.js가 하고, 여기서는 보여 주고 누른 것을 넘기기만 한다. 화면 도우미는 app.js가 init(host)로 건네준다.
 */
var Club = (function () {
  "use strict";

  var H = null;        // app.js의 도우미 (init에서 받음)
  var gp = null;       // 모임 관리에서 열린 상자 {kind: "new" | "last" | "rename" | "remove" | "backup" | "restore", id, …}
  var mp = null;       // 회원 명단에서 열린 상자 {kind: "add" | "edit" | "import" | "backup", …}
  var sp = null;       // 기록·통계의 상태 {id, kind: "year" | "last" | "custom", from, to, tab: "award" | "table" | "days", grade, need: null | 횟수}
  var note = "";       // 회원 명단 맨 위 안내 한 줄

  function el(tag, attrs, kids) { return H.el(tag, attrs, kids); }
  function p(text, cls) { return el("p", { class: cls || "", text: text }); }
  function btn(text, fn, attrs) {
    var b = el("button", Object.assign({ type: "button", text: text }, attrs || {}));
    b.addEventListener("click", fn);
    return b;
  }
  function row(kids) { return el("div", { class: "row" }, kids); }
  function errLine(msg) { return el("p", { class: "error", text: msg || "" }); }

  // ── ① 모임(첫 화면)의 지금 모임 ───────────────────────────────────
  function renderPicker(open) {
    var cur = Store.current(), b = H.$("group-pick"), list = H.$("group-list");
    b.textContent = cur ? cur.name + " ▾" : "";
    b.setAttribute("aria-expanded", open ? "true" : "false");
    H.clear(list);
    list.hidden = !open;
    if (!open || !cur) return;
    list.appendChild(H.choiceButtons(Store.groups().map(function (g) { return { value: g.id, text: g.name + " (" + g.members.length + "명)" }; }), cur.id, function (id) {
      if (id !== cur.id) {
        if (!H.report(Store.select(id))) { renderPicker(false); return; }
        H.onGroupChanged();
      }
      renderPicker(false);
    }, "모임 고르기"));
  }

  // 백업 권유 한 줄 (강요하지 않음, 3.5). where: "home" | "members"
  function backupHint(g, where) {
    var member = Store.needsBackup(g), record = where === "home" && Store.needsRecordBackup(g);      // 경기 기록은 ①에서만 권한다 (개정 18, Q14)
    if (!member && !record) return null;
    return el("div", { class: "backup-hint" }, [
      el("span", { text: member && record ? "회원 명단과 경기 기록이 바뀌었습니다." : member ? "회원 명단이 바뀌었습니다." : "경기 기록이 바뀌었습니다." }),
      btn("백업 저장", function () {
        if (where === "home") openMembers();
        mp = { kind: "backup", back: newBackup(g) };
        renderMembers();
      }, { "data-act": "hint-backup" }),
      btn("나중에", function () { H.report(Store.hideHint(g.id)); if (where === "home") H.renderHome(); else renderMembers(); }, { class: "subtle", "data-act": "hint-later" })
    ]);
  }

  // ── 백업 저장 (3.5) ─────────────────────────────────────
  function newBackup(g) { return { id: g.id, name: Store.backupFileName(g.name, new Date()), stage: "ask", err: "" }; }

  // b: newBackup의 값, redraw: 다시 그리기, close: [그만두기]·[닫기]
  function backupBox(b, redraw, close) {
    var box = el("div", { class: "box", "data-box": "backup" });
    if (H.inKakao) {
      box.appendChild(el("p", null, [el("b", { text: "카톡 안에서는 백업 파일을 저장할 수 없습니다." }), " 삼성 인터넷·Chrome으로 열어 주세요. 카톡 안의 명단은 삼성 인터넷·Chrome과 따로 저장됩니다."]));
      box.appendChild(H.copyBox());
      box.appendChild(row([btn("닫기", close)]));
      return box;
    }
    if (b.stage === "sent") {
      box.appendChild(el("p", null, [el("b", { text: "백업 파일을 내려받기로 보냈습니다. 다운로드 폴더에서 확인하세요" })]));
      box.appendChild(p(b.name, "file-name"));
      box.appendChild(row([btn("닫기", close)]));
      return box;
    }
    box.appendChild(p("이 이름으로 저장합니다:"));
    box.appendChild(p(b.name, "file-name"));
    box.appendChild(p("같은 이름의 파일이 있으면 휴대폰이 뒤에 (1)을 붙일 수 있습니다.", "hint"));
    box.appendChild(errLine(b.err));
    box.appendChild(row([btn("저장", function (e) {
      e.currentTarget.disabled = true;
      saveBackup(b).then(function () { b.stage = "sent"; b.err = ""; redraw(); }, function (x) { b.err = "백업 파일을 만들지 못했습니다. " + (x && x.message ? x.message : ""); redraw(); });
    }, { class: "primary", "data-act": "backup-save" }), btn("그만두기", close)]));
    return box;
  }

  function saveBackup(b) {
    if (typeof ExcelJS === "undefined") return Promise.reject(new Error("lib 폴더가 index.html 옆에 있는지 확인해 주세요."));
    var g = Store.byId(b.id);
    if (!g) return Promise.reject(new Error("모임을 찾지 못했습니다."));
    var sheets = Store.backupSheets(g, H.versionText, new Date());
    var wb = new ExcelJS.Workbook();
    writeSheets(wb, [["모임", sheets.info, [22, 34]], ["회원 명단", sheets.members, [16, 8, 8]], ["경기 기록 날짜", sheets.days, [12, 10, 9, 8, 8, 9, 8, 10, 11, 11, 10, 8, 12]],
      ["경기 기록 참가자", sheets.people, [12, 16, 8, 8, 10, 10, 8]], ["경기 기록", sheets.games, [12, 10, 10, 10, 14, 14, 14, 14, 10, 10]]]);
    return wb.xlsx.writeBuffer().then(function (buf) {
      H.download(new Blob([buf], { type: XLSX_TYPE }), b.name);
      H.report(Store.markBackup(b.id));
    });
  }

  var XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  // list: [[시트 이름, 글자·숫자 표 (첫 줄 = 머리글), 열 폭]]
  function writeSheets(wb, list) {
    list.forEach(function (x) {
      var ws = wb.addWorksheet(x[0]);
      x[1].forEach(function (r, i) {
        r.forEach(function (v, j) {
          var c = ws.getCell(i + 1, j + 1);
          c.value = v;                                        // 수식이 아닌 값만
          if (typeof v === "string") c.numFmt = "@";
          c.font = { name: "Arial", size: 10, bold: i === 0 };
        });
      });
      x[2].forEach(function (w, i) { ws.getColumn(i + 1).width = w; });
    });
  }

  // ── 모임 관리 ───────────────────────────────────────────
  function openGroups(kind) {
    gp = kind ? { kind: kind, name: "", err: "" } : null;
    renderGroups();
    H.show("groups");
  }

  function closeGp() { gp = null; renderGroups(); }

  function renderGroups() {
    var body = H.$("groups-body"), cur = Store.current();
    H.clear(body);
    body.appendChild(el("h2", { class: "view-title", text: "모임 관리" }));
    body.appendChild(row([
      btn("＋ 새 모임", function () { gp = { kind: "new", name: "", err: "" }; renderGroups(); }, { "data-act": "new-group" }),
      btn("백업 파일에서 복원", function () { gp = { kind: "restore", err: "" }; renderGroups(); }, { "data-act": "restore" })
    ]));
    if (gp && (gp.kind === "new" || gp.kind === "last")) body.appendChild(nameBox());
    if (gp && gp.kind === "restore") body.appendChild(restoreBox());
    var ul = el("ul", { class: "club-list" });
    Store.groups().forEach(function (g) {
      var li = el("li", { "data-group": g.name }, [
        el("div", { class: "club-row" }, [
          el("span", null, [el("b", { text: g.name }), " · 회원 " + g.members.length + "명" + (cur && cur.id === g.id ? " · 지금 모임" : "")]),
          el("span", { class: "club-acts" }, [
            btn("이름 바꾸기", function () { gp = { kind: "rename", id: g.id, name: g.name, err: "" }; renderGroups(); }, { "data-act": "rename" }),
            btn("백업", function () { gp = { kind: "backup", id: g.id, back: newBackup(g) }; renderGroups(); }, { "data-act": "backup" }),
            btn("삭제", function () { gp = { kind: "remove", id: g.id, step: 1, back: null }; renderGroups(); }, { "data-act": "remove" })
          ])
        ])
      ]);
      if (gp && gp.id === g.id && gp.kind === "rename") li.appendChild(nameBox());
      if (gp && gp.id === g.id && gp.kind === "backup") li.appendChild(backupBox(gp.back, renderGroups, closeGp));
      if (gp && gp.id === g.id && gp.kind === "remove") li.appendChild(removeBox(g));
      ul.appendChild(li);
    });
    body.appendChild(ul);
    body.appendChild(el("div", { class: "actions" }, [btn("처음으로", H.goHome, { "data-act": "home" })]));
  }

  // 새 모임 / 지난 명단으로 첫 모임 / 이름 바꾸기: 이름 칸 하나
  function nameBox() {
    var st = gp, last = st.kind === "last" ? Store.lastRoster() : null;
    var inp = el("input", { type: "text", "aria-label": "모임 이름", placeholder: "예: 화요 모임" });
    inp.value = st.name;
    var err = errLine(st.err);
    inp.addEventListener("input", function () { st.name = inp.value; err.textContent = ""; });
    function save() {
      var why = Store.checkGroupName(st.name, st.kind === "rename" ? st.id : null);
      if (why) { err.textContent = why; return; }
      if (st.kind === "rename") {
        if (H.report(Store.renameGroup(st.id, st.name))) { H.onGroupRenamed(); closeGp(); }
        return;
      }
      if (!H.report(Store.addGroup(st.name, last ? { members: last.members, settings: last.settings } : null))) return;
      gp = null;
      H.onGroupChanged();
      openMembers(last ? "지난 명단 " + last.members.length + "명으로 만들었습니다" + (last.skipped ? "(⚠가 있던 " + last.skipped + "줄은 뺐습니다)" : "") +
        ". 그날만 온 사람이 섞여 있을 수 있습니다. 회원이 아닌 사람은 회원 명단에서 지워 주세요."
        : "모임을 만들었습니다. 회원을 추가하거나 Excel에서 가져오세요.");
    }
    var box = el("div", { class: "box", "data-box": st.kind }, [
      p(st.kind === "rename" ? "새 이름을 넣어 주세요 (경기 기록은 그대로 이어집니다)" : last ? "지난 명단 " + last.members.length + "명으로 만들 모임의 이름을 넣어 주세요" : "모임 이름을 넣어 주세요 (30자까지)"),
      inp, err,
      row([btn(st.kind === "rename" ? "바꾸기" : "만들기", save, { class: "primary", "data-act": "name-save" }), btn("그만두기", closeGp)])
    ]);
    return box;
  }

  // 기록이 있으면 "앞 N 뒤", 없으면 ""
  function recordText(id, head, tail) { var n = Store.records(id).length; return n ? head + n + tail : ""; }

  // 삭제: 백업 권유 + 확인 두 번 (4.0.1)
  function removeBox(g) {
    var st = gp, box = el("div", { class: "warn-box", "data-box": "remove" });
    if (st.back) { box.appendChild(backupBox(st.back, renderGroups, function () { st.back = null; renderGroups(); })); return box; }
    if (st.step === 1) {
      box.appendChild(el("p", null, [el("b", { text: "'" + g.name + "' 모임(회원 " + g.members.length + "명" + recordText(g.id, ", 경기 기록 ", "일치") + ")을 삭제합니다." }), " 지금 것을 먼저 백업하세요. 백업 파일이 있으면 나중에 되살릴 수 있습니다."]));
      box.appendChild(row([
        btn("먼저 백업", function () { st.back = newBackup(g); renderGroups(); }, { class: "primary", "data-act": "remove-backup" }),
        btn("삭제로 계속", function () { st.step = 2; renderGroups(); }, { "data-act": "remove-next" }), btn("그만두기", closeGp)]));
      return box;
    }
    box.appendChild(el("p", null, [el("b", { text: "정말 삭제할까요? 이 기기에서는 되돌릴 수 없습니다." }), " 이 모임의 회원 명단·설정과 함께, 이 모임으로 만든 오늘 대진과 표시하던 출석도 지워집니다." + recordText(g.id, " 경기 기록 ", "일치도 모두 지워집니다.")]));
    box.appendChild(row([btn("'" + g.name + "' 삭제", function () {
      if (!H.report(Store.removeGroup(g.id))) return;
      H.onGroupRemoved(g.id);
      closeGp();
    }, { "data-act": "remove-yes" }), btn("그만두기", closeGp, { "data-act": "remove-no" })]));
    return box;
  }

  // ── 백업 파일에서 복원 (3.5) ──────────────────────────────
  function fileInput(id, onFile) {
    var f = el("input", { type: "file", id: id, accept: ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    f.addEventListener("change", function () { var x = f.files && f.files[0]; if (x) onFile(x); });
    return f;
  }

  function restoreBox() {
    var st = gp, box = el("div", { class: "box", "data-box": "restore" });
    box.appendChild(p("앱에서 저장한 백업 파일(대진앱백업_….xlsx)을 고르세요."));
    box.appendChild(fileInput("restore-file", function (file) {
      st.file = file.name; st.data = null; st.msgs = null; st.mode = null;
      H.readWorkbook(file).then(function (wb) {
        function table(name) { var ws = wb.getWorksheet(name); return ws ? H.sheetTable(ws).table : null; }
        var r = Store.parseBackup(table("모임"), table("회원 명단"), { days: table("경기 기록 날짜"), people: table("경기 기록 참가자"), games: table("경기 기록") });
        if (r.ok) st.data = r; else st.msgs = r.msgs;
      }).catch(function (e) { st.msgs = ["Excel 파일을 읽지 못했습니다. " + (e && e.message ? e.message : "")]; })
        .then(function () { if (gp === st) renderGroups(); });
    }));
    if (st.file) box.appendChild(el("p", null, ["고른 파일: ", el("b", { class: "file-name", text: st.file })]));
    if (st.msgs) {
      box.appendChild(errLine("복원하지 않았습니다."));
      st.msgs.slice(0, 10).forEach(function (m) { box.appendChild(errLine("⚠ " + m)); });
      if (st.msgs.length > 10) box.appendChild(errLine("그 밖에 " + (st.msgs.length - 10) + "건"));
    }
    if (st.data) restoreChoices(st, box);
    else box.appendChild(row([btn("그만두기", closeGp)]));
    return box;
  }

  function restoreChoices(st, box) {
    var d = st.data, same = Store.groups().filter(function (g) { return g.name === d.name; })[0];
    function done(id) { gp = null; H.onGroupChanged(); H.onRestored(id); openMembers("백업 파일에서 복원했습니다: " + st.file); }
    function make(name) {
      var r = Store.restoreNew(name, d);
      if (H.report(r)) done(r.id);
    }
    if (!same) {
      box.appendChild(el("p", { "data-info": "file", text: "모임 이름 '" + d.name + "' · 저장 시각 " + (d.savedAt || "모름") + " · 회원 " + d.members.length + "명" }));
      box.appendChild(el("p", { "data-info": "records", text: fileRecords(d) }));
      box.appendChild(row([btn("복원하기", function () { make(d.name); }, { class: "primary", "data-act": "restore-yes" }), btn("그만두기", closeGp)]));
      return;
    }
    if (st.back) { box.appendChild(backupBox(st.back, renderGroups, function () { st.back = null; renderGroups(); })); return; }
    var changed = same.changedAt ? Store.timeLabel(new Date(same.changedAt)) : "바꾼 적 없음";
    box.appendChild(el("p", null, [el("b", { text: "이 기기에 같은 이름의 모임 '" + d.name + "'이 있습니다." })]));
    var t = el("table", { class: "side-by-side" });
    [["", "이 기기", "백업 파일"], ["회원 수", same.members.length + "명", d.members.length + "명"], ["마지막 저장", changed, d.savedAt || "모름"],
      ["경기 기록", daysText(Store.records(same.id)), d.days ? daysText(d.days) : "없음 (옛 형식)"]].forEach(function (r, i) {
      t.appendChild(el("tr", null, r.map(function (v, j) { return el(i === 0 || j === 0 ? "th" : "td", { text: v }); })));
    });
    box.appendChild(el("div", { class: "table-wrap" }, [t]));
    if (st.mode === "over") {
      box.appendChild(el("p", null, [el("b", { text: "이 기기의 회원 " + same.members.length + "명이 백업 파일의 " + d.members.length + "명으로 바뀝니다. 지금 것을 먼저 백업하세요." })]));
      overRecords(d, Store.records(same.id)).forEach(function (t) { box.appendChild(p(t, "late-line")); });
      box.appendChild(row([
        btn("먼저 백업", function () { st.back = newBackup(same); renderGroups(); }, { class: "primary", "data-act": "restore-backup" }),
        btn("덮어쓰기", function () { if (H.report(Store.restoreOver(same.id, d))) done(same.id); }, { "data-act": "over-yes" }), btn("그만두기", closeGp)]));
    } else if (st.mode === "new") {
      var inp = el("input", { type: "text", "aria-label": "새 모임 이름" }), err = errLine("");
      inp.value = st.newName;
      inp.addEventListener("input", function () { st.newName = inp.value; err.textContent = ""; });
      box.appendChild(p("새 모임의 이름:"));
      box.appendChild(inp);
      box.appendChild(err);
      box.appendChild(row([btn("새 모임으로 복원", function () {
        var why = Store.checkGroupName(st.newName);
        if (why) { err.textContent = why; return; }
        make(st.newName);
      }, { class: "primary", "data-act": "new-yes" }), btn("그만두기", closeGp)]));
    } else {
      box.appendChild(row([
        btn("덮어쓰기", function () { st.mode = "over"; renderGroups(); }, { "data-act": "over" }),
        btn("새 모임으로", function () { st.mode = "new"; st.newName = Store.freeName(d.name); renderGroups(); }, { "data-act": "as-new" }),
        btn("그만두기", closeGp, { "data-act": "restore-no" })]));
    }
  }

  function daysText(days) { return days.length ? days.length + "일 (마지막 " + days[days.length - 1].date + ")" : "0일"; }
  function fileRecords(d) { return d.days ? "경기 기록 " + daysText(d.days) : "경기 기록이 없는 옛 형식의 백업입니다"; }
  // [덮어쓰기] 전에: 기록이 어떻게 되는지, 사라지는 날 (Q13)
  function overRecords(d, mine) {
    if (!d.days) return mine.length ? ["옛 형식의 백업이라 경기 기록이 없습니다. 이 기기의 기록 " + mine.length + "일은 그대로 둡니다."] : [];
    if (!mine.length) return d.days.length ? ["경기 기록 " + d.days.length + "일이 들어옵니다."] : [];
    var gone = mine.filter(function (x) { return !d.days.some(function (y) { return y.date === x.date; }); }).map(function (x) { return x.date; });
    return ["이 기기의 경기 기록 " + mine.length + "일이 백업 파일의 " + d.days.length + "일로 모두 바뀝니다." + (gone.length ? " 파일에 없어 사라지는 날 " + gone.length + "일: " + gone.join(", ") : "")];
  }

  // ── 회원 명단 ───────────────────────────────────────────
  function openMembers(msg) {
    mp = null;
    note = msg || "";
    if (!Store.current()) { openGroups("new"); return; }
    renderMembers();
    H.show("members");
  }

  function closeMp() { mp = null; renderMembers(); }

  function renderMembers() {
    var body = H.$("members-body"), g = Store.current();
    H.clear(body);
    if (!g) return;
    if (mp && mp.id && mp.id !== g.id) mp = null;
    body.appendChild(el("h2", { class: "view-title", text: g.name + " · 회원 " + g.members.length + "명" }));
    if (note) body.appendChild(el("div", { class: "notice" }, [p(note)]));
    var hint = mp && mp.kind === "backup" ? null : backupHint(g, "members");
    if (hint) body.appendChild(hint);
    body.appendChild(row([
      btn("＋ 회원 추가", function () { mp = { kind: "add", id: g.id, v: { name: "", gender: "", grade: "" }, tried: false }; renderMembers(); }, { "data-act": "add" }),
      btn("Excel에서 가져오기", function () { mp = { kind: "import", id: g.id, stage: "pick", err: "" }; renderMembers(); }, { "data-act": "import" }),
      btn("백업 저장", function () { mp = { kind: "backup", back: newBackup(g) }; renderMembers(); }, { "data-act": "backup" })
    ]));
    if (mp && mp.kind === "add") body.appendChild(memberCard(g, null));
    if (mp && mp.kind === "import") body.appendChild(importBox(g));
    if (mp && mp.kind === "backup") body.appendChild(backupBox(mp.back, renderMembers, closeMp));
    if (!g.members.length) body.appendChild(p("아직 회원이 없습니다.", "hint"));
    var ul = el("ul", { class: "club-list" });
    g.members.forEach(function (m) {
      var li = el("li", { "data-name": m.name }, [el("div", { class: "club-row" }, [
        el("span", null, [el("b", { text: m.name }), " · " + m.gender + " · " + m.grade]),
        btn("✎", function () {
          H.holdPos(function () { return li2(m.name); }, function () {
            mp = mp && mp.kind === "edit" && mp.name === m.name ? null : { kind: "edit", id: g.id, name: m.name, v: Store.plainMember(m), tried: false, ask: "" };
            renderMembers();
          });
        }, { class: "subtle", "aria-label": m.name + " 고치기" })
      ])]);
      if (mp && mp.kind === "edit" && mp.name === m.name) li.appendChild(memberCard(g, m));
      ul.appendChild(li);
    });
    body.appendChild(ul);
    body.appendChild(el("div", { class: "actions" }, [btn("처음으로", H.goHome, { "data-act": "home" })]));
  }
  function li2(name) {
    return Array.prototype.filter.call(H.$("members-body").querySelectorAll(".club-list li"), function (x) { return x.getAttribute("data-name") === name; })[0] || null;
  }

  // 회원 카드: 고친 값은 [저장]을 눌러야 바뀐다. 이름을 바꾸면·삭제하면 한 번 묻는다. m = null이면 새 회원
  function memberCard(g, m) {
    var st = mp, card = el("div", { class: "rest-card", "data-box": m ? "edit" : "add" });
    var warn = el("div");
    function paintWarn() {
      H.clear(warn);
      if (!st.tried) return;
      Store.checkMember(g.members, st.v, m ? m.name : null).forEach(function (t) { warn.appendChild(errLine("⚠ " + t)); });
      if (st.err) warn.appendChild(errLine("⚠ " + st.err));
    }
    var inp = el("input", { type: "text", placeholder: "이름", "aria-label": "회원 이름" });
    inp.value = st.v.name;
    inp.addEventListener("input", function () { st.v.name = inp.value; if (st.ask) { st.ask = ""; asks(); } paintWarn(); });
    card.appendChild(el("p", { class: "card-head" }, [inp]));
    [["성별", "gender", Store.GENDERS], ["급수", "grade", Store.GRADES]].forEach(function (x) {
      var c = H.choiceButtons(x[2].map(function (v) { return { value: v, text: v }; }), st.v[x[1]], function (v) { st.v[x[1]] = v; paintWarn(); }, x[0]);
      c.setAttribute("data-row", x[1]);
      card.appendChild(el("div", { class: "card-row" }, [el("span", { class: "card-label", text: x[0] }), c]));
    });
    card.appendChild(warn);
    var foot = el("div");
    card.appendChild(foot);

    function write() {
      var r = m ? Store.updateMember(g.id, m.name, st.v) : Store.addMember(g.id, st.v);
      if (r.reason === "input") { st.err = r.msg; st.tried = true; paintWarn(); return; }
      if (H.report(r)) { note = ""; H.keepScroll(closeMp); }
    }
    function save() {
      st.tried = true;
      paintWarn();
      if (Store.checkMember(g.members, st.v, m ? m.name : null).length) return;
      if (m && Store.plainMember(st.v).name !== m.name) { st.ask = "rename"; asks(); return; }
      write();
    }
    function asks() {
      H.clear(foot);
      if (st.ask === "rename") {
        foot.appendChild(el("p", null, [el("b", { text: "이름을 바꾸면 경기 기록에서는 다른 사람으로 셉니다" })]));
        foot.appendChild(row([btn("바꾸기", write, { class: "primary", "data-act": "rename-yes" }), btn("그만두기", function () { st.ask = ""; asks(); }, { "data-act": "rename-no" })]));
      } else if (st.ask === "remove") {
        foot.appendChild(el("p", null, [el("b", { text: m.name + " 님을 회원 명단에서 지울까요?" }), " 지난 경기 기록은 이름으로 남습니다."]));
        foot.appendChild(row([btn("삭제", function () { if (H.report(Store.removeMember(g.id, m.name))) { note = ""; H.keepScroll(closeMp); } }, { "data-act": "remove-yes" }),
          btn("그만두기", function () { st.ask = ""; asks(); }, { "data-act": "remove-no" })]));
      } else {
        foot.appendChild(row([btn("저장", save, { class: "primary", "data-act": "save" })]
          .concat(m ? [btn("삭제", function () { st.ask = "remove"; asks(); }, { "data-act": "remove" })] : [])
          .concat([btn("닫기", function () { H.keepScroll(closeMp); }, { "data-act": "close" })])));
        foot.appendChild(p("[저장]을 눌러야 바뀝니다.", "hint"));
      }
    }
    asks();
    paintWarn();
    return card;
  }

  // ── Excel에서 회원 가져오기 (3.4) ──────────────────────────
  function importBox(g) {
    var st = mp, box = el("div", { class: "box", "data-box": "import" });
    box.appendChild(p("이름·성별·급수 열이 있는 Excel 파일(.xlsx)을 고르세요. 첫 번째 시트의 첫 줄을 열 이름으로 읽고, 다른 열(번호·나이·연락처 등)은 읽지 않습니다."));
    box.appendChild(fileInput("import-file", function (file) {
      st.file = file.name; st.err = ""; st.stage = "pick"; st.c = null; st.picks = {};
      H.readWorkbook(file).then(function (wb) {
        if (wb.getWorksheet("모임") && wb.getWorksheet("회원 명단")) { st.err = "앱 백업 파일입니다 — [백업 파일에서 복원]을 쓰세요 (① 모임 → 모임 관리)"; return; }
        if (!wb.worksheets[0]) throw new Error("시트가 없습니다.");
        st.table = H.sheetTable(wb.worksheets[0]).table;
        if (!st.table.length) throw new Error("빈 시트입니다.");
        st.isSchedule = !!wb.getWorksheet("대진표 생성 기준");
        st.found = H.findColumns(st.table[0]);
        if ("name" in st.found && "gender" in st.found && "grade" in st.found) compare(st.found);
        else st.stage = "columns";
      }).catch(function (e) { st.err = "Excel 파일을 읽지 못했습니다 (.xlsx 파일인지 확인해 주세요). " + (e && e.message ? e.message : ""); })
        .then(function () { if (mp === st) renderMembers(); });
    }));
    function compare(cols) {
      var now = Store.byId(g.id);
      st.c = Store.compareImport(now ? now.members : [], st.table.slice(1).map(function (r, i) { return { line: i + 2, name: r[cols.name], gender: r[cols.gender], grade: r[cols.grade] }; }));
      st.table = null;
      st.stage = "confirm";
    }
    if (st.file) box.appendChild(el("p", null, ["파일: ", el("b", { class: "file-name", text: st.file })]));
    box.appendChild(errLine(st.err));
    if (st.stage === "columns") box.appendChild(columnPicker(st, function (cols) { st.err = ""; compare(cols); renderMembers(); }));
    if (st.stage === "confirm" || st.stage === "replace") importConfirm(g, st, box);
    else box.appendChild(row([btn("그만두기", closeMp, { "data-act": "import-no" })]));
    return box;
  }

  function columnPicker(st, onPick) {
    var box = el("div", { "data-box": "columns" }, [el("p", null, [el("b", { text: "열 이름을 알아볼 수 없습니다." }), " 어느 열이 무엇인지 골라 주세요."])]);
    var sels = {}, grid = el("div", { class: "picker-grid" });
    [["name", "이름"], ["gender", "성별"], ["grade", "급수"]].forEach(function (x) {
      var s = sels[x[0]] = el("select", { "data-col": x[0] });
      s.appendChild(el("option", { value: "", text: "고르기" }));
      st.table[0].forEach(function (h, i) { s.appendChild(el("option", { value: String(i), text: H.colLetter(i + 1) + "열" + (h ? ": " + h : "") })); });
      s.value = x[0] in st.found ? String(st.found[x[0]]) : "";
      grid.appendChild(el("label", { text: x[1] + " " }, [s]));
    });
    var err = errLine("");
    box.appendChild(grid);
    box.appendChild(err);
    box.appendChild(row([btn("이 열로 읽기", function () {
      var v = ["name", "gender", "grade"].map(function (k) { return sels[k].value; });
      if (v.indexOf("") >= 0) { err.textContent = "이름·성별·급수 열을 모두 골라 주세요."; return; }
      if (v[0] === v[1] || v[0] === v[2] || v[1] === v[2]) { err.textContent = "서로 다른 열을 골라 주세요."; return; }
      onPick({ name: Number(v[0]), gender: Number(v[1]), grade: Number(v[2]) });
    }, { class: "primary", "data-act": "columns-ok" })]));
    return box;
  }

  function importConfirm(g, st, box) {
    var c = st.c, usable = c.news.length + c.same.length + c.differ.length;
    var skip = c.warns.length ? "⚠ " + c.warns.length + "줄 빼고 " : "";
    box.appendChild(el("p", { "data-info": "import" }, [el("b", { text: "새 회원 " + c.news.length + " · 같은 이름 " + (c.same.length + c.differ.length) +
      "(정보가 다른 사람 " + c.differ.length + ") · ⚠ " + c.warns.length })]));
    if (st.isSchedule) box.appendChild(p("대진표 파일입니다. 게스트가 섞여 있을 수 있습니다.", "late-line"));
    if (c.differ.length) {
      box.appendChild(p("성별·급수가 다른 사람 — [합치기]에서 쓸 값을 고르세요:"));
      var ul = el("ul", { class: "club-list" });
      c.differ.forEach(function (x) {
        var ch = H.choiceButtons([{ value: "cur", text: "지금 값 " + x.cur.gender + " " + x.cur.grade }, { value: "file", text: "파일 값 " + x.file.gender + " " + x.file.grade }],
          st.picks[x.name] || "cur", function (v) { st.picks[x.name] = v; }, x.name);
        ul.appendChild(el("li", { "data-differ": x.name }, [el("div", { class: "club-row" }, [el("b", { text: x.name }), ch])]));
      });
      box.appendChild(ul);
      box.appendChild(row([btn("모두 파일 값으로", function () {
        c.differ.forEach(function (x) { st.picks[x.name] = "file"; });
        H.keepScroll(renderMembers);
      }, { "data-act": "all-file" })]));
    }
    if (c.warns.length) {
      box.appendChild(p("⚠ 줄은 빼고 가져옵니다:"));
      var wl = el("ul", { class: "warn-lines" });
      c.warns.forEach(function (w) { wl.appendChild(el("li", { text: w.line + "번째 줄 " + (w.name || "(이름 없음)") + " — " + w.msgs.join(" / ") })); });
      box.appendChild(wl);
    }
    var cancel = btn("그만두기", closeMp, { "data-act": "import-no" });
    function done(res, what) {
      if (!H.report(res)) return;
      note = what + ": " + st.file;
      mp = null;
      renderMembers();
      window.scrollTo(0, 0);
    }
    if (st.stage === "replace") {
      box.appendChild(el("p", null, [el("b", { text: "회원 명단이 파일의 " + usable + "명으로 바뀝니다. 바꿀까요?" })]));
      if (c.gone.length) box.appendChild(errLine("사라지는 회원 " + c.gone.length + "명: " + c.gone.join(", ")));
      box.appendChild(row([btn("바꾸기", function () { done(Store.replaceImport(g.id, c), "파일로 바꾸었습니다"); }, { class: "primary", "data-act": "replace-yes" }), cancel]));
      return;
    }
    box.appendChild(p("[합치기]: 파일에 없는 회원은 그대로 남습니다.", "hint"));
    box.appendChild(p("[바꾸기]: 파일의 값으로 바꾸고, 파일에 없는 회원은 사라집니다." + (c.gone.length ? " 사라지는 회원 " + c.gone.length + "명: " + c.gone.join(", ") : " 사라지는 회원은 없습니다."), "hint gone-line"));
    var a = btn(skip + "합치기", function () { done(Store.mergeImport(g.id, c, st.picks), "합쳤습니다"); }, { class: "primary", "data-act": "merge" });
    var b = btn(skip + "바꾸기", function () { st.stage = "replace"; H.keepScroll(renderMembers); }, { "data-act": "replace" });
    if (!usable) { a.disabled = b.disabled = true; box.appendChild(errLine("가져올 수 있는 줄이 없습니다.")); }
    box.appendChild(row([a, b, cancel]));
  }

  // ── 기록·통계 (8.2.4, 개정 18) ────────────────────────────
  var PERIODS = [{ value: "year", text: "올해" }, { value: "last", text: "지난해" }, { value: "custom", text: "직접 고르기" }];
  var AWARDS = [["rate", "승률상", function (x) { return Stats.pct(x); }], ["wins", "다승상", function (x) { return x.win + "승"; }], ["attend", "개근상", function (x) { return x.att + "회"; }]];

  function setPeriod(kind) {
    var y = Number(H.today().slice(0, 4)) - (kind === "last" ? 1 : 0);
    sp.kind = kind;
    sp.need = null;                                        // 기간을 바꾸면 자격 기준은 기본값으로
    if (kind !== "custom") { sp.from = y + "-01-01"; sp.to = y + "-12-31"; }
  }

  // keep: 보던 기간·탭 그대로 (지난 기록에서 돌아올 때)
  function openStats(keep) {
    var g = Store.current();
    if (!g) return;
    if (!keep || !sp || sp.id !== g.id) { sp = { id: g.id, tab: "award", grade: Stats.ALL }; setPeriod("year"); }
    Store.rereadRecords(g.id);
    renderStats();
    H.show("stats");
  }

  // 화면·이미지·Excel이 함께 쓰는 값
  function statsNow() {
    var g = Store.byId(sp.id), days = Stats.inPeriod(Store.records(g.id), sp.from, sp.to), base = Stats.needOf(days.length);
    return { g: g, days: days, total: Stats.totals(days), base: base, need: sp.need === null ? base : sp.need, period: sp.from + " – " + sp.to };
  }

  function renderStats() {
    var box = H.$("stats-body"), g = Store.byId(sp.id), st = Store.recordStatus(sp.id);
    H.clear(box);
    box.appendChild(el("h2", { class: "view-title", text: "기록·통계 — " + g.name }));
    if (st === "newer") box.appendChild(el("div", { class: "notice" }, [p("이 모임의 경기 기록은 더 새 버전의 앱이 만들었습니다. 화면을 새로 고쳐 주세요. 자료는 그대로 두었습니다.")]));
    else if (st === "stuck") box.appendChild(el("div", { class: "notice" }, [p("저장된 경기 기록을 읽지 못했습니다. 자료는 그대로 두었습니다.")]));
    else if (Store.recordBroken(sp.id)) box.appendChild(el("div", { class: "notice" }, [p("읽지 못한 옛 경기 기록이 있어 따로 옮겨 두었습니다. 백업 파일이 있으면 [모임 관리] → [백업 파일에서 복원]으로 되살려 주세요.")]));
    box.appendChild(H.choiceButtons(PERIODS, sp.kind, function (v) { setPeriod(v); H.keepScroll(renderStats); }, "기간"));
    var cont = el("div");
    if (sp.kind === "custom") {
      box.appendChild(el("div", { class: "period" }, [["from", "시작일"], ["to", "종료일"]].map(function (x) {
        var inp = el("input", { type: "date", "data-period": x[0] });
        inp.value = sp[x[0]];
        inp.addEventListener("change", function () { sp[x[0]] = inp.value; sp.need = null; renderPeriod(cont); });   // 날짜 칸은 다시 그리지 않는다
        return el("label", null, [x[1], inp]);
      })));
    }
    box.appendChild(cont);
    renderPeriod(cont);
    box.appendChild(el("div", { class: "actions" }, [btn("처음으로", H.goHome, { "data-act": "home" })]));
  }

  function renderPeriod(box) {
    H.clear(box);
    if (!sp.from || !sp.to) { box.appendChild(errLine("시작일과 종료일을 골라 주세요.")); return; }
    if (sp.from > sp.to) { box.appendChild(errLine("시작일이 종료일보다 늦습니다.")); return; }
    var v = statsNow();
    box.appendChild(p(v.period, "hint"));
    if (!v.days.length) { box.appendChild(p("이 기간의 기록이 없습니다.")); return; }
    box.appendChild(el("p", { class: "summary-line", "data-info": "period", text: "모임 " + v.total.days + "회 · " + v.total.games + "경기 · 점수 입력 " + v.total.scored + "경기" }));
    function again() { H.keepScroll(function () { renderPeriod(box); }); }
    box.appendChild(H.tabBar([["award", "시상"], ["table", "전체 표"], ["days", "지난 기록"]], sp.tab, "stab", function (t) { sp.tab = t; again(); }));
    if (sp.tab === "days") { box.appendChild(dayList(v)); return; }
    var tabs = Stats.tabs(v.g.members.map(function (m) { return m.grade; }));
    if (tabs.indexOf(sp.grade) < 0) sp.grade = Stats.ALL;
    box.appendChild(H.choiceButtons(tabs.map(function (t) { return { value: t, text: t }; }), sp.grade, function (t) { sp.grade = t; again(); }, "급수"));
    if (sp.tab === "award") awardView(v, box, again); else tableView(v, box);

    var err = errLine(""), notes = el("div");
    box.appendChild(row([btn("통계 Excel 저장", function () { saveStats(v, err, notes); }, { "data-act": "stats-excel" })]
      .concat(sp.tab === "award" ? [btn("이미지 공유", function () { shareAwards(v, err, notes); }, { class: "primary", "data-act": "award-image" })] : [])));
    box.appendChild(notes);
    box.appendChild(err);
  }

  // 같은 순위끼리 묶는다 (공동 수상은 함께)
  function groupRanks(list) {
    var out = [];
    list.forEach(function (x) { var g = out[out.length - 1]; if (g && g.rank === x.rank) g.people.push(x); else out.push({ rank: x.rank, people: [x] }); });
    return out;
  }

  function awardView(v, box, again) {
    var a = Stats.awards(v.days, v.g.members, sp.grade, v.need);
    function step(d) { return function () { var n = v.need + d; sp.need = n === v.base ? null : n; again(); }; }
    var less = btn("−", step(-1), { "data-act": "need-less", "aria-label": "자격 횟수 줄이기" }), more = btn("＋", step(1), { "data-act": "need-more", "aria-label": "자격 횟수 늘리기" });
    less.disabled = v.need <= 1;
    more.disabled = v.need >= v.days.length;
    AWARDS.forEach(function (w) {
      box.appendChild(el("h3", { class: "award", text: w[1] }));
      if (w[0] === "rate") {
        box.appendChild(el("div", { class: "need" }, [el("span", { text: "자격" }), less, el("b", { "data-info": "need", text: v.need + "회 이상 참가" }), more]
          .concat(v.need === v.base ? [] : [el("span", { class: "tag", "data-info": "need-changed", text: "기준 바꿈 (기본 " + v.base + "회)" })])));
      }
      if (!a[w[0]].length) { box.appendChild(p("수상자 없음", "hint")); return; }
      var t = el("table", { class: "stats-table", "data-award": w[0] });
      a[w[0]].forEach(function (x) {
        t.appendChild(el("tr", null, [el("td", { text: x.rank + "위" }), el("td", { class: "left" }, [el("b", { text: x.name })]), el("td", { text: x.grade }), el("td", { text: w[2](x) })]));
      });
      box.appendChild(el("div", { class: "table-wrap" }, [t]));
    });
  }

  function tableView(v, box) {
    var list = Stats.rows(v.days, v.g.members, sp.grade, v.need), t = el("table", { class: "stats-table", "data-table": "all" });
    if (!list.length) { box.appendChild(p("이 급수의 회원이 없습니다.", "hint")); return; }
    t.appendChild(el("tr", null, ["순위", "이름", "급수", "참가", "경기", "승", "패", "승률", "득점", "실점", "득실차"].map(function (h) { return el("th", { text: h }); })));
    list.forEach(function (x) {
      var tag = x.past ? "(지난 회원)" : x.short ? "자격 미달" : "";
      t.appendChild(el("tr", null, [el("td", { text: x.rank === null ? "–" : String(x.rank) }), el("td", { class: "left" }, [x.name].concat(tag ? [el("span", { class: "tag", text: tag })] : []))]
        .concat([x.grade || "–", x.att, x.games, x.win, x.loss, Stats.pct(x), x.pf, x.pa, Stats.signed(x.diff)].map(function (c) { return el("td", { text: String(c) }); }))));
    });
    box.appendChild(el("div", { class: "table-wrap" }, [t]));
  }

  function dayList(v) {
    var ul = el("ul", { class: "club-list" });
    v.days.slice().reverse().forEach(function (d) {
      ul.appendChild(el("li", { "data-date": d.date }, [el("div", { class: "club-row" }, [
        el("span", null, [el("b", { text: H.dateLabel(d.date) }), " · " + d.games.length + "경기 · 점수 " + Stats.scoredCount(d)]),
        btn("열기", function () { H.openPast(v.g.id, d.date); }, { "data-act": "past-open" })])]));
    });
    return ul;
  }

  function dates(v) { return (sp.from + "-" + sp.to).replace(/(\d{4})-(\d\d)-(\d\d)/g, "$1$2$3"); }

  function shareAwards(v, err, notes) {
    var a = Stats.awards(v.days, v.g.members, sp.grade, v.need);
    H.sharePng(function () {
      return ScheduleImage.awardsBlob({ title: "시상 — " + sp.grade, sub: v.g.name + " · " + v.period, base: "모임 " + v.days.length + "회 · 승률상 자격 " + v.need + "회 이상 참가",
        awards: AWARDS.map(function (w) {
          return { title: w[1], groups: groupRanks(a[w[0]]).map(function (g) { return { rank: g.rank, names: g.people.map(function (x) { return x.name + " " + x.grade; }), value: w[2](g.people[0]) }; }) };
        }) });
    }, "시상_" + Store.safeName(v.g.name) + "_" + dates(v) + "_" + sp.grade + ".png", "배드민턴 시상", err, notes);
  }

  // 통계 Excel (9절 개정 18): 통계 정보 / 시상 / 사람별 통계 / 날짜별 참가
  function statsSheets(v, now) {
    var info = [["항목", "값"], ["모임", v.g.name], ["기간", v.period], ["모임 횟수", v.total.days], ["경기 수", v.total.games], ["점수 입력 수", v.total.scored],
      ["자격 횟수", v.need + "회 (" + (v.need === v.base ? "기본" : "바꿈, 기본 " + v.base + "회") + ")"], ["앱 버전", H.versionText], ["저장 시각", Store.timeLabel(now)]];
    var award = [["구분", "상", "순위", "이름", "급수", "값", "참가 횟수"]], tabs = Stats.tabs(v.g.members.map(function (m) { return m.grade; })), inGrade = {};
    tabs.forEach(function (t) {
      var a = Stats.awards(v.days, v.g.members, t, v.need);
      AWARDS.forEach(function (w) { a[w[0]].forEach(function (x) { award.push([t, w[1], x.rank, x.name, x.grade, w[2](x), x.att]); }); });
      if (t !== Stats.ALL) Stats.rows(v.days, v.g.members, t, v.need).forEach(function (x) { inGrade[x.name] = x.rank; });
    });
    var all = Stats.rows(v.days, v.g.members, Stats.ALL, v.need);
    var people = [["이름", "급수", "참가", "경기", "승", "패", "승률", "득점", "실점", "득실차", "전체 순위", "급수 안 순위", "비고"]].concat(all.map(function (x) {
      return [x.name, x.grade || "–", x.att, x.games, x.win, x.loss, Stats.pct(x), x.pf, x.pa, x.diff, x.rank === null ? "–" : x.rank, inGrade[x.name] == null ? "–" : inGrade[x.name],
        x.past ? "지난 회원" : x.short ? "자격 미달" : ""];
    }));
    function came(d, name, guest) { return d.people.some(function (q) { return q[0] === name && !!q[5] === guest; }); }
    var att = [["이름"].concat(v.days.map(function (d) { return d.date; }), ["참가 횟수"])].concat(all.map(function (x) { return x; }).sort(function (a, b) { return a.name < b.name ? -1 : 1; }).map(function (x) {
      return [x.name].concat(v.days.map(function (d) { return came(d, x.name, false) ? "○" : ""; }), [x.att]);
    }));
    [["참가 인원", 0], ["게스트 인원", 1]].forEach(function (k) {
      var n = v.days.map(function (d) { return d.people.filter(function (q) { return k[1] ? q[5] : !q[5]; }).length; });
      att.push([k[0]].concat(n, [n.reduce(function (a, b) { return a + b; }, 0)]));
    });
    return [["통계 정보", info, [16, 40]], ["시상", award, [8, 10, 8, 16, 8, 10, 10]], ["사람별 통계", people, [16, 8, 8, 8, 8, 8, 9, 8, 8, 9, 10, 12, 12]],
      ["날짜별 참가", att, [16].concat(v.days.map(function () { return 12; }), [10])]];
  }

  function saveStats(v, err, notes) {
    err.textContent = "";
    H.clear(notes);
    if (H.inKakao) {
      notes.appendChild(el("div", { class: "warn-box" }, [el("p", null, [el("b", { text: "카톡 안에서는 Excel을 저장할 수 없습니다." }), " 삼성 인터넷·Chrome으로 열어 주세요."]), H.copyBox()]));
      return;
    }
    if (typeof ExcelJS === "undefined") { err.textContent = "Excel 기능을 불러오지 못했습니다. lib 폴더가 index.html 옆에 있는지 확인해 주세요."; return; }
    var name = "대진앱통계_" + Store.safeName(v.g.name) + "_" + dates(v) + ".xlsx", wb = new ExcelJS.Workbook();
    writeSheets(wb, statsSheets(v, new Date()));
    wb.xlsx.writeBuffer().then(function (buf) {
      H.download(new Blob([buf], { type: XLSX_TYPE }), name);
      notes.appendChild(p("내려받기로 보냈습니다: " + name, "hint"));
    }).catch(function (e) { err.textContent = "Excel 파일을 만들지 못했습니다. " + (e && e.message ? e.message : ""); });
  }

  function init(host) {
    H = host;
    H.$("home-stats").addEventListener("click", function () { openStats(false); });
    H.$("group-pick").addEventListener("click", function () { renderPicker(H.$("group-list").hidden); });
    H.$("group-manage").addEventListener("click", function () { openGroups(null); });
    H.$("home-new-group").addEventListener("click", function () { openGroups("new"); });
    H.$("home-restore").addEventListener("click", function () { openGroups("restore"); });
    H.$("home-from-last").addEventListener("click", function () { openGroups("last"); });
    H.$("home-members").addEventListener("click", function () { openMembers(""); });
  }

  // 다른 창에서 바뀐 값을 새로 읽은 뒤: 열린 상자를 닫고 지금 보는 화면을 다시 그린다
  function refresh(view) {
    gp = null; mp = null; note = "";
    if (view === "groups") renderGroups();
    if (view === "stats") { if (sp && Store.byId(sp.id)) renderStats(); else H.goHome(); }
    if (view === "members") { if (Store.current()) renderMembers(); else openGroups(null); }
  }

  return { init: init, renderPicker: renderPicker, backupHint: backupHint, openGroups: openGroups, openMembers: openMembers, openStats: openStats, refresh: refresh };
})();
