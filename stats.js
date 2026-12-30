/*
 * stats.js — 경기 기록에서 개인 통계·순위·시상을 계산한다 (CLAUDE.md 개정 18의 8.2, _work\plan_w2_2.md 4.1). 화면(DOM)·저장소를 건드리지 않는다.
 * 하루 기록 day의 모양은 store.js와 같다: people [[이름, 성별, 급수, 참가, 퇴장, 게스트 0/1]],
 *   games [[시간대, 코트, 종류, 팀1, 팀1, 팀2, 팀2, 점수1, 점수2]] (사람은 people의 번호, 점수가 없으면 null)
 * 점수가 있는 경기만 센다. 승률은 분수로 비교하고 보일 때만 반올림한다.
 */
var Stats = (function () {
  "use strict";

  var ALL = "전체", GRADES = ["A", "B", "C", "D", "초심"];

  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function hasScore(g) { return g[7] !== null && g[8] !== null; }
  function scoredCount(day) { return day.games.filter(hasScore).length; }

  // 이름 → {name, att 참가 횟수, games, win, loss, pf 득점, pa 실점, diff}. skipGuest: 그날 게스트였던 사람은 그날만 뺀다 (Q12)
  function tally(days, skipGuest) {
    var L = Object.create(null);
    days.forEach(function (d) {
      var who = d.people.map(function (p) {
        if (skipGuest && p[5]) return null;
        var x = L[p[0]] || (L[p[0]] = blank(p[0]));
        x.att += 1;
        return x;
      });
      d.games.forEach(function (g) {
        if (!hasScore(g)) return;
        add([who[g[3]], who[g[4]]], g[7], g[8]);
        add([who[g[5]], who[g[6]]], g[8], g[7]);
      });
    });
    return L;
  }
  function blank(name) { return { name: name, att: 0, games: 0, win: 0, loss: 0, pf: 0, pa: 0, diff: 0 }; }
  function add(team, me, other) {
    team.forEach(function (x) {
      if (!x) return;
      x.games += 1;
      if (me > other) x.win += 1; else x.loss += 1;
      x.pf += me; x.pa += other; x.diff += me - other;
    });
  }

  // 승률 → 득실차 → 이긴 수 (앞이 더 위). 0이면 공동
  function byRate(a, b) { return (b.win * a.games - a.win * b.games) || (b.diff - a.diff) || (b.win - a.win); }

  // 공동 1·1·1 다음은 4위 (Q3). 돌려주는 값: rank를 붙인 사본, 같은 순위는 이름 순
  function rank(list, order) {
    var s = list.slice().sort(function (a, b) { return order(a, b) || cmp(a.name, b.name); }), out = [];
    s.forEach(function (x, i) {
      out.push(Object.assign({}, x, { rank: i && order(s[i - 1], x) === 0 ? out[i - 1].rank : i + 1 }));
    });
    return out;
  }

  // 점수 경기가 없는 사람은 순위 없이(null) 맨 아래
  function table(list) {
    return rank(list.filter(function (x) { return x.games > 0; }), byRate)
      .concat(list.filter(function (x) { return !x.games; }).sort(function (a, b) { return cmp(a.name, b.name); }).map(function (x) { return Object.assign({}, x, { rank: null }); }));
  }

  // 급수 탭: 초심은 있을 때만 (Q2)
  function tabs(grades) { return [ALL].concat(GRADES.filter(function (g) { return g !== "초심" || grades.indexOf(g) >= 0; })); }
  function inTab(tab) { return function (x) { return tab === ALL || x.grade === tab; }; }

  // ── 하루 (8.2.3): 급수는 그날 기록의 급수, 게스트도 나온다 ─────────────
  function dayTabs(day) { return tabs(day.people.map(function (p) { return p[2]; })); }
  function dayRows(day, tab) {
    var L = tally([day], false);
    return table(day.people.map(function (p) { return Object.assign(L[p[0]], { grade: p[2], guest: !!p[5] }); }).filter(inTab(tab)));
  }

  // ── 기간 (8.2.4) ────────────────────────────────────────
  // 시작일·종료일을 모두 포함
  function inPeriod(days, from, to) { return days.filter(function (d) { return d.date >= from && d.date <= to; }); }
  function totals(days) {
    return { days: days.length, games: days.reduce(function (a, d) { return a + d.games.length; }, 0), scored: days.reduce(function (a, d) { return a + scoredCount(d); }, 0) };
  }
  // 승률상 자격 기본값: 모임 횟수의 절반 (올림)
  function needOf(n) { return Math.max(1, Math.ceil(n / 2)); }

  // 지금 회원(급수는 지금 회원 명단의 값) + 기록에만 있는 지난 회원(급수 없음, Q11)
  function people(days, members) {
    var L = tally(days, true), now = Object.create(null);
    var out = members.map(function (m) { now[m.name] = true; return Object.assign(L[m.name] || blank(m.name), { grade: m.grade, past: false }); });
    Object.keys(L).forEach(function (n) { if (!now[n]) out.push(Object.assign(L[n], { grade: "", past: true })); });
    return out;
  }

  // 전체 표: 지난 회원은 [전체]에서만, 순위 없이 맨 아래. short: 승률상 자격에 못 미침
  function rows(days, members, tab, need) {
    var ps = people(days, members);
    var out = table(ps.filter(function (x) { return !x.past; }).filter(inTab(tab)));
    out.forEach(function (x) { x.short = x.att < need; });
    if (tab !== ALL) return out;
    return out.concat(ps.filter(function (x) { return x.past; }).sort(function (a, b) { return cmp(a.name, b.name); })
      .map(function (x) { return Object.assign({}, x, { rank: null, short: false }); }));
  }

  // 시상: 1–3위 (공동 포함). 0승은 승률상·다승상에서 뺀다 (Q10)
  function awards(days, members, tab, need) {
    var ps = people(days, members).filter(function (x) { return !x.past; }).filter(inTab(tab));
    function top(list, order) { return rank(list, order).filter(function (x) { return x.rank <= 3; }); }
    var won = ps.filter(function (x) { return x.win > 0; });
    return {
      rate: top(won.filter(function (x) { return x.att >= need; }), byRate),
      wins: top(won, function (a, b) { return b.win - a.win; }),
      attend: top(ps.filter(function (x) { return x.att > 0; }), function (a, b) { return b.att - a.att; })
    };
  }

  // 화면에 보일 승률: 소수 첫째 자리까지 반올림 (정수 계산)
  function pct(x) {
    if (!x.games) return "–";
    var v = Math.floor((x.win * 2000 + x.games) / (2 * x.games));
    return Math.floor(v / 10) + "." + (v % 10) + "%";
  }
  function signed(v) { return v > 0 ? "+" + v : v < 0 ? "−" + (-v) : "0"; }

  return { ALL: ALL, tabs: tabs, hasScore: hasScore, scoredCount: scoredCount, dayTabs: dayTabs, dayRows: dayRows,
    inPeriod: inPeriod, totals: totals, needOf: needOf, rows: rows, awards: awards, pct: pct, signed: signed };
})();
