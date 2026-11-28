/**
 * Shared copy of «المعجم القريب لكلمات ومصطلحات القرآن الكريم» for the Quran Reader app.
 * Lives in a Google Sheet owned by the book's editor. Anyone using the app can READ the latest
 * version; only someone with the editor password can SAVE.
 *
 * Set-up (once): see "sync/HOW TO SET UP SYNC.txt" in the app folder.
 */

// 1) Change this to your own password before deploying (editors type it once in the app).
const EDITOR_PASSWORD = "CHANGE-ME";

const ENTRIES = "entries";   // one row per book entry: id | head | text | t | by | root
const HISTORY = "history";   // every save: time | id | old text | new text | by
const COLS = ["id", "head", "text", "t", "by", "root"];

// 2) Run this once from the editor (select "setup", press Run) to create the two sheets.
function setup() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(ENTRIES) || ss.insertSheet(ENTRIES);
  if (sh.getLastRow() === 0) sh.appendRow(COLS);
  sh.setFrozenRows(1); sh.setRightToLeft(true);
  let h = ss.getSheetByName(HISTORY) || ss.insertSheet(HISTORY);
  if (h.getLastRow() === 0) h.appendRow(["time", "id", "old text", "new text", "by"]);
  h.setFrozenRows(1); h.setRightToLeft(true);
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function sheet_(name) { const sh = SpreadsheetApp.getActive().getSheetByName(name); if (!sh) throw new Error("Run setup() first"); return sh; }
function rows_() {
  const sh = sheet_(ENTRIES), n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, COLS.length).getValues() : [];
}
function rec_(r) { return { id: String(r[0]), head: String(r[1]), text: String(r[2]), t: Number(r[3]) || 0, by: String(r[4] || ""), root: String(r[5] || "") }; }

// GET ?since=<ms>  -> entries changed after that time (since=0: every entry that was ever changed)
function doGet(e) {
  try {
    const since = Number((e && e.parameter && e.parameter.since) || 0);
    const all = rows_().map(rec_);
    const latest = all.reduce((m, x) => Math.max(m, x.t), 0);
    return json_({ ok: true, now: Date.now(), latest, count: all.length, entries: all.filter(x => x.t > since) });
  } catch (err) { return json_({ ok: false, error: String(err.message || err) }); }
}

// POST (body = JSON text):
//   { action: "check", password }                                    -> is the password right?
//   { action: "save", password, by, id, head, root, text, base }     -> save one entry;
//        refused with conflict if the sheet has a newer text than "base" (the time the editor started from)
//   { action: "bulk", password, by, entries: [{ id, head, root, text, t }] }  -> fill / merge (newer wins)
function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: "bad request" }); }
  if (!EDITOR_PASSWORD || EDITOR_PASSWORD === "CHANGE-ME") return json_({ ok: false, error: "set EDITOR_PASSWORD in Code.gs first" });
  if (body.password !== EDITOR_PASSWORD) return json_({ ok: false, error: "wrong password" });
  if (body.action === "check") return json_({ ok: true });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = sheet_(ENTRIES), data = rows_(), at = {};
    data.forEach((r, i) => { at[String(r[0])] = i; });
    const by = String(body.by || "").slice(0, 60), now = Date.now(), log = [];
    const put = (x, t) => {
      const row = [x.id, x.head || "", x.text, t, by, x.root || ""];
      if (x.id in at) { sh.getRange(at[x.id] + 2, 1, 1, COLS.length).setValues([row]); data[at[x.id]] = row; }
      else { sh.appendRow(row); at[x.id] = data.length; data.push(row); }
    };
    if (body.action === "save") {
      const cur = body.id in at ? rec_(data[at[body.id]]) : null;
      if (cur && cur.t > Number(body.base || 0) && !body.force && cur.text !== body.text)
        return json_({ ok: false, conflict: true, current: cur });
      put(body, now);
      log.push([new Date(now), body.id, cur ? cur.text : "", body.text, by]);
      appendHistory_(log);
      return json_({ ok: true, t: now });
    }
    if (body.action === "bulk") {        // first fill of the sheet, or uploading edits made before sync was set up
      let n = 0; const add = [];
      for (const x of body.entries || []) {
        const cur = x.id in at ? rec_(data[at[x.id]]) : null;
        const t = x.t === 0 ? 0 : (Number(x.t) || now);     // t = 0: the text as built into the app
        if (cur && cur.t >= t) continue;                    // the sheet already has this or a newer text
        const row = [x.id, x.head || "", x.text, t, t ? by : "", x.root || ""];
        if (cur) { sh.getRange(at[x.id] + 2, 1, 1, COLS.length).setValues([row]); data[at[x.id]] = row; }
        else { at[x.id] = data.length + add.length; add.push(row); }
        if (t) log.push([new Date(t), x.id, cur ? cur.text : "", x.text, by]);
        n++;
      }
      if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, COLS.length).setValues(add);
      appendHistory_(log);
      return json_({ ok: true, written: n });
    }
    return json_({ ok: false, error: "unknown action" });
  } finally { lock.releaseLock(); }
}
function appendHistory_(log) { if (log.length) { const h = sheet_(HISTORY); h.getRange(h.getLastRow() + 1, 1, log.length, 5).setValues(log); } }

// Editing the text directly in the sheet also counts: it stamps the time so every app picks it up.
function onEdit(e) {
  const sh = e.range.getSheet();
  if (sh.getName() !== ENTRIES || e.range.getRow() < 2) return;
  const textCol = COLS.indexOf("text") + 1;
  if (e.range.getColumn() > textCol || e.range.getLastColumn() < textCol) return;
  const n = e.range.getNumRows(), now = Date.now();
  sh.getRange(e.range.getRow(), COLS.indexOf("t") + 1, n, 2).setValues(Array.from({ length: n }, () => [now, "Google Sheets"]));
}
