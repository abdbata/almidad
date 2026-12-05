/**
 * جاوبها — Jawebha: the quiz game's server.
 *
 * This ONE file is used twice:
 *   1) In Google Apps Script (paste all of it into Code.gs): it stores the questions in a Google
 *      Sheet and runs the live rooms (lobbies) for every player.
 *   2) In the browser (jawebha/index.html loads it): the same game rules, used for the
 *      countdown on each phone and for "try it on this device" mode when no server is set.
 *
 * Set-up: see "jawebha/HOW TO SET UP.txt". The admin password is NOT written in this file:
 * it goes in Apps Script → Project Settings → Script properties → ADMIN_PASSWORD.
 */

var Jawebha = (function () {
  var COUNTDOWN_MS = 4000;   // "3, 2, 1" before the first question
  var REVEAL_MS = 7000;      // how long the right answer and the ranking stay on screen
  var GRACE_MS = 1500;       // an answer that arrives this late (slow network) still counts
  var MAX_PLAYERS = 60;       // a room is kept in Apps Script's cache (100 KB per room)
  var CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I: easy to read aloud

  function clean(s, n) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n); }
  function randomId(n, chars) {
    chars = chars || "abcdefghijklmnopqrstuvwxyz0123456789";
    var s = "";
    for (var i = 0; i < n; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
    return s;
  }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  // A question: { id, cat, q, c: ["choice", ...2-4], a: index of the right choice }
  function cleanQuestion(x) {
    var c = (x.c || []).map(function (s) { return clean(s, 200); }).filter(function (s) { return s; }).slice(0, 4);
    var a = Number(x.a);
    if (!clean(x.q, 500)) throw new Error("اكتب نص السؤال");
    if (c.length < 2) throw new Error("اكتب خيارين على الأقل");
    if (!(a >= 0 && a < c.length)) throw new Error("اختر الإجابة الصحيحة");
    return { id: clean(x.id, 40), cat: clean(x.cat, 60) || "عام", q: clean(x.q, 500), c: c, a: a };
  }

  // ---- Time line of a game -------------------------------------------------------------
  // Stored: qIndex (current question), qStart (when it opens), earlyAt (everyone answered:
  // reveal now). Everything else follows from the clock, so reading needs no write.
  function revealAt(g) { var t = g.qStart + g.seconds * 1000; return g.earlyAt && g.earlyAt < t ? g.earlyAt : t; }
  function advance(g, now) {   // g: { status, qIndex, qStart, earlyAt, seconds, total }
    while (g.status === "playing") {
      var end = revealAt(g) + REVEAL_MS;
      if (now < end) break;
      if (g.qIndex >= g.total - 1) { g.status = "finished"; g.endedAt = end; break; }
      g.qIndex++; g.qStart = end; g.earlyAt = 0;
    }
    return g;
  }
  function phase(g, now) {     // after advance(): what is on screen now, and until when
    if (g.status !== "playing") return { name: g.status, ends: 0 };
    if (now < g.qStart) return { name: "countdown", ends: g.qStart };
    var r = revealAt(g);
    if (now < r) return { name: "question", ends: r };
    return { name: "reveal", ends: r + REVEAL_MS };
  }

  // ---- Rooms ------------------------------------------------------------------------------
  // { code, title, cat, seconds, hostKey, hostName, hostPlayer, status, round, created,
  //   questions: [...], qIndex, qStart, earlyAt, players: { id: { id, name, secret, score, joined,
  //   left, ans: { "<qIndex>": { c, ok, pts } } } } }
  function timeline(L) { return { status: L.status, qIndex: L.qIndex, qStart: L.qStart, earlyAt: L.earlyAt || 0, seconds: L.seconds, total: L.questions.length }; }
  function settle(L, now) {
    var g = advance(timeline(L), now);
    L.status = g.status; L.qIndex = g.qIndex; L.qStart = g.qStart; L.earlyAt = g.earlyAt;
    if (g.endedAt) L.endedAt = g.endedAt;
    return L;
  }
  function playerList(L) {
    return Object.keys(L.players).map(function (k) { return L.players[k]; })
      .sort(function (a, b) { return b.score - a.score || a.joined - b.joined; });
  }
  function ranked(L) {
    var list = playerList(L), out = [], rank = 0, prev = null;
    list.forEach(function (p, i) {
      if (p.score !== prev) { rank = i + 1; prev = p.score; }
      out.push({ id: p.id, name: p.name, score: p.score, rank: rank, left: !!p.left });
    });
    return out;
  }
  function publicQuestion(q) { return q ? { q: q.q, c: q.c } : null; }

  function view(L, now, who) {     // who: { playerId, secret, hostKey }
    var isHost = !!(who.hostKey && who.hostKey === L.hostKey);
    var me = who.playerId && L.players[who.playerId] && L.players[who.playerId].secret === who.secret ? L.players[who.playerId] : null;
    var ph = phase(timeline(L), now);
    var players = ranked(L);
    var out = {
      ok: true, now: now, code: L.code, title: L.title, cat: L.cat, status: L.status, round: L.round,
      seconds: L.seconds, revealMs: REVEAL_MS, total: L.questions.length, qIndex: L.qIndex, qStart: L.qStart,
      earlyAt: L.earlyAt || 0, hostName: L.hostName, isHost: isHost, phase: ph.name, players: players
    };
    if (me) {
      var mine = players.filter(function (p) { return p.id === me.id; })[0];
      out.me = { id: me.id, name: me.name, score: me.score, rank: mine ? mine.rank : 0 };
    }
    if (L.status === "playing" || L.status === "finished") {
      var q = L.questions[L.qIndex];
      var active = players.filter(function (p) { return !p.left; }).length;
      var answered = 0;
      Object.keys(L.players).forEach(function (k) { if (L.players[k].ans[L.qIndex]) answered++; });
      out.answered = answered; out.active = active;
      if (ph.name !== "countdown") out.question = publicQuestion(q);
      if (me && me.ans[L.qIndex]) out.myAnswer = me.ans[L.qIndex];
      if (ph.name === "reveal" || L.status === "finished") {
        var counts = q.c.map(function () { return 0; });
        Object.keys(L.players).forEach(function (k) { var x = L.players[k].ans[L.qIndex]; if (x && x.c >= 0) counts[x.c]++; });
        out.reveal = { a: q.a, counts: counts };
        if (L.qIndex + 1 < L.questions.length) out.next = publicQuestion(L.questions[L.qIndex + 1]);
      }
    }
    return out;
  }

  // ---- Requests ---------------------------------------------------------------------------
  // env: { now(), password() -> admin password or "", loadQuestions(), saveQuestion(q) -> q,
  //        deleteQuestion(id), getLobby(code), putLobby(L), withLock(fn) }
  function handle(b, env) {
    try { return route(b || {}, env); }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  }
  function requireAdmin(b, env) {
    var pw = env.password();
    if (!pw) throw new Error("لم تُضبط كلمة سر المشرف بعد (ADMIN_PASSWORD)");
    if (String(b.password || "") !== pw) throw new Error("كلمة السر غير صحيحة");
  }
  function lobbyOrFail(env, code) {
    var L = env.getLobby(clean(code, 8).toUpperCase());
    if (!L) throw new Error("لا توجد غرفة بهذا الرمز (أو انتهت)");
    return L;
  }
  function categories(qs) {
    var m = {};
    qs.forEach(function (q) { m[q.cat] = (m[q.cat] || 0) + 1; });
    return Object.keys(m).sort().map(function (k) { return { name: k, count: m[k] }; });
  }
  function addPlayer(L, name, now) {
    var active = Object.keys(L.players).filter(function (k) { return !L.players[k].left; });
    if (active.length >= MAX_PLAYERS) throw new Error("الغرفة ممتلئة");
    var taken = {}; Object.keys(L.players).forEach(function (k) { taken[L.players[k].name] = 1; });
    var n = name, i = 2;
    while (taken[n]) n = name + " " + (i++);
    var id = randomId(8);
    while (L.players[id]) id = randomId(8);
    var p = { id: id, name: n, secret: randomId(16), score: 0, joined: now, ans: {} };
    L.players[id] = p;
    return p;
  }

  function route(b, env) {
    var now = env.now();
    switch (b.action) {
      case "ping": return { ok: true, now: now, app: "jawebha" };

      case "login": requireAdmin(b, env); return { ok: true };

      case "categories": return { ok: true, categories: categories(env.loadQuestions()) };

      case "questions": requireAdmin(b, env); return { ok: true, questions: env.loadQuestions() };

      case "saveQuestion": {
        requireAdmin(b, env);
        var q = cleanQuestion(b.question || {});
        return env.withLock(function () { return { ok: true, question: env.saveQuestion(q) }; });
      }
      case "deleteQuestion": {
        requireAdmin(b, env);
        return env.withLock(function () { env.deleteQuestion(clean(b.id, 40)); return { ok: true }; });
      }

      case "create": {
        var admin = false;
        if (b.password) { requireAdmin(b, env); admin = true; }
        var hostName = clean(b.name, 30);
        if (!admin && !hostName) throw new Error("اكتب اسمك أولًا");
        var cat = clean(b.cat, 60);
        var pool = env.loadQuestions().filter(function (q) { return !cat || q.cat === cat; });
        if (!pool.length) throw new Error("لا توجد أسئلة" + (cat ? " في «" + cat + "»" : "") + " بعد");
        var count = Math.max(1, Math.min(30, Number(b.count) || 10));
        var seconds = Math.max(5, Math.min(120, Number(b.seconds) || 20));
        return env.withLock(function () {
          var code;
          do { code = randomId(5, CODE_CHARS); } while (env.getLobby(code));
          var L = {
            code: code, title: clean(b.title, 60) || "جاوبها", cat: cat, seconds: seconds, count: count,
            hostKey: randomId(20), hostName: hostName || "المشرف", status: "waiting", round: 1, created: now,
            questions: shuffle(pool).slice(0, count), qIndex: 0, qStart: 0, earlyAt: 0, players: {}
          };
          var res = { ok: true, code: code, hostKey: L.hostKey };
          if (!admin || b.play) {   // a guest who makes a room plays in it too
            var p = addPlayer(L, hostName || "المشرف", now);
            res.playerId = p.id; res.secret = p.secret;
          }
          env.putLobby(L);
          return res;
        });
      }

      case "join": {
        var name = clean(b.name, 30);
        if (!name) throw new Error("اكتب اسمك أولًا");
        return env.withLock(function () {
          var L = settle(lobbyOrFail(env, b.code), now);
          var old = b.playerId && L.players[b.playerId];
          if (old && old.secret === b.secret) {           // same phone coming back
            old.left = false; env.putLobby(L);
            return { ok: true, code: L.code, playerId: old.id, secret: old.secret, name: old.name };
          }
          if (L.status === "finished") throw new Error("انتهت هذه المسابقة");
          var p = addPlayer(L, name, now);
          env.putLobby(L);
          return { ok: true, code: L.code, playerId: p.id, secret: p.secret, name: p.name };
        });
      }

      case "state": {
        var L = lobbyOrFail(env, b.code);
        return view(settle(L, now), now, b);
      }

      case "start": {
        return env.withLock(function () {
          var L = settle(lobbyOrFail(env, b.code), now);
          if (b.hostKey !== L.hostKey) throw new Error("المضيف فقط يبدأ المسابقة");
          if (L.status !== "waiting") return view(L, now, b);
          if (!playerList(L).some(function (p) { return !p.left; })) throw new Error("انتظر حتى ينضم لاعب واحد على الأقل");
          L.status = "playing"; L.qIndex = 0; L.qStart = now + COUNTDOWN_MS; L.earlyAt = 0;
          env.putLobby(L);
          return view(L, now, b);
        });
      }

      case "skip": {   // host: reveal the answer now without waiting for the timer
        return env.withLock(function () {
          var L = settle(lobbyOrFail(env, b.code), now);
          if (b.hostKey !== L.hostKey) throw new Error("للمضيف فقط");
          var ph = phase(timeline(L), now);
          if (ph.name === "question") { L.earlyAt = now; env.putLobby(L); }
          return view(settle(L, now), now, b);
        });
      }

      case "again": {  // host: a new round, same room, same players, new questions
        return env.withLock(function () {
          var L = settle(lobbyOrFail(env, b.code), now);
          if (b.hostKey !== L.hostKey) throw new Error("للمضيف فقط");
          var pool = env.loadQuestions().filter(function (q) { return !L.cat || q.cat === L.cat; });
          if (!pool.length) throw new Error("لا توجد أسئلة");
          L.questions = shuffle(pool).slice(0, L.count || 10);
          L.status = "waiting"; L.round = (L.round || 1) + 1; L.qIndex = 0; L.qStart = 0; L.earlyAt = 0; delete L.endedAt;
          Object.keys(L.players).forEach(function (k) {
            var p = L.players[k];
            if (p.left) delete L.players[k]; else { p.score = 0; p.ans = {}; }
          });
          env.putLobby(L);
          return view(L, now, b);
        });
      }

      case "answer": {
        return env.withLock(function () {
          var L = settle(lobbyOrFail(env, b.code), now);
          var p = L.players[b.playerId];
          if (!p || p.secret !== b.secret) throw new Error("لست في هذه الغرفة");
          if (L.status !== "playing") throw new Error("المسابقة ليست قائمة الآن");
          var idx = Number(b.qIndex);
          var t = timeline(L);
          // The answer is for the question on the player's screen; with network delay the
          // server may already be in the reveal of that question — accept it within GRACE_MS.
          if (idx !== L.qIndex) throw new Error("انتهى وقت هذا السؤال");
          if (now < L.qStart) throw new Error("لم يبدأ السؤال بعد");
          if (now > revealAt(t) + (L.earlyAt ? 0 : GRACE_MS)) throw new Error("انتهى الوقت");
          if (p.ans[idx]) return { ok: true, answer: p.ans[idx] };
          var q = L.questions[idx], c = Number(b.choice);
          if (!(c >= 0 && c < q.c.length)) throw new Error("اختيار غير صحيح");
          var used = Math.min(1, Math.max(0, (now - L.qStart) / (L.seconds * 1000)));
          var ok = c === q.a;
          var pts = ok ? Math.round(1000 - 500 * used) : 0;
          p.ans[idx] = { c: c, ok: ok, pts: pts };
          p.score += pts;
          var waiting = Object.keys(L.players).some(function (k) { var x = L.players[k]; return !x.left && !x.ans[idx]; });
          if (!waiting && !L.earlyAt) L.earlyAt = now;     // everyone answered: show the answer now
          env.putLobby(L);
          return { ok: true, answer: p.ans[idx] };
        });
      }

      case "leave": {
        return env.withLock(function () {
          var L = settle(lobbyOrFail(env, b.code), now);
          var p = L.players[b.playerId];
          if (p && p.secret === b.secret) {
            if (L.status === "waiting") delete L.players[p.id]; else p.left = true;
            env.putLobby(L);
          }
          return { ok: true };
        });
      }
    }
    throw new Error("طلب غير معروف");
  }

  var SAMPLE = [
    { cat: "القرآن الكريم", q: "كم عدد سور القرآن الكريم؟", c: ["١١٠", "١١٤", "١٢٠", "١١٢"], a: 1 },
    { cat: "القرآن الكريم", q: "ما أطول سورة في القرآن الكريم؟", c: ["آل عمران", "النساء", "البقرة", "الأعراف"], a: 2 },
    { cat: "القرآن الكريم", q: "ما أقصر سورة في القرآن الكريم؟", c: ["الكوثر", "الإخلاص", "العصر", "النصر"], a: 0 },
    { cat: "القرآن الكريم", q: "كم عدد أجزاء القرآن الكريم؟", c: ["٢٠", "٢٥", "٣٠", "٦٠"], a: 2 },
    { cat: "القرآن الكريم", q: "ما السورة التي لا تبدأ بالبسملة؟", c: ["الأنفال", "التوبة", "يونس", "هود"], a: 1 },
    { cat: "القرآن الكريم", q: "في أي سورة آية الكرسي؟", c: ["آل عمران", "البقرة", "الكهف", "يس"], a: 1 },
    { cat: "القرآن الكريم", q: "ما السورة التي وردت فيها البسملة مرتين؟", c: ["النمل", "الفاتحة", "مريم", "طه"], a: 0 },
    { cat: "القرآن الكريم", q: "كم عدد آيات سورة الفاتحة؟", c: ["٥", "٦", "٧", "٨"], a: 2 },
    { cat: "القرآن الكريم", q: "ما السورة التي سُمّيت باسم امرأة؟", c: ["النساء", "المجادلة", "مريم", "الممتحنة"], a: 2 },
    { cat: "القرآن الكريم", q: "أي الأنبياء ذُكر اسمه في القرآن أكثر من غيره؟", c: ["إبراهيم", "موسى", "عيسى", "نوح"], a: 1 }
  ];

  return { handle: handle, advance: advance, phase: phase, revealAt: revealAt, SAMPLE: SAMPLE, REVEAL_MS: REVEAL_MS, cleanQuestion: cleanQuestion, randomId: randomId };
})();


// ======================= Google Apps Script part (ignored in the browser) =================

var QUESTIONS_SHEET = "questions";
var Q_COLS = ["id", "category", "question", "choice 1", "choice 2", "choice 3", "choice 4", "correct (1-4)"];

// Run once from the Apps Script editor (choose "setup", press Run): creates the questions
// sheet with a few sample questions.
function setup() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(QUESTIONS_SHEET) || ss.insertSheet(QUESTIONS_SHEET);
  if (sh.getLastRow() === 0) {
    sh.appendRow(Q_COLS);
    sh.getRange(2, 1, Jawebha.SAMPLE.length, Q_COLS.length).setValues(Jawebha.SAMPLE.map(function (q, i) {
      var c = q.c.concat(["", "", "", ""]).slice(0, 4);
      return ["q" + (i + 1)].concat([q.cat, q.q], c, [q.a + 1]);
    }));
  }
  sh.setFrozenRows(1); sh.setRightToLeft(true);
  if (!PropertiesService.getScriptProperties().getProperty("ADMIN_PASSWORD"))
    Logger.log("Now add ADMIN_PASSWORD in Project Settings → Script properties.");
}

function doGet() { return json_({ ok: true, app: "jawebha" }); }
function doPost(e) {
  var body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: "bad request" }); }
  return json_(Jawebha.handle(body, gasEnv_()));
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function gasEnv_() {
  var cache = CacheService.getScriptCache();
  function sheet() {
    var sh = SpreadsheetApp.getActive().getSheetByName(QUESTIONS_SHEET);
    if (!sh) throw new Error("Run setup() first");
    return sh;
  }
  function rows() { var sh = sheet(), n = sh.getLastRow() - 1; return n > 0 ? sh.getRange(2, 1, n, Q_COLS.length).getValues() : []; }
  function fromRow(r, i) {
    var c = [r[3], r[4], r[5], r[6]].map(function (s) { return String(s).trim(); });
    var a = Number(r[7]) - 1;
    var keep = [], na = -1;
    c.forEach(function (s, k) { if (s) { if (k === a) na = keep.length; keep.push(s); } });
    return { id: String(r[0] || "row" + (i + 2)), cat: String(r[1] || "عام").trim(), q: String(r[2]).trim(), c: keep, a: na };
  }
  function toRow(q) { var c = q.c.concat(["", "", "", ""]).slice(0, 4); return [q.id, q.cat, q.q].concat(c, [q.a + 1]); }
  return {
    now: function () { return Date.now(); },
    password: function () { return PropertiesService.getScriptProperties().getProperty("ADMIN_PASSWORD") || ""; },
    loadQuestions: function () {
      var hit = cache.get("questions");
      if (hit) return JSON.parse(hit);
      var list = rows().map(fromRow).filter(function (q) { return q.q && q.c.length >= 2 && q.a >= 0; });
      try { cache.put("questions", JSON.stringify(list), 300); } catch (e) { /* too big for the cache: fine */ }
      return list;
    },
    saveQuestion: function (q) {
      var sh = sheet(), data = rows();
      var at = -1;
      if (q.id) data.forEach(function (r, i) { if (String(r[0] || "row" + (i + 2)) === q.id) at = i; });
      if (at < 0) { q.id = "q" + Date.now().toString(36) + Jawebha.randomId(3); sh.appendRow(toRow(q)); }
      else sh.getRange(at + 2, 1, 1, Q_COLS.length).setValues([toRow(q)]);
      cache.remove("questions");
      return q;
    },
    deleteQuestion: function (id) {
      var sh = sheet(), data = rows();
      for (var i = data.length - 1; i >= 0; i--) if (String(data[i][0] || "row" + (i + 2)) === id) sh.deleteRow(i + 2);
      cache.remove("questions");
    },
    getLobby: function (code) { var s = cache.get("L:" + code); return s ? JSON.parse(s) : null; },
    putLobby: function (L) {   // a room lives 6 hours
      try { cache.put("L:" + L.code, JSON.stringify(L), 21600); }
      catch (e) { throw new Error("الغرفة كبيرة جدًا: قلّل عدد الأسئلة أو اللاعبين"); }
    },
    withLock: function (fn) {
      var lock = LockService.getScriptLock();
      lock.waitLock(15000);
      try { return fn(); } finally { lock.releaseLock(); }
    }
  };
}

// Edits made directly in the sheet show up in the game within a few minutes; this makes it immediate.
function onEdit(e) { if (e && e.range.getSheet().getName() === QUESTIONS_SHEET) CacheService.getScriptCache().remove("questions"); }
