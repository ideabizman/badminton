/*
 * image.js — 전체 대진표(시간 × 코트 격자) 한 장을 PNG로 그린다 (CLAUDE.md 8절 이미지 공유).
 * 외부 라이브러리 없이 캔버스에 직접 그린다. 크기는 기기 화면 배율과 관계없이 고정 픽셀이다.
 */
(function (global) {
  "use strict";

  var L = {
    pad: 24, timeW: 170, cellW: 300, headerH: 150, headRowH: 56, rowH: 150, legendH: 70,
    nameFont: 28, nameFontMin: 22
  };
  var FONT = '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
  var COLOR = {
    bg: "#ffffff", text: "#1f2328", muted: "#5f6b7a", line: "#a6a6a6", head: "#dde4ee",
    empty: "#f2f2f2", emptyText: "#808080",
    done: "#d9d9d9", doneVeil: "rgba(160, 160, 160, 0.45)",   // 재편성 결과의 진행된 시간대 (개정 10)
    type: { "남복": "#dce9f7", "여복": "#fbe3ea", "혼복": "#e6f2df" }   // 화면 style.css·Excel과 같은 색
  };

  function size(courts, nSlots) {
    return {
      width: L.pad * 2 + L.timeW + L.cellW * courts,
      height: L.pad + L.headerH + L.headRowH + L.rowH * nSlots + L.legendH + L.pad
    };
  }

  function pad2(v) { return (v < 10 ? "0" : "") + v; }

  function dateLabel(s) {
    var d = new Date(s + "T00:00:00");
    if (isNaN(d)) return s;
    return s + " (" + "일월화수목금토".charAt(d.getDay()) + ")";
  }

  function fileName(R) {
    return "대진표_" + R.settings.date.replace(/-/g, "") + "_" + R.seed + (R.rest ? "_재편성" + R.rest.n : "") + ".png";
  }

  function font(px, bold) { return (bold ? "bold " : "") + px + "px " + FONT; }

  // 글자가 maxW보다 넓으면 글자 크기를 minPx까지 줄인다. 그래도 넓으면 칸 안에서 자른다
  function fitText(ctx, text, x, y, maxW, px, minPx, bold, stats) {
    var cur = px;
    ctx.font = font(cur, bold);
    while (ctx.measureText(text).width > maxW && cur > minPx) { cur -= 1; ctx.font = font(cur, bold); }
    if (stats) {
      if (cur < px) stats.shrunk += 1;
      stats.minFont = Math.min(stats.minFont, cur);
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(x - maxW / 2, y - cur, maxW, cur * 2);
    ctx.clip();
    ctx.fillText(text, x, y);
    ctx.restore();
    if (stats && ctx.measureText(text).width > maxW) stats.clipped += 1;
  }

  // R: app.js의 결과 객체 (settings, seed, version, roster, rows(show1·show2 포함), S, loads, lastEnd)
  // summary: 화면 요약 줄과 같은 글 ("31명 · 3면 · 30경기 · 빈 코트 0 · 2연속 0회 …")
  function draw(R, summary, canvas) {
    var s = R.settings;
    var courts = s.courts, nSlots = R.S;
    var sz = size(courts, nSlots);
    canvas = canvas || document.createElement("canvas");
    canvas.width = sz.width;
    canvas.height = sz.height;
    var ctx = canvas.getContext("2d");
    var stats = { shrunk: 0, clipped: 0, minFont: L.nameFont };
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = COLOR.bg;
    ctx.fillRect(0, 0, sz.width, sz.height);

    // 머리글 3줄: 제목 / 날짜·대진 번호·앱 버전 / 화면 요약 줄 (W5b)
    var center = sz.width / 2, inner = sz.width - L.pad * 2;
    var line2 = dateLabel(s.date) + " · 대진 번호 " + R.seed + " · 앱 버전 " + R.version +
      (R.rest ? " · 재편성 " + R.rest.n + "회 · " + Scheduler.slotTime(s.start, s.minutes, R.rest.T) + " 기준" : "");   // 8.1 (개정 10)
    var line3 = summary || (R.roster.length + "명 · " + courts + "면 · " + R.rows.length + "경기");
    ctx.fillStyle = COLOR.text;
    fitText(ctx, "배드민턴 대진표", center, L.pad + 26, inner, 36, 24, true, null);
    fitText(ctx, line2, center, L.pad + 76, inner, 26, 18, true, null);
    ctx.fillStyle = COLOR.muted;
    fitText(ctx, line3, center, L.pad + 120, inner, 24, 16, false, null);

    var top = L.pad + L.headerH;
    var x0 = L.pad, xGrid = L.pad + L.timeW;

    // 열 제목
    ctx.fillStyle = COLOR.head;
    ctx.fillRect(x0, top, L.timeW + L.cellW * courts, L.headRowH);
    ctx.fillStyle = COLOR.text;
    ctx.font = font(24, true);
    ctx.fillText("시간", x0 + L.timeW / 2, top + L.headRowH / 2);
    for (var c = 1; c <= courts; c++) ctx.fillText("코트 " + c, xGrid + L.cellW * (c - 1) + L.cellW / 2, top + L.headRowH / 2);

    var bySlot = {};
    R.rows.forEach(function (r) { bySlot[r.slot + ":" + r.court] = r; });
    var y = top + L.headRowH;
    for (var slot = 0; slot < nSlots; slot++) {
      var done = R.rest && slot <= R.rest.T;   // 진행된 시간대: 회색 + "진행됨" (Q2)
      ctx.fillStyle = done ? COLOR.done : COLOR.head;
      ctx.fillRect(x0, y, L.timeW, L.rowH);
      ctx.fillStyle = done ? COLOR.emptyText : COLOR.text;
      ctx.font = font(24, true);
      ctx.fillText(Scheduler.slotTime(s.start, s.minutes, slot), x0 + L.timeW / 2, y + L.rowH / 2 - (done ? 28 : 16));
      ctx.font = font(22, false);
      ctx.fillText("~" + Scheduler.slotTime(s.start, s.minutes, slot + 1), x0 + L.timeW / 2, y + L.rowH / 2 + (done ? 2 : 16));
      if (done) { ctx.font = font(22, true); ctx.fillText("진행됨", x0 + L.timeW / 2, y + L.rowH / 2 + 34); }
      if (!R.loads[slot]) {
        // D3: 경기가 하나도 없는 시간대는 줄 전체에 한 문구 (칸 선은 아래에서 이 줄만 건너뜀)
        ctx.fillStyle = COLOR.empty;
        ctx.fillRect(xGrid, y, L.cellW * courts, L.rowH);
        ctx.fillStyle = COLOR.emptyText;
        ctx.font = font(26, true);
        ctx.fillText("이 시간에는 경기 없음", xGrid + L.cellW * courts / 2, y + L.rowH / 2);
        y += L.rowH;
        continue;
      }
      for (c = 1; c <= courts; c++) {
        var cx = xGrid + L.cellW * (c - 1);
        var mid = cx + L.cellW / 2;
        var m = bySlot[slot + ":" + c];
        if (m) {
          ctx.fillStyle = COLOR.type[m.type];
          ctx.fillRect(cx, y, L.cellW, L.rowH);
          ctx.fillStyle = COLOR.muted;
          ctx.font = font(22, false);
          ctx.fillText(m.type, mid, y + 24);
          ctx.fillText("vs", mid, y + 88);
          ctx.fillStyle = COLOR.text;
          // show1·show2: 화면과 같은 표시 순서 (8.1, 혼복은 남자 먼저)
          fitText(ctx, m.show1.join(" · "), mid, y + 57, L.cellW - 16, L.nameFont, L.nameFontMin, true, stats);
          fitText(ctx, m.show2.join(" · "), mid, y + 120, L.cellW - 16, L.nameFont, L.nameFontMin, true, stats);
          if (done) { ctx.fillStyle = COLOR.doneVeil; ctx.fillRect(cx, y, L.cellW, L.rowH); }   // 진행된 경기는 흐리게
        } else {
          ctx.fillStyle = COLOR.empty;
          ctx.fillRect(cx, y, L.cellW, L.rowH);
          ctx.fillStyle = COLOR.emptyText;
          ctx.font = font(24, false);
          ctx.fillText("(빈 코트)", mid, y + L.rowH / 2);
        }
      }
      y += L.rowH;
    }

    // 칸 선
    ctx.strokeStyle = COLOR.line;
    ctx.lineWidth = 1;
    var gridBottom = top + L.headRowH + L.rowH * nSlots;
    var gridRight = xGrid + L.cellW * courts;
    ctx.beginPath();
    for (var yy = top; yy <= gridBottom; yy += (yy === top ? L.headRowH : L.rowH)) { ctx.moveTo(x0, yy + 0.5); ctx.lineTo(gridRight, yy + 0.5); }
    ctx.moveTo(x0 + 0.5, top); ctx.lineTo(x0 + 0.5, gridBottom);
    for (c = 0; c <= courts; c++) {
      var xx = xGrid + L.cellW * c;
      if (c === 0 || c === courts) { ctx.moveTo(xx + 0.5, top); ctx.lineTo(xx + 0.5, gridBottom); continue; }
      // 코트 사이 세로선은 경기 없는 줄을 건너뛴다
      ctx.moveTo(xx + 0.5, top); ctx.lineTo(xx + 0.5, top + L.headRowH);
      for (var sl = 0; sl < nSlots; sl++) {
        if (!R.loads[sl]) continue;
        var y1 = top + L.headRowH + L.rowH * sl;
        ctx.moveTo(xx + 0.5, y1); ctx.lineTo(xx + 0.5, y1 + L.rowH);
      }
    }
    ctx.stroke();

    // 경기 종류 색 설명
    var ly = gridBottom + L.legendH / 2;
    var lx = x0;
    ctx.textAlign = "left";
    ctx.font = font(22, false);
    ["남복", "여복", "혼복"].forEach(function (k) {
      ctx.fillStyle = COLOR.type[k];
      ctx.fillRect(lx, ly - 16, 80, 32);
      ctx.strokeRect(lx + 0.5, ly - 15.5, 79, 31);
      ctx.fillStyle = COLOR.text;
      ctx.textAlign = "center";
      ctx.fillText(k, lx + 40, ly);
      lx += 96;
    });
    ctx.textAlign = "left";
    ctx.fillStyle = COLOR.muted;
    var endFull = Scheduler.slotTime(s.start, s.minutes, nSlots);
    ctx.fillText(R.rows.length + "경기 · " + s.minutes + "분씩 · " + s.start + " ~ " + endFull +
      (R.lastEnd && R.lastEnd !== endFull ? " · 실제 마지막 경기 종료 " + R.lastEnd : ""), lx + 12, ly);

    return { canvas: canvas, width: sz.width, height: sz.height, stats: stats };
  }

  function toPngBlob(R, summary) {
    var d = draw(R, summary);
    return new Promise(function (resolve, reject) {
      d.canvas.toBlob(function (blob) {
        if (blob) resolve({ blob: blob, width: d.width, height: d.height, stats: d.stats });
        else reject(new Error("이미지를 만들지 못했습니다."));
      }, "image/png");
    });
  }

  // ── 통계·시상 이미지 (개정 18, 8.2.6). 결과만 그린다. 위의 대진표 그리기와 따로 움직인다 ─────────────
  var S = { width: 1038, pad: 24, headerH: 186, rowH: 52, foot: 28, cols: [80, 270, 90, 90, 80, 80, 150, 150],
    titleH: 64, rankW: 110, valueW: 170, lineH: 44, nameFont: 26 };
  var STAT_HEAD = ["순위", "이름", "급수", "경기", "승", "패", "승률", "득실차"];

  function sheet(height, lines) {
    var canvas = document.createElement("canvas");
    canvas.width = S.width;
    canvas.height = height;
    var ctx = canvas.getContext("2d"), inner = S.width - S.pad * 2, mid = S.width / 2;
    ctx.fillStyle = COLOR.bg;
    ctx.fillRect(0, 0, S.width, height);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = COLOR.text;
    fitText(ctx, lines[0], mid, S.pad + 28, inner, 38, 24, true, null);
    fitText(ctx, lines[1], mid, S.pad + 84, inner, 28, 14, true, null);
    ctx.fillStyle = COLOR.muted;
    fitText(ctx, lines[2], mid, S.pad + 132, inner, 26, 16, false, null);
    return { canvas: canvas, ctx: ctx };
  }

  // o: {title, sub, base, rows: [[순위, 이름, 급수, 경기, 승, 패, 승률, 득실차]]} (모두 글자)
  function drawStats(o) {
    var height = S.pad + S.headerH + S.rowH * (o.rows.length + 1) + S.foot + S.pad;
    var c = sheet(height, [o.title, o.sub, o.base]), ctx = c.ctx, y = S.pad + S.headerH, stats = { shrunk: 0, clipped: 0, minFont: S.nameFont };
    [STAT_HEAD].concat(o.rows).forEach(function (r, i) {
      var x = S.pad;
      ctx.fillStyle = i === 0 ? COLOR.head : i % 2 ? COLOR.bg : "#f6f7f9";
      ctx.fillRect(S.pad, y, S.width - S.pad * 2, S.rowH);
      ctx.fillStyle = COLOR.text;
      r.forEach(function (v, j) {
        fitText(ctx, v, x + S.cols[j] / 2, y + S.rowH / 2, S.cols[j] - 12, i ? S.nameFont : 24, 13, i === 0 || j < 2, stats);
        x += S.cols[j];
      });
      ctx.strokeStyle = COLOR.line;
      ctx.lineWidth = 1;
      ctx.strokeRect(S.pad + 0.5, y + 0.5, S.width - S.pad * 2 - 1, S.rowH);
      y += S.rowH;
    });
    return { canvas: c.canvas, width: S.width, height: height, stats: stats };
  }

  // 이름들을 폭에 맞춰 줄로 나눈다. 이름 하나를 가르지 않고, 빼지도 않는다 (공동 수상자가 많을 때)
  function wrapNames(ctx, names, maxW) {
    var lines = [], cur = "";
    names.forEach(function (n) {
      var t = cur ? cur + " · " + n : n;
      if (cur && ctx.measureText(t).width > maxW) { lines.push(cur); cur = n; } else cur = t;
    });
    lines.push(cur);
    return lines;
  }

  // o: {title, sub, base, awards: [{title, groups: [{rank, names: [글자], value}]}]}
  function drawAwards(o) {
    var probe = document.createElement("canvas").getContext("2d"), nameW = S.width - S.pad * 2 - S.rankW - S.valueW;
    probe.font = font(S.nameFont, true);
    var height = S.pad + S.headerH + S.foot + S.pad;
    var parts = o.awards.map(function (a) {
      var groups = a.groups.map(function (g) { var l = wrapNames(probe, g.names, nameW - 24); return { g: g, lines: l, h: Math.max(1, l.length) * S.lineH + 16 }; });
      height += S.titleH + (groups.length ? groups.reduce(function (n, x) { return n + x.h; }, 0) : S.lineH + 16);
      return { title: a.title, groups: groups };
    });
    var c = sheet(height, [o.title, o.sub, o.base]), ctx = c.ctx, y = S.pad + S.headerH, x0 = S.pad, stats = { shrunk: 0, clipped: 0, minFont: S.nameFont };
    parts.forEach(function (p) {
      ctx.fillStyle = COLOR.head;
      ctx.fillRect(x0, y, S.width - S.pad * 2, S.titleH);
      ctx.fillStyle = COLOR.text;
      fitText(ctx, p.title, S.width / 2, y + S.titleH / 2, S.width - S.pad * 2 - 24, 28, 18, true, stats);
      y += S.titleH;
      if (!p.groups.length) {
        ctx.fillStyle = COLOR.emptyText;
        ctx.font = font(24, false);
        ctx.fillText("수상자 없음", S.width / 2, y + (S.lineH + 16) / 2);
        y += S.lineH + 16;
      }
      p.groups.forEach(function (x) {
        ctx.fillStyle = COLOR.text;
        fitText(ctx, x.g.rank + "위", x0 + S.rankW / 2, y + x.h / 2, S.rankW - 12, 28, 18, true, stats);
        x.lines.forEach(function (l, i) { fitText(ctx, l, x0 + S.rankW + nameW / 2, y + 8 + S.lineH * i + S.lineH / 2, nameW - 12, S.nameFont, 13, true, stats); });
        fitText(ctx, x.g.value, x0 + S.rankW + nameW + S.valueW / 2, y + x.h / 2, S.valueW - 12, 28, 18, true, stats);
        ctx.strokeStyle = COLOR.line;
        ctx.lineWidth = 1;
        ctx.strokeRect(x0 + 0.5, y + 0.5, S.width - S.pad * 2 - 1, x.h);
        y += x.h;
      });
    });
    return { canvas: c.canvas, width: S.width, height: height, stats: stats };
  }

  function blobOf(d) {
    return new Promise(function (resolve, reject) {
      d.canvas.toBlob(function (blob) {
        if (blob) resolve({ blob: blob, width: d.width, height: d.height, stats: d.stats }); else reject(new Error("이미지를 만들지 못했습니다."));
      }, "image/png");
    });
  }
  function statsBlob(o) { return blobOf(drawStats(o)); }
  function awardsBlob(o) { return blobOf(drawAwards(o)); }

  global.ScheduleImage = { LAYOUT: L, COLOR: COLOR, size: size, draw: draw, toPngBlob: toPngBlob, fileName: fileName,
    drawStats: drawStats, drawAwards: drawAwards, statsBlob: statsBlob, awardsBlob: awardsBlob };
})(this);
