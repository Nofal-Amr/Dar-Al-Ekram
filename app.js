import { MONTHS, norm, cleanPhone, validPhone, phoneIssue, jpegsToPdf, assignKids, parseKidAge, stageAge, byName, mergeById, latinDigits, parseNID, isoDay, mIdx, mLabel, dLabel, addDays, addMonths, parseDate, age as ageAt, num, toNumber,
  STAGE_GROUPS, STAGES, countStudents, STU_LEVELS, rowsFromSheet, matchPerson, pickFromText, matchFileName, crossCheck, DAYS, weekdaysOf, dayLabel, daysText, normalizeStage, nextStage, inSchool, schoolYear, syLabel, famSize, shareFor, sortPool, planShares, PRIORITY, DEFAULT_GROUPS, groupRank, famCode, suggestCode, DEFAULT_EVAL, evalMax, itemMax, scoreEval, gradeOf, suggestEval, minPin } from "./core.js";
import { ic } from "./icons.js";
import { buildXlsx, colName } from "./xlsxw.js";

/* ================= config ================= */
export const VERSION = "1.3.92";
const SUPABASE_URL = "https://jvgxldhshbyyuftjgfrw.supabase.co";
const SUPABASE_KEY = "sb_publishable_yS3OzVszjySNzCaRAyWpQA_pmKoPZJT";
const DOMAIN = "daralekram.app";
const ORG = "جمعية دار الإكرام للخدمات الاجتماعية";
const ORG2 = "المشهرة برقم 1401 لسنة 2009";
// Demo mode: fake data, no network. Only ever on this computer (localhost) with ?demo in the address.
const DEMO = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has("demo");
const CASE_TYPES = ["أيتام","مساعدات","مرضي","أيتام ومرضي","كفالات","موسمي","مساعدات بنك الطعام","غير محدد"];
const STATUSES = ["نشط","انتظار","موقوف","ملغي"];
const MARITAL = ["أرملة","مطلقة","متزوجة","مهجورة","آنسة","أرمل","متزوج","مطلق"];
const ROLE_AR = {manager:"مدير", worker:"موظف", helper:"عامل", viewer:"مشاهدة فقط", pending:"مستني تفعيل"};
const ROLE_DESC = {manager:"كل حاجة: يعدّل الكشوف بعد الاعتماد ويقفلها ويأرشف ويضيف موظفين", worker:"موظف مكتب: يضيف ويعدّل الحالات، ويعمل الكشوف ويعتمدها، ويطبع ويشوف التقارير", helper:"شاشة بسيطة بزراير كبيرة: يسلّم ويتصل ويطبع بس", viewer:"يشوف بس من غير أي تعديل"};

const sb = DEMO ? (await import("./demo.js")).createDemoClient()
  : window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

/* ================= state ================= */
let me = null;              // {id, full_name, username, role, active}
let role = "worker", realRole = "worker";
const B = new Map(), T = new Map(), K = new Map(), P = new Map(), C = new Map(), TK = new Map();
// money & stock: donors, stock items, donations, ledger (accounts), stock moves — kept as the rows the database returns
const DN = new Map(), IT = new Map(), DO = new Map(), LG = new Map(), SM = new Map();
const MONEY_TABLES = { donors:DN, items:IT, donations:DO, ledger:LG, stock_moves:SM };   // beneficiaries, types, batches(with items), profiles, calls, tasks
// trips & activities: the event, and one row per invited family (answer + how many adults / kids are coming)
const EV = new Map(), EP = new Map();
const RS = new Map();   // general lists (كشوف عامة): members, board… — not cases
const EVENT_TABLES = { events:EV, event_people:EP, rosters:RS };
const ROW_TABLES = { ...MONEY_TABLES, ...EVENT_TABLES };
let loaded = false, view = "home", peopleQ = "", peopleF = "all", peopleSort = "code", peopleLimit = 100;
const PAGE = 100;   // rows drawn at a time — keeps the Windows 7 PC responsive
const logCache = new Map();
/* Form drafts (localStorage). Wiped on save, on «إلغاء», and on logout. */
let draftTimer = null;
const saveDraft = (k, v) => { try{ localStorage.setItem(k, JSON.stringify({ ...v, at: new Date().toISOString() })); }catch(e){} };
const loadDraft = k => { try{ return JSON.parse(localStorage.getItem(k) || "null"); }catch(e){ return null; } };
const clearDraft = k => { try{ localStorage.removeItem(k); }catch(e){} };
const clearAllDrafts = () => { try{ Object.keys(localStorage).filter(k => k.startsWith("draft:")).forEach(k => localStorage.removeItem(k)); }catch(e){} };

/* ================= helpers ================= */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const now = new Date();
const today = isoDay(now);
const curMonth = today.slice(0,7);
const age = d => ageAt(d, now);
const gradeRank = g => ({A:0,B:1,C:2}[g] ?? 3);
const isMgr = () => role === "manager";
const canWrite = () => role === "manager" || role === "worker";
const canMoney = () => canWrite();                                   // record donations, entries, stock
const seeMoney = () => canWrite() || role === "viewer";
// Office staff make and edit lists as drafts; only the manager approves, closes or archives them.
const canDraft = () => canWrite();
const canEditList = k => isMgr() || (role === "worker" && k.status === "مسودة" && !k.archivedAt);
// counts, amounts, the quantity rule and the feedback column can still be set after approval (by the office), until the list is closed
const canAdjust = k => canWrite() && !k.archivedAt && (k.status === "مسودة" || k.status === "معتمد");
const simple = () => role === "helper";
const cleanUser = u => latinDigits(u).trim().toLowerCase().replace(/[^a-z0-9._-]/g,"");
const who = id => id ? (P.get(id)?.full_name || P.get(id)?.username || "مستخدم") : "";

// quiet: a background notice (sync done…) — it never pushes away a message that has a button (تراجع) on it.
function toast(msg, action, { quiet = false } = {}){ if(quiet && document.querySelector(".toast .undo")) return; document.querySelectorAll(".toast").forEach(t => t.remove()); const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role","status"); t.textContent = msg;
  if(action){ const b = document.createElement("button"); b.className = "undo"; b.textContent = action.label; b.onclick = () => { t.remove(); action.fn(); }; t.appendChild(b); }
  const x = document.createElement("button"); x.className = "tx"; x.setAttribute("aria-label","اقفل"); x.textContent = "×"; x.onclick = () => t.remove(); t.appendChild(x);
  // swipe it sideways (or down) to get it out of the way
  let sx = null, sy = 0, dx = 0, dy = 0;
  t.addEventListener("touchstart", e => { if(e.target.closest("button")) return; sx = e.touches[0].clientX; sy = e.touches[0].clientY; dx = dy = 0; t.style.transition = "none"; }, { passive:true });
  t.addEventListener("touchmove", e => { if(sx == null) return; dx = e.touches[0].clientX - sx; dy = Math.max(0, e.touches[0].clientY - sy); t.style.transform = `translate(calc(-50% + ${dx}px), ${dy}px)`; t.style.opacity = String(Math.max(.2, 1 - (Math.abs(dx) + dy) / 200)); }, { passive:true });
  t.addEventListener("touchend", () => { if(sx == null) return; sx = null; t.style.transition = "transform .15s, opacity .15s";
    if(Math.abs(dx) > 60 || dy > 40){ t.style.transform = `translate(calc(-50% + ${dx > 0 ? 400 : dx < 0 ? -400 : 0}px), ${dy > 40 ? 200 : 0}px)`; t.style.opacity = "0"; setTimeout(() => t.remove(), 150); }
    else { t.style.transform = ""; t.style.opacity = ""; } });
  document.body.appendChild(t); setTimeout(() => t.remove(), action ? 5000 : 3200); }
/* ---------- undo ----------
   Changes inside lists (remove, add, received, archive) can be taken back: «تراجع» on the message, or Ctrl+Z outside text boxes.
   Each entry undoes itself against the current data, so it still works after other changes. */
const undoStack = [];
// Where an action happened (screen + open window). Ctrl+Z only takes back something done on the screen you're looking at.
const undoWhere = () => `${view}|${$("#scrim") ? sheetSeq : 0}`;
function undoable(msg, fn){ undoStack.push({ msg, fn, where: undoWhere() }); if(undoStack.length > 30) undoStack.shift(); toast(msg, { label:"تراجع ↶", fn:undoLast }); }
let undoing = false;
async function undoLast(fromKey){
  if(undoing) return; const top = undoStack[undoStack.length - 1]; if(!top){ toast("مفيش حاجة ترجع فيها"); return; }
  if(fromKey && top.where !== undoWhere()){ toast(`آخر حاجة اتعملت («${top.msg}») كانت في شاشة تانية — ارجعلها وجرّب تاني`); return; }
  const u = undoStack.pop();
  undoing = true; try{ if(await u.fn() !== false) toast(`اترجع: ${u.msg}`); }catch(e){ toast(errMsg(e)); } finally { undoing = false; }
}
document.addEventListener("keydown", e => {
  if(!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== "KeyZ") return;
  if(e.target.closest?.("input,textarea,select,[contenteditable]") || document.querySelector(".ask-scrim") || !me) return;
  e.preventDefault(); undoLast(true);
});
const isNetErr = e => !navigator.onLine || /Failed to fetch|NetworkError|network|Load failed|fetch/i.test(String(e?.message || e || ""));
/* ---------- errors ----------
   Every error becomes one stable key with a clear Arabic message that says what to do.
   Unexpected ones are also written to `client_errors` with a short ref (#K7Q2M) the user can quote to the office. */
const ERR_TEXT = {
  offline: "مفيش إنترنت — اللي عملته ماتحفظش. جرّب تاني لما النت يرجع",
  auth_expired: "الدخول انتهى — اقفل الموقع وافتحه وادخل تاني. التسليمات والكلام اللي كنت كاتبه محفوظين على الجهاز",
  not_allowed: "حسابك مش مسموحله بده — لو محتاجه كلّم المدير",
  not_found_or_denied: "ماتحفظش: يا إما مش مسموحلك تعدّل ده، يا إما حد مسحه من شوية. اعمل تحديث للصفحة وجرّب تاني",
  item_not_found: "الاسم ده اتشال من الكشف من المكتب — ماتسلّمش، وكلّم المكتب",
  batch_not_approved: "الكشف ده رجع مسودة ومش متاح للتسليم دلوقتي — كلّم المدير",
  batch_archived: "الكشف ده اتقفل واتأرشف — التسليم عليه وقف. كلّم المدير",
  undo_window_passed: "فات أكتر من 5 دقايق على التسليم — إلغاؤه دلوقتي من المكتب بس",
  nothing_changed: "دي اتلغت قبل كده — اعمل تحديث للصفحة",
  dup_nid: "الرقم القومي ده متسجل لحالة تانية — دوّر عليه في الحالات قبل ما تسجّل تاني",
  dup_code: "رقم الحالة ده مستخدم قبل كده — اختار رقم تاني",
  too_big: "الملف كبير أوي — صغّره أو صوّره تاني بجودة أقل",
};
let authLost = false;
function errKey(e){
  const m = String(e?.message || e || ""), c = String(e?.code || "");
  if(isNetErr(e)) return "offline";
  if(c === "PGRST301" || c === "PGRST303" || e?.status === 401 || /JWT|token is expired|invalid claim/i.test(m)) return "auth_expired";
  const k = ["item_not_found","batch_not_approved","batch_archived","undo_window_passed","nothing_changed","not_allowed"].find(k => m.includes(k)); if(k) return k;
  if(/duplicate key.*national_id/i.test(m)) return "dup_nid";
  if(/duplicate key.*code/i.test(m)) return "dup_code";
  if(c === "PGRST116") return authLost ? "auth_expired" : "not_found_or_denied";
  if(/row-level security|permission denied|not allowed/i.test(m) || c === "42501") return authLost ? "auth_expired" : "not_allowed";
  if(/payload too large|413|exceeded the maximum/i.test(m)) return "too_big";
  return "unknown";
}
const errSeen = new Map();   // the same error twice in 10 seconds is logged once
function report(feature, action, e, ctx = {}){
  const key = errKey(e), msg = String(e?.message || e || "");
  const ref = Math.random().toString(36).slice(2, 7).toUpperCase();
  const entry = { ref, feature, action, key, code: e?.code ?? null, status: e?.status ?? null, message: msg.slice(0, 500), details: e?.details ?? null, hint: e?.hint ?? null, ctx, view: (() => { try{ return view; }catch(_){ return ""; } })(), online: navigator.onLine, ver: VERSION, uid: me?.id ?? null, at: new Date().toISOString() };
  (key === "offline" ? console.warn : console.error)(`[${feature}${action ? "/" + action : ""}] ${key} #${ref}`, entry, e);
  const sig = `${feature}|${action}|${key}|${msg.slice(0, 80)}`, last = errSeen.get(sig);
  if(key !== "offline" && !DEMO && me && navigator.onLine && !(last && Date.now() - last < 10000)){
    errSeen.set(sig, Date.now());
    sb.from("client_errors").insert({ ref, feature, action, key, detail: entry, ver: VERSION }).then(() => {}, () => {});
  }
  return { key, ref, text: ERR_TEXT[key] || `ماقدرناش نكمّل — جرّب تاني، ولو اتكررت ابعت للمكتب الكود #${ref}` };
}
function errMsg(e, feature = "app", action = ""){ return report(feature, action, e).text; }
window.addEventListener("error", e => { if(e.error) report("app", "uncaught", e.error, { src: e.filename, line: e.lineno }); });
window.addEventListener("unhandledrejection", e => report("app", "promise", e.reason));
// Edge functions answer errors with a non-2xx status; read their JSON body so {error:"exists"} reaches the screen.
async function callFn(name, body){
  const { data, error } = await sb.functions.invoke(name, { body });
  if(error && error.context && typeof error.context.json === "function"){ try{ const b = await error.context.json(); if(b && b.error) return { data: b, error: null }; }catch(_){} }
  return { data, error };
}
/* In-app confirm (the browser's confirm() looks broken on Windows 7 and can't be styled).
   Resolves true/false; stacks above an open sheet without closing it. */
function ask(message, { ok = "تمام", cancel = "رجوع", danger = false, title = "" } = {}){
  return new Promise(resolve => {
    const prev = document.activeElement;
    const w = document.createElement("div"); w.className = "ask-scrim";
    w.innerHTML = `<div class="ask" role="alertdialog" aria-modal="true" aria-labelledby="askT" aria-describedby="askM">
      ${title ? `<h2 id="askT">${esc(title)}</h2>` : `<h2 id="askT" class="sr">تأكيد</h2>`}<p id="askM">${esc(message).replace(/\n/g,"<br>")}</p>
      <div class="bar"><button class="btn ${danger ? "danger-solid" : "pri"}" data-a="1">${esc(ok)}</button><button class="btn" data-a="0">${esc(cancel)}</button></div></div>`;
    const done = v => { w.remove(); document.removeEventListener("keydown", key, true); prev?.focus?.(); resolve(v); };
    const key = e => { if(e.key === "Escape"){ e.stopPropagation(); done(false); } };
    w.onclick = e => { const a = e.target.closest("[data-a]"); if(a) done(a.dataset.a === "1"); else if(e.target === w) done(false); };
    document.addEventListener("keydown", key, true);
    document.body.appendChild(w); w.querySelector(danger ? "[data-a='0']" : "[data-a='1']").focus();
  });
}
async function run(promise, okMsg){
  const { data, error } = await promise;
  if(error){ toast(errMsg(error)); return null; }
  if(okMsg) toast(okMsg);
  return data ?? true;
}
async function logIt(entity, id, text){ if(!canWrite() || !text) return; const { error } = await sb.from("activity_log").insert({entity, entity_id:id, text}); if(error) report("log", entity, error, { id, text }); logCache.delete(entity+id); }

/* ================= mapping ================= */
const fromB = r => ({ id:r.id, code:r.code, name:r.name, nationalId:r.national_id||"", phone:r.phone||"", phone2:r.phone2||"", phone2Owner:r.phone2_owner||"", whatsapp:r.whatsapp||"", birth:r.birth||"", caseType:r.case_type||"", grade:r.grade||"", score:r.score,
  project:r.project||"", area:r.area||"", address:r.address||"", marital:r.marital||"", job:r.job||"", income:r.income||"", pension:r.pension||"", housing:r.housing||"",
  familySize:r.family_size, status:r.status, lastReview:r.last_review||"", nextReview:r.next_review||"", notes:r.notes||"", children:r.children||[], source:r.source, createdAt:r.created_at, updatedAt:r.updated_at, archivedAt:r.archived_at||null, tags:r.tags||[], photos:r.photos||{}, docs:r.docs||[],
  evaluation:r.evaluation||null, fcode:r.fcode||"", fcodeGroup:r.fcode_group||"", fcodeNo:r.fcode_no??null, fcodeOkBy:r.fcode_ok_by||null, fcodeOkAt:r.fcode_ok_at||null, fcodeReq:r.fcode_req||null });
const toB = b => ({ code:b.code, name:b.name, national_id:b.nationalId||null, phone:b.phone||null, phone2:b.phone2||null, phone2_owner:b.phone2Owner||"", whatsapp:b.whatsapp||null, birth:b.birth||null, case_type:b.caseType||"", grade:b.grade||"", score:b.score ?? null,
  project:b.project||"", area:b.area||"", address:b.address||"", marital:b.marital||"", job:b.job||"", income:b.income||"", pension:b.pension||"", housing:b.housing||"",
  family_size:b.familySize ?? null, status:b.status, last_review:b.lastReview||null, next_review:b.nextReview||null, notes:b.notes||"", children:b.children||[], tags:b.tags||[], evaluation:b.evaluation??null });
const fromT = r => ({ id:r.id, name:r.name, unit:r.unit, amount:+r.amount, itemId:r.item_id||null, caseTypes:r.case_types||[], cooldown:r.cooldown, template:r.template, order:r.sort, archivedAt:r.archived_at||null });
const fromK = (r, items) => ({ id:r.id, title:r.title, typeId:r.type_id, typeName:r.type_name, unit:r.unit, template:r.template, month:r.month, status:r.status, single:r.single, cooldown:r.cooldown,
  createdAt:r.created_at, createdBy:r.created_by, approvedAt:r.approved_at, approvedBy:r.approved_by, archivedAt:r.archived_at||null, settledAt:r.settled_at||null, week:r.week||null, distDate:r.dist_date||"", days:(r.dist_days&&r.dist_days.length?r.dist_days:r.dist_date?[r.dist_date]:[]).slice().sort(), donor:r.donor||"", basis:r.basis||null, feedback:r.feedback||null, parts:Array.isArray(r.parts)?r.parts:[], items:(items||[]).sort((a,b)=>a.position-b.position).map(fromI) });
const fromI = r => ({ id:r.id, position:r.position??0, bid:r.beneficiary_id, code:r.code, name:r.name, nationalId:r.national_id||"", phone:r.phone||"", familySize:r.family_size||"", students:r.students??null, value:+r.value, reason:r.reason||"", received:r.received, receivedAt:r.received_at, receivedBy:r.received_by, feedback:r.feedback||"", extra:r.extra||{} });
const fromC = r => ({ id:r.id, bid:r.beneficiary_id, batchId:r.batch_id||(r.event_id?"ev:"+r.event_id:null), result:r.result, at:r.at, by:r.by, cancelledAt:r.cancelled_at||null });
const fromTk = r => ({ id:r.id, title:r.title, notes:r.notes||"", due:r.due||"", bid:r.beneficiary_id||null, assignee:r.assignee||null, doneAt:r.done_at||null, doneBy:r.done_by||null, createdAt:r.created_at, createdBy:r.created_by, archivedAt:r.archived_at||null });
const toI = (it, batchId, i) => ({ batch_id:batchId, beneficiary_id:it.bid||null, position:i, code:it.code, name:it.name, national_id:it.nationalId||null, phone:it.phone||null, family_size:+it.familySize||null, students:it.students??null, value:+it.value||0, reason:it.reason||"", received:!!it.received, received_at:it.received?new Date().toISOString():null });

/* ================= loading ================= */
async function fetchAll(table, select="*"){
  const out = []; let from = 0;
  for(;;){ const { data, error } = await sb.from(table).select(select).range(from, from+999); if(error) throw error; out.push(...data); if(data.length < 1000) break; from += 1000; }
  return out;
}
/* Everything the app knows lives in B/T/K/P. `dataVer` bumps on any change so derived lists
   (receipts etc.) are computed once per change, not once per call — the office PC is slow. */
let dataVer = 0, loadError = null, fromSnapshot = null;
// shared settings (app_settings): family groups with their letters, in priority order
let APPSET = {};
const GROUPS = () => Array.isArray(APPSET.groups) && APPSET.groups.length ? APPSET.groups : DEFAULT_GROUPS;
// what's shown as a family's code: her approved code (AK-4738), otherwise her case number
const fcode = b => b.fcode || String(b.code ?? "");
const fcodeIt = it => (it.bid && B.get(it.bid)?.fcode) || String(it.code ?? "");
const canApproveCodes = () => isMgr() || !!me?.can_approve_codes;
// a proposal for a family without a code: grade + her group's letter + case number + next number in that group
const groupOfB = b => GROUPS().find(g => (g.types||[]).includes(b.caseType||"غير محدد")) || null;
function nextGroupNo(letter, taken){ let m=0; for(const x of B.values()){ if(x.fcodeGroup===letter&&x.fcodeNo>m) m=x.fcodeNo; if(x.fcodeReq?.group===letter&&+x.fcodeReq.no>m) m=+x.fcodeReq.no; } for(const n of taken||[]) if(n>m) m=n; return m+1; }
async function loadSettings(){ const { data, error } = await sb.from("app_settings").select("*"); if(error||!data) return; APPSET=Object.fromEntries(data.map(r=>[r.key,r.value])); try{ localStorage.setItem("dar-set",JSON.stringify(APPSET)); }catch(e){} changed(); }
try{ APPSET=JSON.parse(localStorage.getItem("dar-set")||"{}")||{}; }catch(e){}
const changed = () => { dataVer++; scheduleRender(); saveSnapshotSoon(); };
let renderTimer = null;
function scheduleRender(){ clearTimeout(renderTimer); renderTimer = setTimeout(() => { render(); refreshSheet(); }, 60); }
function memo(fn){ let v = -1, out; return () => { if(v !== dataVer){ out = fn(); v = dataVer; } return out; }; }

function setMoney(m = {}){ for(const [t,map] of Object.entries(MONEY_TABLES)){ map.clear(); (m[t]||[]).forEach(r=>map.set(r.id,r)); } }
function setEvents(m = {}){ for(const [t,map] of Object.entries(EVENT_TABLES)){ map.clear(); (m[t]||[]).forEach(r=>map.set(r.id,r)); } overlayOutbox(); }
function setAll(bs, ts, ks, is, ps, cs = [], tk = []){
  B.clear(); bs.forEach(r => B.set(r.id, fromB(r)));
  T.clear(); ts.forEach(r => T.set(r.id, fromT(r)));
  const byBatch = {}; is.forEach(r => (byBatch[r.batch_id] ||= []).push(r));
  K.clear(); ks.forEach(r => K.set(r.id, fromK(r, byBatch[r.id])));
  P.clear(); ps.forEach(r => P.set(r.id, r));
  C.clear(); cs.forEach(r => C.set(r.id, fromC(r)));
  TK.clear(); tk.forEach(r => TK.set(r.id, fromTk(r)));
  overlayQueue();
}
let reloading = null;
async function reload(){
  if(reloading) return reloading;
  reloading = (async () => {
    try{
      const [bs, ts, ks, is, ps, cs, tk, ...mm] = await Promise.all([fetchAll("beneficiaries"), fetchAll("aid_types"), fetchAll("batches"), fetchAll("batch_items"), fetchAll("profiles"), fetchAll("calls").catch(() => []), fetchAll("tasks").catch(() => []),
        ...Object.keys(MONEY_TABLES).map(t => seeMoney() ? fetchAll(t).catch(() => []) : Promise.resolve([])),
        ...Object.keys(EVENT_TABLES).map(t => fetchAll(t).catch(() => []))]);
      const nm = Object.keys(MONEY_TABLES).length;
      const money = Object.fromEntries(Object.keys(MONEY_TABLES).map((t,i) => [t, mm[i]]));
      const events = Object.fromEntries(Object.keys(EVENT_TABLES).map((t,i) => [t, mm[nm+i]]));
      setAll(bs, ts, ks, is, ps, cs, tk); setMoney(money); setEvents(events); snapRaw = { bs, ts, ks, is, ps, cs, tk, money, events };
      loaded = true; loadError = null; fromSnapshot = null; dataVer++; render(); refreshSheet(); saveSnapshotSoon(); loadSettings();
    }catch(e){
      loadError = e;
      if(!loaded){ const snap = await readSnapshot(); if(snap && snap.uid === me?.id){ setAll(snap.bs, snap.ts, snap.ks, snap.is, snap.ps, snap.cs || [], snap.tk || []); setMoney(snap.money); setEvents(snap.events); snapRaw = snap; loaded = true; fromSnapshot = snap.at; dataVer++; } }
      render(); netBanner(); if(loaded) toast(errMsg(e));
    }
    finally{ reloading = null; }
  })();
  return reloading;
}
// Targeted refreshes after our own writes — one row instead of five whole tables.
async function refreshPerson(id){ const { data } = await sb.from("beneficiaries").select("*").eq("id", id).single(); if(data){ B.set(id, fromB(data)); upsertRaw("bs", data); changed(); } }
/* Save a case without erasing what someone else changed meanwhile: only the fields this form changed are sent,
   and if another person changed one of those same fields since the form opened, we ask before writing over it.
   Returns { ok } | { none } (nothing changed) | { cancelled } | { error }. */
const B_LABEL = { evaluation:"استمارة التقييم", score:"الدرجة", code:"رقم الحالة", name:"الاسم", national_id:"الرقم القومي", phone:"التليفون", phone2:"التليفون التاني", phone2_owner:"صاحب التليفون التاني", whatsapp:"الواتساب", birth:"تاريخ الميلاد", case_type:"نوع الحالة", grade:"التقدير", project:"المشروع", area:"المنطقة", address:"العنوان", marital:"الحالة الاجتماعية", job:"العمل", income:"الدخل", pension:"المعاش", housing:"السكن", family_size:"عدد الأفراد", status:"الحالة", last_review:"آخر مراجعة", next_review:"المراجعة الجاية", notes:"الملاحظات", children:"الأبناء", tags:"قوايم المتبرعين" };
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
async function patchPerson(id, orig, next){
  const a = toB(orig), b = toB(next), keys = Object.keys(b).filter(k => !same(a[k], b[k]));
  if(!keys.length) return { none: true };
  const { data: cur, error } = await sb.from("beneficiaries").select(keys.join(",")).eq("id", id).single();
  if(error) return { error };
  const clash = keys.filter(k => !same(cur[k], a[k]) && !same(cur[k], b[k]));
  if(clash.length && !await ask(`حد تاني عدّل «${clash.map(k => B_LABEL[k] || k).join("، ")}» في الحالة دي من ساعة ما فتحت الشاشة.\nلو حفظت، اللي انت كاتبه هيتكتب فوق تعديله. باقي التعديلات التانية مش هتتأثر.`, { title:"فيه تعديل جديد على نفس الخانة", ok:"احفظ بتاعي", cancel:"رجوع" })) return { cancelled: true };
  const { error: e2 } = await sb.from("beneficiaries").update(Object.fromEntries(keys.map(k => [k, b[k]]))).eq("id", id);
  return e2 ? { error: e2 } : { ok: true, keys };
}
async function refreshBatch(id){
  const [{ data:k }, { data:items }] = await Promise.all([sb.from("batches").select("*").eq("id", id).single(), sb.from("batch_items").select("*").eq("batch_id", id)]);
  if(k){ K.set(id, fromK(k, items || [])); upsertRaw("ks", k); snapRaw && (snapRaw.is = snapRaw.is.filter(r => r.batch_id !== id).concat(items || [])); overlayQueue(); changed(); }
}
async function refreshTable(t){ const rows = await fetchAll(t).catch(() => null); if(!rows) return; if(t === "aid_types"){ T.clear(); rows.forEach(r => T.set(r.id, fromT(r))); if(snapRaw) snapRaw.ts = rows; } if(t === "profiles"){ P.clear(); rows.forEach(r => P.set(r.id, r)); if(snapRaw) snapRaw.ps = rows; } changed(); }

// Realtime: apply the changed row directly instead of refetching everything.
function applyChange(table, p){
  const row = p.new && Object.keys(p.new).length ? p.new : null, oldId = p.old?.id;
  if(table === "beneficiaries"){ if(row){ B.set(row.id, fromB(row)); upsertRaw("bs", row); } else if(oldId){ B.delete(oldId); } }
  else if(table === "aid_types"){ if(row){ T.set(row.id, fromT(row)); upsertRaw("ts", row); } else if(oldId) T.delete(oldId); }
  else if(table === "batches"){ if(row){ const prev = K.get(row.id); K.set(row.id, { ...fromK(row, []), items: prev?.items || [] }); upsertRaw("ks", row); } else if(oldId) K.delete(oldId); }
  else if(table === "batch_items"){
    if(row){ const k = K.get(row.batch_id); if(!k){ refreshBatch(row.batch_id); return; } const it = fromI(row), i = k.items.findIndex(x => x.id === it.id);
      if(i >= 0) k.items[i] = it; else { k.items.push(it); k.items.sort((a,b) => a.position - b.position); } upsertRaw("is", row); }
    else if(oldId){ for(const k of K.values()){ const i = k.items.findIndex(x => x.id === oldId); if(i >= 0){ k.items.splice(i,1); break; } } }
  }
  else if(table === "calls"){ if(row){ C.set(row.id, fromC(row)); upsertRaw("cs", row); } }
  else if(table === "tasks"){ if(row){ TK.set(row.id, fromTk(row)); upsertRaw("tk", row); } }
  else if(ROW_TABLES[table]){
    if(row){ const mine = table==="event_people" ? { ...(rsvpInflight.get(row.id)||{}), ...(rsvpPending.get(row.id)||{}) } : null;   // our taps still on their way win over the echo
      ROW_TABLES[table].set(row.id, mine ? { ...row, ...mine } : row); }
    else if(oldId) ROW_TABLES[table].delete(oldId); }
  overlayQueue(); logCache.clear(); changed();
}
let rt = null;
function subscribeRealtime(){
  if(rt) return;
  rt = sb.channel("all-changes");
  ["beneficiaries","batches","batch_items","aid_types","calls","tasks",...Object.keys(ROW_TABLES)].forEach(t => rt.on("postgres_changes", {event:"*", schema:"public", table:t}, p => applyChange(t, p)));
  rt.subscribe();
}

/* ---------- offline snapshot (IndexedDB) ----------
   The last good copy of the data, so the app still opens — read-only — when the internet drops.
   Stays on this device only and is wiped on logout. */
let snapRaw = null, snapTimer = null;
function upsertRaw(key, row){ if(!snapRaw) return; const a = (snapRaw[key] ||= []), i = a.findIndex(r => r.id === row.id); if(i >= 0) a[i] = row; else a.push(row); }
function idb(){ return new Promise((res, rej) => { const r = indexedDB.open("dar-alekram", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function idbSet(k, v){ try{ const db = await idb(); await new Promise((res, rej) => { const tx = db.transaction("kv","readwrite"); v === undefined ? tx.objectStore("kv").delete(k) : tx.objectStore("kv").put(v, k); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); }catch(e){} }
async function idbGet(k){ try{ const db = await idb(); return await new Promise((res, rej) => { const r = db.transaction("kv").objectStore("kv").get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }catch(e){ return null; } }
function saveSnapshotSoon(){ if(DEMO || !snapRaw || !me || fromSnapshot) return; clearTimeout(snapTimer); snapTimer = setTimeout(() => idbSet("snap", { ...snapRaw, uid: me.id, me, at: new Date().toISOString() }), 2000); }
const readSnapshot = () => DEMO ? null : idbGet("snap");
const clearSnapshot = () => idbSet("snap", undefined);

/* ---------- "received" queue ----------
   Marking someone as received must never be lost because the internet dropped at the distribution table.
   Failed marks wait in localStorage and are sent (in order) once the connection returns. */
const QKEY = "dar-rq";
const readQ = () => { try{ return JSON.parse(localStorage.getItem(QKEY) || "[]"); }catch(e){ return []; } };
const writeQ = q => { try{ localStorage.setItem(QKEY, JSON.stringify(q)); }catch(e){} };
// Each waiting mark carries who made it: another account signing in on this device never sends it under their name.
const myQ = () => readQ().filter(x => !x.uid || x.uid === me?.id);
// Marks still waiting to be sent win over whatever the server last said.
function overlayQueue(){ for(const x of myQ()){ const { it } = findItem(x.id); if(it){ it.received = x.v; it.receivedAt = x.at; it.pending = true; } } overlayOutbox(); }
function findItem(id){ for(const k of K.values()){ const it = k.items.find(x => x.id === id); if(it) return { k, it }; } return {}; }
const inflight = new Set();   // items being sent right now — a second tap waits for the first answer
const tLabel = iso => { try{ return new Date(iso).toLocaleTimeString("ar-EG", { hour:"numeric", minute:"2-digit" }); }catch(e){ return ""; } };
/* Returns "ok" | "queued" (no internet / signed out: kept on the device) | "already" (someone marked it first) | "busy" | "error".
   The database decides: a second «استلم» on a family that already got it changes nothing and says who gave it and when. */
async function markReceived(it, v){
  if(inflight.has(it.id)) return "busy";
  inflight.add(it.id);
  const prev = { received: it.received, receivedAt: it.receivedAt, receivedBy: it.receivedBy };
  Object.assign(it, { received: v, receivedAt: v ? new Date().toISOString() : null, receivedBy: v ? me?.id : null }); changed();
  try{
    const { data, error } = await sb.rpc("mark_received", { item_id: it.id, is_received: v });
    if(!error){
      it.pending = false;
      if(data && data.changed === false && v){
        Object.assign(it, { receivedBy: data.by || null, receivedAt: data.at || it.receivedAt }); changed();
        toast(`${it.name} استلمت قبل كده${data.at ? ` الساعة ${tLabel(data.at)}` : ""}${data.by ? ` (سلّمها ${who(data.by)})` : ""} — ماتسلّمهاش تاني`); return "already";
      }
      changed(); return "ok";
    }
    const r = report("receive", v ? "give" : "ungive", error, { item: it.id, batch: findItem(it.id).k?.id });
    if(r.key === "offline" || r.key === "auth_expired"){
      writeQ(readQ().filter(x => x.id !== it.id).concat({ id: it.id, v, at: it.receivedAt, uid: me?.id }));
      it.pending = true; changed(); netBanner(); if(r.key === "auth_expired") toast(r.text); return "queued";
    }
    Object.assign(it, prev); changed(); toast(r.text); return "error";
  } finally { inflight.delete(it.id); }
}
// One case search everywhere (q already norm()'d): part of the name, the national ID, the case number,
// or 4+ digits of any of her numbers (phone, second phone, WhatsApp).
const findsCase = (b, q) => { if(!q) return true; const d=q.replace(/^0/,"");
  if(b.fcode&&/[a-z]/i.test(q)&&b.fcode.toLowerCase().replace(/-/g,"").includes(q.toLowerCase().replace(/[-\s]/g,""))) return true;   // the family code «AK-4738»
  return norm(b.name).includes(q) || (b.nationalId||"").includes(q) || String(b.code)===q.padStart(3,"0") || String(b.code)===q
    || (d.length>3 && /^\d+$/.test(d) && [b.phone,b.phone2,b.whatsapp].some(p=>cleanPhone(p).includes(d))); };
// Helpers may undo only their own mark, within 5 minutes; office staff can always (from the full list).
const canUngive = it => it.received && (canWrite() || ((it.receivedBy===me?.id || it.pending) && Date.now()-new Date(it.receivedAt||0) < 5*60e3));
async function undoReceive(itemId, v, batchId){ const it = batchId ? K.get(batchId)?.items.find(x => x.id === itemId) : findItem(itemId).it; if(!it || it.received === v) return false; const r = await markReceived(it, v); if(r === "error") return false; logCache.clear(); render(); refreshSheet(); }
let flushing = false;
async function flushQueue(){
  if(flushing || !navigator.onLine || !me) return; const q = myQ(); if(!q.length) return;
  flushing = true; let sent = 0; const failed = [];
  try{
    for(const x of q){
      const send = () => sb.rpc("mark_received", { item_id: x.id, is_received: x.v });
      let { error } = await send();
      // signed out while offline: refresh the sign-in once, then try again — a delivery is never dropped for that
      if(error && errKey(error) === "auth_expired"){ await sb.auth.refreshSession().catch(() => {}); ({ error } = await send()); }
      const k = error && errKey(error);
      if(k === "offline" || k === "auth_expired"){ if(k === "auth_expired") toast(ERR_TEXT.auth_expired); break; }   // stays queued
      writeQ(readQ().filter(y => y.id !== x.id)); sent++;
      const { it } = findItem(x.id);
      if(it){ it.pending = false; if(error){ it.received = !x.v; failed.push(`${it.name}: ${report("receive", "flush", error, { item: x.id }).text}`); } }
    }
  } finally { flushing = false; }
  if(sent){ changed(); netBanner(); }
  if(failed.length) toast(failed.join(" · "));
  else if(sent) toast(`اترفع ${num(sent)} تسليم كانوا مستنيين النت ✓`, null, { quiet:true });
}
setInterval(() => flushQueue().then(flushOutbox), 30000);

/* ---------- outbox: the other everyday writes, kept on the device while the internet is down ----------
   Trip-day ticks, RSVP answers, call results, feedback and family counts don't fail when the connection drops:
   they show at once, wait here (in order) and go out by themselves when it's back. Each op: { kind, key?, uid, at, ... }.
   Ops with the same key (one family's answer, one item's counts) are merged — only the newest values are sent. */
const OBKEY = "dar-ob";
const readOB = () => { try{ return JSON.parse(localStorage.getItem(OBKEY) || "[]"); }catch(e){ return []; } };
const writeOB = q => { try{ localStorage.setItem(OBKEY, JSON.stringify(q)); }catch(e){} };
const myOB = () => readOB().filter(x => !x.uid || x.uid === me?.id);
const pendingCount = () => myQ().length + myOB().length;
const uuid4 = () => crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
const offlineErr = e => { const k = errKey(e); return k === "offline" || k === "auth_expired"; };
function enqueue(op){
  op = { ...op, uid: me?.id, at: op.at || new Date().toISOString(), oid: uuid4() };
  let q = readOB();
  const i = op.key ? q.findIndex(x => x.key === op.key && x.uid === op.uid) : -1;
  if(i >= 0){ const o = q[i];
    q[i] = { ...o, ...op, args: op.merge ? { ...o.args, ...op.args, rows: mergeRows(o.args?.rows, op.args?.rows) } : op.args, patch: { ...(o.patch||{}), ...(op.patch||{}) }, local: { ...(o.local||{}), ...(op.local||{}) }, logs: [...(o.logs||[]), ...(op.logs||[])] }; }
  else q = q.concat(op);
  writeOB(q); netBanner();
}
// rows merged by id: the newest values for each item, other columns kept
function mergeRows(a = [], b = []){ const m = new Map(); for(const r of [...(a||[]), ...(b||[])]) m.set(r.id, { ...(m.get(r.id)||{}), ...r, ...(r.extra && m.get(r.id)?.extra ? { extra: { ...m.get(r.id).extra, ...r.extra } } : {}) }); return [...m.values()]; }
// After a reload (or the snapshot), what's still waiting wins over what the server last said.
function overlayOutbox(){
  for(const x of myOB()){
    if(x.kind === "ep" || x.kind === "rsvp"){ const r = EP.get(x.id); if(r) EP.set(x.id, { ...r, ...(x.local||{}), ...(x.patch||{}), pending: true }); }
    else if(x.kind === "call"){ if(!C.has(x.row.id)) C.set(x.row.id, { ...fromC(x.row), pending: true }); }
    else if(x.kind === "items"){ for(const r of x.args.rows||[]){ const { it } = findItem(r.id); if(!it) continue;
      if("text" in r) it.feedback = r.text || "";
      if("family_size" in r) it.familySize = r.family_size ?? ""; if("students" in r) it.students = r.students; if("value" in r) it.value = +r.value;
      if(r.extra) it.extra = { ...(it.extra||{}), ...r.extra }; it.pending = true; } }
  }
}
const OB_SEND = {
  ep: x => sb.rpc(x.fn, x.args),
  rsvp: x => sb.from("event_people").update(x.patch).eq("id", x.id).select().single(),
  call: x => sb.from("calls").insert(x.row).select().single(),
  items: x => sb.rpc(x.fn, x.args),
};
let flushingOB = false;
async function flushOutbox(){
  if(flushingOB || !navigator.onLine || !me) return; if(!myOB().length) return;
  flushingOB = true; let sent = 0; const failed = [];
  try{
    for(const x of myOB()){
      let { data, error } = await OB_SEND[x.kind](x);
      if(error && errKey(error) === "auth_expired"){ await sb.auth.refreshSession().catch(() => {}); ({ data, error } = await OB_SEND[x.kind](x)); }
      if(error && offlineErr(error)) break;                                    // still no connection: stays queued, in order
      if(error && x.kind === "call" && /duplicate|23505/i.test(String(error.message || error.code))) error = null;   // it got there the first time
      writeOB(readOB().filter(y => y.oid !== x.oid)); sent++;
      if(error){ failed.push(`${x.label || ""}: ${report("outbox", x.kind, error, { id: x.id }).text}`); continue; }
      if(x.kind === "ep" || x.kind === "rsvp"){ if(data) EP.set(data.id, data); }
      else if(x.kind === "call"){ if(data){ C.set(data.id, fromC(data)); upsertRaw("cs", data); } }
      for(const l of x.logs || []) await logIt(l.entity, l.id, l.text);
    }
  } finally { flushingOB = false; }
  if(sent){ await reload().catch(() => {}); changed(); netBanner(); refreshSheet(); }
  if(failed.length) toast(failed.join(" · "));
  else if(sent) toast(`اترفع ${num(sent)} تعديل كانوا مستنيين النت ✓`, null, { quiet: true });
}

/* ================= domain ================= */
// Archived records are hidden everywhere except the archive screen, and never count in history.
const byCode = (a,b)=>String(a.code).localeCompare(String(b.code),"en",{numeric:true});
const types = memo(() => [...T.values()].filter(t=>!t.archivedAt).sort((a,b)=>(a.order??99)-(b.order??99)));
const people = memo(() => [...B.values()].filter(b=>!b.archivedAt).sort(byCode));
const archivedPeople = memo(() => [...B.values()].filter(b=>b.archivedAt).sort(byCode));
const batches = memo(() => [...K.values()].filter(k=>!k.archivedAt).sort((a,b)=>(b.month||"").localeCompare(a.month||"") || (b.createdAt||"").localeCompare(a.createdAt||"")));
const counts = k => !k.archivedAt && ["معتمد","مصروف"].includes(k.status);
const receipts = memo(() => { const out=[]; for(const k of K.values()){ if(!counts(k)) continue; for(const it of k.items) out.push({bid:it.bid,typeId:k.typeId,typeName:k.typeName,unit:k.unit,month:k.month,value:it.value,received:it.received,receivedAt:it.receivedAt,batchId:k.id}); } return out; });
const lastAnyMap = memo(() => { const m=new Map(); for(const r of receipts()) if(r.bid){ const p=m.get(r.bid); if(!p||r.month>p) m.set(r.bid,r.month); } return m; });
const lastByTypeMemo = new Map();
function lastByType(typeId){ const c=lastByTypeMemo.get(typeId); if(c&&c.v===dataVer) return c.m; const m=new Map(); for(const r of receipts()) if(r.typeId===typeId && r.bid){ const p=m.get(r.bid); if(!p||r.month>p) m.set(r.bid,r.month);} lastByTypeMemo.set(typeId,{v:dataVer,m}); return m; }
function eligible(t,b){ if(b.status!=="نشط") return false; if(!t.caseTypes||!t.caseTypes.length) return true; return t.caseTypes.includes(b.caseType||"غير محدد"); }
function reviewDue(b){ if(b.status!=="نشط"&&b.status!=="انتظار") return false; if(b.nextReview) return b.nextReview<=today; if(!b.lastReview) return true; return addDays(b.lastReview,365)<=today; }
function kidsTurning18(b){ return (b.children||[]).filter(k=>{ const a=age(k.birth); return a!==""&&a>=17&&a<18; }); }
const itemFor = (b,value,reason,students) => ({bid:b.id,code:b.code,name:b.name,nationalId:b.nationalId||"",phone:b.phone||"",familySize:famSize(b)||"",students:students??null,value,received:false,reason});
/* Students in a family: counted from the children on file (school stage, or school age with no stage).
   A family with no children on file falls back to its latest school-meals list («من الكشف»). */
const lastSchoolCount = memo(() => { const m=new Map(); for(const k of [...K.values()].filter(k=>!k.archivedAt&&k.typeId==="schoolmeals").sort((a,b)=>(a.month||"").localeCompare(b.month||""))) for(const i of k.items) if(i.bid) m.set(i.bid, +(i.students??i.value)||0); return m; });
function studentsOf(b, levels=null){
  if((b.children||[]).length) return { n:countStudents(b.children, now, levels), src:"file" };
  const n=lastSchoolCount().get(b.id); return n!=null ? { n, src:"list" } : { n:0, src:"none" };
}
/* ---------- the planner ----------
   Who can be in a new list, in which order, and how much each family gets. Nothing is hidden: families left out are
   returned with the reason, so the manager can see (and explain) every decision. */
// "السبت 3 أكتوبر" for a one-day list, "الأسبوع 2" for older weekly ones, "" for a whole month.
const slotText = k => k.days?.length ? daysText(k.days) : k.week ? `الأسبوع ${k.week}` : "";
// Does list k already cover this month/day? A list with days only clashes on those days.
const sameSlot = (k, month, week, day) => day && k.days?.length ? k.days.includes(day) : k.month===month && (!k.week || !week || k.week===week);
function candidates(t, { month, week, dow = 6, cooldown, caseTypes, tag, fromBatch = "", onlyLeft = false, need = "", minStu = 0 }){
  const src = fromBatch ? K.get(fromBatch) : null;
  // onlyLeft: "no" = didn't collect, "yes" = collected, "all" = everyone on that list
  const srcIds = src ? new Set(src.items.filter(i=>i.bid && (onlyLeft==="all"||!onlyLeft ? true : onlyLeft==="yes" ? i.received : !i.received)).map(i=>i.bid)) : null;
  const last=lastByType(t.id), taken=new Set(), out=[], excluded=[];
  const day = week ? weekdaysOf(month, dow)[week-1] : null;
  for(const k of K.values()) if(!k.archivedAt && k.id!==fromBatch && k.typeId===t.id && sameSlot(k,month,week,day)) k.items.forEach(i=>taken.add(i.bid));
  // didn't collect last time: in the latest approved/paid list of this type, not marked received
  const prev=[...K.values()].filter(k=>counts(k)&&k.typeId===t.id&&!k.single&&!sameSlot(k,month,week,day)).sort((x,y)=>(y.month||"").localeCompare(x.month||"")||(y.week||0)-(x.week||0))[0];
  const missed=new Set(prev?prev.items.filter(i=>!i.received).map(i=>i.bid):[]);
  for(const b of people()){
    if(srcIds){ if(!srcIds.has(b.id)) continue; if(b.status!=="نشط"){ excluded.push({b,why:`الحالة بقت «${b.status}» من بعد الكشف ده`}); continue; } }
    else if(b.status!=="نشط") continue;
    if(caseTypes.length && !caseTypes.includes(b.caseType||"غير محدد")) continue;
    if(tag && !(b.tags||[]).includes(tag)) continue;
    const stu=studentsOf(b);
    if(need==="kids" && !(b.children||[]).length && stu.src!=="list"){ excluded.push({b,why:"مفيش أطفال متسجلين"}); continue; }
    if(need==="students" && !stu.n){ excluded.push({b,why:stu.src==="none"?"مفيش أطفال متسجلين":"مفيش طلاب في المدارس"}); continue; }
    if(minStu>0 && stu.n<minStu){ excluded.push({b,why:stu.src==="none"?"مفيش أطفال متسجلين":`عندها ${stu.n} طالب بس (أقل من ${minStu})`}); continue; }
    const lm=last.get(b.id);
    if(taken.has(b.id)){ excluded.push({b,why:"موجودة في كشف تاني لنفس "+(week?"اليوم":"الشهر")}); continue; }
    if(lm&&cooldown>0&&(mIdx(month)-mIdx(lm))<=cooldown){ excluded.push({b,why:`أخدت ${t.name} في ${mLabel(lm)}`}); continue; }
    out.push({b,lm,missed:missed.has(b.id),students:stu.n,stuSrc:stu.src});
  }
  return { pool:out, excluded, prev };
}
// Students only matter for a list that is about them (school meals, «لكل طالب», or a filter on students) — not for fish or oil.
const stuType = (id, name) => id==="schoolmeals" || /مدرس|مدارس|طالب|طلاب|دراس/.test(name||"");
const stuPlan = (st, t) => st.mode==="student" || (st.mode==="tiers"&&st.tierBy==="students") || (st.mode==="group"&&st.gby==="students") || st.need==="students" || +st.minStu>0 || stuType(t?.id, t?.name);
const stuOn = k => !!(k.basis?.stu || k.basis?.mode==="student" || stuType(k.typeId, k.typeName));
function whyLine(x, t, stu = true){
  const p=[x.missed?"ماجاتش تستلم المرة اللي فاتت":"", stu&&x.students!=null&&x.stuSrc!=="none"?`${x.students} طالب${x.stuSrc==="list"?" (من كشف المدارس)":""}`:"", x.b.score!=null?`الدرجة ${x.b.score}%`:x.b.grade?`تقدير ${x.b.grade}`:"", x.fam?`${x.fam} أفراد`:"عدد الأفراد مش متسجل", x.lm?`آخر ${t.name}: ${mLabel(x.lm)}`:`ماخدتش ${t.name} قبل كده`];
  return p.filter(Boolean).join(" · ");
}
/* ---------- calls ----------
   Every tap on «ردّت / ماردتش / رقم غلط» is one row in `calls`. The latest one colours the row. */
// WhatsApp can be on a different number than the one she answers calls on.
const waNum = b => { const w=cleanPhone(b?.whatsapp); return validPhone(w) ? w : ""; };
const waLink = (n, text="") => `https://wa.me/2${n}${text?`?text=${encodeURIComponent(text)}`:""}`;
const waBtn = (b, cls="cdial wa") => { const n=waNum(b); return n?`<a class="${cls}" href="${waLink(n)}" target="_blank" rel="noopener" aria-label="واتساب ${n}">${ic("chat")}واتساب</a>`:""; };
const PHONE_OWNERS = ["جوزها","ابنها","بنتها","أخوها","أختها","ابن أخوها","بنت أختها","أمها","أبوها","حماتها","جارتها","رقم تاني ليها"];
// "رقم جوزها" — says whose phone the family's second number is.
const phone2Name = b => b?.phone2Owner ? (b.phone2Owner.startsWith("رقم") ? b.phone2Owner : "رقم "+b.phone2Owner) : "رقم تاني";
const CALL_RES = { "رد":{cls:"ok",label:"ردّت ✓"}, "مردش":{cls:"no",label:"ماردتش"}, "رقم غلط":{cls:"bad",label:"رقم غلط"}, "مش هييجي":{cls:"away",label:"مش هيعرف ييجي"} };
// A cancelled call (logged by mistake) counts nowhere.
const callIndex = memo(() => { const m=new Map(); for(const c of C.values()){ if(c.cancelledAt) continue; for(const key of [c.bid+"|"+(c.batchId||""), c.bid+"|*"]){ const p=m.get(key); if(!p||c.at>p.at) m.set(key,c); } } return m; });
// Inside a list: the latest call for that list. Elsewhere: the latest call in the last 3 days.
function lastCall(bid, batchId){ const c=callIndex().get(bid+"|"+(batchId||"*")); if(!c) return null; if(!batchId && c.at<addDays(today,-3)) return null; return c; }
let dialed=null;   // {bid, batchId}: the row whose dialer we just opened — it shows the three answer buttons
function callCell(bid, phone, batchId, big){
  const cur=cleanPhone(B.get(bid)?.phone), p2=cleanPhone(B.get(bid)?.phone2), ph=validPhone(cur)?cur:validPhone(phone)?cleanPhone(phone):validPhone(p2)?p2:cleanPhone(phone), c=lastCall(bid,batchId), open=dialed&&dialed.bid===bid&&(dialed.batchId||"")===(batchId||"");
  const fix=canWrite()?`<button class="cfix" data-cfix="${bid}" data-cbatch="${batchId||""}">${ic("edit")}${!validPhone(ph)?"ضيف رقم":c?.result==="رقم غلط"?"صحّح الرقم":"لقيت رقم صح"}</button>`:"";
  const chip=c?`<span class="cchip ${CALL_RES[c.result].cls}">${CALL_RES[c.result].label}<small>${c.at.slice(0,10)===today?"النهارده":dLabel(c.at)}</small></span>`:"";
  if(!validPhone(ph)) return `<span class="ccell">${chip}<span class="sub">مفيش رقم</span>${fix}</span>`;
  const canLog=role!=="viewer";
  // If this number didn't work, the family's second number is one tap away.
  const b=B.get(bid), alt=[b?.phone,b?.phone2].map(cleanPhone).find(x=>validPhone(x)&&x!==ph);
  const altName = alt===cleanPhone(b?.phone2) ? phone2Name(b) : "رقمها";
  return `<span class="ccell ${big?"big":""}">${open&&canLog?`<span class="cres" role="group" aria-label="نتيجة المكالمة">${Object.entries(CALL_RES).map(([r,v])=>`<button class="cr ${v.cls}" data-cres="${r}" data-cb="${bid}" data-cbatch="${batchId||""}">${v.label}</button>`).join("")}${c&&(c.by===me?.id||canWrite())?`<button class="cr undo" data-ccancel="${c.id}" title="اتسجلت بالغلط">${ic("x")}امسح «${CALL_RES[c.result].label}»</button>`:""}${fix}</span>`
    :chip?`<button class="cchipb" data-copen="${bid}" data-cbatch="${batchId||""}" ${canLog?"":"disabled"}>${chip}</button>${c.result==="رقم غلط"?fix:""}`:""}
    <a class="cdial" href="tel:${ph}" data-dial="${bid}" data-cbatch="${batchId||""}" aria-label="اتصل ${ph}">${ic("phone")}${ph===cleanPhone(b?.phone2)&&ph!==cleanPhone(b?.phone)?esc(phone2Name(b)):big?"اتصل":""}</a>${alt?`<a class="cdial alt" href="tel:${alt}" data-dial="${bid}" data-cbatch="${batchId||""}" aria-label="اتصل ب${esc(altName)} ${alt}">${ic("phone")}${esc(altName)}</a>`:""}</span>`;
}
const rowCallCls = (bid,batchId) => { const c=lastCall(bid,batchId); return c?"c-"+CALL_RES[c.result].cls:""; };
/* Found the right number during a call: save it on the spot as her number, or as someone else's (husband, son…).
   A small window over the list, so the list stays open. The old values come back with «تراجع». */
function phoneFix(bid){
  const b=B.get(bid); if(!b) return Promise.resolve(false);
  const wrong=callIndex().get(bid+"|*")?.result==="رقم غلط"||!validPhone(b.phone);
  return new Promise(resolve=>{
    const prev=document.activeElement, w=document.createElement("div"); w.className="ask-scrim";
    w.innerHTML=`<div class="ask" role="dialog" aria-modal="true" aria-labelledby="pfT"><h2 id="pfT">رقم صح لـ${esc(b.name)}</h2>
      <p class="sub" style="margin:0 0 8px">${validPhone(b.phone)?`رقمها دلوقتي: <span dir="ltr">${esc(cleanPhone(b.phone))}</span>`:"مالهاش رقم متسجل"}${b.phone2?` · ${esc(phone2Name(b))}: <span dir="ltr">${esc(cleanPhone(b.phone2))}</span>`:""}</p>
      <label class="f">الرقم الجديد<input type="tel" id="pf_n" inputmode="tel" dir="ltr" placeholder="01xxxxxxxxx" autocomplete="off"></label>
      <label class="f">ده رقم مين؟<select id="pf_who"><option value="">رقمها هي${validPhone(b.phone)?" (بدل القديم)":""}</option>${PHONE_OWNERS.filter(o=>!o.startsWith("رقم")).map(o=>`<option>${o}</option>`).join("")}</select></label>
      <label class="chk"><input type="checkbox" id="pf_wa" ${!waNum(b)||cleanPhone(b.whatsapp)===cleanPhone(b.phone)?"checked":""}> ده كمان رقم الواتساب</label>
      <div class="sub" id="pf_msg" style="min-height:1.2em"></div>
      <div class="bar"><button class="btn pri" id="pf_ok">${ic("save")}حفظ الرقم</button><button class="btn" id="pf_no">رجوع</button></div></div>`;
    const q=x=>w.querySelector(x);
    const done=v=>{ w.remove(); document.removeEventListener("keydown",key,true); prev?.focus?.(); resolve(v); };
    const key=e=>{ if(e.key==="Escape"){ e.stopPropagation(); done(false); } };
    const check=()=>{ const n=cleanPhone(q("#pf_n").value), other=n&&people().find(x=>x.id!==bid&&[x.phone,x.phone2].map(cleanPhone).includes(n));
      q("#pf_msg").innerHTML=!n?"":phoneIssue(n)?`<b style="color:var(--red)">الرقم ده ناقص أو غلط</b>`:other?`<b style="color:var(--gold-ink)">الرقم ده متسجل كمان عند ${esc(other.code)} — ${esc(other.name)}</b>`:"✓"; return n; };
    q("#pf_n").oninput=check;
    q("#pf_who").onchange=()=>{ if(q("#pf_who").value) q("#pf_wa").checked=false; };
    w.onclick=e=>{ if(e.target===w) done(false); };
    q("#pf_no").onclick=()=>done(false);
    q("#pf_ok").onclick=async()=>{ const n=check(); if(!n||phoneIssue(n)){ q("#pf_n").focus(); return; }
      const who=q("#pf_who").value, old={ phone:b.phone||null, phone2:b.phone2||null, phone2_owner:b.phone2Owner||"", whatsapp:b.whatsapp||null };
      const patch=who?{ phone2:n, phone2_owner:who }:{ phone:n };
      // her old number stays as the second one if it wasn't wrong and nothing is there yet
      if(!who&&validPhone(b.phone)&&!wrong&&!b.phone2&&cleanPhone(b.phone)!==n){ patch.phone2=cleanPhone(b.phone); patch.phone2_owner="رقم تاني ليها"; }
      if(q("#pf_wa").checked) patch.whatsapp=n;
      q("#pf_ok").disabled=true;
      const { error } = await sb.from("beneficiaries").update(patch).eq("id",bid);
      if(error){ q("#pf_ok").disabled=false; q("#pf_msg").textContent=errMsg(error,"calls","phone_fix"); return; }
      await logIt("beneficiary",bid,who?`رقم ${who}: ${n}`:`تصحيح الرقم: ${old.phone?cleanPhone(old.phone):"مكانش فيه"} ← ${n}`); await refreshPerson(bid);
      done(true);
      undoable(`رقم ${b.name} اتحفظ`, async()=>{ const r=await sb.from("beneficiaries").update(Object.fromEntries(Object.keys(patch).map(k=>[k,old[k]]))).eq("id",bid); if(r.error){ toast(errMsg(r.error)); return false; } await logIt("beneficiary",bid,"رجوع الرقم القديم (تراجع)"); await refreshPerson(bid); });
    };
    document.addEventListener("keydown",key,true); document.body.appendChild(w); q("#pf_n").focus();
  });
}
const callRsvp=new Map();   // call id → the trip answer it changed { id, prev, next }
function bindCalls(root, redraw){
  root.querySelectorAll("[data-dial]").forEach(a=>a.addEventListener("click",()=>{ dialed={bid:a.dataset.dial,batchId:a.dataset.cbatch||null}; setTimeout(redraw,400); }));
  root.querySelectorAll("[data-cfix]").forEach(b=>b.onclick=async()=>{ if(await phoneFix(b.dataset.cfix)){ dialed={ bid:b.dataset.cfix, batchId:b.dataset.cbatch||null }; redraw(); } });
  root.querySelectorAll("[data-copen]").forEach(b=>b.onclick=()=>{ dialed={bid:b.dataset.copen,batchId:b.dataset.cbatch||null}; redraw(); });
  // «ردّت» tapped by mistake (or no call was made): cancel that call — it stays in the database, marked cancelled.
  root.querySelectorAll("[data-ccancel]").forEach(b=>b.onclick=async()=>{
    b.disabled=true; const id=b.dataset.ccancel, before=C.get(id);
    const setCancel=async on=>{
      const w=readOB().find(x=>x.kind==="call"&&x.id===id&&x.uid===me?.id);
      if(w&&on){ writeOB(readOB().filter(x=>x.oid!==w.oid)); C.set(id,{ ...C.get(id), cancelledAt:new Date().toISOString(), _ob:w }); netBanner(); changed(); redraw(); return true; }
      if(!on&&C.get(id)?._ob){ const w0=C.get(id)._ob; writeOB(readOB().concat(w0)); C.set(id,{ ...C.get(id), cancelledAt:null, _ob:null }); netBanner(); changed(); redraw(); return true; }
      const { data, error } = await sb.from("calls").update({ cancelled_at:on?new Date().toISOString():null, cancelled_by:on?me.id:null }).eq("id",id).select().single();
      if(error||!data){ toast(error?errMsg(error):"مش مسموحلك تمسح المكالمة دي"); return false; } C.set(id, fromC(data)); upsertRaw("cs", data); changed(); redraw(); return true; };
    if(!await setCancel(true)){ b.disabled=false; return; }
    // a «مش هييجي» on a trip list also wrote her answer — cancelling the call puts the answer back
    const back=callRsvp.get(id); if(back){ callRsvp.delete(id); await setRsvp(back.id, back.prev); }
    dialed=null; redraw();
    undoable(`اتمسحت «${CALL_RES[before?.result]?.label||"المكالمة"}»`, async()=>{ if(!await setCancel(false)) return false; if(back){ callRsvp.set(id,back); await setRsvp(back.id, back.next); } });
  });
  root.querySelectorAll("[data-cres]").forEach(b=>b.onclick=async()=>{
    b.disabled=true; const bid=b.dataset.cb, batchId=b.dataset.cbatch||null;
    const ctx=batchId?.startsWith("ev:")?{ event_id:batchId.slice(3) }:{ batch_id:batchId };
    const row={ id:uuid4(), beneficiary_id:bid, ...ctx, result:b.dataset.cres, by:me.id };
    let { data, error } = await sb.from("calls").insert(row).select().single();
    if(error&&offlineErr(error)){ data={ ...row, at:new Date().toISOString() }; enqueue({ kind:"call", row, id:row.id, label:B.get(bid)?.name||"" }); error=null; }
    if(error){ b.disabled=false; toast(errMsg(error)); return; }
    C.set(data.id, { ...fromC(data), pending:myOB().some(x=>x.id===data.id) }); upsertRaw("cs", data); dialed=null; changed();
    // on a trip list, «مش هيعرف ييجي» is also her answer
    if(ctx.event_id&&b.dataset.cres==="مش هييجي"){ const r=[...EP.values()].find(x=>x.event_id===ctx.event_id&&x.beneficiary_id===bid); if(r&&r.answer!=="مش جاية"){ const next={ answer:"مش جاية", adults:0, kids:0 }; callRsvp.set(data.id,{ id:r.id, prev:{ answer:r.answer, adults:r.adults, kids:r.kids }, next }); await setRsvp(r.id,next); } }
    redraw();
  });
}
// Coming back from the phone app: redraw so the answer buttons show on the row that was called.
document.addEventListener("visibilitychange",()=>{ if(!document.hidden&&dialed){ render(); refreshSheet(); } });

/* ---------- school certificates ---------- */
const SY = schoolYear(now);
const stageOf = k => normalizeStage(k.school) || k.school || "";
const certDue = k => inSchool(stageOf(k)) && String(k.cert||"")!==String(SY) && (age(k.birth)===""||age(k.birth)<26);
const certList = memo(() => people().filter(b=>b.status==="نشط").flatMap(b=>(b.children||[]).map((k,i)=>({b,k,i})).filter(x=>certDue(x.k))));

/* ---------- tasks ----------
   Manual to-dos live in `tasks`. The rest are worked out from the data every time, so they tick themselves off. */
const openTasks = memo(() => [...TK.values()].filter(t=>!t.archivedAt&&!t.doneAt).sort((a,b)=>(a.due||"9999").localeCompare(b.due||"9999")||(a.createdAt||"").localeCompare(b.createdAt||"")));
const missingData = memo(() => people().filter(b=>b.status==="نشط"&&(!famSize(b)||!b.caseType||!validPhone(b.phone))));
function autoTasks(){
  const out=[], active=people().filter(b=>b.status==="نشط");
  if(canDraft()) batches().filter(k=>k.status==="مسودة").forEach(k=>out.push({ic:"list",tone:"red",t:`اعتمد «${k.title}»`,s:`${num(k.items.length)} حالة مستنية الاعتماد`,go:"batch:"+k.id}));
  batches().filter(k=>k.status==="معتمد").forEach(k=>{ const left=k.items.filter(i=>!i.received); if(!left.length) return;
    const notCalled=left.filter(i=>i.bid&&!lastCall(i.bid,k.id)).length;
    out.push({ic:"phone",tone:"",t:`«${k.title}»: فاضل ${num(left.length)} ماستلموش`,s:notCalled?`${num(notCalled)} لسه ماحدش كلّمهم`:"كلهم اتكلموا",go:"batch:"+k.id}); });
  const certs=certList(); if(certs.length) out.push({ic:"calendar",tone:"",t:`شهادات القيد ${syLabel(SY)}`,s:`${num(certs.length)} طفل في ${num(new Set(certs.map(x=>x.b.id)).size)} أسرة لسه ماجابوش الشهادة`,go:"certs"});
  const due=people().filter(reviewDue); if(due.length) out.push({ic:"search",tone:"",t:"مراجعة / بحث ميداني",s:`${num(due.length)} حالة ميعادها جه`,go:"due"});
  const turning=active.filter(b=>kidsTurning18(b).length); if(turning.length) out.push({ic:"cake",tone:"",t:"أبناء هيكملوا 18 سنة",s:`${num(turning.length)} أسرة`,go:"turning"});
  const unchecked=people().filter(b=>(b.docs||[]).some(d=>!d.checkedAt)); if(unchecked.length&&canWrite()) out.push({ic:"edit",tone:"",t:"ملفات حالات لسه ماتراجعتش",s:`${num(unchecked.length)} حالة ليها ملف مرفوع ومحدش قارنه بالموقع`,go:"docs"});
  const miss=missingData(); if(miss.length&&canWrite()) out.push({ic:"edit",tone:"",t:"كمّل بيانات الحالات",s:`${num(miss.length)} حالة ناقصها عدد الأفراد أو النوع أو التليفون`,go:"missing"});
  return out;
}
function notReceived(t,months){
  const since=mIdx(curMonth)-months+1; const got=new Set(receipts().filter(r=>r.typeId===t.id&&mIdx(r.month)>=since).map(r=>r.bid)); const last=lastByType(t.id);
  return people().filter(b=>eligible(t,b)&&!got.has(b.id)).map(b=>({b,lm:last.get(b.id)}));
}
// fresh: ask the database (a case someone just added may not have reached this screen yet)
async function nextCode(fresh){ let codes=[...B.values()].map(b=>b.code);
  if(fresh){ const { data } = await sb.from("beneficiaries").select("code").range(0,9999); if(data) codes=codes.concat(data.map(r=>r.code)); }
  let m=0; for(const c of codes){ const n=parseInt(c,10); if(n>m) m=n; } return String(m+1).padStart(3,"0"); }

/* ================= auth ================= */
function showAuth(html){ $("#app").hidden = true; const a = $("#auth"); a.hidden = false; a.innerHTML = `<div class="wrap"><div class="auth"><img class="mark" src="${$("#logoImg").src}" alt="">${html}</div></div>`; }
async function loginScreen(){
  let hasManager = true;
  try{ const { data } = await sb.functions.invoke("manage-users", { body:{action:"status"} }); hasManager = data?.hasManager !== false; }catch(e){}
  if(!hasManager) return setupScreen();
  showAuth(`<h1>دار الإكرام</h1><p class="c">سجّل دخولك</p>
    <form id="l_f" novalidate>
    <label class="f">رقم التليفون أو اسم المستخدم<input type="text" id="l_u" name="username" inputmode="text" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next" dir="ltr"></label>
    <label class="f">الرقم السري<input type="password" id="l_p" name="password" class="pin" inputmode="numeric" autocomplete="current-password" enterkeyhint="go" dir="ltr"></label>
    <button type="submit" class="btn pri" id="l_go">دخول</button>
    </form>
    <p class="sub" style="text-align:center;margin-top:14px">نسيت الرقم السري؟ كلّم مدير الجمعية يعملّك رقم جديد.</p>`);
  $("#l_f").onsubmit = async e => {
    e.preventDefault();
    const btn = $("#l_go"); if(btn.disabled) return;
    const u = cleanUser($("#l_u").value), p = $("#l_p").value;
    if(!u || !p){ toast("اكتب رقم التليفون والرقم السري"); return; }
    btn.disabled = true; btn.innerHTML = `<span class="spin" aria-hidden="true"></span>`; btn.setAttribute("aria-busy","true");
    const { error } = await sb.auth.signInWithPassword({ email:`${u}@${DOMAIN}`, password:p });
    if(error){ btn.disabled = false; btn.removeAttribute("aria-busy"); btn.textContent = "دخول"; toast(/Invalid login/i.test(error.message) ? "الرقم أو الرقم السري غلط" : errKey(error)==="offline" ? "مفيش إنترنت دلوقتي — الدخول محتاج نت. لما النت يرجع دوس «دخول» تاني (لو كنت داخل قبل كده على الجهاز ده، الموقع بيفتح من غير ما تدخل تاني)." : errMsg(error)); return; }
    boot();
  };
}
function setupScreen(){
  showAuth(`<h1>أهلاً بيك</h1><p class="c">أول مرة؟ اعمل حساب مدير الجمعية.<br>الحساب ده بس اللي هيقدر يضيف الموظفين.</p>
    <label class="f">اسمك<input type="text" id="s_n"></label>
    <label class="f">رقم تليفونك (هتدخل بيه)<input type="tel" id="s_u" inputmode="tel" autocomplete="username" dir="ltr"></label>
    <label class="f">رقم سري (8 أرقام أو أكتر)<input type="password" id="s_p" class="pin" inputmode="numeric" autocomplete="new-password" dir="ltr"></label>
    <button class="btn pri" id="s_go">إنشاء حساب المدير</button>`);
  $("#s_go").onclick = async () => {
    const n=$("#s_n").value.trim(), u=cleanUser($("#s_u").value), p=$("#s_p").value;
    if(!n||u.length<3||p.length<minPin("manager")){ toast("اكمل البيانات — رقم المدير السري 8 أرقام على الأقل"); return; }
    $("#s_go").innerHTML=`<span class="spin"></span>`;
    const { data, error } = await callFn("manage-users", {action:"bootstrap", full_name:n, username:u, password:p});
    if(error || data?.error){ $("#s_go").textContent="إنشاء حساب المدير"; toast(data?.error==="already_setup"?"فيه مدير متسجل خلاص — سجّل دخول":errMsg(error||data.error)); if(data?.error==="already_setup") loginScreen(); return; }
    const r = await sb.auth.signInWithPassword({ email:`${u}@${DOMAIN}`, password:p });
    if(r.error){ toast(errMsg(r.error)); return loginScreen(); }
    boot();
  };
}
async function boot(){
  const { data:{ session } } = await sb.auth.getSession();
  if(!session) return loginScreen();
  const { data:prof, error } = await sb.from("profiles").select("*").eq("id", session.user.id).single();
  me = prof;
  if(!me && isNetErr(error)){ const snap = await readSnapshot(); if(snap?.me?.id === session.user.id) me = snap.me; }   // offline: last known profile
  if(!me || !me.active || !["manager","worker","helper","viewer"].includes(me.role)){
    showAuth(`<h1>حسابك مش مفعّل</h1><p class="c">كلّم مدير الجمعية يفعّل حسابك.</p><button class="btn" id="lo">خروج</button>`);
    $("#lo").onclick = async () => { await sb.auth.signOut(); loginScreen(); };
    return;
  }
  role = realRole = me.role;
  $("#auth").hidden = true; $("#app").hidden = false;
  setWho(); render();
  await reload();
  subscribeRealtime(); flushQueue().then(flushOutbox);
  startGo(new URLSearchParams(location.search).get("go"));
}
// App-icon shortcuts (manifest "shortcuts") open ?go=give|search|add.
function startGo(to){
  if(!to) return;
  try{ const u=new URL(location.href); u.searchParams.delete("go"); history.replaceState(null,"",u); }catch(e){}
  if(["give","search","add"].includes(to)){
    const ready=batches().filter(k=>k.status==="معتمد");
    if(simple()){ sv={screen:to==="search"?"find":to==="give"?(ready.length===1?"gb:"+ready[0].id:"give"):"home"}; render(); if(to==="search") setTimeout(()=>$("#s_q")?.focus(),50); }
    else if(to!=="add"||canWrite()) go(to);
    return;
  }
  if(DEMO) demoGo(to);
}

/* ---------- install as an app ---------- */
let installEvt=null;
const isStandalone=()=>matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;
const isIOS=()=>/iPhone|iPad|iPod/i.test(navigator.userAgent);
addEventListener("beforeinstallprompt",e=>{ e.preventDefault(); installEvt=e; if(view==="settings") render(); });
addEventListener("appinstalled",()=>{ installEvt=null; toast("التطبيق اتثبت ✓ هتلاقيه على الشاشة الرئيسية"); if(view==="settings") render(); });
async function installApp(){ if(!installEvt) return; installEvt.prompt(); const r=await installEvt.userChoice.catch(()=>null); installEvt=null; if(r?.outcome!=="accepted") render(); }
function installBlock(){
  if(isStandalone()) return `<div class="note green">${ic("check")} <span>إنت فاتح التطبيق المتثبت.</span></div>`;
  if(installEvt) return `<div class="bar"><button class="btn pri" id="installApp">${ic("download")}ثبّت التطبيق على الجهاز ده</button></div>
    <p class="sub">هيظهر بأيقونة الجمعية على الشاشة الرئيسية ويفتح زي أي أبلكيشن، ويشتغل حتى لو النت فصل.</p>`;
  if(isIOS()) return `<div class="note">على iPhone: افتح الموقع من <b>Safari</b> ← زرار المشاركة (المربع اللي فيه سهم) ← <b>«إضافة إلى الشاشة الرئيسية»</b>.</div>`;
  return `<div class="note">افتح الموقع من Chrome ← القايمة (⋮) ← <b>«تثبيت التطبيق»</b> أو «إضافة إلى الشاشة الرئيسية».</div>`;
}
// Demo only: ?demo&go=people|batches|reports|settings|batch|person|edit opens that screen (for screenshots and walkthroughs).
function demoGo(to){
  if(!to) return;
  if(["home","people","batches","reports","settings"].includes(to)){ view=to; render(); return; }
  if(to==="batch"){ const k=batches().find(x=>x.status==="معتمد"); if(k) openBatch(k.id); }
  if(to==="person"||to==="edit"){ const b=people().find(x=>(x.children||[]).length>1)||people()[0]; if(b) (to==="edit"?editPerson(b.id):viewPerson(b.id)); }
  if(to==="give"&&simple()){ const k=batches().find(x=>x.status==="معتمد"); if(k){ sv={screen:"gb:"+k.id}; render(); } }
}
function setWho(){
  $("#who").innerHTML = `<b style="background:${navigator.onLine?"#2E9E6B":"var(--red)"}"></b>${esc((me?.full_name||"").split(" ")[0])}<br>${ROLE_AR[role]}${realRole!==role?" (معاينة)":""}`;
  document.querySelectorAll("[data-mgr]").forEach(b => b.hidden = !isMgr());
  document.querySelectorAll("[data-money]").forEach(b => b.hidden = !seeMoney());
}
function netBanner(){
  const q = myQ().length, o = myOB().length, off = !navigator.onLine;
  const wait = [q ? `<b>${num(q)}</b> تسليم` : "", o ? `<b>${num(o)}</b> تعديل` : ""].filter(Boolean).join(" و");
  $("#net").innerHTML = (DEMO ? `<div class="offline demo">${ic("info")} وضع تجريبي — بيانات وهمية، مفيش أي حاجة بتتحفظ على السيرفر</div>` : "")
    + (off || fromSnapshot ? `<div class="offline" role="status">${ic("offline")} <span>مفيش إنترنت${fromSnapshot?` — بتشوف آخر نسخة محفوظة (${dLabel(fromSnapshot)})`:""}. كمّل شغلك عادي: التسليم وعلامات الرحلة والردود والمكالمات والتعليقات والأعداد بتتسجل على الموبايل وتترفع لوحدها لما النت يرجع${wait?` · ${wait} مستني`:""}</span></div>`
    : wait ? `<div class="offline sync" role="status">${ic("refresh")} <span>${wait} مستني يترفع…</span></div>` : "");
  if(me) setWho();
}
window.addEventListener("online", () => { netBanner(); if(me){ reload().then(flushQueue).then(flushOutbox); } });
window.addEventListener("offline", netBanner);

/* ================= render ================= */
function render(){
  if(!me) return;
  document.body.classList.toggle("simple", simple());
  document.body.classList.toggle("wide", innerWidth>=900);
  document.querySelectorAll("#tabs button").forEach(b=>b.classList.toggle("act",b.dataset.v===view));
  const v=$("#view");
  if(!loaded){ v.innerHTML=loadError?`<div class="state">${ic("offline","big")}<h2>مقدرناش نحمّل البيانات</h2><p class="sub">${esc(errMsg(loadError))}</p><button class="btn pri" id="retry">${ic("refresh")}جرّب تاني</button></div>`:`<div class="empty" role="status"><span class="spin" aria-hidden="true"></span> جاري تحميل البيانات…</div>`; const r=$("#retry"); if(r) r.onclick=()=>{ loadError=null; render(); reload(); }; return; }
  if(simple()){ v.innerHTML=vSimple(); bindSimple(); return; }
  v.innerHTML = view==="home"?vDash(): view==="people"?vPeople(): view==="batches"?vBatches(): view==="reports"?vReports(): view==="money"?vMoney(): vSettings();
  bindView();
}
function batchRow(k){
  const total=k.items.reduce((s,i)=>s+(+i.value||0),0); const rec=k.items.filter(i=>i.received).length;
  return `<button class="item" data-batch="${k.id}"><span class="grow"><span class="nm">${esc(k.title||k.typeName)}</span><br>
    <span class="sub">${mLabel(k.month)}${slotText(k)?` · ${slotText(k)}`:""} · ${num(k.items.length)} حالة · ${num(total)} ${esc(k.unit)}${counts(k)?` · استلم ${rec} من ${k.items.length}`:""}</span></span>${statusChip(k.status)}</button>`;
}
const statusChip = s => `<span class="chip ${s==="مسودة"?"grey":s==="معتمد"?"blue":"gold"}">${esc(s)}</span>`;
function filteredPeople(){
  const q=norm(peopleQ);
  const miss=new Set(missingData().map(b=>b.id));
  let list=people().filter(b=>peopleF==="all"?true: peopleF==="due"?reviewDue(b): peopleF==="missing"?miss.has(b.id): peopleF==="docs"?(b.docs||[]).some(d=>!d.checkedAt): peopleF==="nodocs"?!(b.docs||[]).length: peopleF==="nophone"?phoneIssue(b.phone)==="none": peopleF==="badphone"?phoneIssue(b.phone)==="bad": peopleF==="phoneany"?!!phoneIssue(b.phone): peopleF.startsWith("tag:")?(b.tags||[]).includes(peopleF.slice(4)): STATUSES.includes(peopleF)?b.status===peopleF:(b.caseType||"غير محدد")===peopleF);
  if(q) list=list.filter(b=>findsCase(b,q));
  const S=PEOPLE_SORT[peopleSort]; if(S&&S.fn) list=[...list].sort((a,b)=>S.fn(a,b)||String(a.code).localeCompare(String(b.code),"en",{numeric:true}));
  return list;
}
// «الملف» in the cases list: reviewed / uploaded but not reviewed / no file yet
const fileState = b => !(b.docs||[]).length ? "none" : (b.docs||[]).every(d=>d.checkedAt) ? "checked" : "pending";
const FILE_CHIP = { checked:`<span class="chip">✓ اتراجع</span>`, pending:`<span class="chip gold">محتاج مراجعة</span>`, none:`<span class="chip grey">مفيش ملف</span>` };
const allTags = memo(() => [...new Set(people().flatMap(b=>b.tags||[]))].sort());
/* The cases list is ordered by what the dropdown says — nothing hidden. */
const PEOPLE_SORT = {
  code:{label:"رقم الحالة"},
  name:{label:"الاسم (أ ← ي)", fn:(a,b)=>norm(a.name).localeCompare(norm(b.name),"ar")},
  score:{label:"الدرجة (الأعلى الأول)", fn:(a,b)=>(b.score??-1)-(a.score??-1)||gradeRank(a.grade)-gradeRank(b.grade)},
  family:{label:"عدد الأفراد (الأكبر الأول)", fn:(a,b)=>famSize(b)-famSize(a)},
  last:{label:"آخر استلام (الأقدم الأول)", fn:(a,b)=>{ const m=lastAnyMap(); return (m.get(a.id)||"").localeCompare(m.get(b.id)||""); }},
};
function vPeople(){
  const all=people(); const list=filteredPeople();
  return `
  <div class="row" style="margin-bottom:10px">
    <input type="search" id="pq" placeholder="اكتب الاسم أو الرقم القومي أو التليفون" value="${esc(peopleQ)}" style="flex:1 1 220px">
    <select id="pf" style="width:auto;flex:0 0 auto" aria-label="تصفية">
      <option value="all">الكل (${num(all.length)})</option>
      <option value="due" ${peopleF==="due"?"selected":""}>محتاجة مراجعة</option>
      <option value="missing" ${peopleF==="missing"?"selected":""}>ناقصها بيانات</option>
      <option value="docs" ${peopleF==="docs"?"selected":""}>ليها ملف لسه ماتراجعش</option>
      <option value="nodocs" ${peopleF==="nodocs"?"selected":""}>مالهاش ملف مرفوع</option>
      ${(()=>{ const c={none:0,bad:0}; all.forEach(b=>{ const x=phoneIssue(b.phone); if(x) c[x]++; }); return `<optgroup label="التليفون"><option value="phoneany" ${peopleF==="phoneany"?"selected":""}>رقمها ناقص أو غلط (${num(c.none+c.bad)})</option><option value="nophone" ${peopleF==="nophone"?"selected":""}>مالهاش رقم خالص (${num(c.none)})</option><option value="badphone" ${peopleF==="badphone"?"selected":""}>رقمها غلط (${num(c.bad)})</option></optgroup>`; })()}
      <optgroup label="الحالة">${STATUSES.map(s=>`<option ${peopleF===s?"selected":""}>${s}</option>`).join("")}</optgroup>
      <optgroup label="النوع">${CASE_TYPES.map(s=>`<option ${peopleF===s?"selected":""}>${s}</option>`).join("")}</optgroup>
      ${allTags().length?`<optgroup label="قايمة المتبرع">${allTags().map(t=>`<option value="tag:${esc(t)}" ${peopleF==="tag:"+t?"selected":""}>${esc(t)}</option>`).join("")}</optgroup>`:""}
    </select>
    <label class="sortl">مترتبة حسب <select id="ps" aria-label="الترتيب">${Object.entries(PEOPLE_SORT).map(([k,v])=>`<option value="${k}" ${peopleSort===k?"selected":""}>${v.label}</option>`).join("")}</select></label>
  </div>
  <div class="row" style="margin-bottom:8px"><span class="sub grow">${num(list.length)} حالة · ملفات: ${(()=>{ const c={checked:0,pending:0,none:0}; all.forEach(b=>c[fileState(b)]++); return `${num(c.checked)} اتراجعت، ${num(c.pending)} محتاجة مراجعة، ${num(c.none)} مالهاش ملف`; })()}</span>
    ${canWrite()?`<label class="btn sm" style="cursor:pointer">${ic("sheet")}رفع ملفات حالات<input type="file" id="pDocs" accept="application/pdf,image/*" multiple hidden></label>`:""}
    <button class="btn sm" id="pPhones">${ic("phone")}أرقام القائمة دي</button>
    ${isMgr()?`<button class="btn sm" id="pX">تنزيل Excel</button>`:""}
    ${canWrite()?`<button class="btn sm pri" id="addP">${ic("plus")}حالة جديدة</button>`:""}
  </div>
  ${innerWidth>=900&&list.length?`<div class="tbl dt"><table><thead><tr><th>رقم</th><th>الاسم</th><th>الرقم القومي</th><th>التليفون</th><th>النوع</th><th>الحالة</th><th>أفراد</th><th>الدرجة</th><th>الملف</th><th>آخر مراجعة</th><th>آخر استلام</th></tr></thead><tbody>
    ${(()=>{ const lastAny=lastAnyMap(); return list.slice(0,peopleLimit).map(b=>`<tr data-open="${b.id}" tabindex="0"><td class="n">${esc(b.code)}${b.fcode?`<br><small dir="ltr">${esc(b.fcode)}</small>`:""}</td><td><b>${esc(b.name)}</b></td><td class="n">${esc(b.nationalId)}</td><td class="n">${phoneIssue(b.phone)==="none"?`<span class="chip red">مفيش رقم</span>`:esc(cleanPhone(b.phone))+(phoneIssue(b.phone)==="bad"?` <span class="chip red">غلط</span>`:"")}</td><td>${esc(b.caseType||"—")}</td><td><span class="chip ${b.status==="نشط"?"":b.status==="ملغي"?"red":"gold"}">${esc(b.status)}</span></td><td class="n">${famSize(b)||"—"}</td><td class="n">${b.score!=null?b.score+"%":b.grade||"—"}</td><td>${FILE_CHIP[fileState(b)]}</td><td class="n">${reviewDue(b)?`<span class="chip red">${b.lastReview?dLabel(b.lastReview):"مفيش"}</span>`:dLabel(b.lastReview)}</td><td class="n">${lastAny.get(b.id)?mLabel(lastAny.get(b.id)):"—"}</td></tr>`).join(""); })()}
  </tbody></table></div>`:""}
  <div class="list" ${innerWidth>=900&&list.length?"hidden":""}>${list.length?list.slice(0,peopleLimit).map(b=>`
    <button class="item" data-open="${b.id}">
      <span class="code">${esc(fcode(b))}</span>
      <span class="grow"><span class="nm">${esc(b.name)}</span><br><span class="sub">${esc(b.nationalId||"بدون رقم قومي")}${famSize(b)?` · ${famSize(b)} أفراد`:""}${peopleSort==="score"&&b.score!=null?` · الدرجة ${b.score}%`:""}${peopleSort==="last"?` · آخر استلام ${lastAnyMap().get(b.id)?mLabel(lastAnyMap().get(b.id)):"—"}`:""}</span></span>
      ${reviewDue(b)?`<span class="chip red">مراجعة</span>`:""}
      ${fileState(b)!=="none"?FILE_CHIP[fileState(b)]:""}
      ${phoneIssue(b.phone)==="none"?`<span class="chip red">مفيش رقم</span>`:phoneIssue(b.phone)==="bad"?`<span class="chip red">رقم غلط: <span dir="ltr">${esc(cleanPhone(b.phone))}</span></span>`:""}
      ${b.caseType?`<span class="chip">${esc(b.caseType)}</span>`:""}
      ${b.status!=="نشط"?`<span class="chip ${b.status==="ملغي"?"red":"gold"}">${esc(b.status)}</span>`:""}
    </button>`).join(""):`<div class="empty">${all.length?"مفيش نتيجة — جرّب جزء من الاسم بس":"لا توجد حالات بعد"}</div>`}
  </div>
  ${list.length>peopleLimit?`<div class="more"><button class="btn" id="pMore">عرض ${num(Math.min(PAGE,list.length-peopleLimit))} كمان <span class="sub">(معروض ${num(peopleLimit)} من ${num(list.length)})</span></button></div>`:""}`;
}
let batchTab="lists";
function vBatches(){
  const tabs=`<div class="seg" role="tablist"><button class="${batchTab==="lists"?"on":""}" data-btab="lists">${ic("list")} كشوف الصرف</button><button class="${batchTab==="events"?"on":""}" data-btab="events">${ic("users")} رحلات وأنشطة${events().length?` (${num(events().length)})`:""}</button>${seeRosters()?`<button class="${batchTab==="rosters"?"on":""}" data-btab="rosters">${ic("list")} كشوف عامة${rosters().length?` (${num(rosters().length)})`:""}</button>`:""}</div>`;
  if(batchTab==="events") return tabs+vEvents();
  if(batchTab==="rosters"&&seeRosters()) return tabs+vRosters();
  const list=batches();
  return `${tabs}
  <div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">كشوف الصرف</h2>${canDraft()?`<span class="row" style="gap:6px"><button class="btn" id="mergeK">${ic("copy")}من كشوف قديمة</button><button class="btn pri" id="newK">${ic("list")}كشف جديد</button></span>`:""}</div>
  <div class="list">${list.length?list.map(batchRow).join(""):`<div class="empty">${canDraft()?"لا توجد كشوف بعد. اضغط «كشف جديد».":"مفيش كشوف معتمدة لسه"}</div>`}</div>
  ${isMgr()?(()=>{ const n=[...K.values()].filter(k=>k.archivedAt).length; return `<div class="bar"><button class="btn sm" data-go="archive">${ic("archive")}الكشوف المؤرشفة (${num(n)})</button></div>`; })():""}`;
}
let rep={typeId:"",months:3,month:curMonth,famType:""};
/* ---------- family profile (trips, activities, clothing…) ----------
   Mothers by age, children by age and sex, and how much of it is actually known. Children's sex comes from what's
   written, or from their national ID. Everything is counted from active cases and recomputed on every change. */
const AGE_BANDS=[[0,3],[4,6],[7,9],[10,12],[13,15],[16,17],[18,200]];
const kidSex=k=>/^(ولد|ذكر)$/.test(k.gender||"")?"ولد":/^(بنت|ب|أنثى)$/.test(k.gender||"")?"بنت":(()=>{ const p=parseNID(k.nid||"",now); return p.ok?(p.gender==="ذكر"?"ولد":"بنت"):""; })();
function familyProfile(type){
  const fams=people().filter(b=>b.status==="نشط"&&(!type||(b.caseType||"غير محدد")===type));
  const heads={f:0,m:0,u:0}, mAges={"أقل من 30":0,"من 30 لـ 39":0,"من 40 لـ 49":0,"من 50 لـ 59":0,"60 وأكتر":0,"مش معروف":0};
  const grid=AGE_BANDS.map(()=>({ولد:0,بنت:0,"":0})), noAge={ولد:0,بنت:0,"":0}, kids=[];
  let listed=0, sizeOnly=0, estUnlisted=0, none=0;
  for(const b of fams){
    const p=parseNID(b.nationalId||"",now), a=age(b.birth||p.birth||"");
    if(!p.ok) heads.u++; else if(p.gender==="أنثى"){ heads.f++; mAges[a===""?"مش معروف":a<30?"أقل من 30":a<40?"من 30 لـ 39":a<50?"من 40 لـ 49":a<60?"من 50 لـ 59":"60 وأكتر"]++; } else heads.m++;
    const ks=b.children||[];
    if(ks.length){ listed++; ks.forEach(k=>{ const sx=kidSex(k), ka=age(k.birth||parseNID(k.nid||"",now).birth||"");
      const band=ka===""?-1:AGE_BANDS.findIndex(([lo,hi])=>ka>=lo&&ka<=hi);
      if(band<0){ noAge[sx]++; } else grid[band][sx]++;
      kids.push({b,k,sx,age:ka}); }); }
    else if(b.familySize){ sizeOnly++; estUnlisted+=Math.max(0,b.familySize-1); } else none++;
  }
  return { fams, heads, mAges, grid, noAge, kids, listed, sizeOnly, estUnlisted, none };
}
function vProfile(){
  const P=familyProfile(rep.famType), T=(o)=>o.ولد+o.بنت+o[""];
  const under=P.grid.slice(0,-1).reduce((a,g)=>({ولد:a.ولد+g.ولد,بنت:a.بنت+g.بنت,"":a[""]+g[""]}),{ولد:0,بنت:0,"":0});
  const bar=(n,max)=>`<span class="pbar"><i style="width:${max?Math.round(n/max*100):0}%"></i></span>`;
  const mMax=Math.max(...Object.values(P.mAges),1), kMax=Math.max(...P.grid.map(T),1);
  return `
  <h3>تحليل الأسر (للرحلات والأنشطة)</h3>
  <div class="row" style="margin-bottom:10px"><select id="rFam" style="flex:0 0 220px" aria-label="نوع الحالة"><option value="">كل الحالات النشطة</option>${CASE_TYPES.map(c=>`<option ${rep.famType===c?"selected":""}>${c}</option>`).join("")}</select>
    <span class="grow"></span><button class="btn sm" id="rFamX" ${P.kids.length?"":"disabled"}>Excel بالأطفال وأعمارهم</button></div>
  <div class="facts"><div><span>أسر</span><strong>${num(P.fams.length)}</strong></div><div><span>أمهات</span><strong>${num(P.heads.f)}</strong></div><div><span>رجالة (صاحب الحالة)</span><strong>${num(P.heads.m)}</strong></div>
    <div><span>أطفال متسجلين (تحت 18)</span><strong>${num(T(under))}</strong></div><div><span>بنات / ولاد تحت 18</span><strong>${num(under.بنت)} / ${num(under.ولد)}</strong></div></div>
  <div class="dash-grid">
    <section><h4>أعمار الأمهات</h4><div class="tbl"><table><tbody>${Object.entries(P.mAges).filter(([k,v])=>v||k!=="مش معروف").map(([k,v])=>`<tr><td>${k}</td><td class="n">${num(v)}</td><td style="width:50%">${bar(v,mMax)}</td></tr>`).join("")}</tbody></table></div></section>
    <section><h4>الأطفال المتسجلين حسب السن</h4><div class="tbl"><table><thead><tr><th>السن</th><th>بنات</th><th>ولاد</th><th>المجموع</th><th></th></tr></thead><tbody>
      ${P.grid.map((g,i)=>{ const [lo,hi]=AGE_BANDS[i]; return `<tr><td>${hi>100?`${lo} وأكتر`:`من ${lo} لـ ${hi}`}</td><td class="n">${num(g.بنت)}</td><td class="n">${num(g.ولد)}</td><td class="n"><b>${num(T(g))}</b></td><td style="width:35%">${bar(T(g),kMax)}</td></tr>`; }).join("")}
      ${T(P.noAge)?`<tr><td>السن مش متسجل</td><td class="n">${num(P.noAge.بنت)}</td><td class="n">${num(P.noAge.ولد)}</td><td class="n"><b>${num(T(P.noAge))}</b></td><td></td></tr>`:""}
    </tbody></table></div></section>
  </div>
  <div class="note">${ic("info")} <span>الأطفال متسجلين بأساميهم في <b>${num(P.listed)}</b> أسرة بس. <b>${num(P.sizeOnly)}</b> أسرة عدد أفرادها متسجل من غير الأبناء (حوالي <b>${num(P.estUnlisted)}</b> ابن مش معروف سنهم)، و<b>${num(P.none)}</b> أسرة مالهاش بيانات خالص. كل ما الأبناء يتسجلوا بالرقم القومي أو تاريخ الميلاد، الأرقام دي بتدق لوحدها.</span></div>`;
}
function vReports(){
  const ts=types(); if(!rep.typeId&&ts[0]) rep.typeId=ts[0].id; const t=T.get(rep.typeId);
  const rs=receipts(); const notList=t?notReceived(t,rep.months):[];
  const byType={}; rs.filter(r=>r.month===rep.month).forEach(r=>{const k=byType[r.typeName]||(byType[r.typeName]={n:0,total:0,unit:r.unit}); k.n++; k.total+=(+r.value||0);});
  const yr=curMonth.slice(0,4); const yT={};
  rs.filter(r=>r.month.startsWith(yr)).forEach(r=>{const k=yT[r.typeName]||(yT[r.typeName]={n:0,total:0,unit:r.unit,p:new Set()}); k.n++; k.total+=(+r.value||0); k.p.add(r.bid);});
  const st={}; people().forEach(b=>st[b.status]=(st[b.status]||0)+1);
  const due=people().filter(reviewDue);
  const turning=people().filter(b=>b.status==="نشط"&&kidsTurning18(b).length);
  return `
  <h2>التقارير</h2>
  <div class="facts">${STATUSES.map(s=>`<div><span>${s}</span><strong>${num(st[s]||0)}</strong></div>`).join("")}</div>
  ${vProfile()}
  <h3>مين ماخدش؟</h3>
  <div class="row" style="margin-bottom:10px">
    <select id="rT" style="flex:1 1 160px" aria-label="نوع المساعدة">${ts.map(x=>`<option value="${x.id}" ${x.id===rep.typeId?"selected":""}>${esc(x.name)}</option>`).join("")}</select>
    <select id="rN" style="flex:0 0 150px" aria-label="المدة">${[1,2,3,6,12].map(n=>`<option value="${n}" ${n===rep.months?"selected":""}>آخر ${n} شهر</option>`).join("")}</select>
  </div>
  <div class="row" style="margin-bottom:6px"><span class="sub grow">${num(notList.length)} حالة مؤهلة لم تستلم ${t?esc(t.name):""} خلال آخر ${rep.months} شهر</span>
    <button class="btn sm" id="rP" ${notList.length?"":"disabled"}>${ic("phone")}أرقامهم</button><button class="btn sm" id="rX" ${notList.length?"":"disabled"}>Excel</button></div>
  <div class="tbl" style="max-height:320px;overflow-y:auto"><table><thead><tr><th>رقم</th><th>الاسم</th><th>النوع</th><th>آخر استلام</th></tr></thead><tbody>
  ${notList.map(({b,lm})=>`<tr><td class="n">${esc(b.code)}</td><td><a href="#" data-open="${b.id}">${esc(b.name)}</a></td><td>${esc(b.caseType||"—")}</td><td class="n">${lm?mLabel(lm):"لم يستلم"}</td></tr>`).join("")||`<tr><td colspan="4" class="empty">لا يوجد</td></tr>`}
  </tbody></table></div>
  <h3>محتاجة مراجعة / بحث ميداني (${num(due.length)})</h3>
  <p class="sub" style="margin-top:0">حالة معادها جه، أو ماتراجعتش من أكتر من سنة، أو ماتسجلش لها تاريخ مراجعة.</p>
  <div class="row" style="margin-bottom:6px"><span class="grow"></span><button class="btn sm" id="dueP" ${due.length?"":"disabled"}>${ic("phone")}أرقامهم</button></div>
  <div class="tbl" style="max-height:280px;overflow-y:auto"><table><thead><tr><th>رقم</th><th>الاسم</th><th>آخر مراجعة</th><th>المراجعة القادمة</th></tr></thead><tbody>
  ${due.map(b=>`<tr><td class="n">${esc(b.code)}</td><td><a href="#" data-open="${b.id}">${esc(b.name)}</a></td><td class="n">${dLabel(b.lastReview)}</td><td class="n">${dLabel(b.nextReview)}</td></tr>`).join("")||`<tr><td colspan="4" class="empty">لا يوجد</td></tr>`}
  </tbody></table></div>
  <h3>أبناء هيكملوا 18 خلال سنة (${num(turning.length)})</h3>
  <div class="tbl"><table><thead><tr><th>الأسرة</th><th>الابن</th><th>تاريخ الميلاد</th></tr></thead><tbody>
  ${turning.flatMap(b=>kidsTurning18(b).map(k=>`<tr><td><a href="#" data-open="${b.id}">${esc(b.name)}</a></td><td>${esc(k.name)}</td><td class="n">${dLabel(k.birth)}</td></tr>`)).join("")||`<tr><td colspan="3" class="empty">لا يوجد</td></tr>`}
  </tbody></table></div>
  <h3>صرف شهر معيّن</h3>
  <div class="row" style="margin-bottom:10px"><input type="month" id="rM" value="${rep.month}" style="flex:0 0 200px" aria-label="الشهر"></div>
  <div class="tbl"><table><thead><tr><th>النوع</th><th>عدد الحالات</th><th>الإجمالي</th></tr></thead><tbody>
  ${Object.entries(byType).map(([n,v])=>`<tr><td>${esc(n)}</td><td class="n">${num(v.n)}</td><td class="n">${num(v.total)} ${esc(v.unit)}</td></tr>`).join("")||`<tr><td colspan="3" class="empty">لا يوجد صرف معتمد في ${mLabel(rep.month)}</td></tr>`}
  </tbody></table></div>
  <h3>إجمالي سنة ${yr}</h3>
  <div class="tbl"><table><thead><tr><th>النوع</th><th>مرات الصرف</th><th>حالات مختلفة</th><th>الإجمالي</th></tr></thead><tbody>
  ${Object.entries(yT).map(([n,v])=>`<tr><td>${esc(n)}</td><td class="n">${num(v.n)}</td><td class="n">${num(v.p.size)}</td><td class="n">${num(v.total)} ${esc(v.unit)}</td></tr>`).join("")||`<tr><td colspan="4" class="empty">لا يوجد صرف معتمد هذه السنة بعد</td></tr>`}
  </tbody></table></div>`;
}
/* ---------- case evaluation form (استمارة تقييم الحالات) ----------
   The paper form on screen: pick one option per item; the score, the percentage and the grade are worked out as you go.
   It starts from what's on the case file; saving writes the score and grade (the grade goes into the family code) and keeps
   the answers + the form version used, so an old evaluation still prints as it was after the form is edited. */
const EVALF = () => APPSET.eval_form?.items?.length ? APPSET.eval_form : DEFAULT_EVAL;
const bandsTxt = f => { const b=f.bands||{A:81,B:61,C:50}; return `A: ${b.A}% فأكتر · B: من ${b.B}% لـ ${b.A-1}% · C: من ${b.C}% لـ ${b.B-1}%`; };
function evalSheet(bid){
  const b=B.get(bid); if(!b) return;
  const ev=b.evaluation||null, form=EVALF(), max=evalMax(form), kids=(b.children||[]).filter(k=>{ const a=age(k.birth); return a===""||a<26; }).length;
  const ans={ ...suggestEval({ age:age(b.birth||parseNID(b.nationalId||"",now).birth||""), marital:b.marital, housing:b.housing, job:b.job, kids, stages:(b.children||[]).map(stageOf) }), ...(ev?.answers||{}) };
  const draw=()=>{ const r=scoreEval(ans,form);
    return `<p class="sub" style="margin-top:0">${esc(form.rev||"")} — ${ev?`آخر تقييم ${dLabel(ev.at)} (${esc(who(ev.by))}): ${ev.total} من ${ev.max||max} = ${ev.pct}%${ev.grade?` (${ev.grade})`:""}${ev.rev&&ev.rev!==form.rev?` على «${esc(ev.rev)}»`:""}`:"أول تقييم للأسرة دي. الاختيارات المعلّمة جاية من ملفها — راجعها."}</p>
    <div class="evtot ${r.missing.length?"":"done"}"><b>${r.total}</b> من ${max} = <b>${r.pct}%</b> ← ${r.grade?`تقدير <b>${r.grade}</b>`:r.missing.length?"":`<b>غير مقبول</b> (أقل من ${(form.bands||{C:50}).C}%)`}${r.missing.length?` <span class="sub">— فاضل: ${esc(r.missing.join("، "))}</span>`:""}</div>
    <p class="sub">${bandsTxt(form)}</p>
    ${(form.items||[]).map((it,i)=>`<fieldset class="evit"><legend>${i+1}. ${esc(it.name)} <small>(${itemMax(it)})</small></legend>
      ${(it.opts||[]).map(([v,l,sc,note])=>`<label class="chk"><input type="radio" name="ev_${esc(it.key)}" value="${esc(v)}" ${ans[it.key]===v?"checked":""}> ${esc(l)} <b class="evsc">${sc}</b>${note?` <small class="sub">— ${esc(note)}</small>`:""}</label>`).join("")}</fieldset>`).join("")}
    <label class="f">القائم بالبحث<input type="text" id="ev_by" value="${esc(ev?.researcher||me?.full_name||"")}"></label>
    <div class="bar"><button class="btn pri" id="ev_save">${ic("save")}حفظ التقييم</button><button class="btn" id="ev_print">${ic("printer")}اطبع الاستمارة</button></div>`; };
  const mount=s=>{ const q=x=>s.querySelector(x);
    s.querySelectorAll("input[type=radio]").forEach(el=>el.onchange=()=>{ ans[el.name.slice(3)]=el.value; const by=q("#ev_by").value, sc=s.querySelector(".sh-body").scrollTop; s.querySelector(".sh-body").innerHTML=draw(); mount(s); q("#ev_by").value=by; s.querySelector(".sh-body").scrollTop=sc; });
    q("#ev_print").onclick=()=>{ const r=scoreEval(ans,form); doPrint(evalHTML(b,{ answers:ans, ...r, form, rev:form.rev, researcher:q("#ev_by").value.trim(), at:new Date().toISOString() }), `تقييم ${b.code} ${b.name}`); };
    q("#ev_save").onclick=async()=>{ const r=scoreEval(ans,form);
      if(r.missing.length&&!await ask(`فاضل: ${r.missing.join("، ")}.\nالبنود الفاضية بتتحسب صفر. تحفظ كده؟`,{title:"التقييم مش كامل",ok:"احفظ",cancel:"أكمّله"})) return;
      const cur=B.get(bid), evaluation={ rev:form.rev||"", at:new Date().toISOString(), by:me.id, researcher:q("#ev_by").value.trim(), answers:{ ...ans }, total:r.total, max:r.max, pct:r.pct, grade:r.grade, form };
      q("#ev_save").disabled=true;
      const res=await patchPerson(bid, cur, { ...cur, score:r.pct, grade:r.grade, evaluation });
      if(res.cancelled||res.error){ q("#ev_save").disabled=false; if(res.error) toast(errMsg(res.error,"case","evaluation")); return; }
      await logIt("beneficiary",bid,`تقييم الحالة (${form.rev||""}): ${r.total} من ${r.max} = ${r.pct}%${r.grade?` — تقدير ${r.grade}`:" — غير مقبول"}${cur.grade&&cur.grade!==r.grade?` (كان ${cur.grade})`:""}`);
      await refreshPerson(bid); toast(`اتحفظ ✓ ${r.pct}%${r.grade?` — تقدير ${r.grade}`:""}${cur.fcode&&cur.grade!==r.grade?" · التقدير اتغير: لو عايز الكود يتغير اقترح كود جديد":""}`); viewPerson(bid); };
  };
  sheet(`استمارة تقييم — ${b.name}`, draw(), mount);
}
// the form laid out like the paper — filled for a family (b + ev), or empty to fill by hand (b = null)
function evalHTML(b, ev){
  const form=ev?.form||EVALF(), max=evalMax(form), bd=form.bands||{A:81,B:61,C:50}, a=ev?.answers||{}, tick=v=>v?"✔":"";
  return `<div class="ps">${hdr()}<h1>استمارة تقييم الحالات</h1><div class="mo">${esc(ev?.rev||form.rev||"")}</div>
    <div style="display:flex;gap:14px;align-items:flex-start;margin-bottom:10px">
      <table class="kv" style="flex:2"><tbody>
        <tr><td>نوع الكفالة</td><td>${esc(b?.caseType||"")}</td></tr><tr><td>اسم الحالة</td><td>${b?`${esc(b.name)} (${esc(b.fcode||b.code)})`:""}</td></tr>
        <tr><td>رقم الموبايل</td><td>${esc(b?cleanPhone(b.phone)||"":"")}</td></tr><tr><td>الدرجة ونسبة القبول</td><td>${ev?.total!=null?`${ev.total} من ${max} — ${ev.pct}%${ev.grade?` (${ev.grade})`:" (غير مقبول)"}`:""}</td></tr></tbody></table>
      <table style="flex:1"><thead><tr><th>التقدير</th><th>النسبة</th></tr></thead><tbody><tr><td>A</td><td>&gt;= ${bd.A}%</td></tr><tr><td>B</td><td>${bd.B}% — ${bd.A-1}%</td></tr><tr><td>C</td><td>${bd.C}% — ${bd.B-1}%</td></tr></tbody></table></div>
    <table><thead><tr><th>م</th><th>البند</th><th>${max}</th><th>التفصيل</th><th>Sc</th><th>الدرجة</th><th>ملاحظات</th></tr></thead><tbody>
    ${(form.items||[]).map((it,i)=>{ const opts=(it.opts||[]).filter(o=>o[0]!=="0"||o[0]===a[it.key]); return opts.map((o,j)=>`<tr>${j?"":`<td rowspan="${opts.length}">${i+1}</td><td rowspan="${opts.length}" class="l"><b>${esc(it.name)}</b></td><td rowspan="${opts.length}">${itemMax(it)}</td>`}
      <td class="l">${tick(a[it.key]===o[0])} ${esc(o[1])}</td><td>${o[2]}</td><td><b>${a[it.key]===o[0]?o[2]:""}</b></td><td class="l" style="font-size:10px">${esc(o[3]||"")}</td></tr>`).join(""); }).join("")}
    </tbody><tfoot><tr><td colspan="5">الإجمالي</td><td>${ev?.total!=null?ev.total:""}</td><td>${ev?.total!=null?`${ev.pct}%${ev.grade?` — ${ev.grade}`:""}`:""}</td></tr></tfoot></table>
    <div class="signs"><div>القائم بالبحث<span></span><em>الاسم: <i>${esc(ev?.researcher||"")}</i></em><em>التوقيع: <i></i></em></div><div>مدير الجمعية<span></span><em>الاسم: <i></i></em><em>التوقيع: <i></i></em></div></div></div>`;
}
/* Editing the form itself (a new version): items, their options with points and notes, the grade bands.
   Manager or a designated approver. Saved for everyone; evaluations already saved keep the version they were made on. */
function evalFormSheet(){
  const cur=EVALF(); let f=JSON.parse(JSON.stringify(cur));
  const m=String(cur.rev||"").match(/REV\s*(\d+)/i); f.rev=`REV ${m?+m[1]+1:1} — ${today.split("-").reverse().join("/")}`;
  const draw=()=>`<p class="sub" style="margin-top:0">التعديل بيعمل نسخة جديدة من الاستمارة. التقييمات اللي اتحفظت قبل كده بتفضل بالنسخة اللي اتعملت بيها. أقصى درجة لكل بند = أعلى نقط في اختياراته، والمجموع دلوقتي <b>${evalMax(f)}</b>.</p>
    <div class="grid2"><label class="f">اسم النسخة<input type="text" id="ef_rev" value="${esc(f.rev)}"></label>
      <div class="row" style="gap:6px;align-items:flex-end">${["A","B","C"].map(g=>`<label class="f" style="flex:1">${g} من (%)<input type="number" min="0" max="100" data-bd="${g}" value="${(f.bands||{})[g]??""}"></label>`).join("")}</div></div>
    ${f.items.map((it,i)=>`<fieldset class="evit"><legend><input type="text" data-in="${i}" value="${esc(it.name)}" style="min-width:180px" aria-label="اسم البند"> <small>(${itemMax(it)})</small>
        <button class="btn sm" data-iu="${i}" ${i?"":"disabled"} aria-label="لفوق">↑</button><button class="btn sm" data-id="${i}" ${i<f.items.length-1?"":"disabled"} aria-label="لتحت">↓</button><button class="btn sm danger" data-ix="${i}" aria-label="شيل البند">×</button></legend>
      ${it.opts.map((o,j)=>`<div class="row" style="gap:6px;margin:4px 0;flex-wrap:wrap"><input type="text" data-ol="${i}.${j}" value="${esc(o[1])}" style="flex:2 1 150px" aria-label="الاختيار"><input type="number" step="any" data-os="${i}.${j}" value="${o[2]}" class="numin" aria-label="النقط"><input type="text" data-on="${i}.${j}" value="${esc(o[3]||"")}" placeholder="ملاحظة" style="flex:2 1 150px"><button class="btn sm danger" data-ox="${i}.${j}" aria-label="شيل الاختيار">×</button></div>`).join("")}
      <button class="btn sm" data-oa="${i}">${ic("plus")}اختيار</button></fieldset>`).join("")}
    <div class="bar"><button class="btn sm" id="ef_add">${ic("plus")}بند جديد</button><button class="btn sm" id="ef_def">${ic("undo")}الاستمارة الأصلية (REV 7)</button><button class="btn sm" id="ef_blank">${ic("printer")}اطبع فاضية</button></div>
    <div class="bar"><button class="btn pri" id="ef_save">${ic("save")}حفظ النسخة الجديدة</button></div>`;
  const ij=x=>x.split(".").map(Number);
  const mount=s=>{ const q=x=>s.querySelector(x), re=()=>{ const sc=s.querySelector(".sh-body").scrollTop; s.querySelector(".sh-body").innerHTML=draw(); mount(s); s.querySelector(".sh-body").scrollTop=sc; };
    q("#ef_rev").oninput=e=>{ f.rev=e.target.value; };
    s.querySelectorAll("[data-bd]").forEach(el=>el.oninput=()=>{ f.bands={ ...(f.bands||{}), [el.dataset.bd]:+el.value||0 }; });
    s.querySelectorAll("[data-in]").forEach(el=>el.oninput=()=>{ f.items[+el.dataset.in].name=el.value; });
    s.querySelectorAll("[data-ol]").forEach(el=>el.oninput=()=>{ const [i,j]=ij(el.dataset.ol); f.items[i].opts[j][1]=el.value; });
    s.querySelectorAll("[data-on]").forEach(el=>el.oninput=()=>{ const [i,j]=ij(el.dataset.on); f.items[i].opts[j][3]=el.value; });
    s.querySelectorAll("[data-os]").forEach(el=>el.onchange=()=>{ const [i,j]=ij(el.dataset.os); f.items[i].opts[j][2]=+el.value||0; re(); });
    s.querySelectorAll("[data-ox]").forEach(el=>el.onclick=e=>{ e.preventDefault(); const [i,j]=ij(el.dataset.ox); f.items[i].opts.splice(j,1); re(); });
    s.querySelectorAll("[data-oa]").forEach(el=>el.onclick=e=>{ e.preventDefault(); const it=f.items[+el.dataset.oa]; it.opts.push(["o"+Date.now().toString(36),"",0,""]); re(); });
    s.querySelectorAll("[data-ix]").forEach(el=>el.onclick=e=>{ e.preventDefault(); f.items.splice(+el.dataset.ix,1); re(); });
    s.querySelectorAll("[data-iu]").forEach(el=>el.onclick=e=>{ e.preventDefault(); const i=+el.dataset.iu; [f.items[i-1],f.items[i]]=[f.items[i],f.items[i-1]]; re(); });
    s.querySelectorAll("[data-id]").forEach(el=>el.onclick=e=>{ e.preventDefault(); const i=+el.dataset.id; [f.items[i+1],f.items[i]]=[f.items[i],f.items[i+1]]; re(); });
    q("#ef_add").onclick=()=>{ f.items.push({ key:"i"+Date.now().toString(36), name:"بند جديد", opts:[["o1","",0,""]] }); re(); };
    q("#ef_def").onclick=()=>{ f=JSON.parse(JSON.stringify(DEFAULT_EVAL)); re(); };
    q("#ef_blank").onclick=()=>doPrint(evalHTML(null,{ form:f, rev:f.rev }), "استمارة تقييم فاضية");
    q("#ef_save").onclick=async()=>{
      f.items=f.items.map(it=>({ ...it, name:String(it.name||"").trim(), opts:it.opts.filter(o=>String(o[1]||"").trim()).map(o=>[o[0],String(o[1]).trim(),+o[2]||0,String(o[3]||"").trim()]) })).filter(it=>it.name&&it.opts.length);
      const bd=f.bands||{}; if(!(bd.A>bd.B&&bd.B>bd.C&&bd.C>0&&bd.A<=100)){ toast("النسب لازم تبقى A أكبر من B أكبر من C"); return; }
      if(!f.items.length){ toast("الاستمارة لازم يبقى فيها بند واحد على الأقل"); return; }
      if(!await ask(`الاستمارة الجديدة «${f.rev}»: ${f.items.length} بند، المجموع ${evalMax(f)}.\nالتقييمات الجديدة هتتعمل بيها، والقديمة بتفضل زي ما هي.`,{title:"حفظ نسخة جديدة؟",ok:"احفظ"})) return;
      q("#ef_save").disabled=true;
      const { error } = await sb.from("app_settings").upsert({ key:"eval_form", value:f, updated_at:new Date().toISOString(), updated_by:me.id });
      if(error){ q("#ef_save").disabled=false; toast(errMsg(error,"settings","eval_form")); return; }
      APPSET.eval_form=f; try{ localStorage.setItem("dar-set",JSON.stringify(APPSET)); }catch(e){} changed(); closeSheet(); toast(`اتحفظت «${f.rev}» ✓`); };
  };
  sheet("تعديل استمارة التقييم", draw(), mount);
}
/* ---------- family codes (propose → approve) ---------- */
// one family: see her code, propose one (office), approve / reject a proposal (manager or a designated approver)
function codeDialog(bid){
  const b=B.get(bid); if(!b) return; const g=groupOfB(b), req=b.fcodeReq;
  const sug=g?suggestCode(b.code,b.grade||gradeOf(b.score,EVALF().bands),g.letter,nextGroupNo(g.letter)):"";
  const w=document.createElement("div"); w.className="ask-scrim";
  w.innerHTML=`<div class="ask" role="dialog" aria-modal="true" aria-labelledby="cdT"><h2 id="cdT">كود الأسرة — ${esc(b.name)}</h2>
    <p class="sub" style="margin-top:0">الكود المعتمد: <b dir="ltr">${esc(b.fcode||"لسه مفيش")}</b>${b.fcodeOkBy?` — اعتمده ${esc(who(b.fcodeOkBy))} ${dLabel(b.fcodeOkAt)}`:""}</p>
    ${req?`<div class="note">${ic("info")} <span>مقترح <b dir="ltr">${esc(req.code)}</b> من ${esc(who(req.by))} — مستني اعتماد.</span></div>
      ${canApproveCodes()?`<div class="bar"><button class="btn pri" data-a="ok">${ic("check")}اعتماد</button><button class="btn danger" data-a="no">رفض</button></div>`:`<p class="sub">الاعتماد للمدير أو اللي ليه صلاحية اعتماد الأكواد.</p>`}`:""}
    <label class="f">${req?"غيّر المقترح":"اقترح كود"} <small class="sub">(التقدير + حرف المجموعة + رقمها في الجمعية + رقمها في المجموعة)</small><input type="text" id="cd_c" dir="ltr" value="${esc(req?.code||sug)}" placeholder="AK-4738"></label>
    ${!g?`<p class="sub">نوع الحالة «${esc(b.caseType||"غير محدد")}» مش في أي مجموعة — حدّد النوع، أو اكتب الكود بإيدك.</p>`:""}
    <div class="bar"><button class="btn" data-a="req">${ic("save")}ابعت للاعتماد</button><button class="btn" data-a="0">رجوع</button></div></div>`;
  document.body.appendChild(w);
  w.onclick=async e=>{ const a=e.target.closest("[data-a]"); if(!a&&e.target!==w) return; const act=a?.dataset.a||"0"; if(act==="0"){ w.remove(); return; }
    a.disabled=true;
    if(act==="ok"||act==="no"){ const { error } = await sb.rpc("approve_fcode", { ids:[bid], ok:act==="ok" });
      if(error){ a.disabled=false; toast(/fcode_taken/.test(error.message||"")?"الكود ده متاخد لأسرة تانية — غيّر المقترح":errMsg(error,"codes","approve")); return; }
      w.remove(); await refreshPerson(bid); toast(act==="ok"?"الكود اتعتمد ✓":"المقترح اترفض"); return; }
    const code=w.querySelector("#cd_c").value.trim().toUpperCase().replace(/\s+/g,"");
    if(!/^[A-Z]{1,4}-\d+$/.test(code)){ a.disabled=false; toast("الكود لازم يبقى زي AK-4738 (حروف إنجليزي، شَرطة، أرقام)"); return; }
    if([...B.values()].some(x=>x.id!==bid&&(x.fcode===code||x.fcodeReq?.code===code))){ a.disabled=false; toast("الكود ده مستخدم أو مقترح لأسرة تانية"); return; }
    const m=code.match(/([A-Z])-/), letter=g?.letter||m?.[1]||"", no=g&&code===sug?nextGroupNo(g.letter):(req?.no??null);
    const { error } = await sb.rpc("request_fcode", { rows:[{ id:bid, code, group:letter, no }] });
    if(error){ a.disabled=false; toast(errMsg(error,"codes","request")); return; }
    await logIt("beneficiary",bid,`اقتراح كود الأسرة: ${code}`); w.remove(); await refreshPerson(bid); toast("اتبعت للاعتماد ✓"); };
}
// all codes: proposals waiting for approval (approve one / all), and proposing codes for every family that has none
function codesSheet(){
  const draw=()=>{ const pend=people().filter(b=>b.fcodeReq).sort(byCode), none=people().filter(b=>!b.fcode&&!b.fcodeReq), noGroup=none.filter(b=>!groupOfB(b)), done=people().filter(b=>b.fcode).length;
    return `<p class="sub" style="margin-top:0">${num(done)} أسرة ليها كود معتمد · ${num(pend.length)} مستني اعتماد · ${num(none.length)} مالهاش كود${noGroup.length?` (منهم ${num(noGroup.length)} نوع حالتهم مش في أي مجموعة — حدّد نوعهم الأول)`:""}.</p>
    ${canWrite()&&none.length-noGroup.length?`<div class="bar"><button class="btn" id="cs_prop">${ic("plus")}اقترح أكواد لـ ${num(none.length-noGroup.length)} أسرة مالهاش</button></div>`:""}
    ${pend.length?`<h3>مستني اعتماد (${num(pend.length)})</h3>${canApproveCodes()?`<div class="bar"><button class="btn pri" id="cs_all">${ic("check")}اعتمد الكل</button></div>`:`<p class="sub">الاعتماد للمدير أو اللي ليه صلاحية اعتماد الأكواد.</p>`}
      <div class="list">${pend.map(b=>`<div class="item"><span class="code">${esc(b.code)}</span><span class="grow"><span class="nm">${esc(b.name)}</span><br><span class="sub">${esc(b.caseType||"غير محدد")}${b.grade?` · تقدير ${esc(b.grade)}`:""} · اقتراح ${esc(who(b.fcodeReq.by))}</span></span>
        <b dir="ltr">${esc(b.fcodeReq.code)}</b>${canApproveCodes()?`<button class="btn sm pri" data-cok="${b.id}">اعتماد</button><button class="btn sm danger" data-cno="${b.id}">رفض</button>`:""}</div>`).join("")}</div>`:""}`; };
  const mount=s=>{
    const act=async(ids,ok)=>{ const { data, error } = await sb.rpc("approve_fcode", { ids, ok });
      if(error){ toast(/fcode_taken/.test(error.message||"")?`فيه كود متاخد لأسرة تانية (${(error.message||"").split(" ").pop()}) — عدّله من ملف الأسرة`:errMsg(error,"codes","approve")); refreshSheet(); return; }
      await Promise.all(ids.map(refreshPerson)); toast(ok?`اتعتمد ${num(data)} ✓`:`اترفض ${num(data)}`); refreshSheet(); };
    s.querySelectorAll("[data-cok]").forEach(el=>el.onclick=()=>{ el.disabled=true; act([el.dataset.cok],true); });
    s.querySelectorAll("[data-cno]").forEach(el=>el.onclick=()=>{ el.disabled=true; act([el.dataset.cno],false); });
    const all=s.querySelector("#cs_all"); if(all) all.onclick=async()=>{ const ids=people().filter(b=>b.fcodeReq).map(b=>b.id); if(!await ask(`هيتعتمد ${num(ids.length)} كود.`,{title:"اعتماد الكل؟",ok:"اعتمد"})) return; all.disabled=true; act(ids,true); };
    const pr=s.querySelector("#cs_prop"); if(pr) pr.onclick=async()=>{
      // by case number; each group continues from its last number
      const taken={}, rows=[];
      for(const b of people().filter(b=>!b.fcode&&!b.fcodeReq).sort(byCode)){ const g=groupOfB(b); if(!g) continue;
        const no=nextGroupNo(g.letter, taken[g.letter]||[]); (taken[g.letter]||=[]).push(no); rows.push({ id:b.id, code:suggestCode(b.code,b.grade||gradeOf(b.score,EVALF().bands),g.letter,no), group:g.letter, no }); }
      const used=new Set([...B.values()].flatMap(x=>[x.fcode,x.fcodeReq?.code]).filter(Boolean)), clash=rows.filter(r=>used.has(r.code));
      if(clash.length){ toast(`فيه ${num(clash.length)} كود متكرر (${clash[0].code}) — راجع الأرقام`); return; }
      if(!await ask(`هيتقترح ${num(rows.length)} كود (زي ${rows[0]?.code||""})، وبيستنوا الاعتماد.`,{title:"اقتراح الأكواد؟",ok:"اقترح"})) return;
      pr.disabled=true; const { error } = await sb.rpc("request_fcode", { rows }); if(error){ pr.disabled=false; toast(errMsg(error,"codes","bulk")); return; }
      await reload(); toast(`اتقترح ${num(rows.length)} كود ✓ — مستنيين الاعتماد`); refreshSheet(); };
  };
  const s=sheet("أكواد الأسر", draw(), mount, ()=>{ const b=s.querySelector(".sh-body"); if(b){ b.innerHTML=draw(); mount(s); } });
}
/* Family groups: name, letter and the case types in each, in priority order (first = gets first when there isn't enough).
   Saved for everyone in app_settings. */
function groupsSheet(){
  let gs=GROUPS().map(g=>({ ...g, types:[...(g.types||[])] }));
  const draw=()=>`<p class="sub" style="margin-top:0">رتّبهم بالأولوية بالأسهم. الأسرة اللي نوعها في أكتر من مجموعة (زي «أيتام ومرضي») بتتحسب مع أعلى مجموعة. تغيير الحرف هنا مابيغيّرش الأكواد اللي اتعتمدت قبل كده.</p>
    ${gs.map((g,i)=>`<div class="rulebox"><div class="row" style="gap:8px;align-items:flex-end;flex-wrap:wrap">
      <label class="f" style="flex:0 0 70px">الحرف<input type="text" maxlength="2" data-gl="${i}" value="${esc(g.letter)}"></label>
      <label class="f" style="flex:1 1 140px">اسم المجموعة<input type="text" data-gn="${i}" value="${esc(g.name)}"></label>
      <span class="row" style="gap:4px"><button class="btn sm" data-gu="${i}" ${i?"":"disabled"} aria-label="أولوية أعلى">↑</button><button class="btn sm" data-gd="${i}" ${i<gs.length-1?"":"disabled"} aria-label="أولوية أقل">↓</button><button class="btn sm danger" data-gx="${i}" aria-label="شيل">×</button></span></div>
      <div class="checks">${CASE_TYPES.map(t=>`<label><input type="checkbox" data-gt="${i}" value="${esc(t)}" ${g.types.includes(t)?"checked":""}> ${esc(t)}</label>`).join("")}</div>
      <div class="sub">${i+1}. مثال: <span dir="ltr">${esc(suggestCode("47","A",g.letter||"?",38))}</span></div></div>`).join("")}
    <div class="bar"><button class="btn sm" id="g_add">${ic("plus")}مجموعة جديدة</button><button class="btn sm" id="g_def">${ic("undo")}الافتراضي</button></div>
    <div class="bar"><button class="btn pri" id="g_save">${ic("save")}حفظ</button></div>`;
  const mount=s=>{ const q=x=>s.querySelector(x), re=()=>{ s.querySelector(".sh-body").innerHTML=draw(); mount(s); };
    s.querySelectorAll("[data-gl]").forEach(el=>el.oninput=()=>{ gs[+el.dataset.gl].letter=el.value.trim(); });
    s.querySelectorAll("[data-gn]").forEach(el=>el.oninput=()=>{ gs[+el.dataset.gn].name=el.value.trim(); });
    s.querySelectorAll("[data-gt]").forEach(el=>el.onchange=()=>{ const g=gs[+el.dataset.gt]; g.types=el.checked?[...new Set([...g.types,el.value])]:g.types.filter(x=>x!==el.value); re(); });
    s.querySelectorAll("[data-gu]").forEach(el=>el.onclick=()=>{ const i=+el.dataset.gu; [gs[i-1],gs[i]]=[gs[i],gs[i-1]]; re(); });
    s.querySelectorAll("[data-gd]").forEach(el=>el.onclick=()=>{ const i=+el.dataset.gd; [gs[i+1],gs[i]]=[gs[i],gs[i+1]]; re(); });
    s.querySelectorAll("[data-gx]").forEach(el=>el.onclick=()=>{ gs.splice(+el.dataset.gx,1); re(); });
    q("#g_add").onclick=()=>{ gs.push({ name:"", letter:"", types:[] }); re(); };
    q("#g_def").onclick=()=>{ gs=DEFAULT_GROUPS.map(g=>({ ...g, types:[...g.types] })); re(); };
    q("#g_save").onclick=async()=>{ const clean=gs.filter(g=>g.letter&&g.types.length).map(g=>({ name:g.name||g.letter, letter:g.letter, types:g.types }));
      const dup=clean.map(g=>g.letter).find((l,i,a)=>a.indexOf(l)!==i); if(dup){ toast(`الحرف «${dup}» متكرر — كل مجموعة ليها حرف مختلف`); return; }
      if(!clean.length){ toast("لازم مجموعة واحدة على الأقل ليها حرف ونوع"); return; }
      q("#g_save").disabled=true;
      const { error } = await sb.from("app_settings").upsert({ key:"groups", value:clean, updated_at:new Date().toISOString(), updated_by:me.id });
      if(error){ q("#g_save").disabled=false; toast(errMsg(error,"settings","groups")); return; }
      APPSET.groups=clean; try{ localStorage.setItem("dar-set",JSON.stringify(APPSET)); }catch(e){} changed(); closeSheet(); toast("اتحفظ ✓ — الأكواد والأولوية اتحدّثت عند الكل"); };
  };
  sheet("كود الأسرة والأولوية", draw(), mount);
}
// The manager's view of what went wrong on any device: the ref users quote (#K7Q2M), when, who, where and the raw message.
async function errLogSheet(){
  sheet("سجل الأخطاء",`<div id="el_b"><p class="sub">بيحمّل…</p></div>`, async s=>{
    const { data, error } = await sb.from("client_errors").select("*").order("at",{ ascending:false }).limit(100);
    const box=s.querySelector("#el_b"); if(!box) return;
    if(error){ box.innerHTML=`<p class="sub">${esc(errMsg(error,"settings","error_log"))}</p>`; return; }
    box.innerHTML=`<p class="sub">آخر 100 خطأ على كل الأجهزة. لما حد يقولك كود زي <b dir="ltr">#K7Q2M</b> دوّر عليه هنا.</p>
      <div class="tbl"><table><thead><tr><th>الكود</th><th>إمتى</th><th>مين</th><th>فين</th><th>النوع</th><th>الرسالة</th></tr></thead><tbody>
      ${(data||[]).map(r=>`<tr><td dir="ltr"><b>#${esc(r.ref)}</b></td><td class="n">${dLabel(r.at)} ${tLabel(r.at)}</td><td>${esc(who(r.uid))}</td><td dir="ltr">${esc(r.feature)}${r.action?"/"+esc(r.action):""}</td><td dir="ltr">${esc(r.key)}</td><td class="why" dir="ltr">${esc(r.detail?.message||"")}</td></tr>`).join("")||`<tr><td colspan="6" class="empty">مفيش أخطاء متسجلة ✓</td></tr>`}
      </tbody></table></div>`;
  });
}
function vSettings(){
  const users=[...P.values()].sort((a,b)=>(a.role==="pending"?-1:0)-(b.role==="pending"?-1:0));
  return `
  <h2>الإعدادات</h2>
  ${canWrite()?`<h3>كود الأسرة والأولوية</h3>
  <p class="sub" style="margin-top:0">كود الأسرة زي <b dir="ltr">AK-4738</b>: التقدير (A) + حرف المجموعة (K كفالات) + رقمها في الجمعية (47) + رقمها في المجموعة (38). الكود بيتعتمد من المدير أو اللي ليه صلاحية اعتماد الأكواد. والمجموعات مترتبة بالأولوية: لما الكمية ماتكفيش، الأول بياخد.</p>
  <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:8px">${GROUPS().map((g,i)=>`<span class="chip ${i===0?"red":i===1?"plum":"blue"}"><b>${esc(g.letter)}</b> ${esc(g.name)}</span>${i<GROUPS().length-1?"<span>←</span>":""}`).join("")}</div>
  <h3>استمارة تقييم الحالات</h3>
  <p class="sub" style="margin-top:0">النسخة الحالية: <b>${esc(EVALF().rev||"")}</b> — ${num(EVALF().items.length)} بنود، المجموع ${evalMax(EVALF())}. التقييم بيتعمل من ملف كل أسرة.</p>
  <div class="bar"><button class="btn" id="evBlank">${ic("printer")}اطبع استمارة فاضية</button>${canApproveCodes()?`<button class="btn" id="evForm">${ic("edit")}عدّل الاستمارة</button>`:""}</div>
  <h3>أكواد الأسر</h3>
  <div class="bar"><button class="btn pri" id="codesOpen">${ic("list")}أكواد الأسر${(()=>{ const n=people().filter(b=>b.fcodeReq).length; return n?` (${num(n)} مستني اعتماد)`:""; })()}</button><button class="btn" id="grpEdit">${ic("edit")}عدّل الحروف والأولوية</button></div>`:""}
  ${isMgr()?`
  <h3>المستخدمين</h3>
  <p class="sub" style="margin-top:0">كل موظف بيدخل برقم تليفونه ورقم سري. إنت اللي بتعمله الحساب من هنا.</p>
  <div class="list">${users.map(u=>`<button class="item" data-user="${u.id}"><span class="grow"><span class="nm">${esc(u.full_name||"بدون اسم")}${u.id===me.id?" (إنت)":""}</span><br><span class="sub" dir="ltr">${esc(u.username||"")}</span></span>
    <span class="chip ${u.role==="manager"?"plum":u.role==="pending"?"red":u.role==="viewer"?"grey":u.role==="helper"?"blue":""}">${ROLE_AR[u.role]}</span>${!u.active?`<span class="chip red">موقوف</span>`:""}</button>`).join("")}</div>
  <div class="bar"><button class="btn pri" id="newU">${ic("plus")}إضافة موظف</button></div>
  <div class="note green">${["manager","worker","helper","viewer"].map(r=>`• <b>${ROLE_AR[r]}</b>: ${ROLE_DESC[r]}`).join("<br>")}<br>الصلاحيات دي مقفولة من قاعدة البيانات نفسها.</div>
  <div class="bar"><button class="btn" data-preview="worker">${ic("eye")}شوف شاشة الموظف</button><button class="btn" data-preview="helper">${ic("eye")}شوف شاشة العامل</button><button class="btn" id="errLog">${ic("alert")}سجل الأخطاء</button></div>
  <h3>أنواع المساعدات</h3>
  <div class="list">${types().map(t=>`
    <button class="item" data-type="${t.id}"><span class="grow"><span class="nm">${esc(t.name)}</span><br>
      <span class="sub">${num(t.amount)} ${esc(t.unit)} للحالة · ${t.cooldown>0?`لا يتكرر خلال ${t.cooldown} شهر`:"بدون قيد تكرار"} · ${t.caseTypes?.length?esc(t.caseTypes.join("، ")):"كل الحالات النشطة"}</span></span>
      <span class="chip ${t.template==="cash"?"":"blue"}">${t.template==="cash"?"نقدي":"عيني"}</span></button>`).join("")}
  </div>
  <div class="bar"><button class="btn pri" id="newT">${ic("plus")}نوع مساعدة جديد</button></div>
  <h3>نسخة احتياطية</h3>
  <p class="sub" style="margin-top:0">نزّل كل الحالات وكل الصرف في ملف Excel واحد.</p>
  <div class="bar"><button class="btn" id="backup">${ic("download")}تنزيل نسخة احتياطية</button></div>`:(realRole==="manager"?`<div class="bar"><button class="btn" data-preview="manager">${ic("undo")}رجوع لشاشة المدير</button></div>`:"")}
  ${isMgr()?(()=>{ const arch=archivedPeople(), ak=[...K.values()].filter(k=>k.archivedAt).sort((a,b)=>b.archivedAt.localeCompare(a.archivedAt)), at=[...T.values()].filter(t=>t.archivedAt);
  const row=(title,sub,attr)=>`<div class="item"><span class="grow"><span class="nm">${esc(title)}</span><br><span class="sub">${esc(sub)}</span></span><button class="btn sm" ${attr}>${ic("restore")}رجّعه</button></div>`;
  return `<h3 id="archive">الأرشيف</h3>
  <p class="sub" style="margin-top:0">أي حاجة بتتأرشف بتيجي هنا: مش بتظهر في القوايم، بس كلها محفوظة وترجع بضغطة.</p>
  <h4>الحالات (${num(arch.length)})</h4>
  ${arch.length?`<div class="list">${arch.map(b=>`<div class="item"><span class="code">${esc(fcode(b))}</span><span class="grow"><span class="nm">${esc(b.name)}</span><br><span class="sub">اتأرشفت ${dLabel(b.archivedAt)}</span></span><button class="btn sm" data-restore="${b.id}">${ic("restore")}رجّعها</button></div>`).join("")}</div>`:`<div class="empty">مفيش</div>`}
  <h4>الكشوف (${num(ak.length)})</h4>
  ${ak.length?`<div class="list">${ak.map(k=>row(k.title,`${k.status} · ${num(k.items.length)} أسرة · اتأرشف ${dLabel(k.archivedAt)}`,`data-restorek="${k.id}"`)).join("")}</div>`:`<div class="empty">مفيش</div>`}
  <h4>أنواع المساعدات (${num(at.length)})</h4>
  ${at.length?`<div class="list">${at.map(t=>row(t.name,`اتأرشف ${dLabel(t.archivedAt)}`,`data-restoret="${t.id}"`)).join("")}</div>`:`<div class="empty">مفيش</div>`}`; })():""}
  <h3>التطبيق</h3>
  ${installBlock()}
  <h3>العرض</h3>
  <div class="bar"><button class="btn" id="bigText">${document.body.classList.contains("big")?"خط عادي":ic("text")+" تكبير الخط"}</button></div>
  <h3>الحساب</h3>
  <div class="bar"><button class="btn" id="myPin">${ic("key")}تغيير الرقم السري</button><button class="btn danger" id="logout">خروج</button></div>
  <p class="sub ver">الإصدار ${VERSION}</p>`;
}
function bindView(){
  const v=$("#view");
  v.querySelectorAll("[data-open]").forEach(el=>el.onclick=e=>{e.preventDefault(); viewPerson(el.dataset.open);});
  v.querySelectorAll("tr[data-open]").forEach(el=>el.onkeydown=e=>{ if(e.key==="Enter") viewPerson(el.dataset.open); });
  v.querySelectorAll("[data-batch]").forEach(el=>el.onclick=()=>openBatch(el.dataset.batch));
  v.querySelectorAll("[data-btab]").forEach(el=>el.onclick=()=>{ batchTab=el.dataset.btab; render(); });
  v.querySelectorAll("[data-event]").forEach(el=>el.onclick=()=>openEvent(el.dataset.event));
  v.querySelectorAll("[data-roster]").forEach(el=>el.onclick=()=>openRoster(el.dataset.roster));
  v.querySelectorAll("[data-rsback]").forEach(el=>el.onclick=async()=>{ if(await saveRoster(el.dataset.rsback,{ archived_at:null }, RS.get(el.dataset.rsback))) toast("رجع ✓"); });
  const nrs=$("#newRs"); if(nrs) nrs.onclick=()=>newRoster();
  v.querySelectorAll("[data-type]").forEach(el=>el.onclick=()=>openType(el.dataset.type));
  v.querySelectorAll("[data-user]").forEach(el=>el.onclick=()=>openUser(el.dataset.user));
  v.querySelectorAll("[data-go]").forEach(el=>el.onclick=()=>go(el.dataset.go));
  v.querySelectorAll("[data-task]").forEach(el=>el.onclick=()=>taskSheet(el.dataset.task));
  v.querySelectorAll("[data-done]").forEach(el=>el.onclick=()=>doneTask(el.dataset.done,el));
  const on=(id,ev,fn)=>{const el=$(id); if(el) el[ev]=fn;};
  on("#newEv","onclick",()=>newEvent());
  on("#pq","oninput",e=>{ peopleQ=e.target.value; clearTimeout(searchTimer); searchTimer=setTimeout(()=>{ peopleLimit=PAGE; const pos=$("#pq")?.selectionStart; render(); const n=$("#pq"); if(n){ n.focus(); n.setSelectionRange(pos,pos); } },180); });
  on("#pf","onchange",e=>{peopleF=e.target.value; peopleLimit=PAGE; render();});
  on("#ps","onchange",e=>{peopleSort=e.target.value; peopleLimit=PAGE; render();});
  on("#pMore","onclick",()=>{ peopleLimit+=PAGE; render(); });
  on("#pDocs","onchange",async e=>{ const fs=[...e.target.files]; if(!fs.length) return; toast("بنجهز الملفات…"); const gs=await Promise.all(fs.map(grabFile)); e.target.value=""; bulkDocs(gs); });
  on("#addP","onclick",()=>editPerson(null));
  on("#pPhones","onclick",()=>phoneSheet("الحالات المعروضة", filteredPeople().map(b=>({bid:b.id,name:b.name,phone:b.phone,code:b.code}))));
  on("#pX","onclick",()=>xlsx({"الحالات":peopleRows(filteredPeople())},"الحالات.xlsx"));
  on("#newK","onclick",()=>newBatch()); on("#mergeK","onclick",()=>copyBatch(null));
  on("#newT","onclick",()=>openType(null));
  on("#newU","onclick",()=>newUser()); on("#errLog","onclick",()=>errLogSheet()); on("#grpEdit","onclick",()=>groupsSheet()); on("#codesOpen","onclick",()=>codesSheet()); on("#evForm","onclick",()=>evalFormSheet()); on("#evBlank","onclick",()=>doPrint(evalHTML(null,null),"استمارة تقييم فاضية"));
  on("#rT","onchange",e=>{rep.typeId=e.target.value; render();});
  on("#rN","onchange",e=>{rep.months=+e.target.value; render();});
  on("#rM","onchange",e=>{ if(e.target.value){rep.month=e.target.value; render();} });
  on("#rFam","onchange",e=>{ rep.famType=e.target.value; render(); });
  on("#rFamX","onclick",()=>{ const P=familyProfile(rep.famType);
    const rows=[["م","رقم الحالة","الأم / صاحب الحالة","التليفون","اسم الطفل","ولد / بنت","السن","المرحلة الدراسية"]];
    P.kids.sort((a,b)=>(a.age===""?99:a.age)-(b.age===""?99:b.age)).forEach((x,i)=>rows.push([i+1,x.b.code,x.b.name,cleanPhone(x.b.phone),x.k.name||"",x.sx,x.age,stageOf(x.k)]));
    xlsx({"الأطفال":rows},`الأطفال وأعمارهم${rep.famType?" - "+rep.famType:""}.xlsx`,[5,10,28,14,20,9,6,20]); });
  on("#rP","onclick",()=>{const t=T.get(rep.typeId); phoneSheet(`لم يستلموا ${t.name} — آخر ${rep.months} شهر`, notReceived(t,rep.months).map(({b})=>({bid:b.id,name:b.name,phone:b.phone,code:b.code})));});
  on("#rX","onclick",()=>{const t=T.get(rep.typeId); const rows=[["م","رقم الحالة","الاسم","الرقم القومي","التليفون","النوع","آخر استلام"]]; notReceived(t,rep.months).forEach(({b,lm},i)=>rows.push([i+1,b.code,b.name,b.nationalId||"",cleanPhone(b.phone),b.caseType||"",lm?mLabel(lm):"لم يستلم"])); xlsx({"كشف":rows},`لم يستلموا ${t.name} - آخر ${rep.months} شهر.xlsx`);});
  on("#dueP","onclick",()=>phoneSheet("حالات محتاجة مراجعة", people().filter(reviewDue).map(b=>({bid:b.id,name:b.name,phone:b.phone,code:b.code}))));
  v.querySelectorAll("[data-preview]").forEach(el=>el.onclick=()=>setPreview(el.dataset.preview));
  on("#bigText","onclick",()=>{ document.body.classList.toggle("big"); try{localStorage.setItem("big",document.body.classList.contains("big")?"1":"");}catch(e){} render(); });
  on("#backup","onclick",backup);
  on("#qaSearch","onclick",()=>go("search"));
  on("#logout","onclick",logout);
  on("#myPin","onclick",changeMyPin);
  on("#installApp","onclick",installApp);
  if(view==="money") bindMoney(v);
  v.querySelectorAll("[data-restorek]").forEach(el=>el.onclick=async()=>{ const id=el.dataset.restorek; el.disabled=true;
    if(await run(sb.from("batches").update({archived_at:null,archived_by:null}).eq("id",id),"الكشف رجع ✓")){ await logIt("batch",id,"إرجاع من الأرشيف"); refreshBatch(id); } else el.disabled=false; });
  v.querySelectorAll("[data-restoret]").forEach(el=>el.onclick=async()=>{ el.disabled=true;
    if(await run(sb.from("aid_types").update({archived_at:null}).eq("id",el.dataset.restoret),"رجع ✓")) refreshTable("aid_types"); else el.disabled=false; });
  v.querySelectorAll("[data-restore]").forEach(el=>el.onclick=async()=>{ const id=el.dataset.restore; el.disabled=true;
    if(await run(sb.from("beneficiaries").update({archived_at:null,archived_by:null}).eq("id",id),"رجعت ✓")){ await logIt("beneficiary",id,"إرجاع من الأرشيف"); refreshPerson(id); } else el.disabled=false; });
}
let searchTimer=null;
function go(what){
  if(what==="search"){ view="people"; render(); setTimeout(()=>$("#pq")?.focus(),50); }
  else if(what==="add") editPerson(null);
  else if(what==="newbatch") newBatch();
  else if(what==="batches"){ view="batches"; render(); }
  else if(what==="users"){ view="settings"; render(); }
  else if(what==="due"){ view="people"; peopleF="due"; render(); }
  else if(what==="missing"){ view="people"; peopleF="missing"; render(); }
  else if(what==="docs"){ view="people"; peopleF="docs"; render(); }
  else if(what==="certs") certsSheet();
  else if(what==="archive"){ view="settings"; render(); setTimeout(()=>$("#archive")?.scrollIntoView(),60); }
  else if(what==="newtask") taskSheet(null);
  else if(what.startsWith("batch:")) openBatch(what.slice(6));
  else if(what==="people-active"){ view="people"; peopleF="نشط"; render(); }
  else if(what==="turning"){ view="reports"; render(); }
  else if(what==="give"||what==="print"){
    const list=batches().filter(k=>k.status==="معتمد"||(what==="print"&&k.status==="مصروف"));
    if(what==="give"&&list.length===1){ openBatch(list[0].id,true); return; }   // one open list on distribution day: skip the chooser
    sheet(what==="give"?"اختار الكشف اللي بتسلّمه":"اختار الكشف اللي هتطبعه", list.length?`<div class="list">${list.map(batchRow).join("")}</div>`:`<div class="empty">مفيش كشوف معتمدة لسه. لازم الكشف يتعتمد الكشف الأول.</div>`, s=>{
      s.querySelectorAll("[data-batch]").forEach(el=>el.onclick=()=>openBatch(el.dataset.batch, what==="give"));
    });
  }
  else if(what==="phones") phoneChooser();
}

let loggingOut=false;
async function logout(){
  const q=pendingCount();
  if(q&&!await ask(`فيه ${num(q)} تسليم/تعديل لسه ماترفعوش لأن النت كان فاصل.
لو خرجت دلوقتي هيضيعوا. استنى لما النت يرجع الأول.`,{title:"استنى شوية",ok:"اخرج برضو",cancel:"استنى",danger:true})) return;
  if(!q&&!await ask("تخرج من الحساب؟",{ok:"خروج"})) return;
  loggingOut=true; await sb.auth.signOut(); loggingOut=false; await clearSnapshot(); writeQ([]); clearAllDrafts(); undoStack.length=0; me=null; loaded=false; snapRaw=null; if(rt){ sb.removeChannel(rt); rt=null; } loginScreen();
}

/* ================= preview (manager sees other roles' screens) ================= */
function setPreview(r){
  role = r; closeSheet(); view = "home"; sv = {screen:"home"}; setWho(); render(); window.scrollTo(0,0);
  if(r!==realRole) toast(`دي الشاشة اللي ${ROLE_AR[r]==="عامل"?"العامل":"الموظف"} بيشوفها`); else toast("رجعت لشاشتك");
}

/* ================= full dashboard (manager / staff) ================= */
function vDash(){
  const all=people(); const active=all.filter(b=>b.status==="نشط");
  const approved=batches().filter(k=>k.status==="معتمد");
  const drafts=batches().filter(k=>k.status==="مسودة");
  const due=all.filter(reviewDue);
  const turning=active.filter(b=>kidsTurning18(b).length);
  const pending=[...P.values()].filter(p=>p.role==="pending"&&p.active);
  const rs=receipts().filter(r=>r.month===curMonth);
  const cashMonth=rs.filter(r=>r.unit==="جنيه").reduce((s,r)=>s+(+r.value||0),0);
  const famMonth=new Set(rs.map(r=>r.bid)).size;
  const waiting=all.filter(b=>b.status==="انتظار").length;
  const pct=(a,b)=>b?Math.round(a/b*100):0;
  return `
  <div class="dash-head"><div><h2 style="margin:0">أهلاً ${esc((me.full_name||"").split(" ")[0])}</h2><p class="sub" style="margin:2px 0 0">${dLabel(today)} · ${ROLE_AR[role]}</p></div>
    <div class="qa">
      <button class="btn" id="qaSearch">${ic("search")}بحث</button>
      ${canWrite()?`<button class="btn" data-go="add">${ic("plus")}حالة جديدة</button>`:""}
      ${canDraft()?`<button class="btn pri" data-go="newbatch">${ic("list")}كشف صرف جديد</button>`:""}
      <button class="btn" data-go="phones">${ic("phone")}قائمة أرقام</button>
    </div></div>
  <div class="kpis">
    <button class="kpi" data-go="people-active"><span>حالات نشطة</span><strong>${num(active.length)}</strong><small>من ${num(all.length)} · ${num(waiting)} انتظار</small></button>
    <button class="kpi ${due.length?"warn":""}" data-go="due"><span>محتاجة مراجعة</span><strong>${num(due.length)}</strong><small>ميعادها جه أو من غير تاريخ</small></button>
    <div class="kpi"><span>صرف ${MONTHS[now.getMonth()]}</span><strong>${num(cashMonth)} <em>ج</em></strong><small>${num(famMonth)} أسرة استفادت</small></div>
    ${canDraft()?`<button class="kpi ${drafts.length?"warn":""}" data-go="batches"><span>مسودات مستنية اعتماد</span><strong>${num(drafts.length)}</strong><small>${num(approved.length)} كشف معتمد شغال</small></button>`:`<div class="kpi"><span>كشوف شغالة</span><strong>${num(approved.length)}</strong><small>معتمدة ولسه بتتسلّم</small></div>`}
  </div>
  ${pending.length&&isMgr()?`<button class="alert" data-go="users"><span>${ic("user")}</span><span class="grow">${num(pending.length)} حساب مستني تفعيل</span><span>‹</span></button>`:""}
  <div class="dash-grid">
    <section>
      <div class="row" style="justify-content:space-between;margin:20px 0 8px"><h3 style="margin:0">المطلوب النهارده</h3>${canWrite()?`<button class="btn sm" data-go="newtask">${ic("plus")}مهمة</button>`:""}</div>
      ${tasksBoard()}
    </section>
    <section>
      <h3>كشوف شغالة</h3>
      <div class="list">${approved.length?approved.map(k=>{ const rec=k.items.filter(i=>i.received).length; return `
        <button class="item" data-batch="${k.id}"><span class="grow"><span class="nm">${esc(k.title)}</span>
          <span class="prog" aria-label="نسبة التسليم"><i style="width:${pct(rec,k.items.length)}%"></i></span>
          <span class="sub">استلم ${num(rec)} من ${num(k.items.length)} · ${pct(rec,k.items.length)}%</span></span>${statusChip(k.status)}</button>`;}).join(""):`<div class="empty">مفيش كشوف معتمدة حالياً</div>`}</div>
    </section>
  </div>`;
}
function tasksBoard(){
  const mine=openTasks(), auto=autoTasks();
  const tRow=t=>{ const late=t.due&&t.due<today, b=t.bid?B.get(t.bid):null;
    return `<div class="task ${late?"late":""}"><button class="tick" data-done="${t.id}" aria-label="خلصت: ${esc(t.title)}" ${canWrite()||t.assignee===me.id?"":"disabled"}></button>
      <button class="grow tbody" data-task="${t.id}"><span class="nm">${esc(t.title)}</span><br><span class="sub">${[t.due?(late?"متأخرة — ":"")+dLabel(t.due):"",b?b.name:"",t.assignee?"لـ "+who(t.assignee):""].filter(Boolean).map(esc).join(" · ")}</span></button></div>`; };
  const aRow=x=>`<button class="task auto" data-go="${x.go}"><span class="aic ${x.tone}">${ic(x.ic)}</span><span class="grow"><span class="nm">${esc(x.t)}</span><br><span class="sub">${esc(x.s)}</span></span><span aria-hidden="true">‹</span></button>`;
  if(!mine.length&&!auto.length) return `<div class="list"><div class="empty">${ic("smile")} مفيش حاجة مستنياك النهارده</div></div>`;
  return `<div class="list tasks">${mine.map(tRow).join("")}${auto.map(aRow).join("")}</div>`;
}

/* ================= simple UI (helpers / non-literate staff) ================= */
let sv={screen:"home"}, sq="";
function vSimple(){
  const back=`<button class="s-back" data-s="home">→ رجوع</button>`;
  const ready=batches().filter(k=>k.status==="معتمد");
  const bCard=(k,to)=>{ const rec=k.items.filter(i=>i.received).length; return `<button class="s-card" data-s="${to}:${k.id}"><span class="s-ic">${ic(k.template==="cash"?"cash":"box")}</span><span class="grow"><b>${esc(k.typeName)}</b><small>${mLabel(k.month)}</small>
    <span class="prog big"><i style="width:${k.items.length?Math.round(rec/k.items.length*100):0}%"></i></span><small>استلم ${num(rec)} من ${num(k.items.length)}</small></span></button>`; };
  const noBatches=`<div class="s-empty">${ic("smile")}<br>مفيش حاجة تتسلّم دلوقتي</div>`;
  const [scr,id]=String(sv.screen).split(":");
  if(scr==="home") return `
    <div class="s-hello">أهلاً ${esc((me.full_name||"").split(" ")[0])}</div>
    <div class="s-tiles">
      <button class="s-tile g" data-s="give"><span class="ic">${ic("give")}</span>تسليم</button>
      <button class="s-tile b" data-s="find"><span class="ic">${ic("search")}</span>دوّر على اسم</button>
      <button class="s-tile r" data-s="call"><span class="ic">${ic("phone")}</span>اتصل</button>
      <button class="s-tile p" data-s="print"><span class="ic">${ic("printer")}</span>اطبع</button>
    </div>
    <div class="s-foot">
      ${realRole==="manager"?`<button class="btn" data-preview="manager">${ic("undo")}رجوع لشاشة المدير</button>`:""}
      <button class="btn" id="s_big">${ic("text")}${document.body.classList.contains("big")?"خط أصغر":"خط أكبر"}</button>
      <button class="btn" id="s_out">خروج</button>
    </div>`;
  if(scr==="give"||scr==="print"||scr==="call") return `${back}<h2 class="s-title">${scr==="give"?ic("give")+" اختار الكشف":scr==="print"?ic("printer")+" اختار الكشف اللي هتطبعه":ic("phone")+" اختار الكشف"}</h2>
    <div class="s-list">${ready.length?ready.map(k=>bCard(k, scr==="give"?"gb":scr==="print"?"pr":"cb")).join(""):noBatches}</div>`;
  if(scr==="gb"){
    const k=K.get(id); if(!k) return back+noBatches;
    const qq=norm(sq); const rec=k.items.filter(i=>i.received).length;
    const items=k.items.filter(it=>!qq||norm(it.name).includes(qq)||String(it.code)===qq).sort((a,b)=>(a.received?1:0)-(b.received?1:0));
    return `<button class="s-back" data-s="give">→ رجوع</button>
      <h2 class="s-title">${esc(k.typeName)} <small>${mLabel(k.month)}</small></h2>
      <div class="s-count"><span class="prog big"><i style="width:${k.items.length?Math.round(rec/k.items.length*100):0}%"></i></span>استلم <b>${num(rec)}</b> من <b>${num(k.items.length)}</b></div>
      <input type="search" class="s-search" id="s_q" placeholder="اكتب الاسم" value="${esc(sq)}">
      <div class="s-list">${items.map(it=>`<div class="s-row ${it.received?"done":""}"><span class="grow"><b>${esc(it.name)}</b>${itemTags(k,it)}<small>رقم ${esc(fcodeIt(it))} · ${num(it.value)} ${esc(k.unit)}${partsOf(k).length?` · ${esc(partsText(k,it))}`:""}</small></span>
        ${it.received?`<span class="s-ok">✓ استلم${it.pending?`<small class="pend">${ic("refresh")}مستني النت</small>`:""}</span>${canUngive(it)?`<button class="s-ungive" data-ungive="${it.id}">رجّع</button>`:""}`:`<button class="s-give" data-give="${it.id}">استلم</button>`}</div>`).join("")||`<div class="s-empty">مفيش الاسم ده في الكشف</div>`}</div>`;
  }
  if(scr==="cb"){
    const k=K.get(id); if(!k) return back+noBatches;
    const left=k.items.filter(i=>!i.received);
    return `<button class="s-back" data-s="call">→ رجوع</button>
      <h2 class="s-title">${ic("phone")}لسه ما استلموش <small>${num(left.length)}</small></h2>
      <p class="s-hint">اضغط «اتصل»، ولما تخلص المكالمة اختار: ردّت / ماردتش / رقم غلط.</p>
      <div class="s-list">${left.map(it=>{ const ph=cleanPhone(it.phone||B.get(it.bid)?.phone); return `<div class="s-row ${it.bid?rowCallCls(it.bid,k.id):""}"><span class="grow"><b>${esc(it.name)}</b><small dir="ltr">${esc(ph||"مفيش رقم")}</small></span>
        ${it.bid?callCell(it.bid,ph,k.id,true):validPhone(ph)?`<a class="s-call" href="tel:${ph}">${ic("phone")}اتصل</a>`:""}</div>`;}).join("")||`<div class="s-empty">كله استلم ✓</div>`}</div>`;
  }
  if(scr==="find"){
    const qq=norm(sq);
    const res=qq.length>=2?people().filter(b=>findsCase(b,qq)).slice(0,30):[];
    return `${back}<h2 class="s-title">${ic("search")}دوّر على اسم</h2>
      <input type="search" class="s-search" id="s_q" placeholder="اكتب الاسم أو رقم الحالة" value="${esc(sq)}">
      <div class="s-list">${qq.length<2?`<div class="s-empty">اكتب أول حرفين من الاسم</div>`:res.map(b=>`<button class="s-card" data-s="ps:${b.id}"><span class="s-ic">${ic("user")}</span><span class="grow"><b>${esc(b.name)}</b><small>رقم ${esc(b.code)}${b.familySize?` · ${b.familySize} أفراد`:""}</small></span></button>`).join("")||`<div class="s-empty">مفيش حد بالاسم ده</div>`}</div>`;
  }
  if(scr==="ps"){
    const b=B.get(id); if(!b) return back;
    const hist=receipts().filter(r=>r.bid===id).sort((a,c)=>c.month.localeCompare(a.month)).slice(0,8);
    const ph=cleanPhone(b.phone);
    return `<button class="s-back" data-s="find">→ رجوع</button>
      <div class="s-person"><div class="s-ic big">${ic("user")}</div><h2>${esc(b.name)}</h2><p>رقم الحالة <b>${esc(b.code)}</b>${b.familySize?` · <b>${b.familySize}</b> أفراد`:""}${(b.children||[]).length?` · <b>${b.children.length}</b> أطفال`:""}</p>
        ${b.status!=="نشط"?`<p class="s-warn">${ic("alert")}الحالة دي ${esc(b.status)}</p>`:""}
        <div style="margin-top:10px">${callCell(b.id,b.phone,null,true)} ${waBtn(b,"cdial wa big")}</div></div>
      <h3 class="s-title">خدت إيه قبل كده؟</h3>
      <div class="s-list">${hist.map(r=>`<div class="s-row ${r.received?"done":""}"><span class="grow"><b>${esc(r.typeName)}</b><small>${mLabel(r.month)}</small></span><span class="s-ok ${r.received?"":"muted"}">${r.received?"✓ استلم":"لسه"}</span></div>`).join("")||`<div class="s-empty">لسه ما خدتش حاجة</div>`}</div>`;
  }
  return back;
}
function bindSimple(){
  const v=$("#view");
  v.querySelectorAll("[data-s]").forEach(el=>el.onclick=()=>{
    const to=el.dataset.s;
    if(to.startsWith("pr:")){ const k=K.get(to.slice(3)); if(k) doPrint(batchHTML(k)); return; }
    if(!to.startsWith("ps:")&&!(sv.screen.startsWith("ps:")&&to==="find")) sq="";
    const ready=batches().filter(k=>k.status==="معتمد");
    sv={screen:to==="give"&&ready.length===1&&sv.screen==="home"?"gb:"+ready[0].id:to}; render(); window.scrollTo(0,0);
    if(to==="find") setTimeout(()=>$("#s_q")?.focus(),50);
  });
  v.querySelectorAll("[data-preview]").forEach(el=>el.onclick=()=>setPreview(el.dataset.preview));
  bindCalls(v, render);
  const q=$("#s_q"); if(q) q.oninput=()=>{ sq=q.value; const pos=q.selectionStart; render(); const n=$("#s_q"); n.focus(); n.setSelectionRange(pos,pos); };
  v.querySelectorAll("[data-give]").forEach(el=>el.onclick=async()=>{
    const bid=sv.screen.split(":")[1]; const k=K.get(bid); const it=k?.items.find(x=>x.id===el.dataset.give); if(!it) return;
    el.disabled=true; el.innerHTML=`<span class="spin" aria-hidden="true"></span>`;
    const r=await markReceived(it,true);
    if(r==="error"||r==="busy"){ el.disabled=false; el.textContent="استلم"; return; }
    if(r==="already") return;
    if(navigator.vibrate) navigator.vibrate(40);
    if(r==="queued") toast(`${it.name} — اتسجل، وهيترفع لما النت يرجع`); else undoable(`✓ ${it.name} استلم`, ()=>undoReceive(it.id,false,bid));
  });
  // A wrong tap at the table: the helper can take back their own mark for 5 minutes (the database enforces the same window).
  v.querySelectorAll("[data-ungive]").forEach(el=>el.onclick=async()=>{
    const bid=sv.screen.split(":")[1], it=K.get(bid)?.items.find(x=>x.id===el.dataset.ungive); if(!it) return;
    if(!await ask(`${it.name} هيرجع «ماستلمش».`,{title:"رجّع التسليم؟",ok:"رجّع",danger:true})) return;
    el.disabled=true; if(!await undoReceive(it.id,false,bid)) el.disabled=false;
  });
  const big=$("#s_big"); if(big) big.onclick=()=>{ document.body.classList.toggle("big"); try{localStorage.setItem("big",document.body.classList.contains("big")?"1":"");}catch(e){} render(); };
  const out=$("#s_out"); if(out) out.onclick=logout;
}
let wasWide=innerWidth>=900;
addEventListener("resize",()=>{ const w=innerWidth>=900; if(w!==wasWide){ wasWide=w; render(); } });

/* ================= sheet ================= */
let sheetRefresh=null, sheetSeq=0;   // sheetSeq: late async redraws must not paint over a newer sheet
function sheet(title,body,onMount,refresh){
  closeSheet(); sheetSeq++;
  const s=document.createElement("div"); s.className="scrim"; s.id="scrim";
  s.innerHTML=`<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="sh-head"><h2>${esc(title)}</h2><button class="x" aria-label="إغلاق">×</button></div><div class="sh-body">${body}</div></div>`;
  s.onclick=e=>{ if(e.target===s) closeSheet(); };
  s.querySelector(".x").onclick=closeSheet;
  document.body.appendChild(s); document.body.style.overflow="hidden";
  sheetRefresh=refresh||null; onMount&&onMount(s); return s;
}
function closeSheet(){ const s=$("#scrim"); if(s) s.remove(); document.body.style.overflow=""; sheetRefresh=null; printCtx=null; }
// Keeps the scroll position, and the cursor in a number box that has data-ei (editing a list's counts: Tab to the next box keeps working).
function refreshSheet(){ if(sheetRefresh&&$("#scrim")){ const sc=$("#scrim .sh-body")?.scrollTop||0, a=document.activeElement, keep=a?.dataset?.ei?`[data-ei="${a.dataset.ei}"][data-ef="${a.dataset.ef}"]`:a?.dataset?.fb?`[data-fb="${a.dataset.fb}"]`:a?.dataset?.new?`[data-new="${a.dataset.new}"]`:a?.dataset?.rv?`[data-rv="${a.dataset.rv}"][data-rc="${a.dataset.rc}"]`:null;
  sheetRefresh(); const b=$("#scrim .sh-body"); if(b) b.scrollTop=sc; if(keep){ const n=$("#scrim "+keep); if(n&&document.activeElement!==n) n.focus(); } } }
document.addEventListener("keydown",e=>{ if(e.key==="Escape") closeSheet(); });
/* Number boxes drop Arabic digits (٢٥٠) without a word — the box just stays empty and then «اكتب المبلغ».
   Typed or pasted Arabic digits (and the Arabic decimal comma «٫») are turned into 250 as they go in, in every number box. */
const AR_DIG=/[٠-٩۰-۹٫]/;
function putLatin(e, text){ const el=e.target; if(!(el instanceof HTMLInputElement)||el.type!=="number"||!text||!AR_DIG.test(text)) return;
  e.preventDefault(); el.value=el.value+latinDigits(text).replace(/٫/g,".").replace(/[^\d.\-]/g,""); el.dispatchEvent(new Event("input",{ bubbles:true })); }
document.addEventListener("beforeinput",e=>{ if(e.inputType==="insertText"||e.inputType==="insertReplacementText") putLatin(e, e.data); },true);
document.addEventListener("paste",e=>putLatin(e, e.clipboardData?.getData("text")),true);

/* ================= case file ================= */
async function loadLog(entity,id){
  const key=entity+id; if(logCache.has(key)) return logCache.get(key);
  const { data } = await sb.from("activity_log").select("*").eq("entity",entity).eq("entity_id",id).order("at",{ascending:false}).limit(40);
  logCache.set(key, data||[]); return data||[];
}
async function editPerson(id){
  if(!canWrite()) return;
  const draftKey=`draft:person:${id||"new"}`;
  const orig=id?B.get(id):null;   // as it was when the form opened — used to send only what this form changed
  const b=id?{...B.get(id)}:{code:await nextCode(),name:"",nationalId:"",phone:"",phone2:"",birth:"",caseType:"",grade:"",score:null,project:"",area:"",address:"",marital:"",job:"",income:"",housing:"",pension:"",notes:"",familySize:null,children:[],tags:[],status:"انتظار",lastReview:"",nextReview:""};
  b.tags=[...(b.tags||[])];
  b.children=[...(b.children||[])].map(k=>({...k}));
  const projects=[...new Set(people().map(p=>p.project).filter(Boolean))];
  sheet(id?`تعديل: ${b.name}`:"حالة جديدة",`
    <div id="p_draft"></div>
    <div class="grid2">
      <label class="f">رقم الحالة<input type="text" id="p_code" value="${esc(b.code)}"></label>
      <label class="f">الحالة<select id="p_status">${STATUSES.map(s=>`<option ${b.status===s?"selected":""}>${s}</option>`).join("")}</select></label>
    </div>
    <label class="f">الاسم رباعي<input type="text" id="p_name" value="${esc(b.name)}"></label>
    <div class="grid2">
      <label class="f">الرقم القومي<input type="text" inputmode="numeric" id="p_nid" value="${esc(b.nationalId)}" dir="ltr" maxlength="20" autocomplete="off" aria-describedby="p_nidHint"><span class="hint" id="p_nidHint" aria-live="polite"></span></label>
      <label class="f">تاريخ الميلاد (بيتحسب من الرقم القومي)<input type="date" id="p_birth" value="${esc(b.birth)}" max="${today}" min="1900-01-01"></label>
      <label class="f">التليفون<input type="text" inputmode="tel" id="p_phone" value="${esc(b.phone)}" dir="ltr"></label>
      <label class="f">رقم الواتساب (لو غير رقم التليفون)<input type="text" inputmode="tel" id="p_wa" value="${esc(b.whatsapp&&cleanPhone(b.whatsapp)!==cleanPhone(b.phone)?b.whatsapp:"")}" dir="ltr" placeholder="نفس رقم التليفون"></label>
      <label class="f">تليفون تاني<input type="text" inputmode="tel" id="p_phone2" value="${esc(b.phone2)}" dir="ltr"></label>
      <label class="f">التليفون التاني ده رقم مين؟<input type="text" id="p_phone2o" list="p_owners" value="${esc(b.phone2Owner||"")}" placeholder="مثال: جوزها، ابن أخوها"><datalist id="p_owners">${PHONE_OWNERS.map(o=>`<option value="${o}">`).join("")}</datalist></label>
      <label class="f">نوع الحالة<select id="p_type"><option value="">غير محدد</option>${CASE_TYPES.filter(c=>c!=="غير محدد").map(c=>`<option ${b.caseType===c?"selected":""}>${c}</option>`).join("")}</select></label>
      <label class="f">الحالة الاجتماعية<select id="p_marital"><option value=""></option>${MARITAL.map(c=>`<option ${b.marital===c?"selected":""}>${c}</option>`).join("")}</select></label>
      <label class="f">المشروع<input type="text" id="p_project" list="projs" value="${esc(b.project)}"><datalist id="projs">${projects.map(p=>`<option value="${esc(p)}">`).join("")}</datalist></label>
      <label class="f">المنطقة<input type="text" id="p_area" value="${esc(b.area)}"></label>
    </div>
    <label class="f">العنوان بالتفصيل<input type="text" id="p_address" value="${esc(b.address)}"></label>
    <div class="grid2">
      <label class="f">العمل<input type="text" id="p_job" value="${esc(b.job)}"></label>
      <label class="f">الدخل الشهري<input type="text" id="p_income" value="${esc(b.income)}"></label>
      <label class="f">المعاش<input type="text" id="p_pension" value="${esc(b.pension)}"></label>
      <label class="f">نوع السكن<input type="text" id="p_housing" value="${esc(b.housing)}" placeholder="إيجار / تمليك / مع الأهل"></label>
      <label class="f">إجمالي أفراد الأسرة<input type="number" id="p_fam" min="1" max="40" step="1" value="${b.familySize??""}"></label>
      <label class="f">التقدير<select id="p_grade"><option value="">—</option>${["A","B","C"].map(g=>`<option ${b.grade===g?"selected":""}>${g}</option>`).join("")}</select></label>
      <label class="f">تاريخ آخر مراجعة / بحث<input type="date" id="p_last" value="${esc(b.lastReview)}"></label>
      <label class="f">ميعاد المراجعة الجاية<input type="date" id="p_next" value="${esc(b.nextReview)}"></label>
    </div>
    <label class="f">ملاحظات<textarea id="p_notes">${esc(b.notes)}</textarea></label>
    <div class="sub">قوايم المتبرعين اللي الحالة عليها</div>
    <div class="checks" id="p_tags">${[...new Set([...allTags(),...b.tags])].map(t=>`<label><input type="checkbox" value="${esc(t)}" ${b.tags.includes(t)?"checked":""}> ${esc(t)}</label>`).join("")}</div>
    <label class="f">قايمة جديدة (اختياري)<input type="text" id="p_newtag" placeholder="مثال: مصر الخير"></label>
    <h3>الأبناء</h3><div id="kids"></div>
    <button class="btn sm" id="addKid">${ic("plus")}إضافة ابن / ابنة</button>
    <label class="f" style="margin-top:14px">سبب التعديل (اختياري — بيتسجل في سجل الحالة)<input type="text" id="p_why" placeholder="مثال: بحث ميداني جديد، تغيير رقم التليفون"></label>
    <div class="bar"><button class="btn pri" id="saveP">${ic("save")}حفظ</button><button class="btn" id="cancelP">إلغاء</button></div>`, s=>{
    const q=x=>s.querySelector(x);
    // Autosave: a dropped connection or a closed tab never loses what the researcher typed.
    const fields=[...s.querySelectorAll("input[id^='p_'],select[id^='p_'],textarea[id^='p_']")];
    const saved=loadDraft(draftKey);
    if(saved){
      fields.forEach(el=>{ if(el.id in saved.f) el.value=saved.f[el.id]; }); b.children=saved.children||b.children;
      q("#p_draft").innerHTML=`<div class="note">${ic("info")} <span class="grow">رجّعنالك اللي كنت كاتبه ومتحفظش (${dLabel(saved.at)}).</span> <button class="btn sm" id="p_dropDraft">ابدأ من جديد</button></div>`;
      q("#p_dropDraft").onclick=()=>{ clearDraft(draftKey); editPerson(id); };
    }
    const keep=()=>{ clearTimeout(draftTimer); draftTimer=setTimeout(()=>saveDraft(draftKey,{f:Object.fromEntries(fields.map(el=>[el.id,el.value])),children:b.children}),400); };
    s.addEventListener("input",keep); s.addEventListener("change",keep);
    const nidHint=()=>{ const r=parseNID(q("#p_nid").value); const h=q("#p_nidHint");
      if(r.empty){ h.textContent=""; h.className="hint"; return; }
      if(r.ok){ h.textContent=`${r.gender} · مواليد ${dLabel(r.birth)} · ${r.governorate}`; h.className="hint ok"; if(q("#p_birth").value!==r.birth) q("#p_birth").value=r.birth;
        const dup=[...B.values()].find(x=>x.id!==id&&x.nationalId===r.nid); if(dup){ h.innerHTML=`${ic("alert")} الرقم ده متسجل لحالة رقم ${esc(dup.code)} — ${esc(dup.name)}${dup.archivedAt?" (في الأرشيف)":""}`; h.className="hint bad"; } }
      else { h.textContent=r.error; h.className="hint bad"; } };
    q("#p_nid").oninput=nidHint; nidHint();
    q("#p_nid").onblur=()=>{ const r=parseNID(q("#p_nid").value); if(r.ok&&q("#p_nid").value!==r.nid) q("#p_nid").value=r.nid; };
    const drawKids=()=>{
      q("#kids").innerHTML=b.children.length?`<div class="tbl" style="margin-bottom:8px"><table><thead><tr><th>الاسم</th><th>الرقم القومي</th><th>النوع</th><th>الميلاد</th><th>المرحلة الدراسية</th><th></th></tr></thead><tbody>${b.children.map((k,i)=>`<tr>
        <td><input type="text" data-k="${i}" data-f="name" value="${esc(k.name)}" style="min-width:110px" aria-label="اسم الابن"></td>
        <td><input type="text" inputmode="numeric" dir="ltr" data-k="${i}" data-f="nid" value="${esc(k.nid||"")}" style="min-width:150px" maxlength="20" aria-label="الرقم القومي للابن"></td>
        <td><select data-k="${i}" data-f="gender" style="min-width:70px" aria-label="النوع"><option></option><option ${k.gender==="ولد"?"selected":""}>ولد</option><option ${k.gender==="بنت"?"selected":""}>بنت</option></select></td>
        <td><input type="date" data-k="${i}" data-f="birth" value="${esc(k.birth)}" max="${today}" min="1900-01-01" aria-label="تاريخ الميلاد"></td>
        <td>${stageSelect("", k.school, `data-k="${i}" data-f="school" style="min-width:150px"`)}</td>
        <td><button class="btn sm danger" data-rk="${i}" aria-label="حذف">×</button></td></tr>`).join("")}</tbody></table></div>`:`<p class="sub">لا يوجد أبناء مسجلين</p>`;
      s.querySelectorAll("[data-k]").forEach(el=>el.onchange=()=>{ const k=b.children[+el.dataset.k]; k[el.dataset.f]=el.value;
        // a child's national ID fills in the birth date and gender, like the mother's
        if(el.dataset.f==="nid"){ const r=parseNID(el.value); if(r.ok){ k.nid=r.nid; k.birth=r.birth; k.gender=r.gender==="ذكر"?"ولد":"بنت"; drawKids(); } else if(el.value.trim()) toast(r.error); } });
      s.querySelectorAll("[data-rk]").forEach(el=>el.onclick=()=>{ b.children.splice(+el.dataset.rk,1); drawKids(); });
    };
    drawKids();
    q("#addKid").onclick=()=>{ b.children.push({name:"",gender:"",birth:"",school:"",nid:""}); drawKids(); };
    q("#cancelP").onclick=()=>{ clearDraft(draftKey); id?viewPerson(id):closeSheet(); };
    q("#saveP").onclick=async()=>{
      const g=x=>q(x).value.trim(); const prev=id?B.get(id):null;
      const rec={...b, code:g("#p_code"), status:g("#p_status"), name:g("#p_name"), nationalId:g("#p_nid"), birth:g("#p_birth"), phone:g("#p_phone"), phone2:g("#p_phone2"), phone2Owner:g("#p_phone2o"), whatsapp:g("#p_wa")||g("#p_phone"), caseType:g("#p_type"), marital:g("#p_marital"), project:g("#p_project"), area:g("#p_area"), address:g("#p_address"), job:g("#p_job"), income:g("#p_income"), pension:g("#p_pension"), housing:g("#p_housing"), familySize:g("#p_fam")?+g("#p_fam"):null, grade:g("#p_grade"), lastReview:g("#p_last"), nextReview:g("#p_next"), notes:g("#p_notes"), children:b.children.filter(k=>k.name),
        tags:[...new Set([...[...s.querySelectorAll("#p_tags input:checked")].map(i=>i.value), g("#p_newtag")].filter(Boolean))]};
      if(!rec.name){ toast("اكتب الاسم الأول"); q("#p_name").focus(); return; }
      const nid=parseNID(rec.nationalId); if(nid.ok) rec.nationalId=nid.nid;
      const future=[rec.birth,...(rec.children||[]).map(k=>k.birth)].find(d=>d&&d>today);
      if(future){ toast(`تاريخ الميلاد ${future} في المستقبل — راجعه`); return; }
      if(rec.familySize!=null&&(rec.familySize<1||!Number.isInteger(rec.familySize)||rec.familySize>40)){ toast("عدد أفراد الأسرة لازم يبقى رقم صحيح من 1 لـ 40"); q("#p_fam").focus(); return; }
      const badPh=[["التليفون",rec.phone],["التليفون التاني",rec.phone2],["الواتساب",g("#p_wa")]].filter(([,v])=>v&&phoneIssue(v)==="bad");
      if(badPh.length&&!await ask(`${badPh.map(([l,v])=>`${l} «${v}»`).join(" و")} شكله ناقص أو غلط — الموبايل 11 رقم ويبدأ بـ 01.\nتحفظ كده برضو؟`,{title:"راجع الرقم",ok:"احفظ برضو",cancel:"أصلّحه"})){ q("#p_phone").focus(); return; }
      if(rec.nationalId&&!nid.ok&&!await ask(`${nid.error}.\nتحفظ كده برضو؟`,{title:"الرقم القومي شكله غلط",ok:"احفظ برضو",cancel:"أصلّحه"})){ q("#p_nid").focus(); return; }
      const changes=[];
      if(prev){ if(prev.status!==rec.status) changes.push(`الحالة: ${prev.status} ← ${rec.status}`); if((prev.familySize??"")!==(rec.familySize??"")) changes.push(`أفراد الأسرة: ${prev.familySize||"—"} ← ${rec.familySize||"—"}`); if((prev.phone||"")!==rec.phone) changes.push("تغيير التليفون"); if((prev.lastReview||"")!==rec.lastReview&&rec.lastReview) changes.push(`مراجعة بتاريخ ${dLabel(rec.lastReview)}`); if((prev.children||[]).length!==rec.children.length) changes.push(`عدد الأبناء: ${(prev.children||[]).length} ← ${rec.children.length}`); }
      q("#saveP").disabled=true;
      let newId=id;
      if(id){ const r=await patchPerson(id, orig, rec);
        if(r.cancelled){ q("#saveP").disabled=false; return; }
        if(r.error){ q("#saveP").disabled=false; toast(errMsg(r.error,"case","save")); return; } }
      else {
        let { data:d, error } = await sb.from("beneficiaries").insert({...toB(rec), created_by:me.id}).select("id").single();
        // two people opened «حالة جديدة» at the same time and got the same number: offer the next free one
        if(error&&errKey(error)==="dup_code"){ const nc=await nextCode(true);
          if(await ask(`رقم ${rec.code} اتاخد لحالة تانية دلوقتي. نسجّلها برقم ${nc}؟`,{title:"الرقم اتاخد",ok:`سجّل برقم ${nc}`,cancel:"رجوع"})){ rec.code=nc; q("#p_code").value=nc; ({ data:d, error } = await sb.from("beneficiaries").insert({...toB(rec), created_by:me.id}).select("id").single()); }
          else { q("#saveP").disabled=false; q("#p_code").focus(); return; } }
        if(error){ q("#saveP").disabled=false; toast(errMsg(error,"case","create")); return; } newId=d.id; }
      await logIt("beneficiary",newId, prev?[g("#p_why"),...changes].filter(Boolean).join(" · ")||"تعديل بيانات":"تسجيل الحالة");
      clearDraft(draftKey); toast("تم الحفظ ✓"); await refreshPerson(newId); viewPerson(newId);
    };
  });
}
function viewPerson(id){
  let logs=null;
  const draw=()=>{
    const b=B.get(id); if(!b) return "";
    const hist=receipts().filter(r=>r.bid===id).sort((a,c)=>c.month.localeCompare(a.month));
    const cash=hist.filter(r=>r.unit==="جنيه").reduce((s,r)=>s+(+r.value||0),0);
    const f=(l,v)=>v||v===0?`<div><span>${esc(l)}</span><strong>${esc(v)}</strong></div>`:"";
    return `
    <div class="row" style="margin-bottom:12px">
      <span class="chip ${b.status==="نشط"?"":b.status==="ملغي"?"red":"gold"}">${esc(b.status)}</span><span class="chip">${esc(b.caseType||"غير محدد")}</span>
      ${b.fcode?`<span class="chip plum" dir="ltr">${esc(b.fcode)}</span>`:""}${b.fcodeReq?`<span class="chip gold" dir="ltr" title="مستني اعتماد">${esc(b.fcodeReq.code)} ⏳</span>`:""}
      ${b.grade?`<span class="chip gold">تقدير ${esc(b.grade)}</span>`:""}${reviewDue(b)?`<span class="chip red">محتاجة مراجعة</span>`:""}
      ${(b.tags||[]).map(t=>`<span class="chip blue">${esc(t)}</span>`).join("")}
    </div>
    <div class="callbar">${callCell(b.id,validPhone(b.phone)?b.phone:b.phone2,null,true)}${waBtn(b,"cdial wa big")}</div>
    <div class="bar">
      ${canWrite()?`<button class="btn pri" id="v_edit">${ic("edit")}تعديل</button><button class="btn" id="v_rev">${ic("calendar")}تسجيل مراجعة</button><button class="btn" id="v_eval">${ic("list")}استمارة التقييم</button><button class="btn" id="v_code">${ic("key")}${B.get(id)?.fcodeReq&&canApproveCodes()?"اعتماد الكود":B.get(id)?.fcode?"الكود":"اقترح كود"}</button>`:""}
      ${isMgr()?`<button class="btn gold" id="v_single">${ic("cash")}صرف فردي</button>`:""}
      <button class="btn" id="v_print">${ic("printer")}طباعة الملف</button>
      ${canWrite()?`<button class="btn" id="v_task">${ic("check")}مهمة للحالة دي</button>`:""}
    </div>
    ${(()=>{ const ts=openTasks().filter(t=>t.bid===b.id); return ts.length?`<div class="list tasks" style="margin-bottom:12px">${ts.map(t=>`<div class="task ${t.due&&t.due<today?"late":""}"><button class="tick" data-done="${t.id}" aria-label="خلصت" ${canWrite()||t.assignee===me.id?"":"disabled"}></button><button class="grow tbody" data-task="${t.id}"><span class="nm">${esc(t.title)}</span><br><span class="sub">${t.due?dLabel(t.due):""}</span></button></div>`).join("")}</div>`:""; })()}
    <div class="facts">
      ${f("رقم الحالة",b.code)}${f("الرقم القومي",b.nationalId)}${f("السن",age(b.birth))}${f("التليفون",cleanPhone(b.phone)||b.phone)}${f(b.phone2Owner?`تليفون تاني (${b.phone2Owner})`:"تليفون تاني",b.phone2)}${waNum(b)&&waNum(b)!==cleanPhone(b.phone)?f("واتساب",waNum(b)):""}
      ${f("الحالة الاجتماعية",b.marital)}${f("أفراد الأسرة",b.familySize||(famSize(b)?famSize(b)+" (من عدد الأبناء)":""))}${f("عدد الأبناء",(b.children||[]).length||"")}
      ${f("المشروع",b.project)}${f("المنطقة",b.area)}${f("العمل",b.job)}${f("الدخل",b.income)}${f("المعاش",b.pension)}${f("السكن",b.housing)}
      ${f("آخر مراجعة",b.lastReview&&dLabel(b.lastReview))}${f("المراجعة الجاية",b.nextReview&&dLabel(b.nextReview))}${f("الدرجة",b.score!=null?`${b.score}%${b.evaluation?` (${b.evaluation.total} من ${b.evaluation.max||evalMax(b.evaluation.form||DEFAULT_EVAL)})`:""}`:"")}
    </div>
    ${b.address?`<p><span class="sub">العنوان:</span> ${esc(b.address)}</p>`:""}
    ${b.notes?`<div class="note">${esc(b.notes)}</div>`:""}
    <h3>الصور</h3>
    <div class="photos">${photoTile(b.id,"mother","الأم")}${photoTile(b.id,"idcard","البطاقة")}${(b.children||[]).map((k,i)=>photoTile(b.id,"k"+i,k.name||"ابن / ابنة")).join("")}</div>
    <h3>ملفات الحالة (PDF)</h3>
    ${(b.docs||[]).length?`<div class="list" style="margin-bottom:8px">${b.docs.map((d,i)=>`<div class="item"><span class="grow"><span class="nm">${esc(d.name||"ملف")}</span><br><span class="sub">${dLabel(d.at)}${d.by?` · ${esc(who(d.by))}`:""}</span> ${d.nameOk?`<span class="chip">✓ اسم الملف مطابق</span> `:""}${d.checkedAt?`<span class="chip">✓ اتراجع ${dLabel(d.checkedAt)}</span>`:`<span class="chip gold">اترفع — محتاج مراجعة</span>`}</span>
      <button class="btn sm" data-dopen="${i}">${ic("eye")}افتح</button>${canWrite()?`<button class="btn sm" data-dmanual="${i}">${ic("edit")}راجع بعينك</button>`:""}${/pdf$/i.test(d.path)?`<button class="btn sm pri" data-dcheck="${i}">${ic("check")}قارن بالموقع</button>`:""}</div>`).join("")}</div>`:`<p class="sub">مفيش ملفات. ارفع ملف الحالة (PDF أو صورة الورقة) — المكتوب على الكمبيوتر بيتقارن لوحده، والمكتوب بخط الإيد بتراجعه بعينك جنب البيانات.</p>`}
    ${canWrite()?`<label class="btn" style="cursor:pointer">${ic("plus")}ارفع ملف (PDF أو صورة)<input type="file" id="v_doc" accept="application/pdf,image/*" hidden></label>`:""}
    <h3>الأبناء</h3>
    ${(b.children||[]).length?`<div class="tbl"><table><thead><tr><th>الاسم</th><th>السن</th><th>المرحلة الدراسية</th><th>شهادة القيد ${syLabel(SY)}</th></tr></thead><tbody>${b.children.map((k,i)=>{const a=age(k.birth), st=stageOf(k); return `<tr><td>${esc(k.name)}${k.nid?`<div class="why" dir="ltr" style="text-align:end">${esc(k.nid)}</div>`:""}</td><td class="n">${a===""?"—":a}${a!==""&&a>=18?` <span class="chip red">فوق 18</span>`:a!==""&&a>=17?` <span class="chip gold">قرب 18</span>`:""}</td>
      <td>${esc(st||"—")}${st&&!STAGES.includes(st)?` <span class="chip gold" title="اختارها من القايمة في «تعديل»">مكتوبة بإيد</span>`:""}</td>
      <td>${!inSchool(st)?`<span class="sub">—</span>`:String(k.cert||"")===String(SY)?`<span class="chip">✓ وصلت</span>`:canWrite()?`<button class="btn sm" data-cert="${i}">${ic("check")}وصلت</button>`:`<span class="chip red">لسه</span>`}</td></tr>`;}).join("")}</tbody></table></div>`:`<p class="sub">لا يوجد أبناء مسجلين</p>`}
    <h3>سجل المساعدات</h3>
    <div class="tbl"><table><thead><tr><th>الشهر</th><th>النوع</th><th>القيمة</th><th>استلم</th></tr></thead><tbody>
    ${hist.map(r=>`<tr><td class="n">${mLabel(r.month)}</td><td>${esc(r.typeName)}</td><td class="n">${num(r.value)} ${esc(r.unit)}</td><td>${r.received?"✓ "+(r.receivedAt?dLabel(r.receivedAt):""):"—"}</td></tr>`).join("")||`<tr><td colspan="4" class="empty">لم تستلم أي مساعدة معتمدة بعد</td></tr>`}
    </tbody></table></div>
    ${hist.length?`<p class="sub">${hist.length} مرة · إجمالي نقدي ${num(cash)} جنيه</p>`:""}
    <h3>سجل التغييرات</h3>
    ${logs===null?`<p class="sub"><span class="spin"></span></p>`:logs.length?`<ul class="log">${logs.map(l=>`<li><b>${dLabel(l.at)}</b> — ${esc(l.text)}${l.by?` <span>(${esc(who(l.by))})</span>`:""}</li>`).join("")}</ul>`:`<p class="sub">مستوردة من شيت ${esc(b.source||"Excel")} — لا توجد تغييرات بعد</p>`}
    ${isMgr()?`<div class="bar" style="margin-top:20px"><button class="btn danger" id="v_del">${ic("archive")}أرشفة الحالة</button></div>`:""}`;
  };
  const mount=s=>{
    const q=x=>s.querySelector(x);
    if(q("#v_edit")) q("#v_edit").onclick=()=>editPerson(id);
    if(q("#v_code")) q("#v_code").onclick=()=>codeDialog(id);
    if(q("#v_rev")) q("#v_rev").onclick=()=>reviewSheet(id);
    if(q("#v_eval")) q("#v_eval").onclick=()=>evalSheet(id);
    if(q("#v_single")) q("#v_single").onclick=()=>singleGive(id);
    q("#v_print").onclick=()=>doPrint(caseHTML(B.get(id),logs||[]), `ملف ${B.get(id).code} ${B.get(id).name}`);
    if(q("#v_task")) q("#v_task").onclick=()=>taskSheet(null,id);
    s.querySelectorAll("[data-task]").forEach(el=>el.onclick=()=>taskSheet(el.dataset.task));
    s.querySelectorAll("[data-done]").forEach(el=>el.onclick=()=>doneTask(el.dataset.done,el));
    s.querySelectorAll("[data-cert]").forEach(el=>el.onclick=()=>certDialog(id,+el.dataset.cert));
    bindCalls(s, redraw); bindPhotos(s, id, redraw); bindDocs(s, id);
    if(q("#v_del")) q("#v_del").onclick=async()=>{
      if(!await ask("الحالة هتختفي من القوائم والكشوف الجديدة، بس سجلها وكل اللي صرفته يفضل محفوظ.\nتقدر ترجّعها في أي وقت من «الإعدادات ← الأرشيف».",{title:"أرشفة الحالة؟",ok:"أرشفة"})) return;
      if(await run(sb.from("beneficiaries").update({archived_at:new Date().toISOString(),archived_by:me.id}).eq("id",id))){ await logIt("beneficiary",id,"أرشفة الحالة"); closeSheet(); await refreshPerson(id);
        undoable(`${B.get(id)?.name||"الحالة"} اتأرشفت`, async()=>{ if(!await run(sb.from("beneficiaries").update({archived_at:null,archived_by:null}).eq("id",id))) return false; await logIt("beneficiary",id,"إرجاع من الأرشيف (تراجع)"); await refreshPerson(id); }); }
    };
  };
  if(!B.get(id)) return;
  let mine=-1;
  const redraw=()=>{ const body=$("#scrim .sh-body"); if(body&&B.get(id)&&sheetSeq===mine){ body.innerHTML=draw(); mount($("#scrim")); } };
  sheet(B.get(id).name, draw(), mount, redraw); mine=sheetSeq;
  loadLog("beneficiary",id).then(l=>{ logs=l; redraw(); });
}
function reviewSheet(id){
  const b=B.get(id);
  sheet(`تسجيل مراجعة — ${b.name}`,`
    <div class="grid2">
      <label class="f">تاريخ المراجعة<input type="date" id="r_d" value="${today}"></label>
      <label class="f">المراجعة الجاية بعد<select id="r_n"><option value="3">3 شهور</option><option value="6">6 شهور</option><option value="12" selected>سنة</option></select></label>
      <label class="f">أفراد الأسرة دلوقتي<input type="number" id="r_f" value="${b.familySize??""}"></label>
      <label class="f">الحالة بعد المراجعة<select id="r_s">${STATUSES.map(s=>`<option ${b.status===s?"selected":""}>${s}</option>`).join("")}</select></label>
      <label class="f">التقدير<select id="r_g"><option value="">—</option>${["A","B","C"].map(g=>`<option ${b.grade===g?"selected":""}>${g}</option>`).join("")}</select></label>
      <label class="f">القائم بالبحث<input type="text" id="r_by" value="${esc(me.full_name)}"></label>
    </div>
    <label class="f">نتيجة المراجعة<textarea id="r_t" placeholder="مثال: الأسرة لسه محتاجة، البنت الكبيرة اتجوزت"></textarea></label>
    <div class="bar"><button class="btn pri" id="r_go">${ic("save")}حفظ المراجعة</button></div>`, s=>{
    const q=x=>s.querySelector(x);
    q("#r_go").onclick=async()=>{
      const d=q("#r_d").value||today; const nx=addMonths(d, +q("#r_n").value);
      const cur=B.get(id); const fam=q("#r_f").value?+q("#r_f").value:null;
      const parts=["مراجعة ميدانية", q("#r_by").value.trim()&&`بواسطة ${q("#r_by").value.trim()}`, cur.status!==q("#r_s").value&&`الحالة: ${cur.status} ← ${q("#r_s").value}`, (cur.familySize??null)!==fam&&`أفراد الأسرة: ${cur.familySize||"—"} ← ${fam||"—"}`, q("#r_t").value.trim()].filter(Boolean);
      q("#r_go").disabled=true;
      const r=await patchPerson(id, cur, {...cur, lastReview:d, nextReview:nx, familySize:fam, status:q("#r_s").value, grade:q("#r_g").value});
      if(r.cancelled){ q("#r_go").disabled=false; return; }
      if(r.error){ q("#r_go").disabled=false; toast(errMsg(r.error,"case","review")); return; }
      await logIt("beneficiary",id,parts.join(" · ")); toast("تم تسجيل المراجعة ✓"); await refreshPerson(id); viewPerson(id);
    };
  });
}
function singleGive(bid){
  const b=B.get(bid); const ts=types();
  sheet(`صرف فردي — ${b.name}`,`
    <label class="f">نوع المساعدة<select id="s_t">${ts.map(t=>`<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select></label>
    <div class="grid2"><label class="f">الشهر<input type="month" id="s_m" value="${curMonth}"></label><label class="f">القيمة<input type="number" id="s_v" value="${ts[0]?.amount??""}"></label></div>
    <label class="f">سبب الصرف<input type="text" id="s_r" placeholder="مثال: علاج، إيجار، مصروفات مدرسة"></label>
    <div class="bar"><button class="btn pri" id="s_go">تسجيل الصرف</button></div>`, s=>{
    s.querySelector("#s_t").onchange=e=>{ s.querySelector("#s_v").value=T.get(e.target.value).amount; };
    s.querySelector("#s_go").onclick=async()=>{
      const t=T.get(s.querySelector("#s_t").value); const m=s.querySelector("#s_m").value||curMonth;
      const val=+s.querySelector("#s_v").value||0; if(!t){ toast("اختار نوع المساعدة"); return; } if(val<=0){ toast("اكتب قيمة أكبر من صفر"); s.querySelector("#s_v").focus(); return; }
      s.querySelector("#s_go").disabled=true;
      const k=await run(sb.from("batches").insert({title:`صرف فردي ${t.name} — ${b.name}`,type_id:t.id,type_name:t.name,unit:t.unit,template:t.template,month:m,status:"مصروف",single:true,created_by:me.id,approved_at:new Date().toISOString(),approved_by:me.id,paid_at:new Date().toISOString()}).select("id").single());
      if(!k){ s.querySelector("#s_go").disabled=false; return; }
      const it={...itemFor(b,val,s.querySelector("#s_r").value||"صرف فردي"),received:true};
      const { error } = await sb.from("batch_items").insert({...toI(it,k.id,0), received_by:me.id});
      if(error){   // never leave an empty «مصروف» list behind, and never say «تم» when it wasn't
        await sb.from("batches").update({ archived_at:new Date().toISOString(), archived_by:me.id }).eq("id",k.id);
        s.querySelector("#s_go").disabled=false; toast(`الصرف ماتسجلش — ${errMsg(error,"single_give","item")}`); return; }
      await logIt("batch",k.id,"صرف فردي"); await logIt("beneficiary",bid,`صرف فردي: ${t.name} ${it.value} ${t.unit}`);
      toast("تم تسجيل الصرف ✓"); await refreshBatch(k.id); viewPerson(bid);
      await settleBatch(K.get(k.id));   // and out of the cash box / the store, like any closed list
    };
  });
}

/* ================= photos =================
   Private bucket «photos». Every picture is shrunk on the device first (~100 KB) so 1 GB holds thousands of them,
   and it's fetched as a blob so it never needs a public link. Replacing a photo keeps the old file (no deleting). */
const photoURL = new Map();   // path → blob: URL
const photoPath = (b, slot) => slot.startsWith("k") ? (b.children||[])[+slot.slice(1)]?.photo : b.photos?.[slot];
function photoTile(bid, slot, label){
  const b=B.get(bid), path=photoPath(b,slot), url=path&&photoURL.get(path);
  if(path&&!url) loadPhoto(path);
  return `<figure class="ph"><button class="phb" data-ph="${slot}" ${path?"":"disabled"} aria-label="صورة ${esc(label)}">${url?`<img src="${url}" alt="">`:path?`<span class="spin"></span>`:ic("user")}</button>
    <figcaption>${esc(label)}</figcaption>${canWrite()?`<label class="btn sm phup">${ic(path?"refresh":"plus")}${path?"غيّر":"صورة"}<input type="file" accept="image/*" data-up="${slot}" hidden></label>`:""}</figure>`;
}
const photoLoading = new Set();
async function loadPhoto(path){
  if(photoLoading.has(path)) return; photoLoading.add(path);
  const { data, error } = await sb.storage.from("photos").download(path);
  photoLoading.delete(path);
  if(error||!data) return;
  photoURL.set(path, URL.createObjectURL(data)); refreshSheet();
}
function shrink(file, max=1100, q=0.72){
  return new Promise((res, rej)=>{ const img=new Image(), u=URL.createObjectURL(file);
    img.onload=()=>{ const r=Math.min(1, max/Math.max(img.width,img.height)); const c=document.createElement("canvas"); c.width=Math.round(img.width*r); c.height=Math.round(img.height*r);
      c.getContext("2d").drawImage(img,0,0,c.width,c.height); URL.revokeObjectURL(u); c.toBlob(b=>b?res(b):rej(new Error("image")),"image/jpeg",q); };
    img.onerror=()=>{ URL.revokeObjectURL(u); rej(new Error("image")); }; img.src=u; });
}
function bindPhotos(root, bid, redraw){
  root.querySelectorAll("[data-ph]").forEach(el=>el.onclick=()=>{ const path=photoPath(B.get(bid),el.dataset.ph), url=photoURL.get(path); if(!url) return;
    const w=document.createElement("div"); w.className="ask-scrim"; w.innerHTML=`<img class="ph-big" src="${url}" alt="">`; w.onclick=()=>w.remove(); document.body.appendChild(w); });
  root.querySelectorAll("[data-up]").forEach(inp=>inp.onchange=async()=>{
    const f=inp.files?.[0]; if(!f) return; const slot=inp.dataset.up;
    toast("بنرفع الصورة…");
    let blob; try{ blob=await shrink(f); }catch(e){ toast("الملف ده مش صورة"); return; }
    const path=`${bid}/${slot}-${Date.now()}.jpg`;
    const up=await sb.storage.from("photos").upload(path, blob, { contentType:"image/jpeg" });
    if(up.error){ toast(errMsg(up.error)); return; }
    photoURL.set(path, URL.createObjectURL(blob));
    const b=B.get(bid); let patch;
    if(slot.startsWith("k")){ const kids=(b.children||[]).map(x=>({...x})); kids[+slot.slice(1)].photo=path; patch={children:kids}; }
    else patch={photos:{...(b.photos||{}), [slot]:path}};
    if(await run(sb.from("beneficiaries").update(patch).eq("id",bid),"الصورة اتحفظت ✓")){ await logIt("beneficiary",bid,"رفع صورة"); await refreshPerson(bid); redraw(); }
  });
}

/* ================= case documents (PDF) =================
   The paper file, kept with the case in the private «docs» bucket. «قارن بالموقع» reads the PDF's text (pdf.js, served
   from this site) and checks it against what's entered here. Scanned pages have no text — those are compared by eye. */
let pdfLoading=null;
const loadPdf=()=>window.pdfjsLib?Promise.resolve():(pdfLoading||=new Promise((res,rej)=>{ const sc=document.createElement("script"); sc.src="vendor/pdfjs/pdf.min.js";
  sc.onload=()=>{ window.pdfjsLib.GlobalWorkerOptions.workerSrc="vendor/pdfjs/pdf.worker.min.js"; res(); }; sc.onerror=()=>{ pdfLoading=null; rej(new Error("pdf")); }; document.head.appendChild(sc); }));
async function pdfText(blob){
  await loadPdf();
  const doc=await window.pdfjsLib.getDocument({ data:new Uint8Array(await blob.arrayBuffer()), cMapUrl:"vendor/pdfjs/cmaps/", cMapPacked:true }).promise;
  // Rebuild each line from the glyphs' positions: Arabic lines read right-to-left, whatever order the PDF stored them in.
  // NFKC turns Arabic presentation forms (ﻧ ﺟ ﻼ …) back into plain letters so names can be matched.
  let out="";
  for(let p=1;p<=Math.min(doc.numPages,20);p++){
    const c=await (await doc.getPage(p)).getTextContent(), lines=new Map();
    for(const it of c.items){ if(!it.str) continue; const y=Math.round(it.transform[5]/3); (lines.get(y)||lines.set(y,[]).get(y)).push(it); }
    for(const y of [...lines.keys()].sort((a,b)=>b-a)){
      const L=lines.get(y), rtl=L.filter(i=>i.dir==="rtl").length>=L.filter(i=>/\S/.test(i.str)&&i.dir==="ltr").length;
      L.sort((a,b)=>rtl?b.transform[4]-a.transform[4]:a.transform[4]-b.transform[4]);
      out+=L.map(i=>i.str).join("").replace(/\s+/g," ").trim()+"\n";
    }
  }
  return out.normalize("NFKC");
}
const docBlobs=new Map();
async function docBlob(path){ if(docBlobs.has(path)) return docBlobs.get(path); const { data, error } = await sb.storage.from("docs").download(path); if(error||!data) throw error||new Error("download"); docBlobs.set(path,data); return data; }
function bindDocs(root, bid){
  root.querySelectorAll("[data-dopen]").forEach(el=>el.onclick=async()=>{ const d=B.get(bid).docs[+el.dataset.dopen]; el.disabled=true;
    try{ const blob=await docBlob(d.path); if(/Android|iPhone|iPad/i.test(navigator.userAgent)) await saveFile(d.name||"ملف.pdf", blob); else window.open(URL.createObjectURL(blob),"_blank"); }catch(e){ toast(errMsg(e)); } el.disabled=false; });
  root.querySelectorAll("[data-dcheck]").forEach(el=>el.onclick=()=>checkDoc(bid, B.get(bid).docs[+el.dataset.dcheck]));
  root.querySelectorAll("[data-dmanual]").forEach(el=>el.onclick=()=>manualCheck(bid, B.get(bid).docs[+el.dataset.dmanual]));
  const up=root.querySelector("#v_doc"); if(up) up.onchange=async()=>{
    const f0=up.files?.[0]; if(!f0) return; const g=await grabFile(f0); up.value=""; if(g.err){ toast(g.err); return; } const f=g.f;
    // make sure the file is this family's: its name should carry her name, national ID or case number
    const b=B.get(bid), m=matchFileName(f.name, people());
    if(m.b && m.b.id!==bid){ if(!await ask(`اسم الملف «${f.name}» شبه حالة تانية: ${m.b.code} — ${m.b.name}.\nترفعه على ${b.name} برضو؟`,{title:"الملف ده بتاع مين؟",ok:"أيوه، ارفعه هنا",cancel:"لأ",danger:true})) return; }
    else if(!m.b){ if(!await ask(`اسم الملف «${f.name}» مافيهوش اسم ${b.name} ولا رقمها القومي ولا رقم الحالة.\nمتأكد إنه ملفها؟`,{title:"اتأكد من الملف",ok:"أيوه، ارفعه",cancel:"رجوع"})) return; }
    toast(m.b?.id===bid?"اسم الملف مطابق للحالة ✓ — بنرفع…":"بنرفع الملف…");
    const g2=await shrinkDoc(g, t=>toast(t+"…")); if(g2.blob.size>15*MB){ toast(`الملف حتى بعد التصغير ${(g2.blob.size/MB).toFixed(1)} ميجا — أكبر من 15`); return; } Object.assign(g,g2);
    const path=`${bid}/${Date.now()}.${g.ext}`;
    let lastPct=-1; const err=await putDoc(path, g, f=>{ const pc=Math.round(f*100); if(pc>=lastPct+10){ lastPct=pc; toast(`بنرفع الملف… ${pc}%`); } }); if(err){ toast(err); return; }
    docBlobs.set(path, g.blob);
    const d={ path, name:f.name, size:g.blob.size, at:new Date().toISOString(), by:me.id, nameOk:m.b?.id===bid };
    if(await run(sb.from("beneficiaries").update({ docs:[...await freshDocs(bid), d] }).eq("id",bid),`الملف اتحفظ مع الحالة ✓${g.was?` (اتصغّر من ${(g.was/MB).toFixed(1)} لـ ${(g.blob.size/MB).toFixed(1)} ميجا)`:""} — تقدر تراجعه بعدين`)){ await logIt("beneficiary",bid,`رفع ملف: ${f.name}`); await refreshPerson(bid); }
  };
}
/* Phones hand over picked files (from WhatsApp, Drive, the files app) as a temporary link that can stop being readable,
   and a flaky connection drops big uploads. So: copy the bytes into memory right when they're picked, name the type from the
   extension when the phone doesn't, retry twice, and say why when it still fails. */
const DOC_TYPES={pdf:"application/pdf",jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png"};
const docExt=f=>{ const e=(/\.([a-z0-9]+)$/i.exec(f.name||"")?.[1]||"").toLowerCase(); return DOC_TYPES[e]?(e==="jpeg"?"jpg":e):/pdf/i.test(f.type)?"pdf":/png/i.test(f.type)?"png":/jpe?g/i.test(f.type)?"jpg":""; };
async function grabFile(f){
  const ext=docExt(f); if(!ext) return { f, err:"نوع الملف مش مدعوم — PDF أو صورة JPG/PNG بس" };
  if(f.size>120*1024*1024) return { f, err:"أكبر من 120 ميجا — كبير جداً" };
  try{ const buf=await f.arrayBuffer(); if(!buf.byteLength) return { f, err:"الملف فاضي أو لسه ماتنزلش على الموبايل" };
    return { f, ext, blob:new Blob([buf],{ type:DOC_TYPES[ext] }) }; }
  catch(e){ return { f, err:"الموبايل مش قادر يقرا الملف — لو من واتساب أو درايف نزّله على الموبايل الأول وبعدين ارفعه" }; }
}
// Straight upload with progress (the library's fetch shows nothing while a big scan crawls up over mobile data).
// Gives up when no bytes move for a minute; the reason is written to the activity log so it can be looked at later.
function xhrUpload(path, g, onProg){
  return new Promise(async res=>{
    const { data:{ session } } = await sb.auth.getSession(); if(!session) return res({ message:"مش مسجل دخول" });
    const x=new XMLHttpRequest(); let stall=null; const kick=()=>{ clearTimeout(stall); stall=setTimeout(()=>{ x.abort(); res({ net:true, message:"stalled 60s" }); },60000); };
    x.open("POST", `${SUPABASE_URL}/storage/v1/object/docs/${path.split("/").map(encodeURIComponent).join("/")}`);
    x.setRequestHeader("Authorization", "Bearer "+session.access_token); x.setRequestHeader("apikey", SUPABASE_KEY);
    x.setRequestHeader("Content-Type", DOC_TYPES[g.ext]); x.setRequestHeader("x-upsert", "false");
    x.upload.onprogress=e=>{ kick(); if(e.lengthComputable&&onProg) onProg(e.loaded/e.total); };
    x.onload=()=>{ clearTimeout(stall); res(x.status<300?null:{ status:x.status, message:(x.responseText||"").slice(0,200) }); };
    x.onerror=()=>{ clearTimeout(stall); res({ net:true, message:"network error" }); };
    kick(); x.send(g.blob);
  });
}
/* Big scans are shrunk on the phone before upload: every PDF page is redrawn as a ~150 DPI JPEG (handwriting stays
   readable) and put back into a PDF; big photos are scaled down. Small files, and anything that doesn't get smaller, go as they are. */
const MB=1048576, canvasJpeg=(c,q)=>new Promise(r=>c.toBlob(r,"image/jpeg",q));
async function shrinkDoc(g, onStep){
  try{
    if(g.ext==="pdf"&&g.blob.size>3*MB){
      await loadPdf(); const doc=await window.pdfjsLib.getDocument({ data:new Uint8Array(await g.blob.arrayBuffer()) }).promise, pages=[];
      for(let i=1;i<=doc.numPages;i++){ onStep?.(`بنصغّر الملف — صفحة ${num(i)} من ${num(doc.numPages)}`);
        const page=await doc.getPage(i), v1=page.getViewport({ scale:1 }), v=page.getViewport({ scale:Math.min(2.5,1750/Math.max(v1.width,v1.height)) });
        const c=document.createElement("canvas"); c.width=Math.round(v.width); c.height=Math.round(v.height); const x=c.getContext("2d"); x.fillStyle="#fff"; x.fillRect(0,0,c.width,c.height);
        await page.render({ canvasContext:x, viewport:v }).promise; const jb=await canvasJpeg(c,0.62);
        pages.push({ jpeg:new Uint8Array(await jb.arrayBuffer()), w:c.width, h:c.height, pw:v1.width, ph:v1.height }); page.cleanup(); c.width=c.height=0; }
      doc.destroy?.(); const out=new Blob([jpegsToPdf(pages)],{ type:"application/pdf" });
      if(out.size<g.blob.size*0.9) return { ...g, blob:out, was:g.blob.size };
    } else if(g.ext!=="pdf"&&g.blob.size>1.5*MB){
      onStep?.("بنصغّر الصورة"); const bm=await createImageBitmap(g.blob), k=Math.min(1,2200/Math.max(bm.width,bm.height));
      const c=document.createElement("canvas"); c.width=Math.round(bm.width*k); c.height=Math.round(bm.height*k); c.getContext("2d").drawImage(bm,0,0,c.width,c.height);
      const out=await canvasJpeg(c,0.72); if(out&&out.size<g.blob.size) return { ...g, blob:out, ext:"jpg", was:g.blob.size };
    }
  }catch(e){ /* can't redraw it (locked PDF, odd format): upload the original */ }
  return g;
}
async function putDoc(path, g, onProg){
  let last=null;
  for(let i=0;i<3;i++){
    const r=sb.demo?(await sb.storage.from("docs").upload(path, g.blob, { contentType:DOC_TYPES[g.ext] })).error:await xhrUpload(path, g, onProg);
    if(!r||(i&&/exists|duplicate/i.test(r.message||""))) return null; last=r;
    if(!(r.net||isNetErr(r))) break; await new Promise(z=>setTimeout(z,1500*(i+1)));
  }
  try{ await sb.from("activity_log").insert({ entity:"upload", entity_id:path.split("/")[0], text:`فشل رفع ${g.f.name} (${(g.blob.size/1048576).toFixed(1)} ميجا): ${last.status||""} ${last.message||""} · ${navigator.connection?.effectiveType||""}` }); }catch(e){}
  return (last.net||isNetErr(last))?(/stalled/.test(last.message)?"الرفع وقف دقيقة كاملة — النت بطيء، جرّب على واي فاي":"النت فصل أثناء الرفع — جرّب تاني على واي فاي"):last.status===413?"الملف كبير على السيرفر":`ماترفعش (${last.status||""} ${last.message||""})`;
}
/* Many case files at once (e.g. a folder of scans): each file goes to the case its name points to
   (national ID, name, or case number). Files that can't be placed are listed to pick the case by hand. */
function bulkDocs(grabbed){
  const files=grabbed.map(g=>g.f);
  const all=people(), label=b=>`${b.code} — ${b.name}`, byLabel=new Map(all.map(b=>[label(b),b]));
  const rows=grabbed.map(g=>{ const m=matchFileName(g.f.name, all); return { f:g.f, g, b:m.b, how:m.how, on:!!m.b && !g.err, big:!!g.err, err:g.err||"" }; });
  const HOW={nid:"بالرقم القومي",name:"بالاسم",name3:"بالاسم",code:"برقم الحالة"};
  const draw=()=>{ const ok=rows.filter(r=>r.on&&r.b).length, un=rows.filter(r=>!r.b).length;
    return `<div class="note">${ic("info")} <span>${num(files.length)} ملف — <b>${num(rows.filter(r=>r.b).length)}</b> عرفنا حالتهم من اسم الملف${un?`، و<b>${num(un)}</b> اختار حالتهم بإيدك`:""}.</span></div>
    <datalist id="bd_list">${all.map(b=>`<option value="${esc(label(b))}">`).join("")}</datalist>
    <div class="list">${rows.map((r,i)=>`<div class="item col"><div class="row" style="width:100%"><input type="checkbox" data-on="${i}" ${r.on?"checked":""} ${r.b&&!r.big?"":"disabled"} style="width:20px;height:20px">
        <span class="grow"><span class="nm">${esc(r.f.name)}</span> <span class="sub">(${(r.f.size/1048576).toFixed(1)} ميجا${r.f.size>3*MB&&!r.err?" — هيتصغّر قبل الرفع":""})</span><br><span class="sub">${r.err?`${r.b?esc(label(r.b))+" · ":""}<b style="color:var(--red)">${esc(r.err)}</b>`:r.b?`${esc(label(r.b))} · ${r.how==="hand"?"اخترتها بإيدك":HOW[r.how]||""}${(r.b.docs||[]).length?` · عندها ${r.b.docs.length} ملف قبل كده`:""}`:`<b style="color:var(--red)">مش عارفين بتاع مين</b>`}</span></span></div>
      ${!r.b&&!r.err?`<input type="search" list="bd_list" data-pick="${i}" placeholder="اكتب اسم الحالة أو رقمها واختار" style="margin-top:6px">`:""}</div>`).join("")}</div>
    <div class="bar"><button class="btn pri" id="bd_go" ${ok?"":"disabled"}>${ic("plus")}ارفع ${num(ok)} ملف</button></div>`; };
  const mount=s=>{ const re=()=>{ s.querySelector(".sh-body").innerHTML=draw(); mount(s); };
    s.querySelectorAll("[data-on]").forEach(el=>el.onchange=()=>{ rows[+el.dataset.on].on=el.checked; re(); });
    s.querySelectorAll("[data-pick]").forEach(el=>el.onchange=()=>{ const b=byLabel.get(el.value); if(b){ const r=rows[+el.dataset.pick]; r.b=b; r.how="hand"; r.on=true; re(); } });
    s.querySelector("#bd_go").onclick=async()=>{
      const go=s.querySelector("#bd_go"); go.disabled=true; const todo=rows.filter(r=>r.on&&r.b); let done=0, failed=0; const saved=[0,0];
      const byCase=new Map();
      for(const r of todo){ go.innerHTML=`<span class="spin"></span> ${num(done+failed+1)} من ${num(todo.length)}`;
        r.g=await shrinkDoc(r.g, t=>{ go.innerHTML=`<span class="spin"></span> ${num(done+failed+1)} من ${num(todo.length)} — ${t}`; });
        if(r.g.blob.size>15*MB){ failed++; r.err=`حتى بعد التصغير ${(r.g.blob.size/MB).toFixed(1)} ميجا — أكبر من 15`; r.on=false; continue; }
        const path=`${r.b.id}/${Date.now()}-${done+failed}.${r.g.ext}`;
        const err=await putDoc(path, r.g, f=>{ go.innerHTML=`<span class="spin"></span> ${num(done+failed+1)} من ${num(todo.length)} — ${Math.round(f*100)}%`; });
        if(err){ failed++; r.err=err; r.on=false; continue; } docBlobs.set(path, r.g.blob); r.done=true;
        (byCase.get(r.b.id)||byCase.set(r.b.id,[]).get(r.b.id)).push({ path, name:r.f.name, size:r.g.blob.size, at:new Date().toISOString(), by:me.id, nameOk:r.how!=="hand" }); done++;
        if(r.g.was){ saved[0]+=r.g.was; saved[1]+=r.g.blob.size; } }
      for(const [bid,ds] of byCase){ if(await run(sb.from("beneficiaries").update({ docs:[...await freshDocs(bid), ...ds] }).eq("id",bid))){ await logIt("beneficiary",bid,`رفع ${ds.length} ملف: ${ds.map(d=>d.name).join("، ")}`); await refreshPerson(bid); } }
      const sv=saved[0]?` (اتصغّروا من ${(saved[0]/MB).toFixed(1)} لـ ${(saved[1]/MB).toFixed(1)} ميجا)`:"";
      if(!failed){ toast(`اترفع ${num(done)} ملف ✓${sv}`); closeSheet(); view="people"; peopleF="docs"; render(); return; }
      // keep the sheet open: what went up is gone from the list, what failed shows why and can be tried again
      for(let i=rows.length-1;i>=0;i--) if(rows[i].done) rows.splice(i,1);
      rows.forEach(r=>{ if(r.err&&r.g.blob){ r.big=false; } }); re();
      toast(`${done?`اترفع ${num(done)} ملف ✓ · `:""}${num(failed)} ماترفعوش — السبب مكتوب جنب كل ملف`);
    };
  };
  sheet("رفع ملفات حالات", draw(), mount);
}
async function checkDoc(bid, d){
  const b=B.get(bid); let text="";
  sheet(`مقارنة الملف — ${b.name}`,`<div class="empty"><span class="spin"></span> بنقرا الملف…</div>`);
  try{ text=await pdfText(await docBlob(d.path)); }catch(e){ const body=$("#scrim .sh-body"); if(body) body.innerHTML=`<div class="note red">${ic("alert")} مقدرناش نقرا الملف ده.</div>`; return; }
  const r=crossCheck(text, b, now);
  const li=(arr,cls,icn)=>arr.map(x=>`<li class="${cls}">${ic(icn)} <span>${esc(x)}</span>${cls==="ex"&&/رقم قومي في الملف/.test(x)&&canWrite()?` <button class="btn sm" data-addkid="${esc(x.match(/\d{14}/)[0])}">${ic("plus")}ضيفه ابن/بنت</button>`:""}${cls==="ex"&&/تليفون في الملف/.test(x)&&canWrite()&&!b.phone2?` <button class="btn sm" data-addph="${esc(x.match(/01\d{9}/)[0])}">حطه تليفون تاني</button>`:""}</li>`).join("");
  const body=$("#scrim .sh-body"); if(!body) return;
  body.innerHTML=!r.readable
    ?`<div class="note">${ic("info")} <span>الملف ده <b>صورة (سكانر)</b> — مفيهوش كلام يتقري أوتوماتيك. افتحه وقارنه بعينك بالبيانات اللي في ملف الحالة.</span></div><div class="bar">${canWrite()?`<button class="btn pri" id="cx_manual">${ic("edit")}راجع بعينك جنب البيانات</button>`:""}<button class="btn" id="cx_open">${ic("eye")}افتح الملف</button></div>`
    :`<p class="sub" style="margin-top:0">${esc(d.name||"")}</p>
      ${r.diff.length?`<h3>مختلف (${num(r.diff.length)})</h3><ul class="cx">${li(r.diff,"df","alert")}</ul>`:`<div class="note green">${ic("check")} مفيش اختلافات في اللي قدرنا نقراه.</div>`}
      ${r.extra.length?`<h3>في الملف ومش على الموقع (${num(r.extra.length)})</h3><ul class="cx">${li(r.extra,"ex","plus")}</ul>`:""}
      ${r.ok.length?`<h3>مطابق (${num(r.ok.length)})</h3><ul class="cx">${li(r.ok,"okk","check")}</ul>`:""}
      <details><summary class="sub">الكلام اللي اتقرا من الملف</summary><pre class="pdftxt">${esc(text.slice(0,4000))}</pre></details>
      <p class="sub">البرنامج بيقارن الأرقام القومية والتليفونات والأسامي وعدد الأفراد. باقي الخانات راجعها بعينك.</p>
      ${canWrite()?`<div class="bar">${d.checkedAt?"":`<button class="btn pri" id="cx_done">${ic("check")}تمام — علّم إن الملف اتراجع</button>`}<button class="btn" id="cx_manual">${ic("edit")}راجع بعينك</button></div>`:""}`;
  const mc=$("#cx_manual"); if(mc) mc.onclick=()=>manualCheck(bid, d);
  const dn=$("#cx_done"); if(dn) dn.onclick=async()=>{ dn.disabled=true;
    const docs=(await freshDocs(bid)).map(x=>x.path===d.path?{...x, checkedAt:new Date().toISOString(), checkedBy:me.id}:x);
    if(await run(sb.from("beneficiaries").update({docs}).eq("id",bid),"اتعلّم إنه اتراجع ✓")){ await logIt("beneficiary",bid,`مراجعة الملف «${d.name||"ملف"}»: ${r.ok.length} مطابق، ${r.diff.length} مختلف، ${r.extra.length} زيادة`); await refreshPerson(bid); viewPerson(bid); } else dn.disabled=false; };
  const o=$("#cx_open"); if(o) o.onclick=async()=>{ const blob=await docBlob(d.path); if(/Android|iPhone|iPad/i.test(navigator.userAgent)) saveFile(d.name||"ملف.pdf", blob); else window.open(URL.createObjectURL(blob),"_blank"); };
  body.querySelectorAll("[data-addkid]").forEach(el=>el.onclick=async()=>{ const p=parseNID(el.dataset.addkid,now); if(!p.ok) return; el.disabled=true;
    const kids=[...(B.get(bid).children||[]), { name:"", nid:p.nid, birth:p.birth, gender:p.gender==="ذكر"?"ولد":"بنت", school:"" }];
    if(await run(sb.from("beneficiaries").update({children:kids}).eq("id",bid),"اتضاف ✓ — اكتب اسمه من «تعديل»")){ await logIt("beneficiary",bid,`إضافة ابن/بنت من ملف PDF: ${p.nid}`); await refreshPerson(bid); el.textContent="اتضاف ✓"; } else el.disabled=false; });
  body.querySelectorAll("[data-addph]").forEach(el=>el.onclick=async()=>{ el.disabled=true;
    if(await run(sb.from("beneficiaries").update({phone2:el.dataset.addph, phone2_owner:""}).eq("id",bid),"اتحفظ ✓")){ await logIt("beneficiary",bid,`تليفون تاني من ملف PDF: ${el.dataset.addph}`); await refreshPerson(bid); el.textContent="اتحفظ ✓"; } else el.disabled=false; });
}

/* ---------- checking a handwritten file by eye ----------
   The paper on one side, the site's data on the other, field by field: ✓ matches, or ✗ and type what the paper says.
   Corrections are saved to the case and logged; the review itself is logged too. */
const CHECK_FIELDS = [["name","الاسم"],["nationalId","الرقم القومي"],["birth","تاريخ الميلاد"],["phone","التليفون"],["phone2","تليفون تاني"],["marital","الحالة الاجتماعية"],
  ["address","العنوان"],["job","العمل"],["income","الدخل"],["pension","المعاش"],["housing","السكن"],["familySize","عدد أفراد الأسرة"]];
const DB_COL = { nationalId:"national_id", phone2:"phone2", familySize:"family_size" };
async function docPages(d){
  const blob=await docBlob(d.path);
  if(!/pdf$/i.test(d.path)) return [URL.createObjectURL(blob)];
  await loadPdf();
  const doc=await window.pdfjsLib.getDocument({ data:new Uint8Array(await blob.arrayBuffer()), cMapUrl:"vendor/pdfjs/cmaps/", cMapPacked:true }).promise, out=[];
  for(let p=1;p<=Math.min(doc.numPages,8);p++){ const pg=await doc.getPage(p), vp=pg.getViewport({ scale:1.6 }), c=document.createElement("canvas"); c.width=vp.width; c.height=vp.height;
    await pg.render({ canvasContext:c.getContext("2d"), viewport:vp }).promise; out.push(c.toDataURL("image/jpeg",0.85)); }
  return out;
}
async function manualCheck(bid, d){
  const b=B.get(bid); if(!b||!canWrite()) return;
  const st={}; // key → "ok" | "bad"
  const fix={};
  const kids=(b.children||[]).map(k=>({...k}));
  const row=(key,label,val)=>`<div class="mc-row ${st[key]||""}"><div class="grow"><span class="sub">${label}</span><br><b>${esc(val===""||val==null?"—":val)}</b>
      ${st[key]==="bad"?`<input type="text" data-fix="${key}" value="${esc(fix[key]??"")}" placeholder="اكتب اللي في الورقة" ${/nationalId|phone|birth|income|pension|familySize|nid/.test(key)?'dir="ltr" inputmode="text"':""}>`:""}</div>
      <span class="mc-btns"><button class="cr ok ${st[key]==="ok"?"on":""}" data-st="${key}" data-v="ok" aria-label="مطابق">✓</button><button class="cr bad ${st[key]==="bad"?"on":""}" data-st="${key}" data-v="bad" aria-label="مختلف">✗</button></span></div>`;
  const docHTML=pages=>pages?pages.map(u=>`<img src="${u}" alt="صفحة من الملف">`).join("")||`<div class="empty">مقدرناش نفتح الملف</div>`:`<div class="empty"><span class="spin"></span> بنفتح الملف…</div>`;
  const note0={v:""};
  const formHTML=()=>`
        <p class="sub" style="margin-top:0">علّم على كل خانة: ✓ لو زي الورقة، ✗ لو مختلفة واكتب اللي في الورقة.</p>
        ${CHECK_FIELDS.map(([k,l])=>row(k,l,b[k])).join("")}
        ${kids.length?`<h3>الأبناء</h3>${kids.map((k,i)=>row(`k${i}.name`,`الاسم (ابن/بنت ${i+1})`,k.name)+row(`k${i}.nid`,`رقمه القومي`,k.nid||"")+row(`k${i}.birth`,`تاريخ ميلاده`,k.birth||"")).join("")}`:""}
        <label class="f" style="margin-top:10px">ملاحظات المراجعة (اختياري)<input type="text" id="mc_note" value="${esc(note0.v)}" placeholder="مثال: الورقة فيها ابن جديد مش متسجل"></label>
        <div class="bar"><button class="btn pri" id="mc_save">${ic("save")}حفظ المراجعة</button></div>`;
  const draw=pages=>`<div class="mc"><div class="mc-doc">${docHTML(pages)}</div><div class="mc-form">${formHTML()}</div></div>`;
  let pages=null;
  const mount=s=>{
    s.querySelectorAll("[data-st]").forEach(el=>el.onclick=()=>{ const k=el.dataset.st; st[k]=st[k]===el.dataset.v?undefined:el.dataset.v; redraw(); });
    s.querySelectorAll("[data-fix]").forEach(el=>el.oninput=()=>{ fix[el.dataset.fix]=el.value; });
    s.querySelector("#mc_note").oninput=e=>{ note0.v=e.target.value; };
    s.querySelector("#mc_save").onclick=async()=>{
      const patch={}, changes=[]; const kidsNew=kids.map(k=>({...k})); let kidsChanged=false;
      for(const [k,v] of Object.entries(fix)){ if(st[k]!=="bad"||!String(v).trim()) continue; const val=String(v).trim();
        const m=/^k(\d+)\.(\w+)$/.exec(k);
        if((m?m[2]==="birth":k==="birth")&&!parseDate(val,now)){ toast(`التاريخ «${val}» مش مفهوم — اكتبه زي 15/3/2012`); return; }
        if(m){ let x=m[2]==="birth"?parseDate(val,now):val; if(m[2]==="nid"){ const p=parseNID(val,now); if(p.ok){ x=p.nid; kidsNew[+m[1]].birth=kidsNew[+m[1]].birth||p.birth; } } kidsNew[+m[1]][m[2]]=x; kidsChanged=true; changes.push(`${m[2]==="name"?"اسم":m[2]==="nid"?"رقم":"ميلاد"} ابن/بنت ${+m[1]+1}: ${x}`); continue; }
        let x=k==="birth"?parseDate(val,now):val; if(k==="nationalId"){ const p=parseNID(val,now); if(p.ok) x=p.nid; } if(k==="familySize") x=toNumber(val); if(k==="phone"||k==="phone2") x=cleanPhone(val)||val;
        patch[DB_COL[k]||k]=x; changes.push(`${CHECK_FIELDS.find(f=>f[0]===k)[1]}: ${b[k]||"—"} ← ${x}`); }
      if(kidsChanged) patch.children=kidsNew;
      patch.docs=(await freshDocs(bid)).map(x=>x.path===d.path?{...x, checkedAt:new Date().toISOString(), checkedBy:me.id}:x);
      const okN=Object.values(st).filter(v=>v==="ok").length, badN=Object.values(st).filter(v=>v==="bad").length;
      if(!okN&&!badN){ toast("علّم على الخانات الأول"); return; }
      s.querySelector("#mc_save").disabled=true;
      if(!await run(sb.from("beneficiaries").update(patch).eq("id",bid))){ s.querySelector("#mc_save").disabled=false; return; }
      const note=s.querySelector("#mc_note").value.trim();
      await logIt("beneficiary",bid,[`مراجعة الملف «${d.name||"ملف"}» بالعين: ${okN} مطابق، ${badN} مختلف`, ...changes, note].filter(Boolean).join(" · "));
      toast(changes.length?`اتحفظت المراجعة و${changes.length} تصحيح ✓`:"اتحفظت المراجعة ✓"); await refreshPerson(bid); viewPerson(bid);
    };
  };
  // Only the form side is redrawn on each tap; the page images stay put (and keep their scroll).
  let mine=-1; const redraw=()=>{ const f=$("#scrim .mc-form"); if(!f||sheetSeq!==mine) return; const sc=f.scrollTop, ws=window.scrollY; f.innerHTML=formHTML(); mount($("#scrim")); f.scrollTop=sc; };
  const s=sheet(`راجع بعينك — ${b.name}`, draw(null), mount); mine=sheetSeq; s.querySelector(".sheet").classList.add("wide-sheet");
  try{ pages=await docPages(d); }catch(e){ pages=[]; toast("مقدرناش نفتح الملف"); }
  const dv=$("#scrim .mc-doc"); if(dv&&sheetSeq===mine) dv.innerHTML=docHTML(pages);
}

/* ================= tasks ================= */
function taskSheet(id, forBid){
  const t=id?{...TK.get(id)}:{title:"",notes:"",due:today,bid:forBid||null,assignee:null};
  const staff=[...P.values()].filter(u=>u.active&&["manager","worker","helper"].includes(u.role));
  const ro=!canWrite();
  sheet(id?"مهمة":"مهمة جديدة",`
    <label class="f">المطلوب<input type="text" id="k_t" value="${esc(t.title)}" placeholder="مثال: نجيب شهادة القيد من مدرسة يوسف" ${ro?"readonly":""}></label>
    <div class="grid2">
      <label class="f">ميعادها<input type="date" id="k_d" value="${esc(t.due)}" ${ro?"readonly":""}></label>
      <label class="f">مين هيعملها<select id="k_a" ${ro?"disabled":""}><option value="">أي حد</option>${staff.map(u=>`<option value="${u.id}" ${t.assignee===u.id?"selected":""}>${esc(u.full_name||u.username)}</option>`).join("")}</select></label>
    </div>
    <label class="f">الحالة (اختياري)<input type="search" id="k_bq" value="${esc(t.bid?B.get(t.bid)?.name||"":"")}" placeholder="اكتب اسم الحالة" autocomplete="off" ${ro?"readonly":""}></label><div id="k_bs"></div>
    <label class="f">ملاحظات<textarea id="k_n" ${ro?"readonly":""}>${esc(t.notes)}</textarea></label>
    ${t.doneAt?`<div class="note green">${ic("check")} خلصت ${dLabel(t.doneAt)}${t.doneBy?" — "+esc(who(t.doneBy)):""}</div>`:""}
    <div class="bar">${ro?"":`<button class="btn pri" id="k_s">${ic("save")}حفظ</button>`}
      ${id&&!t.doneAt?`<button class="btn" id="k_done">${ic("check")}خلصت</button>`:""}
      ${id&&canWrite()?`<button class="btn danger" id="k_x">${ic("archive")}شيلها</button>`:""}</div>`, s=>{
    const q=x=>s.querySelector(x); let bid=t.bid;
    const bq=q("#k_bq"); bq.oninput=()=>{ bid=null; const qq=norm(bq.value); if(!qq){ q("#k_bs").innerHTML=""; return; }
      const res=people().filter(b=>findsCase(b,qq)).slice(0,5);
      q("#k_bs").innerHTML=`<div class="list" style="margin:-4px 0 10px">${res.map(b=>`<button class="item" data-pick="${b.id}"><span class="code">${esc(fcode(b))}</span><span class="grow nm">${esc(b.name)}</span></button>`).join("")||`<div class="empty">مفيش</div>`}</div>`;
      q("#k_bs").querySelectorAll("[data-pick]").forEach(el=>el.onclick=()=>{ bid=el.dataset.pick; bq.value=B.get(bid).name; q("#k_bs").innerHTML=""; }); };
    if(q("#k_s")) q("#k_s").onclick=async()=>{
      const rec={title:q("#k_t").value.trim(), due:q("#k_d").value||null, assignee:q("#k_a").value||null, beneficiary_id:bid||null, notes:q("#k_n").value.trim()};
      if(!rec.title){ toast("اكتب المطلوب"); q("#k_t").focus(); return; }
      q("#k_s").disabled=true;
      const { data, error } = id ? await sb.from("tasks").update(rec).eq("id",id).select().single() : await sb.from("tasks").insert({...rec, created_by:me.id}).select().single();
      if(error){ q("#k_s").disabled=false; toast(errMsg(error)); return; }
      TK.set(data.id, fromTk(data)); upsertRaw("tk",data); changed(); toast("اتحفظت ✓"); forBid?viewPerson(forBid):closeSheet();
    };
    if(q("#k_done")) q("#k_done").onclick=()=>doneTask(id).then(ok=>{ if(ok) closeSheet(); });
    if(q("#k_x")) q("#k_x").onclick=async()=>{ const { data, error } = await sb.from("tasks").update({archived_at:new Date().toISOString()}).eq("id",id).select().single(); if(error){ toast(errMsg(error)); return; } TK.set(id, fromTk(data)); upsertRaw("tk",data); changed(); closeSheet(); toast("اتشالت"); };
  });
}
async function freshDocs(bid){ const { data } = await sb.from("beneficiaries").select("docs").eq("id",bid).single(); return data?.docs || B.get(bid)?.docs || []; }
async function doneTask(id, el){
  if(el) el.disabled=true;
  const { data, error } = await sb.from("tasks").update({done_at:new Date().toISOString(), done_by:me.id}).eq("id",id).select().single();
  if(error){ if(el) el.disabled=false; toast(errMsg(error)); return false; }
  TK.set(id, fromTk(data)); upsertRaw("tk",data); changed(); toast("برافو ✓ "+data.title); return true;
}

/* ================= school certificates (شهادة القيد) =================
   Once a year every child in school brings a certificate. Recording it moves the child to next year's stage. */
function certsSheet(){
  const draw=()=>{ const list=certList(); const fams=[...new Set(list.map(x=>x.b.id))];
    return `<p class="sub" style="margin-top:0">السنة الدراسية ${syLabel(SY)}. أول ما الأسرة تجيب شهادة القيد، اضغط «وصلت» — الطفل بينتقل للسنة الجاية لوحده.</p>
      <div class="note">${num(list.length)} طفل في ${num(fams.length)} أسرة لسه</div>
      <div class="bar"><button class="btn" id="c_ph">${ic("phone")}أرقام الأسر دي</button></div>
      <div class="list">${fams.map(id=>{ const b=B.get(id); const kids=list.filter(x=>x.b.id===id);
        return `<div class="item col"><div class="row" style="width:100%"><span class="code">${esc(fcode(b))}</span><button class="grow nm linkish" data-open="${b.id}">${esc(b.name)}</button>${callCell(b.id,b.phone,null)}</div>
          ${kids.map(x=>`<div class="row kidrow"><span class="grow">${esc(x.k.name||"بدون اسم")} <span class="sub">· ${esc(stageOf(x.k))}</span></span>${canWrite()?`<button class="btn sm" data-cert="${b.id}:${x.i}">${ic("check")}وصلت</button>`:""}</div>`).join("")}</div>`; }).join("")||`<div class="empty">كل الشهادات وصلت ✓</div>`}</div>`; };
  const mount=s=>{
    s.querySelectorAll("[data-open]").forEach(el=>el.onclick=()=>viewPerson(el.dataset.open));
    s.querySelectorAll("[data-cert]").forEach(el=>el.onclick=()=>{ const [bid,i]=el.dataset.cert.split(":"); certDialog(bid,+i); });
    const ph=s.querySelector("#c_ph"); if(ph) ph.onclick=()=>phoneSheet("شهادات القيد", [...new Set(certList().map(x=>x.b.id))].map(id=>B.get(id)).map(b=>({bid:b.id,name:b.name,phone:b.phone,code:b.code})));
    bindCalls(s, redraw);
  };
  let mine=-1; const redraw=()=>{ const body=$("#scrim .sh-body"); if(body&&sheetSeq===mine){ body.innerHTML=draw(); mount($("#scrim")); } };
  sheet("شهادات القيد", draw(), mount, redraw); mine=sheetSeq;
}
function certDialog(bid, i, back){
  const b=B.get(bid), k=(b.children||[])[i]; if(!k) return;
  const cur=stageOf(k), nx=nextStage(cur);
  return new Promise(resolve=>{
    const w=document.createElement("div"); w.className="ask-scrim";
    w.innerHTML=`<div class="ask" role="alertdialog" aria-modal="true"><h2>شهادة قيد ${esc(k.name||"")} — ${syLabel(SY)}</h2>
      <p>السنة اللي فاتت: <b>${esc(cur||"مش متسجلة")}</b>. السنة دي بقى في إيه؟</p>
      <label class="f">${stageSelect("cd_s", nx||cur)}</label>
      <div class="bar"><button class="btn pri" data-a="1">${ic("save")}حفظ</button><button class="btn" data-a="0">رجوع</button></div></div>`;
    document.body.appendChild(w);
    const done=async ok=>{ if(!ok){ w.remove(); resolve(false); return; }
      const st=w.querySelector("#cd_s").value; const kids=(B.get(bid).children||[]).map(x=>({...x})); kids[i]={...kids[i], school:st, cert:String(SY)};
      if(await run(sb.from("beneficiaries").update({children:kids}).eq("id",bid),"اتسجلت ✓")){ await logIt("beneficiary",bid,`شهادة قيد ${kids[i].name} ${syLabel(SY)}: ${st}`); await refreshPerson(bid); }
      w.remove(); resolve(true); if(back) back(); };
    w.onclick=e=>{ const a=e.target.closest("[data-a]"); if(a) done(a.dataset.a==="1"); };
  });
}
// One dropdown for every stage. An old free-text value that isn't in the list is kept as its own option.
function stageSelect(id, value, attrs=""){
  const v=normalizeStage(value)||value||"";
  return `<select ${id?`id="${id}"`:""} ${attrs} aria-label="المرحلة الدراسية"><option value=""></option>${v&&!STAGES.includes(v)?`<option selected>${esc(v)}</option>`:""}
    ${STAGE_GROUPS.map(g=>`<optgroup label="${esc(g.g)}">${g.list.map(x=>`<option ${x===v?"selected":""}>${x}</option>`).join("")}</optgroup>`).join("")}</select>`;
}

/* ================= types ================= */
function openType(id){
  const t=id?{...T.get(id)}:{name:"",unit:"جنيه",amount:0,caseTypes:[],cooldown:1,template:"cash",order:types().length+1};
  sheet(id?t.name:"نوع مساعدة جديد",`
    <label class="f">الاسم<input type="text" id="t_name" value="${esc(t.name)}"></label>
    <div class="grid2">
      <label class="f">الوحدة<input type="text" id="t_unit" value="${esc(t.unit)}" list="units"><datalist id="units"><option value="جنيه"><option value="شنطة"><option value="كجم"><option value="قطعة"><option value="وجبة"></datalist></label>
      <label class="f">القيمة الافتراضية للحالة<input type="number" id="t_amt" value="${t.amount}"></label>
      <label class="f">لا يتكرر لنفس الحالة خلال (شهر)<input type="number" min="0" id="t_cd" value="${t.cooldown}"></label>
      <label class="f">الصنف في المخزن (للعيني)<select id="t_item"><option value="">— مش مربوط —</option>${items().map(i=>`<option value="${i.id}" ${t.itemId===i.id?"selected":""}>${esc(i.name)}</option>`).join("")}</select></label>
      <label class="f">شكل الكشف<select id="t_tpl"><option value="cash" ${t.template==="cash"?"selected":""}>نقدي: رقم قومي + مبلغ + توقيع</option><option value="kind" ${t.template==="kind"?"selected":""}>عيني: أفراد الأسرة + كمية + توقيع</option></select></label>
    </div>
    <div class="sub">مين يدخل في النوع ده؟ (لو ما اخترتش حاجة، كل الحالات النشطة)</div>
    <div class="checks">${CASE_TYPES.map(c=>`<label><input type="checkbox" value="${c}" ${t.caseTypes?.includes(c)?"checked":""}> ${c}</label>`).join("")}</div>
    <p class="sub">مثال: «لا يتكرر خلال 1 شهر» يعني اللي أخد في سبتمبر مش هيدخل كشف أكتوبر، ويرجع يدخل من نوفمبر.</p>
    <div class="bar"><button class="btn pri" id="t_save">${ic("save")}حفظ</button>${id?`<button class="btn danger" id="t_del">${ic("archive")}أرشفة النوع</button>`:""}</div>`, s=>{
    s.querySelector("#t_save").onclick=async()=>{
      const name=s.querySelector("#t_name").value.trim(); if(!name){toast("اكتب اسم النوع"); return;}
      const rec={id:id||("t"+Date.now().toString(36)),name,unit:s.querySelector("#t_unit").value.trim()||"جنيه",amount:+s.querySelector("#t_amt").value||0,cooldown:Math.max(0,+s.querySelector("#t_cd").value||0),template:s.querySelector("#t_tpl").value,item_id:s.querySelector("#t_item").value||null,case_types:[...s.querySelectorAll(".checks input:checked")].map(i=>i.value),sort:t.order??99};
      if(await run(sb.from("aid_types").upsert(rec),"تم الحفظ ✓")){ closeSheet(); refreshTable("aid_types"); }
    };
    const d=s.querySelector("#t_del"); if(d) d.onclick=async()=>{ if(await ask("النوع هيختفي من الكشوف الجديدة، والكشوف القديمة بتاعته تفضل زي ما هي.",{title:"أرشفة نوع المساعدة؟",ok:"أرشفة"})&&await run(sb.from("aid_types").update({archived_at:new Date().toISOString()}).eq("id",id),"اتأرشف ✓")){ closeSheet(); refreshTable("aid_types"); } };
  });
}

/* ================= users ================= */
function newUser(){
  sheet("إضافة موظف",`
    <label class="f">الاسم<input type="text" id="u_n"></label>
    <label class="f">رقم التليفون (هيدخل بيه)<input type="text" id="u_u" inputmode="tel" dir="ltr"></label>
    <label class="f">رقم سري (6 أرقام، والمدير 8)<input type="text" id="u_p" class="pin" inputmode="numeric" dir="ltr" value="${String(Math.floor(100000+Math.random()*900000))}"></label>
    <div class="sub" style="margin-bottom:6px">نوع الحساب</div><div class="roles">${["helper","worker","manager","viewer"].map((r,i)=>`<label class="rolec"><input type="radio" name="u_r" value="${r}" ${i===0?"checked":""}><span><b>${ROLE_AR[r]}</b><small>${ROLE_DESC[r]}</small></span></label>`).join("")}</div>
    <div class="note">ابعت للموظف رقم التليفون والرقم السري ولينك الموقع، وقوله يضيفه على الشاشة الرئيسية.</div>
    <div class="bar"><button class="btn pri" id="u_go">إنشاء الحساب</button></div>`, s=>{
    const q=x=>s.querySelector(x);
    s.querySelectorAll("input[name=u_r]").forEach(r=>r.onchange=()=>{ const n=minPin(r.value); if(q("#u_p").value.length!==n) q("#u_p").value=String(Math.floor(10**(n-1)+Math.random()*9*10**(n-1))); });
    q("#u_go").onclick=async()=>{
      const n=q("#u_n").value.trim(), u=cleanUser(q("#u_u").value), p=q("#u_p").value.trim(), r=s.querySelector("input[name=u_r]:checked").value;
      if(!n||u.length<3||p.length<minPin(r)){ toast(`اكمل البيانات — الرقم السري ${minPin(r)} أرقام على الأقل${r==="manager"?" للمدير":""}`); return; }
      q("#u_go").disabled=true;
      const { data, error } = await callFn("manage-users",{action:"create", full_name:n, username:u, password:p, role:s.querySelector("input[name=u_r]:checked").value});
      if(error||data?.error){ q("#u_go").disabled=false; toast(data?.error==="exists"?"الرقم ده عليه حساب فعلاً":errMsg(error||data.error)); return; }
      const msg=`أهلاً ${n}\nده حسابك على نظام جمعية دار الإكرام:\nالرابط: ${location.origin}\nرقم الدخول: ${u}\nالرقم السري: ${p}`;
      sheet("تم إنشاء الحساب ✓",`<textarea class="phones" readonly style="min-height:150px">${esc(msg)}</textarea>
        <div class="bar"><a class="btn pri" target="_blank" rel="noopener" style="text-decoration:none;display:inline-flex;align-items:center" href="https://wa.me/${u.startsWith("01")?"2"+u:""}?text=${encodeURIComponent(msg)}">${ic("chat")}ابعتها واتساب</a></div>`);
      refreshTable("profiles");
    };
  });
}
function openUser(uid){
  const u=P.get(uid); if(!u) return; const self=uid===me.id;
  sheet(u.full_name||u.username,`
    <p class="sub" dir="ltr" style="text-align:end">${esc(u.username||"")}</p>
    <label class="f">الاسم<input type="text" id="e_n" value="${esc(u.full_name)}"></label>
    <label class="f">الصلاحية<select id="e_r" ${self?"disabled":""}>${["helper","worker","manager","viewer","pending"].map(r=>`<option value="${r}" ${u.role===r?"selected":""}>${ROLE_AR[r]}${ROLE_DESC[r]?" — "+ROLE_DESC[r]:""}</option>`).join("")}</select></label>
    <label style="display:flex;gap:8px;align-items:center;margin:6px 0 14px"><input type="checkbox" id="e_a" ${u.active?"checked":""} ${self?"disabled":""} style="width:20px;height:20px"> الحساب شغال</label>
    ${u.role!=="manager"?`<label style="display:flex;gap:8px;align-items:center;margin:-6px 0 14px"><input type="checkbox" id="e_ca" ${u.can_approve_codes?"checked":""} style="width:20px;height:20px"> يعتمد أكواد الأسر (مختص)</label>`:""}
    <div class="bar"><button class="btn pri" id="e_s">${ic("save")}حفظ</button><button class="btn" id="e_pin">${ic("key")}رقم سري جديد</button></div>
    ${self?`<p class="sub">مينفعش تغيّر صلاحية حسابك أو توقفه بنفسك.</p>`:""}`, s=>{
    const q=x=>s.querySelector(x);
    q("#e_s").onclick=async()=>{ if(await run(sb.from("profiles").update({full_name:q("#e_n").value.trim(), ...(self?{}:{role:q("#e_r").value, active:q("#e_a").checked}), ...(q("#e_ca")?{ can_approve_codes:q("#e_ca").checked }:{})}).eq("id",uid),"تم الحفظ ✓")){ closeSheet(); refreshTable("profiles"); } };
    q("#e_pin").onclick=async()=>{
      const p=u.role==="manager"?String(Math.floor(10000000+Math.random()*90000000)):String(Math.floor(100000+Math.random()*900000));
      if(!await ask("هيتعمل رقم سري جديد للحساب ده، والقديم مش هيشتغل تاني.",{title:"رقم سري جديد؟",ok:"اعمل رقم جديد"})) return;
      const { data, error } = await callFn("manage-users",{action:"reset_password", user_id:uid, password:p});
      if(error||data?.error){ toast(errMsg(error||data.error)); return; }
      const msg=`الرقم السري الجديد لحسابك على نظام دار الإكرام: ${p}`;
      sheet("تم ✓",`<p>الرقم السري الجديد: <b dir="ltr" style="font-size:22px">${p}</b></p><div class="bar"><a class="btn pri" target="_blank" rel="noopener" style="text-decoration:none;display:inline-flex;align-items:center" href="https://wa.me/${(u.username||"").startsWith("01")?"2"+u.username:""}?text=${encodeURIComponent(msg)}">${ic("chat")}ابعته واتساب</a></div>`);
    };
  });
}
function changeMyPin(){
  sheet("تغيير الرقم السري",`<label class="f">الرقم السري الجديد (${minPin(realRole)} أرقام أو أكتر)<input type="password" id="m_p" class="pin" inputmode="numeric" autocomplete="new-password" dir="ltr"></label>
    <label class="f">اكتبه تاني<input type="password" id="m_p2" class="pin" inputmode="numeric" autocomplete="new-password" dir="ltr"></label><div class="bar"><button class="btn pri" id="m_go">حفظ</button></div>`, s=>{
    s.querySelector("#m_go").onclick=async()=>{ const a=s.querySelector("#m_p").value,b=s.querySelector("#m_p2").value; if(a.length<minPin(realRole)){toast(`${minPin(realRole)} أرقام على الأقل`);return;} if(a!==b){toast("الرقمين مش زي بعض");return;}
      const { error } = await sb.auth.updateUser({password:a}); if(error){ toast(errMsg(error)); return; } closeSheet(); toast("اتغيّر ✓"); };
  });
}

/* ================= new batch (the planner) =================
   Everything recalculates as you type: who's in, how much each family gets, how far the quantity goes, and why. */
const DONORS = ["مصر الخير","بنك الطعام","أهل الخير","صدقات","إسلام زوهير","أبلة لبنى"];
function newBatch(){
  if(!canDraft()) return;
  const ts=types(); if(!ts.length){ toast("أضف نوع مساعدة الأول من الإعدادات"); return; }
  const t0=ts[0];
  const st={ typeId:t0.id, month:curMonth, week:"", dow:6, donor:"", cooldown:0, caseTypes:[...(t0.caseTypes||[])], tag:"",
    mode:t0.template==="kind"&&t0.unit==="وجبة"?"member":"fixed", per:t0.amount||1, cut:3, small:0.5, big:1, tierBy:"family", every:2, gby:"family", round:"up", total:"", count:"", by:"score", missedFirst:true,
    fromBatch:"", onlyLeft:"no", need:"", minStu:"",
    removed:new Set(), added:[], values:{}, showRest:false, showOut:false };
  const srcLists=batches().filter(k=>counts(k)&&!k.single);
  const donors=[...new Set([...DONORS, ...batches().map(k=>k.donor).filter(Boolean)])];
  sheet("كشف جديد",`
    <div class="grid2">
      <label class="f">نوع المساعدة<select id="n_t">${ts.map(t=>`<option value="${t.id}">${esc(t.name)} (${esc(t.unit)})</option>`).join("")}</select></label>
      <label class="f">الجهة المتبرعة<input type="text" id="n_d" list="n_dl" placeholder="مثال: مصر الخير"><datalist id="n_dl">${donors.map(d=>`<option value="${esc(d)}">`).join("")}</datalist></label>
      <label class="f">عن شهر<input type="month" id="n_m" value="${st.month}"></label>
      <label class="f">يوم التوزيع<select id="n_dow">${DAYS.map((d,i)=>`<option value="${i}" ${i===6?"selected":""}>كل ${d}</option>`).join("")}</select></label>
      <label class="f">اليوم<select id="n_w"></select></label>
    </div>
    <h3 style="margin-top:6px">مين يدخل؟</h3>
    <div class="grid2">
      <label class="f">من فين<select id="n_src"><option value="">كل الحالات النشطة</option>${srcLists.map(k=>`<option value="${k.id}">من كشف: ${esc(k.title)}</option>`).join("")}</select></label>
      <label class="f">من الكشف ده<select id="n_left"><option value="no">اللي ماستلموش بس</option><option value="yes">اللي استلموا بس</option><option value="all">الكل</option></select></label>
      <label class="f">شيل الأسر<select id="n_need"><option value="">ماتشيلش حد</option><option value="kids">اللي معندهاش أطفال</option><option value="students">اللي معندهاش طلاب في المدارس</option></select></label>
      <label class="f" id="n_minstuL">أقل عدد طلاب في الأسرة (اختياري)<input type="number" id="n_minstu" min="0" placeholder="مثال: 2 = طالبين أو أكتر"></label>
    </div>
    <div class="sub">نوع الحالة (لو ما اخترتش حاجة: كل الحالات النشطة)</div>
    <div class="checks" id="n_ct">${CASE_TYPES.map(c=>`<label><input type="checkbox" value="${c}"> ${c}</label>`).join("")}</div>
    <div class="grid2">
      <label class="f">من قايمة متبرع معيّن<select id="n_tag"><option value="">كل القوايم</option>${allTags().map(t=>`<option>${esc(t)}</option>`).join("")}</select></label>
      <label class="f">استبعاد اللي أخد قريب<select id="n_cd"><option value="0">مفيش استبعاد — الكل يدخل</option>${[1,2,3,6,12].map(n=>`<option value="${n}">اللي أخد نفس النوع خلال آخر ${n} شهر</option>`).join("")}</select></label>
    </div>
    <h3>كل أسرة تاخد كام؟</h3>
    <div class="modes" role="radiogroup">
      <label class="rolec"><input type="radio" name="n_mode" value="fixed"><span><b>نفس الكمية لكل أسرة</b><small><input type="number" id="n_per_f" min="0" step="any" class="mini"> <span class="u"></span> لكل أسرة</small></span></label>
      <label class="rolec"><input type="radio" name="n_mode" value="member"><span><b>حسب عدد الأفراد</b><small><input type="number" id="n_per_m" min="0" step="any" class="mini"> <span class="u"></span> لكل فرد — مثال: وجبة لكل فرد</small></span></label>
      <label class="rolec"><input type="radio" name="n_mode" value="student"><span><b>حسب عدد الطلاب</b><small><input type="number" id="n_per_s" min="0" step="any" class="mini"> <span class="u"></span> لكل طالب — مثال: وجبة مدرسية لكل طالب</small></span></label>
      <label class="rolec"><input type="radio" name="n_mode" value="group"><span><b>لكل عدد معيّن</b><small>لكل <input type="number" id="n_every" min="1" class="mini"> <select id="n_gby" class="mini" aria-label="أفراد ولا طلاب"><option value="family">أفراد</option><option value="students">طلاب</option></select> = <input type="number" id="n_per_g" min="0" step="any" class="mini"> <span class="u"></span>، والباقي <select id="n_rnd" class="mini" aria-label="الباقي"><option value="up">يتحسب</option><option value="down">مايتحسبش</option></select></small></span></label>
      <label class="rolec"><input type="radio" name="n_mode" value="tiers"><span><b>شرائح</b><small>لحد <input type="number" id="n_cut" min="0" class="mini"> <select id="n_tby" class="mini" aria-label="على حسب"><option value="family">أفراد</option><option value="students">طلاب</option></select> = <input type="number" id="n_small" min="0" step="any" class="mini"> <span class="u"></span>، وأكتر = <input type="number" id="n_big" min="0" step="any" class="mini"> <span class="u"></span></small></span></label>
    </div>
    <div class="grid2">
      <label class="f">الكمية المتاحة (فاضي = يكفي الكل)<input type="number" id="n_total" min="0" step="any" placeholder="مثال: 300"></label>
      <label class="f">أو أقصى عدد أسر (اختياري)<input type="number" id="n_count" min="1" placeholder="مثال: 50"></label>
      <label class="f">لو مش هتكفي، مين الأول؟<select id="n_by">${Object.entries(PRIORITY).map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select></label>
      <label class="f" style="display:flex;gap:8px;align-items:center;margin-top:22px"><input type="checkbox" id="n_missed" checked style="width:20px;height:20px"> اللي ماجاش يستلم المرة اللي فاتت ياخد أولوية</label>
    </div>
    <div id="n_res"></div>`, s=>{
    const q=x=>s.querySelector(x);
    const fillType=()=>{ const t=T.get(st.typeId); s.querySelectorAll(".u").forEach(u=>u.textContent=t.unit); s.querySelectorAll("#n_ct input").forEach(i=>i.checked=st.caseTypes.includes(i.value)); };
    // The day list follows the month: only the Saturdays (or chosen weekday) that month really has — 4 or 5.
    const fillDays=()=>{ const ds=weekdaysOf(st.month, st.dow); if(+st.week>ds.length) st.week="";
      q("#n_w").innerHTML=`<option value="">الشهر كله</option>${ds.map((d,i)=>`<option value="${i+1}">${dayLabel(d)}</option>`).join("")}`; q("#n_w").value=st.week; };
    const put=()=>{ q("#n_t").value=st.typeId; q("#n_m").value=st.month; q("#n_dow").value=st.dow; fillDays(); q("#n_d").value=st.donor; q("#n_cd").value=st.cooldown; q("#n_tag").value=st.tag;
      s.querySelector(`input[name=n_mode][value=${st.mode}]`).checked=true; q("#n_per_f").value=st.per; q("#n_per_m").value=st.per; q("#n_per_s").value=st.per; q("#n_src").value=st.fromBatch; q("#n_left").value=st.onlyLeft; q("#n_left").disabled=!st.fromBatch; q("#n_need").value=st.need; q("#n_minstu").value=st.minStu; q("#n_cut").value=st.cut; q("#n_tby").value=st.tierBy; q("#n_every").value=st.every; q("#n_gby").value=st.gby; q("#n_per_g").value=st.per; q("#n_rnd").value=st.round; q("#n_small").value=st.small; q("#n_big").value=st.big;
      q("#n_total").value=st.total; q("#n_count").value=st.count; q("#n_by").value=st.by; q("#n_missed").checked=st.missedFirst; fillType(); };
    const read=()=>{ const prevType=st.typeId; st.typeId=q("#n_t").value; const pm=st.month, pd=st.dow; st.month=q("#n_m").value||curMonth; st.dow=+q("#n_dow").value; st.week=q("#n_w").value; if(pm!==st.month||pd!==st.dow) fillDays(); st.donor=q("#n_d").value.trim(); st.cooldown=+q("#n_cd").value||0; st.tag=q("#n_tag").value;
      st.mode=s.querySelector("input[name=n_mode]:checked")?.value||"fixed"; st.per=+(st.mode==="member"?q("#n_per_m"):st.mode==="student"?q("#n_per_s"):st.mode==="group"?q("#n_per_g"):q("#n_per_f")).value||0; st.every=Math.max(1,+q("#n_every").value||1); st.gby=q("#n_gby").value; st.round=q("#n_rnd").value; const pf=st.fromBatch; st.fromBatch=q("#n_src").value;
      // picking an old list starts with no case-type filter (the aid type's default would silently shrink it); tick types to narrow it
      if(st.fromBatch&&st.fromBatch!==pf){ st.caseTypes=[]; s.querySelectorAll("#n_ct input").forEach(i=>i.checked=false); } st.onlyLeft=q("#n_left").value; q("#n_left").disabled=!st.fromBatch; st.need=q("#n_need").value; st.minStu=q("#n_minstu").value; const ptb=st.tierBy; st.tierBy=q("#n_tby").value; st.cut=q("#n_cut").value===""?(st.tierBy==="students"?2:3):+q("#n_cut").value; if(ptb!==st.tierBy&&(st.cut===3||st.cut===2)){ st.cut=st.tierBy==="students"?2:3; q("#n_cut").value=st.cut; } st.small=+q("#n_small").value||0; st.big=+q("#n_big").value||0;
      st.total=q("#n_total").value; st.count=q("#n_count").value; st.by=q("#n_by").value; st.missedFirst=q("#n_missed").checked;
      st.caseTypes=[...s.querySelectorAll("#n_ct input:checked")].map(i=>i.value);
      if(prevType!==st.typeId){ const t=T.get(st.typeId); st.per=t.amount||1; st.caseTypes=[...(t.caseTypes||[])]; st.removed.clear(); st.added=[]; st.values={}; put(); } };
    put();
    let tm=null; s.addEventListener("input",e=>{ if(e.target.closest("#n_res")) return; clearTimeout(tm); tm=setTimeout(()=>{ read(); draw(); },150); });
    // Text boxes already redraw on "input"; redrawing again on their "change" (fired on blur) would swap out the button being clicked.
    s.addEventListener("change",e=>{ if(e.target.closest("#n_res")||/^(text|number|search|month)$/.test(e.target.type)) return; read(); draw(); });
    let plan=null;
    function compute(){
      const t=T.get(st.typeId), basis=st.mode==="group"?{ mode:"group", per:st.per, every:st.every, round:st.round, ...(st.gby==="students"?{ tierBy:"students" }:{}) }:{mode:st.mode, per:st.per, cut:st.cut, small:st.small, big:st.big, ...(st.mode==="tiers"&&st.tierBy==="students"?{ tierBy:"students" }:{})};
      const c=candidates(t,{month:st.month, week:+st.week||null, dow:st.dow, cooldown:st.cooldown, caseTypes:st.caseTypes, tag:st.tag, fromBatch:st.fromBatch, onlyLeft:st.onlyLeft, need:st.need, minStu:+st.minStu||0});
      const sorted=sortPool(c.pool.filter(x=>!st.removed.has(x.b.id)&&!st.added.includes(x.b.id)), st.by, st.missedFirst, GROUPS());
      const r=planShares(sorted, basis, { total:st.total===""?null:+st.total, count:st.count===""?null:+st.count });
      const added=st.added.map(id=>B.get(id)).filter(Boolean).map(b=>{ const stu=studentsOf(b); return {b, lm:lastByType(t.id).get(b.id), fam:famSize(b), students:stu.n, stuSrc:stu.src, value:shareFor(basis,famSize(b),stu.n), manual:true}; });
      const seen=new Set(), picked=[...r.picked, ...added].filter(x=>!seen.has(x.b.id)&&seen.add(x.b.id)).map(x=>({...x, value:st.values[x.b.id]??x.value}));
      return { t, basis, c, r, picked, all:c.pool.length };
    }
    function draw(){
      plan=compute(); const { t, c, r, picked }=plan, u=esc(t.unit), su=stuPlan(st,t);
      q("#n_minstuL").hidden=!(su||st.need==="students");
      const used=picked.reduce((a,x)=>a+(+x.value||0),0), mem=picked.reduce((a,x)=>a+(x.fam||1),0), stu=picked.reduce((a,x)=>a+(+x.students||0),0);
      const noSize=picked.filter(x=>!x.fam).length, need=c.pool.reduce((a,x)=>a+shareFor(plan.basis,famSize(x.b),x.students),0);
      const sizes=[1,2,3,4,5,6].map(n=>c.pool.filter(x=>n<6?famSize(x.b)===n:famSize(x.b)>=6).length), unknown=c.pool.filter(x=>!famSize(x.b)).length;
      const rule=`الترتيب: ${st.missedFirst?"اللي ماجاش يستلم المرة اللي فاتت، بعدين ":""}${PRIORITY[st.by]}${st.by==="score"?" (ولو الدرجة زي بعض: الأسرة الأكبر)":""}.`;
      q("#n_res").innerHTML=`
        <div class="plan">
          <div class="plan-big"><div><span>هتكفي</span><strong>${num(picked.length)}</strong><small>أسرة</small></div><div><span>يعني</span><strong>${num(mem)}</strong><small>فرد</small></div>${su?`<div><span>منهم</span><strong>${num(stu)}</strong><small>طالب</small></div>`:""}<div><span>المطلوب</span><strong>${num(Math.round(used*100)/100)}</strong><small>${u}</small></div>${st.total!==""?`<div class="${+st.total-used<0?"neg":""}"><span>يفضل</span><strong>${num(Math.round((+st.total-used)*100)/100)}</strong><small>${u}</small></div>`:""}</div>
          <p>المؤهلين <b>${num(c.pool.length)}</b> أسرة${st.total!==""||st.count!==""?` — لو كلهم هيحتاجوا ${num(Math.round(need*100)/100)} ${u}`:""}.${r.rest.length?` <b>${num(r.rest.length)}</b> أسرة مش هيلحقوا المرة دي.`:""}${c.excluded.length?` واتستبعد ${num(c.excluded.length)} (تحت).`:""}${r.zero?.length?` <b>${num(r.zero.length)}</b> أسرة مالهاش طلاب فمش هتاخد حاجة بالطريقة دي.`:""}</p>
          <p class="sub">${esc(rule)}${noSize?` · ${num(noSize)} أسرة عدد أفرادها مش متسجل واتحسبت فرد واحد.`:""}</p>
          <table class="sizes"><thead><tr><th>عدد الأفراد</th>${["1","2","3","4","5","6+"].map(x=>`<th>${x}</th>`).join("")}${unknown?"<th>مش متسجل</th>":""}</tr></thead><tbody><tr><td>عدد الأسر</td>${sizes.map(n=>`<td>${num(n)}</td>`).join("")}${unknown?`<td>${num(unknown)}</td>`:""}</tr></tbody></table>
        </div>
        <input type="search" id="n_add" placeholder="ضيف حالة بإيدك بالاسم أو الرقم"><div id="n_sugg" style="margin-top:8px"></div>
        <div class="tbl"><table><thead><tr><th>م</th><th>الاسم</th><th>ليه هنا</th><th>أفراد</th>${su?"<th>طلاب</th>":""}<th>${u}</th><th></th></tr></thead><tbody>
        ${picked.map((x,i)=>`<tr><td class="n">${i+1}</td><td>${esc(x.b.name)}<div class="sub">${esc(x.b.code)}</div></td><td class="why">${x.manual?"إضافة بإيدك · ":""}${esc(whyLine(x,t,su))}</td><td class="n">${x.fam||"؟"}</td>${su?`<td class="n">${x.stuSrc==="none"?"؟":x.students}</td>`:""}
          <td><input type="number" step="any" data-v="${x.b.id}" value="${x.value}" class="mini" aria-label="الكمية"></td><td><button class="btn sm danger" data-rm="${x.b.id}" aria-label="شيل">×</button></td></tr>`).join("")||`<tr><td colspan="7" class="empty">مفيش حد — غيّر الشروط اللي فوق</td></tr>`}
        </tbody></table></div>
        ${r.rest.length?`<button class="btn sm" id="n_restT" style="margin-top:10px">${st.showRest?"اخفي":"اعرض"} اللي مش هيلحقوا (${num(r.rest.length)})</button>${st.showRest?`<div class="list" style="margin-top:8px">${r.rest.map(x=>`<div class="item"><span class="code">${esc(x.b.code)}</span><span class="grow">${esc(x.b.name)}<br><span class="sub">${esc(whyLine({...x,fam:famSize(x.b)},t,su))} · نصيبها ${num(x.value)} ${u}</span></span><button class="btn sm" data-addr="${x.b.id}">ضيف</button></div>`).join("")}</div>`:""}`:""}
        ${c.excluded.length?`<button class="btn sm" id="n_outT" style="margin-top:10px">${st.showOut?"اخفي":"اعرض"} المستبعدين (${num(c.excluded.length)})</button>${st.showOut?`<div class="list" style="margin-top:8px">${c.excluded.map(x=>`<div class="item"><span class="code">${esc(x.b.code)}</span><span class="grow">${esc(x.b.name)}<br><span class="sub">${esc(x.why)}</span></span><button class="btn sm" data-addr="${x.b.id}">ضيف</button></div>`).join("")}</div>`:""}`:""}
        <div class="bar" style="margin-top:16px"><button class="btn pri" id="n_save" ${picked.length?"":"disabled"}>${ic("save")}حفظ كمسودة (${num(picked.length)} أسرة)</button></div>`;
      const R=q("#n_res");
      R.querySelectorAll("[data-rm]").forEach(el=>el.onclick=()=>{ const id=el.dataset.rm, wasAdded=st.added.includes(id); st.added=st.added.filter(x=>x!==id); st.removed.add(id); draw();
        undoable(`${B.get(id)?.name||"الحالة"} اتشالت`, ()=>{ if(!R.isConnected) return false; st.removed.delete(id); if(wasAdded) st.added.push(id); draw(); }); });
      R.querySelectorAll("[data-v]").forEach(el=>el.onchange=()=>{ st.values[el.dataset.v]=+el.value||0; draw(); });
      R.querySelectorAll("[data-addr]").forEach(el=>el.onclick=()=>{ const id=el.dataset.addr; st.removed.delete(id); if(!st.added.includes(id)) st.added.push(id); draw(); });
      const rt=q("#n_restT"); if(rt) rt.onclick=()=>{ st.showRest=!st.showRest; draw(); };
      const ot=q("#n_outT"); if(ot) ot.onclick=()=>{ st.showOut=!st.showOut; draw(); };
      const add=q("#n_add"); add.oninput=()=>{
        const qq=norm(add.value); if(!qq){ q("#n_sugg").innerHTML=""; return; }
        const inIds=new Set(plan.picked.map(x=>x.b.id));
        const res=people().filter(b=>!inIds.has(b.id)&&findsCase(b,qq)).slice(0,6);
        q("#n_sugg").innerHTML=`<div class="list" style="margin-bottom:10px">${res.map(b=>`<button class="item" data-addr="${b.id}"><span class="code">${esc(fcode(b))}</span><span class="grow nm">${esc(b.name)}</span>${b.status!=="نشط"?`<span class="chip red">${esc(b.status)}</span>`:""}</button>`).join("")||`<div class="empty">لا نتائج</div>`}</div>`;
        q("#n_sugg").querySelectorAll("[data-addr]").forEach(el=>el.onclick=()=>{ const id=el.dataset.addr; st.removed.delete(id); if(!st.added.includes(id)) st.added.push(id); draw(); });
      };
      q("#n_save").onclick=async()=>{
        if([...s.querySelectorAll("[data-rp]")].some(i=>+i.value<0)){ toast("الكمية مينفعش تبقى بالسالب — صلّحها الأول"); return; }
        const sv=q("#n_save"); sv.disabled=true; sv.innerHTML=`<span class="spin"></span>`;
        const week=+st.week||null, distDate=week?weekdaysOf(st.month,st.dow)[week-1]:null;
        const title=`كشف ${t.name}${st.donor?` (${st.donor})`:""} — ${distDate?`${dayLabel(distDate)} ${st.month.slice(0,4)}`:mLabel(st.month)}`;
        const k=await run(sb.from("batches").insert({title,type_id:t.id,type_name:t.name,unit:t.unit,template:t.template,month:st.month,week,dist_date:distDate,dist_days:distDate?[distDate]:[],donor:st.donor,status:"مسودة",cooldown:st.cooldown,
          basis:{...plan.basis, total:st.total===""?null:+st.total, by:st.by, missedFirst:st.missedFirst, stu:su}, created_by:me.id}).select("id").single());
        if(!k){ sv.disabled=false; draw(); return; }
        const rows=plan.picked.map((x,i)=>toI(itemFor(x.b,+x.value||0,(x.manual?"إضافة بإيدك · ":"")+whyLine(x,t,su),!su||x.stuSrc==="none"?null:x.students),k.id,i));
        const saved=await insertItems(rows);
        await logIt("batch",k.id,`إنشاء الكشف (${saved===rows.length?rows.length:`${saved} من ${rows.length}`} أسرة · ${num(rows.reduce((a,r)=>a+r.value,0))} ${t.unit}) — ${rule}`);
        toast(saved===rows.length?"تم حفظ الكشف كمسودة ✓":partialMsg(saved,rows.length)); view="batches"; await refreshBatch(k.id); openBatch(k.id);
      };
    }
    draw();
  });
}

/* ================= batch detail ================= */
// A new draft from an old list: same aid, same families and amounts. Who comes over is decided by rules —
// each rule = case type + collected or not; a family is copied if it matches ANY rule
// (e.g. «أيتام · استلموا» + «مساعدات · ماستلموش» in the same new list).
const RECV = { all:"الكل", yes:"استلموا", no:"ماستلموش" };
const itemMatches = (it, rule) => { const b=it.bid&&B.get(it.bid);
  if(rule.type && (b?.caseType||"غير محدد")!==rule.type) return false;
  return rule.recv==="all" || (rule.recv==="yes" ? it.received : !it.received); };
// Saves a new list's rows in chunks of 500. Returns how many were saved; on a failure the caller must not claim success.
async function insertItems(rows){
  let saved=0;
  for(let i=0;i<rows.length;i+=500){ if(!await run(sb.from("batch_items").insert(rows.slice(i,i+500)))) break; saved=Math.min(rows.length,i+500); }
  return saved;
}
const partialMsg=(saved,total)=>`اتحفظ ${num(saved)} بس من ${num(total)} — النت وقف في النص. الكشف مسودة: افتحه وضيف الباقي أو أرشفه وابدأ تاني`;
// A copy never brings back a family that has since been cancelled, stopped or archived.
const copyable=it=>{ const b=it.bid&&B.get(it.bid); return !it.bid||(!!b&&!b.archivedAt&&b.status==="نشط"); };
/* Where each family on a merged list came from: the reason line «منسوخ من: A + B» (written when the list is made),
   shown as small tags next to the name with her case type — only on lists made from two or more lists. */
const SRC_PREFIX="منسوخ من: ";
// «كشف صرف وجبات مدرسية — اكتوبر 2026 مساعدات (نسخة)» → «وجبات مدرسية مساعدات»: only the month part goes, the words after it stay
const shortTitle=t=>{ const x=String(t||"").replace(/\s*\(نسخة\)/g,"").replace(/^\s*كشف\s+(صرف\s+)?/,"").replace(/\s*—\s*(\d{4}-\d{2}|[^\s\d—]+\s+\d{4}|\d{4})/,"").replace(/\s+/g," ").trim(); return x||String(t||""); };
const srcTitles=it=>String(it.reason||"").startsWith(SRC_PREFIX)?it.reason.slice(SRC_PREFIX.length).split(" + ").map(x=>x.trim()).filter(Boolean):[];
const mergedSources=k=>{ const m=new Map(); for(const it of k.items) for(const t of srcTitles(it)) m.set(t,(m.get(t)||0)+1); return m.size>1?m:null; };
const itemTags=(k,it)=>{ if(!mergedSources(k)) return ""; const ty=(it.bid&&B.get(it.bid)?.caseType)||"غير محدد", from=srcTitles(it);
  return `<span class="srctags"><span class="chip ${/أيتام/.test(ty)?"plum":/مساعدات/.test(ty)?"blue":"grey"}">${esc(ty)}</span>${from.map(t=>`<span class="chip gold">من ${esc(shortTitle(t))}</span>`).join("")}</span>`; };
const sourcesLine=k=>{ const m=mergedSources(k); if(!m) return ""; const both=k.items.filter(it=>srcTitles(it).length>1).length;
  return `<p class="sub" style="margin-top:-4px">الكشف ده مدموج: ${[...m].map(([t,n])=>`من «${esc(shortTitle(t))}» ${num(n)}`).join(" · ")}${both?` · منهم ${num(both)} أسرة كانت في أكتر من كشف`:""}</p>`; };
/* A new draft from one or more old lists (e.g. «وجبات مدرسية» + «وجبات مدرسية مساعدات»): same aid, families and amounts.
   A family that is on two of the lists comes over once (from the first list it's on). Who comes over is decided by rules —
   each rule = case type + collected or not; a family is copied if it matches ANY rule. */
function copyBatch(id){
  if(!canDraft()) return;
  const srcIds=id&&K.get(id)?[id]:[];
  let rules=[{type:"",recv:"all"}];
  const srcs=()=>srcIds.map(x=>K.get(x)).filter(Boolean);
  // every item of every chosen list, first list wins for a family on more than one
  const pool=()=>{ const seen=new Map(), out=[], dup=[];
    for(const k of srcs()) for(const it of k.items){ const key=it.bid||"c:"+it.code; if(seen.has(key)){ dup.push(it); const o=seen.get(key); if(!o.from.includes(k)) o.from.push(k); continue; }
      const o={ ...it, src:k, from:[k] }; seen.set(key,o); out.push(o); }
    return { out, dup }; };
  const types=()=>[...new Set(pool().out.map(i=>(i.bid&&B.get(i.bid)?.caseType)||"غير محدد"))].sort();
  const chosen=()=>pool().out.filter(it=>copyable(it)&&rules.some(r=>itemMatches(it,r)));
  const count=r=>pool().out.filter(it=>copyable(it)&&itemMatches(it,r)).length;
  const others=()=>batches().filter(k=>!srcIds.includes(k.id)&&!k.single);
  const drawSrc=()=>{ const ks=srcs(), units=[...new Set(ks.map(k=>k.unit))];
    return `${ks.map((k,i)=>`<div class="item"><span class="grow"><span class="nm">${esc(k.title)}</span><br><span class="sub">${mLabel(k.month)} · ${num(k.items.length)} أسرة · ${num(k.items.filter(x=>x.received).length)} استلموا${i===0&&ks.length>1?" · النوع والوحدة بتوع الكشف الجديد من الكشف ده":""}</span></span>${ks.length>1||!id?`<button class="btn sm danger" data-sx="${k.id}" aria-label="شيل الكشف">×</button>`:""}</div>`).join("")||`<div class="empty">اختار كشف من تحت</div>`}
    <div class="row" style="margin-top:8px"><select id="c_more" style="flex:1 1 220px"><option value="">+ ${ks.length?"ضم كشف تاني":"اختار الكشف"}…</option>${others().map(k=>`<option value="${k.id}">${esc(k.title)} — ${mLabel(k.month)} (${num(k.items.length)})</option>`).join("")}</select></div>
    ${units.length>1?`<div class="note">${ic("alert")} الكشوف دي وحداتها مختلفة (${units.map(esc).join(" / ")}) — الكميات هتتنقل زي ما هي، راجعها بعد النسخ.</div>`:""}`; };
  const drawRules=()=>{ const { out, dup } = pool(), gone=out.filter(it=>!copyable(it)).length;
    return `${rules.map((r,i)=>`<div class="rule"><span class="sub">${i?"أو":"اللي"}</span>
      <select data-rt="${i}" aria-label="نوع الحالة"><option value="">كل الأنواع</option>${types().map(t=>`<option ${r.type===t?"selected":""}>${esc(t)}</option>`).join("")}</select>
      <select data-rr="${i}" aria-label="الاستلام">${Object.entries(RECV).map(([v,l])=>`<option value="${v}" ${r.recv===v?"selected":""}>${l}</option>`).join("")}</select>
      <span class="chip">${num(count(r))}</span>${rules.length>1?`<button class="btn sm danger" data-rx="${i}" aria-label="شيل القاعدة">×</button>`:""}</div>`).join("")}
    <button class="btn sm" id="c_addr">${ic("plus")}قاعدة تانية (أو)</button>
    <div class="note green" style="margin-top:10px">هيتنسخ <b>${num(chosen().length)}</b> أسرة${srcs().length>1?` من ${num(srcs().length)} كشوف`:` من ${num(out.length)}`}${dup.length?` · ${num(dup.length)} أسرة موجودة في أكتر من كشف اتحسبت مرة واحدة`:""}${gone?` · ${num(gone)} مش هيتنسخوا لأنهم بقوا ملغي أو موقوف أو في الأرشيف`:""}</div>`; };
  const defTitle=()=>{ const ks=srcs(); return ks.length>1?ks.map(k=>k.title.replace(/\s*\(نسخة\)$/,"")).join(" + "):ks[0]?`${ks[0].title.replace(/\s*\(نسخة\)$/,"")} (نسخة)`:""; };
  let titleTouched=false;
  sheet(id?"نسخة جديدة من الكشف":"كشف جديد من كشوف قديمة",`
    <p class="sub" style="margin-top:0">الكشف الجديد بيتعمل مسودة بنفس الأسر والكميات. تقدر تضم أكتر من كشف (مثلاً «وجبات مدرسية» + «وجبات مدرسية مساعدات»).</p>
    <h3>من كشف</h3><div id="c_src" class="list">${drawSrc()}</div>
    <label class="f">اسم الكشف الجديد<input type="text" id="c_t" value="${esc(defTitle())}"></label>
    <label class="f">عن شهر<input type="month" id="c_m" value="${curMonth}"></label>
    <h3>مين يتنسخ؟</h3><div id="c_rules">${drawRules()}</div>
    <div class="bar"><button class="btn pri" id="c_go">${ic("copy")}اعمل الكشف (مسودة)</button></div>`, s=>{
    const q=x=>s.querySelector(x);
    q("#c_t").oninput=()=>{ titleTouched=true; };
    const bindR=()=>{ q("#c_rules").innerHTML=drawRules();
      s.querySelectorAll("[data-rt]").forEach(el=>el.onchange=()=>{ rules[+el.dataset.rt].type=el.value; bindR(); });
      s.querySelectorAll("[data-rr]").forEach(el=>el.onchange=()=>{ rules[+el.dataset.rr].recv=el.value; bindR(); });
      s.querySelectorAll("[data-rx]").forEach(el=>el.onclick=()=>{ rules.splice(+el.dataset.rx,1); bindR(); });
      q("#c_addr").onclick=()=>{ rules.push({type:"",recv:"all"}); bindR(); }; };
    const bindS=()=>{ q("#c_src").innerHTML=drawSrc(); if(!titleTouched) q("#c_t").value=defTitle();
      // a rule on a case type that isn't in the lists anymore goes back to «كل الأنواع»
      rules.forEach(r=>{ if(r.type&&!types().includes(r.type)) r.type=""; });
      q("#c_more").onchange=e=>{ if(e.target.value){ srcIds.push(e.target.value); bindS(); } };
      s.querySelectorAll("[data-sx]").forEach(el=>el.onclick=()=>{ srcIds.splice(srcIds.indexOf(el.dataset.sx),1); bindS(); });
      bindR(); };
    bindS();
    q("#c_go").onclick=async()=>{
      const k=srcs()[0]; if(!k){ toast("اختار الكشف اللي هتنسخ منه"); return; }
      const src=chosen(); if(!src.length){ toast("مفيش حد مطابق للقواعد"); return; }
      q("#c_go").disabled=true; q("#c_go").innerHTML=`<span class="spin"></span>`;
      const many=srcs().length>1, title=q("#c_t").value.trim()||defTitle();
      // the quantity rule: the same one if every list has the same rule, otherwise each list's own rule (by its title)
      const rl=srcs().map(x=>ruleOnly(x.basis)), first=rl.find(Boolean);
      const basis=!many?k.basis:!first?null:rl.every(r=>r&&same(r,first))?first:{ ...first, src:Object.fromEntries(srcs().map((x,i)=>[x.title,rl[i]]).filter(([,r])=>r)) };
      const nk=await run(sb.from("batches").insert({title,type_id:k.typeId,type_name:k.typeName,unit:k.unit,template:k.template,month:q("#c_m").value||curMonth,
        donor:k.donor||"",basis,feedback:srcs().map(x=>x.feedback).find(Boolean)||null,parts:many?[]:partsOf(k),cooldown:k.cooldown??0,status:"مسودة",created_by:me.id}).select("id").single());
      if(!nk){ q("#c_go").disabled=false; q("#c_go").innerHTML=`${ic("copy")}اعمل الكشف (مسودة)`; return; }
      const rows=src.map((it,i)=>{ const b=it.bid&&B.get(it.bid), why=SRC_PREFIX+it.from.map(x=>x.title).join(" + "); return { ...toI(b?itemFor(b,it.value,why,it.students):{...it, received:false, reason:why},nk.id,i), ...(many?{}:{ extra:it.extra||{} }) }; });
      const saved=await insertItems(rows);
      const ruleText=rules.map(r=>`${r.type||"كل الأنواع"} · ${RECV[r.recv]}`).join(" أو ");
      await logIt("batch",nk.id,`${many?"من الكشوف":"نسخة من"} «${srcs().map(x=>x.title).join("» + «")}» (${saved===rows.length?rows.length:`${saved} من ${rows.length}`} أسرة: ${ruleText})`);
      toast(saved===rows.length?"اتعمل الكشف ✓":partialMsg(saved,rows.length)); view="batches"; await refreshBatch(nk.id); openBatch(nk.id);
    };
  });
}
// Rename a list, change its donor, and tick the days it's given on (any weekday, this month and the next).
function editBatch(id){
  const k=K.get(id); if(!k||!canEditList(k)) return;
  const [y,m]=k.month.split("-").map(Number), next=`${m===12?y+1:y}-${String(m===12?1:m+1).padStart(2,"0")}`;
  let dow=k.days?.length?new Date(k.days[0]+"T00:00:00Z").getUTCDay():6, days=new Set(k.days||[]);
  const autoTitle=()=>{ const ds=[...days].sort(), d=q_("#e_d").value.trim(); return `كشف ${k.typeName}${d?` (${d})`:""} — ${ds.length?`${daysText(ds)} ${ds[ds.length-1].slice(0,4)}`:mLabel(k.month)}`; };
  let q_=()=>null;
  const groups=ruleGroups(k);
  const dayBoxes=()=>[k.month,next].map(mo=>`<div class="sub" style="margin-top:6px">${mLabel(mo)}</div><div class="checks">${weekdaysOf(mo,dow).map(d=>`<label><input type="checkbox" value="${d}" ${days.has(d)?"checked":""}> ${dayLabel(d)}</label>`).join("")}</div>`).join("");
  sheet("تعديل الكشف",`
    <label class="f">اسم الكشف<input type="text" id="e_t" value="${esc(k.title)}"></label>
    <div class="bar" style="margin-top:-4px"><button class="btn sm" id="e_auto">${ic("refresh")}اسم تلقائي من الأيام</button></div>
    <label class="f">الجهة المتبرعة<input type="text" id="e_d" value="${esc(k.donor||"")}" list="e_dl"><datalist id="e_dl">${DONORS.map(d=>`<option value="${esc(d)}">`).join("")}</datalist></label>
    <label class="f">يوم التوزيع<select id="e_dow">${DAYS.map((d,i)=>`<option value="${i}" ${i===dow?"selected":""}>كل ${d}</option>`).join("")}</select></label>
    <div class="sub">الكشف شغال في الأيام دي (علّم عليهم):</div><div id="e_days">${dayBoxes()}</div>
    <h3>خانة التعليقات</h3>
    <label class="chk"><input type="checkbox" id="e_fb" ${k.feedback?"checked":""}> ضيف خانة في الكشف تتطبع فاضية وتتكتب فيها، وبعدين تترفع في الكشف</label>
    <label class="f" id="e_fbl" ${k.feedback?"":"hidden"}>اسم الخانة<input type="text" id="e_fbt" value="${esc(k.feedback||"التعليقات")}" placeholder="مثال: التعليقات، رأي الأسرة، ملاحظات"></label>
    <h3>حساب الكمية</h3>
    <p class="sub" style="margin-top:0">${groups.length>1?"الكشف ده مدموج: كل كشف ليه قاعدته، والأسرة بتتحسب بقاعدة الكشف اللي جاية منه.":"لما تغيّر عدد أفراد أسرة في الكشف، الكمية بتتحسب بالقاعدة دي."}</p>
    ${groups.map(([t,r],i)=>ruleEditorHTML(k,i,t,r)).join("")}
    <label class="chk"><input type="checkbox" id="e_recalc"> احسب كميات كل الأسر اللي لسه ما استلمتش من جديد بالقاعدة</label>
    <div class="bar"><button class="btn pri" id="e_s">${ic("save")}حفظ</button></div>`, s=>{
    q_=x=>s.querySelector(x);
    const readDays=()=>{ s.querySelectorAll("#e_days input").forEach(i=>i.checked?days.add(i.value):days.delete(i.value)); };
    s.querySelector("#e_days").onchange=readDays;
    q_("#e_dow").onchange=e=>{ readDays(); dow=+e.target.value; q_("#e_days").innerHTML=dayBoxes(); };
    q_("#e_auto").onclick=()=>{ readDays(); q_("#e_t").value=autoTitle(); };
    q_("#e_fb").onchange=e=>{ q_("#e_fbl").hidden=!e.target.checked; };
    bindRuleBoxes(s);
    q_("#e_s").onclick=async()=>{
      readDays(); const ds=[...days].sort(), title=q_("#e_t").value.trim()||autoTitle();
      const basis=basisFrom(k, s, groups);
      const ruleChanged=!same(ruleOnly(k.basis)&&{ ...ruleOnly(k.basis), src:k.basis.src }, basis&&ruleOnly(basis)&&{ ...ruleOnly(basis), src:basis.src });
      q_("#e_s").disabled=true;
      if(!await run(sb.from("batches").update({title, donor:q_("#e_d").value.trim(), dist_days:ds, dist_date:ds[0]||null, basis, feedback:q_("#e_fb").checked?(q_("#e_fbt").value.trim()||"التعليقات"):null}).eq("id",id))){ q_("#e_s").disabled=false; return; }
      await logIt("batch",id,`تعديل الكشف: ${title}${ds.length?` · الأيام: ${daysText(ds)}`:""}${ruleChanged?` · القاعدة: ${basis?basisText({ ...k, basis })||"بالإيد":"بالإيد"}`:""}`);
      let msg="اتحفظ ✓";
      if(q_("#e_recalc").checked&&basis){ const r=await recalcList(id, basis, false); msg=r.failed?`اتحفظ، بس الكميات اتحسبت لـ ${num(r.done)} بس من ${num(r.total)} — ${errMsg(r.failed,"batch","recalc")}`:`اتحفظ ✓ — اتحسبت كميات ${num(r.done)} أسرة`; }
      toast(msg); await refreshBatch(id); openBatch(id);
    };
  });
}
/* ---------- quantity rule editor (used on top of the list and in «تعديل») ---------- */
const RULE_MODES=[["","بالإيد (كل أسرة تكتب كميتها)"],["fixed","كمية ثابتة لكل أسرة"],["member","لكل فرد"],["student","لكل طالب"],["group","لكل عدد معيّن (مثلاً كل فردين = 2)"],["tiers","شرايح: لحد عدد معيّن كمية، وأكتر كمية تانية"]];
// one rule for the list, or one per source list on a merged list: [[source title or "", rule]]
const ruleGroups=(k,split=true)=>{ const titles=mergedSources(k)?[...mergedSources(k).keys()]:[];
  if(titles.length>1&&!split) return [["",ruleOnly(k.basis)||Object.values(k.basis?.src||{})[0]||null]];
  return titles.length>1?titles.map(t=>[t,k.basis?.src?.[t]||(!k.basis?.src&&k.basis?.mode?ruleOnly(k.basis):null)]):[["",ruleOnly(k.basis)]]; };
const ruleEditorHTML=(k,i,t,r)=>{ r=r||{}; const m=r.mode||"";
  return `<div class="rulebox" data-rg="${i}">${t?`<div class="sub"><b>من «${esc(shortTitle(t))}»</b></div>`:""}
    <div class="grid2"><label class="f">الكمية بتتحسب إزاي<select data-rm2="${i}">${RULE_MODES.map(([v,l])=>`<option value="${v}" ${m===v?"selected":""}>${l}</option>`).join("")}</select></label>
    <label class="f" data-show="group" ${m==="group"?"":"hidden"}>لكل كام<input type="number" min="1" data-rp="every" value="${r.every??2}"></label>
    <label class="f" data-show="fixed member student group" ${["fixed","member","student","group"].includes(m)?"":"hidden"}><span data-perl>${perWord(m)}</span> (${esc(k.unit)})<input type="number" min="0" step="any" data-rp="per" value="${r.per??""}"></label>
    <label class="f" data-show="group" ${m==="group"?"":"hidden"}>الباقي (لو العدد مش بيقسم)<select data-rnd><option value="up" ${r.round!=="down"?"selected":""}>يتحسب مجموعة كاملة (3 أفراد = مجموعتين)</option><option value="down" ${r.round==="down"?"selected":""}>مايتحسبش (3 أفراد = مجموعة واحدة)</option></select></label>
    <label class="f" data-show="tiers group" ${m==="tiers"||m==="group"?"":"hidden"}>على حسب<select data-tby><option value="family" ${r.tierBy!=="students"?"selected":""}>عدد أفراد الأسرة</option><option value="students" ${r.tierBy==="students"?"selected":""}>عدد الطلاب</option></select></label>
    <label class="f" data-show="tiers" ${m==="tiers"?"":"hidden"}><span data-tw>${tierWords(r.tierBy).upTo}</span><input type="number" min="0" data-rp="cut" value="${r.cut??(r.tierBy==="students"?2:3)}"></label>
    <label class="f" data-show="tiers" ${m==="tiers"?"":"hidden"}><span data-tw2>${tierWords(r.tierBy).small}</span> (${esc(k.unit)})<input type="number" min="0" step="any" data-rp="small" value="${r.small??""}"></label>
    <label class="f" data-show="tiers" ${m==="tiers"?"":"hidden"}><span data-tw3>${tierWords(r.tierBy).big}</span> (${esc(k.unit)})<input type="number" min="0" step="any" data-rp="big" value="${r.big??""}"></label></div>
    <div data-lvbox ${m==="student"||((m==="tiers"||m==="group")&&r.tierBy==="students")?"":"hidden"}><div class="sub">مين يتحسب طالب (من المراحل المكتوبة في ملف كل حالة):</div>
      <div class="checks">${STU_LEVELS.map(l=>`<label><input type="checkbox" data-lv="${l}" ${(r.levels||(m==="student"?STU_LEVELS:DEF_LEVELS(k))).includes(l)?"checked":""}> ${l}</label>`).join("")}</div></div></div>`; };
const perWord=m=>m==="member"?"لكل فرد":m==="student"?"لكل طالب":m==="group"?"الكمية لكل مجموعة":"لكل أسرة";
// words for the two tiers: «لحد كام فرد» / «لحد كام طالب»
const tierWords=by=>by==="students"?{ upTo:"لحد كام طالب (العدد ده أو أقل)", small:"الكمية لو الطلاب العدد ده أو أقل", big:"الكمية لو أكتر" }:{ upTo:"الأسرة الصغيرة لحد كام فرد", small:"كمية الأسرة الصغيرة", big:"كمية الأسرة الكبيرة" };
// school meals: school children only; anything else: every stage
const DEF_LEVELS=k=>stuType(k.typeId,k.typeName)?["ابتدائي","إعدادي","ثانوي"]:STU_LEVELS;
const bindRuleBoxes=root=>root.querySelectorAll(".rulebox").forEach(box=>{ const sel=box.querySelector("[data-rm2]"), tby=box.querySelector("[data-tby]");
  const sync=()=>{ const m=sel.value, st=tby?.value==="students";
    box.querySelectorAll("[data-show]").forEach(f=>f.hidden=!f.dataset.show.split(" ").includes(m));
    const pl=box.querySelector("[data-perl]"); if(pl) pl.textContent=perWord(m);
    const lv=box.querySelector("[data-lvbox]"); if(lv) lv.hidden=!(m==="student"||((m==="tiers"||m==="group")&&st));
    const w=tierWords(st?"students":"family"); box.querySelector("[data-tw]").textContent=w.upTo; box.querySelector("[data-tw2]").textContent=w.small; box.querySelector("[data-tw3]").textContent=w.big; };
  sel.onchange=sync; if(tby) tby.onchange=()=>{ const c=box.querySelector('[data-rp="cut"]'); if(c&&(c.value==="3"||c.value==="2")) c.value=tby.value==="students"?"2":"3"; sync(); }; });
const readRuleBox=box=>{ const m=box.querySelector("[data-rm2]").value; if(!m) return null; const g=x=>{ const v=box.querySelector(`[data-rp="${x}"]`).value; return v===""||isNaN(+v)?null:Math.max(0,+v); };   // a quantity is never below zero
  const lv=[...box.querySelectorAll("[data-lv]:checked")].map(x=>x.dataset.lv);
  const lvs=lv.length&&lv.length<STU_LEVELS.length?{ levels:lv }:{}, tst=(m==="tiers"||m==="group")&&box.querySelector("[data-tby]")?.value==="students";
  if(m==="group") return { mode:m, every:Math.max(1,g("every")||1), per:g("per")||0, round:box.querySelector("[data-rnd]").value, ...(tst?{ tierBy:"students", stu:true, ...lvs }:{}) };
  return m==="tiers"?{ mode:m, cut:g("cut")??(tst?2:3), small:g("small")||0, big:g("big")||0, ...(tst?{ tierBy:"students", stu:true, ...lvs }:{}) }:{ mode:m, per:g("per")||0, ...(m==="student"?{ stu:true, ...lvs }:{}) }; };
// the new basis from the boxes; budget / priority settings of the list stay as they were
const basisFrom=(k,root,groups)=>{ const read=[...root.querySelectorAll(".rulebox")].map((box,i)=>[groups[i][0],readRuleBox(box)]);
  const keep=Object.fromEntries(Object.entries(k.basis||{}).filter(([x])=>!RULE_KEYS.includes(x)&&x!=="src")), first=read.map(([,r])=>r).find(Boolean);
  return !first?(Object.keys(keep).length?keep:null):read.length>1?{ ...keep, ...first, src:Object.fromEntries(read.filter(([,r])=>r)) }:{ ...keep, ...first }; };
/* Work out every not-yet-received family's amount again by the rule. fromCases: also take the family size (and
   students) fresh from each case file first. Only rows that change are written. Returns { done, total, failed }. */
/* ---------- more than one handout in the same list ----------
   A list can carry other handouts beside its main one (e.g. bags + oil + a meal for every 2): each «part» has a name, a unit
   and its own quantity rule; every family's amounts are kept in batch_items.extra { part key → amount }. One «استلم» covers all. */
const partsOf = k => Array.isArray(k?.parts) ? k.parts.filter(p=>p&&p.key&&p.name) : [];
const partVal = (it,p) => +((it.extra||{})[p.key]) || 0;
const partUnit = p => p.unit && p.unit !== p.name ? p.unit : "";   // «وجبة (وجبة)» is just «وجبة»
const partHead = p => `${p.name}${partUnit(p)?` (${partUnit(p)})`:""}`;
const partsText = (k,it) => partsOf(k).map(p=>`${num(partVal(it,p))} ${partUnit(p)} ${p.name}`.replace(/\s+/g," ").trim()).join(" · ");
const ruleByStu = r => !!r && (r.mode==="student" || ((r.mode==="tiers"||r.mode==="group") && r.tierBy==="students"));
async function recalcParts(id, parts, fromCases){
  const k=K.get(id), upd=[], noKids=[], anyStu=parts.some(p=>ruleByStu(p.rule)), lv=parts.find(p=>ruleByStu(p.rule))?.rule?.levels||null;
  for(const it of k.items){ if(it.received) continue; const b=it.bid&&B.get(it.bid), row={}, extra={};
    let fam=it.familySize, stu=it.students;
    if(fromCases&&b){ const f=famSize(b)||null; if(f!==(+it.familySize||null)){ row.family_size=f; fam=f; } }
    if(b&&((anyStu&&it.students==null)||fromCases)){ const st=studentsOf(b, lv); if(st.src==="file"){ if(st.n!==it.students){ row.students=st.n; stu=st.n; } } else if(anyStu&&it.students==null) noKids.push(it.name); }
    for(const p of parts){ if(!p.rule) continue; const v=shareFor(p.rule,fam,stu); if(partVal(it,p)!==v||!(p.key in (it.extra||{}))) extra[p.key]=v; }
    if(Object.keys(extra).length) row.extra=extra;
    if(Object.keys(row).length) upd.push([it,row]); }
  let done=0, failed=null;
  for(let i=0;i<upd.length;i+=100){ const part=upd.slice(i,i+100), { data, error } = await sb.rpc("set_item_counts", { rows:part.map(([it,row])=>({ id:it.id, ...row })) }); if(error){ failed=error; break; } done+=data||0; }
  if(done) await logIt("batch",id,`حساب التوزيعات التانية (${parts.map(p=>p.name).join("، ")}): ${done} أسرة`);
  return { done, total:upd.length, failed, noKids };
}
async function recalcList(id, basis, fromCases){
  const k=K.get(id), nk={ ...k, basis }, upd=[];
  const noKids=[];
  for(const it of k.items){ if(it.received) continue; const b=it.bid&&B.get(it.bid), row={}, r=ruleOf(nk,it);
    let fam=it.familySize, stu=it.students;
    if(fromCases&&b){ const f=famSize(b)||null; if(f!==(+it.familySize||null)){ row.family_size=f; fam=f; } }
    // «لكل طالب»: a family with no students count yet gets it from the children on her case file (by the stages this
    // rule counts); a count someone typed is kept — unless «حدّث من ملفات الحالات» is ticked
    const byStu=r&&(r.mode==="student"||((r.mode==="tiers"||r.mode==="group")&&r.tierBy==="students"));
    if(b&&((byStu&&it.students==null)||fromCases)){ const st=studentsOf(b, r?.levels||null);
      if(st.src==="file"){ if(st.n!==it.students){ row.students=st.n; stu=st.n; } } else if(byStu&&it.students==null) noKids.push(it.name); }
    if(r){ const v=shareFor(r,fam,stu); if(+it.value!==v) row.value=v; }
    if(Object.keys(row).length) upd.push([it,row]); }
  let done=0, failed=null;
  for(let i=0;i<upd.length;i+=100){ const part=upd.slice(i,i+100), { data, error } = await sb.rpc("set_item_counts", { rows:part.map(([it,row])=>({ id:it.id, ...row })) }); if(error){ failed=error; break; } done+=data||0; }
  if(done) await logIt("batch",id,`إعادة حساب ${fromCases?"الأعداد والكميات":"الكميات"}: ${done} أسرة`);
  return { done, total:upd.length, failed, noKids };
}
/* A list's quantity rule (basis): mode + numbers. A list made from several lists keeps each source's own rule in
   basis.src {source title → rule}, so a family's amount is always worked out by the rule of the list she came from. */
const RULE_KEYS=["mode","per","cut","small","big","stu","levels","tierBy","every","round"];
const ruleOnly=b=>b&&b.mode?Object.fromEntries(RULE_KEYS.filter(x=>b[x]!=null&&b[x]!=="").map(x=>[x,b[x]])):null;
const ruleOf=(k,it)=>{ const b=k.basis; if(!b) return null; if(b.src){ const t=srcTitles(it)[0]; if(t&&b.src[t]) return b.src[t]; } return b.mode?b:null; };
const ruleHow=(b,u)=>b.mode==="group"?`${num(b.per)} ${u} لكل ${num(b.every)} ${b.tierBy==="students"?"طلاب":"أفراد"}${b.round==="down"?" (الباقي مايتحسبش)":""}${b.tierBy==="students"&&b.levels?` (${b.levels.join("، ")})`:""}`:b.mode==="student"?`${num(b.per)} ${u} لكل طالب${b.levels?` (${b.levels.join("، ")})`:""}`:b.mode==="member"?`${num(b.per)} ${u} لكل فرد`:b.mode==="tiers"?(b.tierBy==="students"?`لحد ${b.cut} طالب ${num(b.small)} ${u}، وأكتر ${num(b.big)} ${u}${b.levels?` (${b.levels.join("، ")})`:""}`:`لحد ${b.cut} أفراد ${num(b.small)} ${u}، وأكتر ${num(b.big)} ${u}`):b.mode==="fixed"?`${num(b.per)} ${u} لكل أسرة`:"";
function basisText(k){
  const b=k.basis||{}, u=k.unit;
  const how=b.src?Object.entries(b.src).map(([t,r])=>`من «${shortTitle(t)}» ${ruleHow(r,u)}`).join("، "):ruleHow(b,u);
  return [how&&"النصيب: "+how, b.total!=null&&b.total!==undefined?`من ${num(b.total)} ${u} متاحين`:"", b.by&&"الأولوية: "+(b.missedFirst?"اللي ماجاش المرة اللي فاتت، بعدين ":"")+(PRIORITY[b.by]||"")].filter(Boolean).join(" · ");
}
/* ---------- feedback ----------
   An optional extra column on a list (its title is batches.feedback, e.g. «Feedback» or «رأي الأسرة»): printed empty
   to be filled by hand at the table, then typed in next to each name or uploaded back from the Excel file. */
const fbOn = k => !!k.feedback;
async function saveFeedback(id, rows){   // rows: [{ id: item id, text }]
  const { data, error } = await sb.rpc("set_feedback", { rows });
  if(error&&offlineErr(error)){ enqueue({ kind:"items", fn:"set_feedback", key:"fb:"+id, merge:true, args:{ rows }, id, label:K.get(id)?.title||"" }); overlayOutbox(); changed(); return rows.length; }
  if(error){ toast(`ماتحفظش — ${errMsg(error,"batch","feedback")}`); return 0; }
  logCache.delete("batch"+id); await refreshBatch(id); return data||0;
}
async function feedbackFromExcel(id, files){
  try{ if(!window.XLSX){ toast("بنجهّز قراية الإكسيل…"); await loadXlsx(); } }catch(e){ toast("مقدرناش نقرا الإكسيل — جرّب تاني"); return; }
  const k=K.get(id), label=norm(k.feedback), byCode=new Map(k.items.map(i=>[String(i.code).replace(/^0+/,""),i])), byNid=new Map(k.items.filter(i=>i.nationalId).map(i=>[latinDigits(i.nationalId),i])), byName=new Map(k.items.map(i=>[norm(i.name),i]));
  const found=new Map(); let rowsRead=0; const notMatched=[];
  for(const f of files){
    let wb; try{ wb=/\.csv$/i.test(f.name) ? XLSX.read(await f.text(), { type:"string" }) : XLSX.read(await f.arrayBuffer(), { type:"array" }); }catch(e){ toast(`الملف «${f.name}» مش إكسيل`); continue; }
    for(const sn of wb.SheetNames){
      const rows=XLSX.utils.sheet_to_json(wb.Sheets[sn], { header:1, raw:false, defval:"" });
      // the header row: the one that has the feedback column (by its title, or «feedback» / «ملاحظات» / «رأي»)
      const hi=rows.findIndex(r=>r.some(c=>{ const t=norm(String(c)); return t&&(t===label||/feedback|ملاحظ|راي|رأي|تعليق|مقترح/i.test(t)); })); if(hi<0) continue;
      const h=rows[hi].map(c=>norm(String(c))), col=re=>h.findIndex(t=>re.test(t));
      const fc=h.findIndex(t=>t===label)>=0?h.findIndex(t=>t===label):col(/feedback|ملاحظ|راي|رأي|تعليق|مقترح/i), cc=col(/رقم الحاله|رقم الحالة|الكود|^كود/), nc=col(/القومي/), mc=col(/^الاسم|اسم/);
      for(const r of rows.slice(hi+1)){ const text=String(r[fc]??"").trim(); if(!text) continue; rowsRead++;
        const it=(cc>=0&&byCode.get(latinDigits(String(r[cc])).replace(/^0+/,"").trim()))||(nc>=0&&byNid.get(latinDigits(String(r[nc])).trim()))||(mc>=0&&byName.get(norm(String(r[mc]))));
        if(it) found.set(it.id,{ it, text }); else notMatched.push({ name:String(r[mc]??r[cc]??"").trim(), text }); }
    }
  }
  const list=[...found.values()], changed_=list.filter(x=>x.text!==(x.it.feedback||""));
  sheet(`رفع «${k.feedback}» — ${k.title}`,`
    <div class="note">${ic("info")} <span>${rowsRead?`لقينا <b>${num(rowsRead)}</b> سطر فيه «${esc(k.feedback)}». <b>${num(list.length)}</b> اتعرفوا في الكشف${changed_.length!==list.length?` (${num(list.length-changed_.length)} زي ما هم)`:""}${notMatched.length?` · <b>${num(notMatched.length)}</b> مش لاقيينهم في الكشف`:""}.`:`مالقيناش عمود «${esc(k.feedback)}» في الملف. اطبع الكشف «Excel» من هنا واكتب في العمود ده، أو سمّي العمود «${esc(k.feedback)}».`}</span></div>
    ${changed_.length?`<div class="bar"><button class="btn pri" id="fx_go">${ic("save")}سجّل ${num(changed_.length)}</button></div>
    <div class="list">${changed_.map(x=>`<div class="item"><span class="code">${esc(x.it.code)}</span><span class="grow"><span class="nm">${esc(x.it.name)}</span><br><span class="sub">${esc(x.text)}</span>${x.it.feedback?`<br><span class="why">كان: ${esc(x.it.feedback)}</span>`:""}</span></div>`).join("")}</div>`:""}
    ${notMatched.length?`<h3>مش في الكشف (${num(notMatched.length)})</h3><div class="list">${notMatched.map(x=>`<div class="item"><span class="grow"><span class="nm">${esc(x.name||"؟")}</span><br><span class="sub">${esc(x.text)}</span></span></div>`).join("")}</div>`:""}`, s=>{
    const go=s.querySelector("#fx_go"); if(!go) return;
    go.onclick=async()=>{ go.disabled=true; go.innerHTML=`<span class="spin"></span>`;
      const n=await saveFeedback(id, changed_.map(x=>({ id:x.it.id, text:x.text })));
      if(n){ toast(`اتسجل «${k.feedback}» لـ ${num(n)} أسرة ✓`); openBatch(id); } else { go.disabled=false; go.textContent="سجّل تاني"; } };
  });
}
function openBatch(id, giveMode){
  let q_="", logs=null, only="all", addQ="", addOpen=false, ruleOpen=false, ruleSplit=!!K.get(id)?.basis?.src, ruleDraft=null, enough=0, partsEdit=null, partsOpen=false, toolsOpen=null;
  // Families taken off this list (from its log), so they can be put back with one tap.
  const removedNames=k=>{ if(!logs) return []; const inIt=new Set(k.items.map(i=>i.bid)), out=[];
    for(const l of logs){ const m=/^استبعاد (.+)$/.exec(l.text||""); if(!m) continue; const b=people().find(p=>p.name===m[1].trim()&&!inIt.has(p.id)); if(b&&!out.includes(b)) out.push(b); } return out; };
  const draw=()=>{
    const k=K.get(id); if(!k) return "";
    const items=k.items; const total=items.reduce((s,i)=>s+(+i.value||0),0); const rec=items.filter(i=>i.received).length; const draft=k.status==="مسودة";
    // «عندك كام؟»: walking the list in its order, who the available quantity reaches
    let reach=items.length, acc=0; if(enough>0){ reach=0; for(const it of items){ if(acc+(+it.value||0)>enough+1e-9) break; acc+=+it.value||0; reach++; } }
    const qq=norm(q_); const shown=items.map((it,i)=>({it,i})).filter(({it})=>!qq||norm(it.name).includes(qq)||String(it.code)===qq||(it.nationalId||"").includes(qq))
      .filter(({it})=>only==="all"||(only==="left"?!it.received:only==="nocall"?!it.received&&!(it.bid&&lastCall(it.bid,k.id)):true));
    const tools=canAdjust(k)||canEditList(k)||canDraft()||isMgr()||(fbOn(k)&&canRsvp());
    const members=items.reduce((a,i)=>a+(+i.familySize||1),0), hasStu=items.some(i=>i.students!=null), stuTotal=items.reduce((a,i)=>a+(+i.students||0),0);
    return `
    <div class="row" style="margin-bottom:10px">${statusChip(k.status)}<span class="sub">${mLabel(k.month)}${slotText(k)?` · ${slotText(k)}`:""}${k.donor?` · ${esc(k.donor)}`:""} · ${num(items.length)} أسرة (${num(members)} فرد${hasStu?`، ${num(stuTotal)} طالب`:""}) · ${num(total)} ${esc(k.unit)}${partsOf(k).map(p=>` + ${num(items.reduce((a,it)=>a+partVal(it,p),0))} ${esc(partUnit(p))} ${esc(p.name)}`).join("")}${!draft?` · <b>استلم ${rec} من ${items.length}</b>`:""}</span></div>
    ${k.basis&&!canAdjust(k)?`<p class="sub" style="margin-top:-4px">${esc(basisText(k))}</p>`:""}${sourcesLine(k)}
    ${enough>0?`<div class="note ${reach<items.length?"":"green"}">${ic("info")} <span class="grow">عندك <b>${num(enough)}</b> ${esc(k.unit)}: ${reach>=items.length?`بيكفّوا الكشف كله (${num(acc)}) وفاضل ${num(enough-acc)}`:`بيكفّوا أول <b>${num(reach)}</b> أسرة من ${num(items.length)} — آخر واحدة: ${reach?`${esc(items[reach-1].name)} (${esc(fcodeIt(items[reach-1]))})`:"—"}. الباقي ${num(items.length-reach)} أسرة باهتين تحت.`}</span> <button class="btn sm" id="b_enoughx">شيل</button></div>`:""}
    <div class="bar">
      ${draft&&canDraft()?`<button class="btn pri" id="b_ok">${ic("check")}اعتماد الكشف</button>`:""}
      ${k.status==="معتمد"&&isMgr()?`<button class="btn gold" id="b_paid">تم الصرف بالكامل</button>`:""}
      ${k.status==="مصروف"&&!k.settledAt&&isMgr()&&!k.single&&k.items.some(i=>i.received)?`<button class="btn" id="b_settle">${ic("cash")}سجّل الصرف في الحسابات / المخزن</button>`:""}
      <button class="btn" id="b_print">${ic("printer")}طباعة</button>${!draft&&rec&&rec<items.length?`<button class="btn" id="b_printLeft">${ic("printer")}طباعة اللي لسه (${num(items.length-rec)})</button>`:""}<button class="btn" id="b_phones">${ic("phone")}أرقام</button><button class="btn" id="b_xlsx">Excel</button>
    </div>
    ${draft?`<div class="note">${isMgr()?"دي مسودة: مش بتتحسب في سجل المساعدات والمساعدين مش شايفينها. عشان تعلّموا مين استلم اضغط «اعتماد الكشف» — بعدها بتظهر زراير «استلم» جنب كل اسم.":"دي مسودة: تقدر تعدّلها وتشيل وتضيف. لما تخلص اضغط «اعتماد الكشف» — بعدها بتظهر زراير «استلم» عشان تعلّموا مين استلم (وبعد الاعتماد التعديل للمدير بس)."}</div>`:""}
    ${tools?`<details class="tools" ${(toolsOpen??draft)?"open":""}><summary>${ic("edit")} أدوات الكشف <span class="sub">(تعديل، حساب الكمية، ترتيب، نسخة، تعليقات، رفع إكسيل…)</span></summary>`:""}
    ${canAdjust(k)?(()=>{ const groups=ruleGroups(k,ruleSplit), bt=k.basis?basisText(k).replace(/^النصيب: /,""):"";
      return `<details class="rulepanel" ${ruleOpen?"open":""}><summary>${ic("cash")} حساب الكمية: <b>${bt?esc(bt.split(" · ")[0]):"بالإيد — اختار قاعدة تحسب لوحدها"}</b></summary>
      ${mergedSources(k)?`<label class="chk"><input type="checkbox" id="rp_split" ${ruleSplit?"checked":""}> كل كشف من الكشوف المدموجة ليه قاعدة لوحده (مش قاعدة واحدة للكل)</label>`:""}
      ${groups.map(([t,r],i)=>ruleEditorHTML(k,i,t,r)).join("")}
      <label class="chk"><input type="checkbox" id="rp_fam"> هات عدد الأفراد والطلاب من ملفات الحالات (أوتوماتيك — هيكتب فوق الأعداد اللي اتكتبت في الكشف)</label>
      <div class="bar"><button class="btn pri" id="rp_go">${ic("refresh")}طبّق على كل اللي ما استلموش</button></div></details>`; })():""}
    ${canAdjust(k)?(()=>{ const pe=partsEdit||JSON.parse(JSON.stringify(partsOf(k)));
      return `<details class="rulepanel partspanel" ${partsOpen?"open":""}><summary>${ic("plus")} توزيعات تانية في نفس الكشف${partsOf(k).length?`: <b>${esc(partsOf(k).map(p=>p.name).join("، "))}</b>`:""}</summary>
      <p class="sub" style="margin-top:0">كذا توزيعة في نفس الكشف، كل واحدة بقاعدتها — مثلاً «زيت (زجاجة) 1 لكل أسرة» و«وجبة لكل فردين». كل توزيعة ليها عمود، والأسرة بتستلم كله بـ«استلم» واحدة.</p>
      ${pe.map((p,i)=>`<div class="partbox" data-pi="${i}"><div class="row" style="gap:8px;align-items:flex-end;flex-wrap:wrap">
          <label class="f" style="flex:2 1 150px">التوزيعة<input type="text" data-pn="${i}" value="${esc(p.name||"")}" placeholder="مثال: زيت"></label>
          <label class="f" style="flex:1 1 90px">الوحدة<input type="text" data-pu="${i}" value="${esc(p.unit||"")}" placeholder="زجاجة"></label>
          <button class="btn sm danger" data-px="${i}" aria-label="شيل التوزيعة">×</button></div>
        ${ruleEditorHTML({ ...k, unit:p.unit||"" }, i, "", p.rule)}</div>`).join("")}
      <div class="bar"><button class="btn sm" id="pt_add">${ic("plus")}توزيعة ${pe.length?"تانية":""}</button></div>
      ${pe.length||partsOf(k).length?`<label class="chk"><input type="checkbox" id="pt_fam"> هات عدد الأفراد والطلاب من ملفات الحالات (هيكتب فوق الأعداد اللي في الكشف)</label>
      <div class="bar"><button class="btn pri" id="pt_go">${ic("refresh")}احفظ واحسب للي ما استلموش</button></div>`:""}</details>`; })():""}
    <div class="bar">
      ${k.status==="معتمد"&&isMgr()?`<button class="btn" id="b_back">إرجاع لمسودة</button>`:""}
      ${canEditList(k)?`<button class="btn" id="b_edit">${ic("edit")}تعديل</button>`:""}${canAdjust(k)?`<button class="btn" id="b_sort">${ic("list")}ترتيب الكشف</button>`:""}${canDraft()?`<button class="btn" id="b_copy">${ic("copy")}نسخة جديدة</button>`:""}${!fbOn(k)&&canAdjust(k)?`<button class="btn" id="b_addfb">${ic("plus")}ضيف خانة التعليقات</button>`:""}${fbOn(k)&&canRsvp()?`<label class="btn" style="cursor:pointer">${ic("sheet")}رفع «${esc(k.feedback)}» (إكسيل)<input type="file" id="b_fb" accept=".xlsx,.xls,.csv" multiple hidden></label>`:""}${canEditList(k)&&k.status!=="مصروف"?`<label class="btn" style="cursor:pointer">${ic("sheet")}رفع إكسيل<input type="file" id="b_up" accept=".xlsx,.xls,.csv" multiple hidden></label><button class="btn" id="b_paper">${ic("edit")}من ورقة بخط الإيد</button>`:""}
      ${isMgr()?`<button class="btn danger" id="b_del">${ic("archive")}أرشفة</button>`:""}
    </div>${tools?"</details>":""}
    <input type="search" id="b_q" placeholder="دوّر في الكشف بالاسم أو الرقم" value="${esc(q_)}" style="margin-bottom:10px">
    ${canEditList(k)&&k.status!=="مصروف"?`<details class="addbox" ${addOpen?"open":""}><summary>${ic("plus")} ضيف حالة للكشف (أو رجّع حد اتشال)</summary>
      <input type="search" id="b_add" placeholder="اكتب الاسم أو الرقم القومي أو رقم الحالة" value="${esc(addQ)}" autocomplete="off">
      ${removedNames(k).length?`<div class="sub" style="margin:6px 0">اتشالوا من الكشف ده قبل كده:</div><div class="list">${removedNames(k).map(b=>`<div class="item"><span class="code">${esc(fcode(b))}</span><span class="grow nm">${esc(b.name)}</span><button class="btn sm" data-addb="${b.id}">${ic("undo")}رجّعها</button></div>`).join("")}</div>`:""}
      <div id="b_addRes"></div></details>`:""}
    ${!draft?`<div class="seg" role="group" aria-label="عرض">${[["all","الكل"],["left",`ماستلموش (${num(items.length-rec)})`],["nocall","ماحدش كلّمهم"]].map(([v,l])=>`<button class="${only===v?"on":""}" data-only="${v}">${l}</button>`).join("")}</div>`:""}
    ${!draft?`<div class="list">${shown.map(({it,i})=>`
      <div class="give ${it.received?"done":rowCallCls(it.bid,k.id)} ${i>=reach?"over":""}"><span class="code">${i+1}</span><span class="grow"><span class="nm">${esc(it.name)}</span>${itemTags(k,it)}<br><span class="sub">${esc(fcodeIt(it))} · ${esc(k.template==="cash"?it.nationalId:(it.familySize?it.familySize+" أفراد":""))}${hasStu&&it.students!=null?` · ${it.students} طالب`:""} · ${num(it.value)} ${esc(k.unit)}${partsOf(k).length?` · ${esc(partsText(k,it))}`:""}</span></span>
      ${!it.received&&it.bid?callCell(it.bid,it.phone||B.get(it.bid)?.phone,k.id):""}
      ${fbOn(k)?(canRsvp()?`<input type="text" class="fbin" data-fb="${it.id}" value="${esc(it.feedback||"")}" placeholder="${esc(k.feedback)}" aria-label="${esc(k.feedback)} — ${esc(it.name)}">`:it.feedback?`<span class="why">${esc(k.feedback)}: ${esc(it.feedback)}</span>`:""):""}
      ${canAdjust(k)&&!it.received?`<button class="btn sm" data-eit="${it.id}" aria-label="عدّل الأعداد — ${esc(it.name)}" title="عدّل الأفراد والكمية">${ic("edit")}</button>`:""}
      ${isMgr()&&!it.received?`<button class="btn sm danger" data-rm="${it.id}" aria-label="شيل ${esc(it.name)} من الكشف" title="شيل من الكشف">×</button>`:""}
      ${canWrite()?`${it.pending?`<small class="pend">${ic("refresh")}مستني النت</small>`:""}<button class="gb" data-rc="${it.id}" aria-pressed="${it.received}">${it.received?"استلم ✓":"استلم"}</button>`:it.received?`<span class="chip">استلم</span>`:""}</div>`).join("")||`<div class="empty">مفيش نتيجة</div>`}</div>`
    :(()=>{ const ed=canEditList(k), stu=ed||stuOn(k)||items.some(i=>i.students!=null), cell=(it,f,v,lbl)=>ed?`<input type="number" min="0" step="any" class="numin" data-ei="${it.id}" data-ef="${f}" value="${v??""}" aria-label="${lbl} — ${esc(it.name)}">`:esc(v??"");
      return `${ed?`<p class="sub" style="margin:0 0 6px">اكتب عدد الأفراد والطلاب لكل أسرة — بيتحفظ لوحده، و<b>الكمية مابتتغيرش لوحدها</b>. لما تخلص (قبل أو بعد الاعتماد) افتح «حساب الكمية» فوق واختار القاعدة ودوس «طبّق»، أو اكتب الكمية بإيدك.</p>`:""}
      <div class="tbl"><table><thead><tr><th>م</th><th>الاسم</th>${k.template==="cash"?"<th>الرقم القومي</th>":""}<th>أفراد</th>${stu?"<th>طلاب</th>":""}<th>${k.template==="cash"?"المبلغ":"الكمية"}</th>${partsOf(k).map(p=>`<th>${esc(partHead(p))}</th>`).join("")}${fbOn(k)?`<th>${esc(k.feedback)}</th>`:""}<th></th></tr></thead><tbody>
      ${shown.map(({it,i})=>`<tr class="${i>=reach?"over":""}"><td class="n">${i+1}</td><td>${esc(it.name)}${itemTags(k,it)}<div class="why">${esc(fcodeIt(it))}${mergedSources(k)?"":` · ${esc(it.reason||"")}`}</div></td>${k.template==="cash"?`<td class="n">${esc(it.nationalId)}</td>`:""}<td class="n">${cell(it,"familySize",it.familySize,"عدد الأفراد")}</td>${stu?`<td class="n">${cell(it,"students",it.students,"عدد الطلاب")}</td>`:""}<td class="n">${cell(it,"value",it.value,"الكمية")}</td>${partsOf(k).map(p=>`<td class="n">${cell(it,"x:"+p.key,(it.extra||{})[p.key]??"",p.name)}</td>`).join("")}${fbOn(k)?`<td>${canRsvp()?`<input type="text" class="fbin" data-fb="${it.id}" value="${esc(it.feedback||"")}" aria-label="${esc(k.feedback)} — ${esc(it.name)}">`:esc(it.feedback||"")}</td>`:""}<td>${ed?`<button class="btn sm danger" data-rm="${it.id}" aria-label="استبعاد">×</button>`:""}</td></tr>`).join("")}
    </tbody></table></div>`; })()}
    ${logs&&logs.length?`<h3>سجل الكشف</h3><ul class="log">${logs.slice(0,20).map(l=>`<li><b>${dLabel(l.at)}</b> — ${esc(l.text)}${l.by?` (${esc(who(l.by))})`:""}</li>`).join("")}</ul>`:""}`;
  };
  const upd=async(patch,text,okMsg)=>{ if(await run(sb.from("batches").update(patch).eq("id",id),okMsg)){ await logIt("batch",id,text); logs=await loadLog("batch",id); await refreshBatch(id); } };
  const mount=s=>{
    const q=x=>s.querySelector(x);
    printCtx=()=>{ const k=K.get(id); return k?{ html:batchHTML(k), title:k.title }:null; };
    if(q("#b_ok")) q("#b_ok").onclick=async()=>{ if(!isMgr()&&!await ask("بعد الاعتماد مش هتقدر تعدّل الأسامي أو الكميات — التعديل هيبقى للمدير بس.",{title:"اعتماد الكشف؟",ok:"اعتماد"})) return; upd({status:"معتمد",approved_at:new Date().toISOString(),approved_by:me.id},`اعتماد الكشف${isMgr()?"":` (${me.full_name||"موظف"})`}`,"اتعتمد ✓"); };
    if(q("#b_settle")) q("#b_settle").onclick=()=>settleBatch(K.get(id));
    if(q("#b_paid")) q("#b_paid").onclick=async()=>{ await upd({status:"مصروف",paid_at:new Date().toISOString()},"إغلاق الكشف — تم الصرف","تمام ✓"); await settleBatch(K.get(id)); };
    if(q("#b_back")) q("#b_back").onclick=()=>upd({status:"مسودة"},"إرجاع لمسودة");
    s.querySelectorAll("[data-only]").forEach(el=>el.onclick=()=>{ only=el.dataset.only; refreshSheet(); });
    bindCalls(s, ()=>refreshSheet());
    if(q("#b_del")) q("#b_del").onclick=async()=>{ const kk=K.get(id); if(await ask(kk.status==="مسودة"?"المسودة هتختفي من القوايم، وتفضل محفوظة في الأرشيف.":"الكشف هيختفي من القوايم، وماحدش هيتحسب إنه استلمه منه لحد ما ترجّعه.\nتلاقيه في «الإعدادات ← الأرشيف» وترجّعه في أي وقت.",{title:"أرشفة الكشف؟",ok:"أرشفة"})&&await run(sb.from("batches").update({archived_at:new Date().toISOString(),archived_by:me.id}).eq("id",id))){ await logIt("batch",id,"أرشفة الكشف"); closeSheet(); await refreshBatch(id);
      undoable(`«${kk.title}» اتأرشف`, async()=>{ if(!await run(sb.from("batches").update({archived_at:null,archived_by:null}).eq("id",id))) return false; await logIt("batch",id,"إرجاع من الأرشيف (تراجع)"); await refreshBatch(id); }); } };
    s.querySelectorAll("[data-rm]").forEach(el=>el.onclick=async()=>{ const it=K.get(id).items.find(x=>x.id===el.dataset.rm); if(K.get(id).status!=="مسودة"&&!await ask(`${it.name} هتتشال من الكشف ده.`,{title:"شيل من الكشف؟",ok:"شيل",danger:true})) return; const row={ id:it.id, ...toI(it,id,it.position), received_at:it.receivedAt||null, received_by:it.receivedBy||null };
      if(await run(sb.from("batch_items").delete().eq("id",it.id))){ await logIt("batch",id,`استبعاد ${it.name}`); logs=await loadLog("batch",id); await refreshBatch(id);
        undoable(`${it.name} اتشالت من الكشف`, async()=>{ if(!K.get(id)||K.get(id).items.some(x=>x.id===row.id||x.bid===row.beneficiary_id)) return false;
          if(!await run(sb.from("batch_items").insert(row))) return false; await logIt("batch",id,`رجوع ${it.name} (تراجع)`); logs=await loadLog("batch",id); await refreshBatch(id); }); } });
    // counts and amounts after the list is made: one family's numbers, saved on their own (never the whole list)
    const saveItem=async(it,patch)=>{ const k=K.get(id); if(!k) return false;
      const cols={ familySize:"family_size", students:"students", value:"value" }, prev={}, row={};
      for(const [f,v] of Object.entries(patch)){
        if(f.startsWith("x:")){ const key=f.slice(2), old=(it.extra||{})[key]; if(same(old??null, v)) continue; prev[f]=old??null; (row.extra||={})[key]=v??0; continue; }
        if(same(it[f]===""?null:it[f], v)) continue; prev[f]=it[f]; row[cols[f]]=v; }
      if(!Object.keys(row).length) return true;
      if(row.value!=null&&row.value<0){ toast("الكمية مينفعش تبقى بالسالب"); return false; }
      const lbl={ familySize:"الأفراد", students:"الطلاب", value:k.template==="cash"?"المبلغ":"الكمية", ...Object.fromEntries(partsOf(k).map(p=>["x:"+p.key,p.name])) };
      const logText=`تعديل ${it.name}: ${Object.keys(prev).map(f=>`${lbl[f]} ${prev[f]??"—"} ← ${patch[f]??"—"}`).join("، ")}`;
      let { data, error } = await sb.rpc("set_item_counts", { rows:[{ id:it.id, ...row }] });
      if(error&&offlineErr(error)){ enqueue({ kind:"items", fn:"set_item_counts", key:"cnt:"+it.id, merge:true, args:{ rows:[{ id:it.id, ...row }] }, id:it.id, label:it.name, logs:[{ entity:"batch", id, text:logText }] }); overlayOutbox(); changed(); refreshSheet(); return true; }
      if(error){ toast(`ماتحفظش — ${errMsg(error,"batch","edit_item")}`); refreshSheet(); return false; }
      if(!data){ toast(`${it.name} استلمت خلاص — الأعداد بتاعتها مابقتش تتعدل`); await refreshBatch(id); return false; }
      await logIt("batch",id,logText); logs=await loadLog("batch",id); await refreshBatch(id);
      undoable(`${it.name}: اتعدلت الأعداد`, ()=>{ const cur=K.get(id)?.items.find(x=>x.id===it.id); if(!cur||cur.received) return false; return saveItem(cur,prev); });
      return true; };
    // Typing a family size or students count changes only that number — never the amount by itself.
    // The amounts are worked out when you choose, from «حساب الكمية» (before or after approval), or typed by hand.
    s.querySelectorAll("[data-ei]").forEach(el=>el.onchange=()=>{ const k=K.get(id), it=k?.items.find(x=>x.id===el.dataset.ei); if(!it) return;
      const v=el.value===""?(el.dataset.ef==="value"||el.dataset.ef.startsWith("x:")?0:null):+el.value; if(v!=null&&(isNaN(v)||v<0)){ toast("اكتب رقم صحيح (صفر أو أكتر)"); el.value=it[el.dataset.ef]??""; return; }
      saveItem(it, { [el.dataset.ef]:v }); });
    s.querySelectorAll("[data-eit]").forEach(el=>el.onclick=async()=>{ const k=K.get(id), it=k?.items.find(x=>x.id===el.dataset.eit); if(!it) return;
      const stu=true, w=document.createElement("div"); w.className="ask-scrim";
      w.innerHTML=`<div class="ask" role="dialog" aria-modal="true" aria-labelledby="eiT"><h2 id="eiT">${esc(it.name)}</h2>
        <div class="grid2"><label class="f">عدد الأفراد<input type="number" min="0" id="ei_f" value="${esc(it.familySize??"")}"></label>${stu?`<label class="f">عدد الطلاب<input type="number" min="0" id="ei_s" value="${esc(it.students??"")}"></label>`:""}
        <label class="f">${k.template==="cash"?"المبلغ":"الكمية"} (${esc(k.unit)})<input type="number" min="0" step="any" id="ei_v" value="${esc(it.value)}"></label></div>
        <div class="bar"><button class="btn pri" data-a="1">${ic("save")}حفظ</button><button class="btn" data-a="0">رجوع</button></div></div>`;
      document.body.appendChild(w); const g=x=>w.querySelector(x); g("#ei_f").focus();
      w.onclick=async e=>{ const a=e.target.closest("[data-a]"); if(!a&&e.target!==w) return; if(!a||a.dataset.a==="0"){ w.remove(); return; }
        const n=x=>x.value===""?null:+x.value, patch={ familySize:n(g("#ei_f")), value:n(g("#ei_v"))??0, ...(stu?{ students:n(g("#ei_s")) }:{}) };
        if(Object.values(patch).some(v=>v!=null&&(isNaN(v)||v<0))){ toast("اكتب أرقام صحيحة (صفر أو أكتر)"); return; }
        a.disabled=true; if(await saveItem(it,patch)){ w.remove(); toast("اتحفظ ✓"); } else a.disabled=false; };
    });
    const tl=q("details.tools"); if(tl) tl.ontoggle=()=>{ toolsOpen=tl.open; };
    const rpn=q(".rulepanel"); if(rpn){ rpn.ontoggle=()=>{ ruleOpen=rpn.open; if(!rpn.open) ruleDraft=null; }; bindRuleBoxes(rpn);
      // what's being chosen survives the list redrawing (a save or someone else's change arriving) until «طبّق»
      const ctrls=()=>[...rpn.querySelectorAll("select,input")].filter(x=>x.id!=="rp_split");
      if(ruleDraft){ const v=ruleDraft; ctrls().forEach((x,i)=>{ if(v[i]===undefined) return; if(x.type==="checkbox") x.checked=v[i]; else x.value=v[i]; });
        rpn.querySelectorAll(".rulebox [data-rm2]").forEach(sel=>sel.dispatchEvent(new Event("change"))); }
      const keepDraft=()=>{ ruleDraft=ctrls().map(x=>x.type==="checkbox"?x.checked:x.value); };
      rpn.addEventListener("input",keepDraft); rpn.addEventListener("change",e=>{ if(e.target.id!=="rp_split") keepDraft(); });
      const rps=q("#rp_split"); if(rps) rps.onchange=()=>{ ruleSplit=rps.checked; ruleDraft=null; refreshSheet(); };
      q("#rp_go").onclick=async()=>{ if([...rpn.querySelectorAll("[data-rp]")].some(i=>+i.value<0)){ toast("الكمية مينفعش تبقى بالسالب — صلّحها الأول"); return; } const k=K.get(id), groups=ruleGroups(k,ruleSplit), basis=basisFrom(k,rpn,groups), fromCases=q("#rp_fam").checked, go=q("#rp_go");
        if(!ruleOf({ ...k, basis },k.items[0]||{})&&!fromCases&&!(basis&&basis.src)){ toast("اختار القاعدة الأول (لكل فرد، ثابتة، …) أو علّم «حدّث عدد الأفراد»"); return; }
        go.disabled=true; go.innerHTML=`<span class="spin"></span>`;
        if(!same(basis,k.basis)){ const { error } = await sb.rpc("set_batch_extras", { batch:id, patch:{ basis } }); if(error){ go.disabled=false; refreshSheet(); toast(errMsg(error,"batch","rule")); return; }
          await logIt("batch",id,`القاعدة: ${basis?basisText({ ...k, basis })||"بالإيد":"بالإيد"}`); await refreshBatch(id); }
        const r=await recalcList(id, basis, fromCases); logs=await loadLog("batch",id); ruleDraft=null; ruleOpen=false; await refreshBatch(id); refreshSheet();
        const nk=r.noKids.length?` · ${num(r.noKids.length)} أسرة مالهاش أبناء متسجلين في ملفها (${r.noKids.slice(0,3).join("، ")}${r.noKids.length>3?"…":""}) — اكتب عدد الطلاب بإيدك`:"";
        toast(r.failed?`اتعدّل ${num(r.done)} بس من ${num(r.total)} — ${errMsg(r.failed,"batch","recalc")}`:(r.total?`اتحسب ✓ — اتغيّر ${num(r.done)} أسرة`:"كل الكميات مظبوطة على القاعدة دي ✓")+nk); }; }
    s.querySelectorAll("[data-fb]").forEach(el=>el.onchange=async()=>{ const it=K.get(id)?.items.find(x=>x.id===el.dataset.fb); if(!it) return; const text=el.value.trim(); if(text===(it.feedback||"")) return;
      const prev=it.feedback||""; it.feedback=text; if(await saveFeedback(id,[{ id:it.id, text }])) undoable(`${it.name}: اتسجل «${K.get(id).feedback}»`, async()=>{ if(!await saveFeedback(id,[{ id:it.id, text:prev }])) return false; }); else it.feedback=prev; });
    // one tap: name the column (Feedback, رأي الأسرة…) and it's on the list, the print and the Excel
    if(q("#b_addfb")) q("#b_addfb").onclick=()=>{ const w=document.createElement("div"); w.className="ask-scrim";
      w.innerHTML=`<div class="ask" role="dialog" aria-modal="true" aria-labelledby="fbT"><h2 id="fbT">ضيف خانة التعليقات</h2>
        <p class="sub" style="margin-top:0">بتتطبع عمود فاضي تكتبوا فيه وقت التوزيع، وبعدين تكتبوها جنب كل اسم أو ترفعوا الإكسيل.</p>
        <label class="f">اسم الخانة<input type="text" id="fb_n" value="التعليقات" list="fb_l"><datalist id="fb_l"><option value="التعليقات"><option value="رأي الأسرة"><option value="ملاحظات"></datalist></label>
        <div class="bar"><button class="btn pri" data-a="1">${ic("plus")}ضيف</button><button class="btn" data-a="0">رجوع</button></div></div>`;
      document.body.appendChild(w); const n=w.querySelector("#fb_n"); n.select();
      const done=async ok=>{ if(!ok){ w.remove(); return; } const label=n.value.trim()||"التعليقات"; w.querySelector("[data-a='1']").disabled=true;
        const { error } = await sb.rpc("set_batch_extras", { batch:id, patch:{ feedback:label } });
        if(error){ w.querySelector("[data-a='1']").disabled=false; toast(errMsg(error,"batch","add_feedback")); return; }
        w.remove(); await logIt("batch",id,`ضيف خانة «${label}»`); logs=await loadLog("batch",id); await refreshBatch(id); toast(`اتضافت خانة «${label}» ✓`);
        undoable(`خانة «${label}» اتضافت`, async()=>{ const r=await sb.rpc("set_batch_extras", { batch:id, patch:{ feedback:"" } }); if(r.error){ toast(errMsg(r.error)); return false; } await refreshBatch(id); }); };
      w.onclick=e=>{ const a=e.target.closest("[data-a]"); if(a) done(a.dataset.a==="1"); else if(e.target===w) done(false); };
      n.onkeydown=e=>{ if(e.key==="Enter") done(true); }; };
    // other handouts in the same list
    const ppn=q(".partspanel"); if(ppn){ ppn.ontoggle=()=>{ partsOpen=ppn.open; }; bindRuleBoxes(ppn);
      const pe=()=>(partsEdit||=JSON.parse(JSON.stringify(partsOf(K.get(id)))));
      const readBoxes=()=>{ ppn.querySelectorAll(".partbox").forEach(box=>{ const i=+box.dataset.pi, p=pe()[i]; if(!p) return; p.name=box.querySelector("[data-pn]").value; p.unit=box.querySelector("[data-pu]").value; p.rule=readRuleBox(box.querySelector(".rulebox")); }); };
      ppn.addEventListener("input",()=>readBoxes()); ppn.addEventListener("change",e=>{ if(e.target.id!=="pt_fam") readBoxes(); });
      q("#pt_add").onclick=()=>{ readBoxes(); pe().push({ key:"p"+Date.now().toString(36), name:"", unit:"", rule:{ mode:"fixed", per:1 } }); partsOpen=true; refreshSheet(); };
      ppn.querySelectorAll("[data-px]").forEach(el=>el.onclick=e=>{ e.preventDefault(); readBoxes(); pe().splice(+el.dataset.px,1); refreshSheet(); });
      const go=q("#pt_go"); if(go) go.onclick=async()=>{ if([...ppn.querySelectorAll("[data-rp]")].some(i=>+i.value<0)){ toast("الكمية مينفعش تبقى بالسالب — صلّحها الأول"); return; } readBoxes(); const parts=pe().map(p=>({ key:p.key, name:String(p.name||"").trim(), unit:String(p.unit||"").trim(), rule:p.rule||null })).filter(p=>p.name);
        go.disabled=true; go.innerHTML=`<span class="spin"></span>`;
        const { error } = await sb.rpc("set_batch_extras", { batch:id, patch:{ parts } });
        if(error){ go.disabled=false; refreshSheet(); toast(errMsg(error,"batch","parts")); return; }
        await logIt("batch",id,`التوزيعات التانية: ${parts.map(p=>`${p.name}${p.rule?` (${ruleHow(p.rule,p.unit||"")})`:" (بالإيد)"}`).join("، ")||"اتشالت"}`);
        await refreshBatch(id); const r=parts.some(p=>p.rule)?await recalcParts(id, parts, q("#pt_fam")?.checked):{ done:0, total:0, noKids:[] };
        partsEdit=null; partsOpen=false; logs=await loadLog("batch",id); await refreshBatch(id); refreshSheet();
        toast(r.failed?`اتحفظ، بس الحساب وقف عند ${num(r.done)} من ${num(r.total)} — ${errMsg(r.failed,"batch","parts")}`:`اتحفظ ✓${r.done?` — اتحسب لـ ${num(r.done)} أسرة`:""}${r.noKids?.length?` · ${num(r.noKids.length)} أسرة مالهاش أبناء متسجلين — اكتب عدد الطلاب بإيدك`:""}`); };
    }
    if(q("#b_enoughx")) q("#b_enoughx").onclick=()=>{ enough=0; refreshSheet(); };
    // order the list (who comes first when there isn't enough): alphabetical, by group priority then alphabetical, or by case number
    if(q("#b_sort")) q("#b_sort").onclick=()=>{ const k=K.get(id), w=document.createElement("div"); w.className="ask-scrim";
      const gtxt=GROUPS().map(g=>`${g.name} (${g.letter})`).join(" ← ");
      w.innerHTML=`<div class="ask" role="dialog" aria-modal="true" aria-labelledby="soT"><h2 id="soT">ترتيب الكشف</h2>
        <label class="chk"><input type="radio" name="so" value="group" checked> بالأولوية: ${esc(gtxt)} — وجوه كل مجموعة أبجدي</label>
        <label class="chk"><input type="radio" name="so" value="name"> أبجدي (أ ← ي)</label>
        <label class="chk"><input type="radio" name="so" value="code"> برقم الحالة</label>
        <label class="f">عندك كام ${esc(k.unit)}؟ (اختياري — يوريك لحد مين بيكفّوا)<input type="number" min="0" step="any" id="so_n" value="${enough||""}" placeholder="مثال: 90"></label>
        <p class="sub" style="margin:0">الترتيب بيتحفظ في الكشف، والطباعة والإكسيل بيطلعوا بيه. الأولوية والحروف بتتعدل من «الإعدادات».</p>
        <div class="bar"><button class="btn pri" data-a="1">${ic("check")}رتّب</button><button class="btn" data-a="0">رجوع</button></div></div>`;
      document.body.appendChild(w);
      w.onclick=async e=>{ const a=e.target.closest("[data-a]"); if(!a&&e.target!==w) return; if(!a||a.dataset.a==="0"){ w.remove(); return; }
        const mode=w.querySelector("input[name=so]:checked").value, ct=it=>(it.bid&&B.get(it.bid)?.caseType)||"", G=GROUPS();
        const cmp={ name:(x,y)=>byName(x.name,y.name)||byCode(x,y), code:(x,y)=>byCode(x,y), group:(x,y)=>groupRank(ct(x),G)-groupRank(ct(y),G)||byName(x.name,y.name)||byCode(x,y) }[mode];
        const order=[...k.items].sort(cmp), rows=order.map((it,p)=>({ id:it.id, p })).filter(r=>k.items.find(x=>x.id===r.id).position!==r.p);
        a.disabled=true;
        if(rows.length){ const { error } = await sb.rpc("set_positions", { rows }); if(error){ a.disabled=false; toast(errMsg(error,"batch","sort")); return; }
          await logIt("batch",id,`ترتيب الكشف: ${mode==="group"?"بالأولوية ("+gtxt+") وأبجدي":mode==="name"?"أبجدي":"برقم الحالة"}`); logs=await loadLog("batch",id); }
        enough=+w.querySelector("#so_n").value||0; w.remove(); await refreshBatch(id); refreshSheet(); toast(rows.length?"اترتب ✓":"الكشف مترتب كده أصلاً ✓"); };
    };
    const fbu=q("#b_fb"); if(fbu) fbu.onchange=()=>{ const fs=[...fbu.files]; if(fs.length) feedbackFromExcel(id, fs); };
    s.querySelectorAll("[data-rc]").forEach(el=>el.onclick=async()=>{
      const it=K.get(id).items.find(x=>x.id===el.dataset.rc); const v=!it.received;
      if(!v&&!await ask(`${it.name} هيرجع «ماستلمش».`,{title:"إلغاء الاستلام؟",ok:"إلغاء الاستلام",danger:true})) return;
      const r=await markReceived(it,v); logCache.delete("batch"+id);
      if(r==="ok") undoable(v?`${it.name} — استلم ✓`:`${it.name} — رجعت «ماستلمش»`, ()=>undoReceive(it.id,!v,id)); if(r==="queued") toast(`${it.name} — اتسجل، وهيترفع لما النت يرجع`);
    });
    const bq=q("#b_q"); bq.oninput=()=>{ q_=bq.value; const pos=bq.selectionStart; refreshSheet(); const n=$("#b_q"); if(n){n.focus(); n.setSelectionRange(pos,pos);} };
    q("#b_print").onclick=()=>doPrint(batchHTML(K.get(id)),K.get(id).title);
    if(q("#b_edit")) q("#b_edit").onclick=()=>editBatch(id);
    if(q("#b_copy")) q("#b_copy").onclick=()=>copyBatch(id);
    const box=s.querySelector(".addbox"); if(box) box.ontoggle=()=>{ addOpen=box.open; };
    const addTo=async bid=>{ const k=K.get(id), b=B.get(bid); if(!b||k.items.some(i=>i.bid===bid)) return;
      const stu=studentsOf(b), v=k.basis?shareFor(k.basis,famSize(b),stu.n):(k.items[0]?.value??T.get(k.typeId)?.amount??1);
      const pos=k.items.reduce((m,i)=>Math.max(m,i.position??0),-1)+1;
      const row=await run(sb.from("batch_items").insert(toI(itemFor(b,v,"إضافة بإيدك",!stuOn(k)||stu.src==="none"?null:stu.n),id,pos)).select().single());
      if(row){ await logIt("batch",id,`إضافة ${b.name}`); logs=await loadLog("batch",id); addQ=""; await refreshBatch(id);
        undoable(`${b.name} اتضافت للكشف`, async()=>{ const it=K.get(id)?.items.find(x=>x.id===row.id); if(!it||it.received) return false;
          if(!await run(sb.from("batch_items").delete().eq("id",row.id))) return false; await logIt("batch",id,`شيل ${b.name} (تراجع)`); logs=await loadLog("batch",id); await refreshBatch(id); }); } };
    s.querySelectorAll("[data-addb]").forEach(el=>el.onclick=()=>{ el.disabled=true; addTo(el.dataset.addb); });
    const ab=q("#b_add"); if(ab){ const res=()=>{ const qq=norm(addQ); const k=K.get(id), inIt=new Set(k.items.map(i=>i.bid));
        const r=qq.length<2?[]:people().filter(b=>!inIt.has(b.id)&&findsCase(b,qq)).slice(0,8);
        q("#b_addRes").innerHTML=qq.length<2?"":`<div class="list" style="margin-top:6px">${r.map(b=>`<div class="item"><span class="code">${esc(fcode(b))}</span><span class="grow"><span class="nm">${esc(b.name)}</span>${b.status!=="نشط"?` <span class="chip red">${esc(b.status)}</span>`:""}</span><button class="btn sm pri" data-addb="${b.id}">${ic("plus")}ضيف</button></div>`).join("")||`<div class="empty">مفيش — أو موجودة في الكشف أصلاً</div>`}</div>`;
        q("#b_addRes").querySelectorAll("[data-addb]").forEach(el=>el.onclick=()=>{ el.disabled=true; addTo(el.dataset.addb); }); };
      ab.oninput=()=>{ addQ=ab.value; res(); }; if(addQ) res(); }
    // e.g. a list given over two Saturdays: the second week's paper has only the families that haven't collected yet
    if(q("#b_printLeft")) q("#b_printLeft").onclick=()=>{ const k=K.get(id); doPrint(batchHTML({...k, items:k.items.filter(i=>!i.received), left:true}),k.title); };
    q("#b_phones").onclick=()=>{ const k=K.get(id); phoneSheet(k.title,k.items.map(it=>({bid:it.bid,name:it.name,phone:it.phone||B.get(it.bid)?.phone,code:it.code,done:it.received})),counts(k),k.id); };
    q("#b_xlsx").onclick=()=>batchXlsx(K.get(id));
    if(q("#b_paper")) q("#b_paper").onclick=()=>paperToBatch(id);
    if(q("#b_up")) q("#b_up").onchange=e=>{ const fs=[...e.target.files]; e.target.value=""; if(fs.length) importToBatch(id, fs); };
  };
  if(!K.get(id)) return;
  let mine=-1;
  const redraw=()=>{ const body=$("#scrim .sh-body"); if(body&&K.get(id)&&sheetSeq===mine){ body.innerHTML=draw(); mount($("#scrim")); } };
  sheet(K.get(id).title, draw(), mount, redraw); mine=sheetSeq;
  if(giveMode) setTimeout(()=>$("#b_q")?.focus(),60);
  loadLog("batch",id).then(l=>{ logs=l; redraw(); });
}

/* ================= Excel → list =================
   Upload one or more of the office's Excel lists into a list that's still being made. Names are matched to the
   cases on file (national ID first, then name); nothing is added until the preview is confirmed. */
/* ---------- a handwritten paper list ----------
   Handwriting can't be read reliably by a machine (and the paper has people's names on it), so nothing leaves the computer:
   the photo or PDF stays on screen next to a box where you type what's on it — just the case numbers («4 18 156») is fastest,
   or a name per line. Each one is matched as you type, and anything not found shows in red. A PDF that has real text
   (not a scan) is read by itself. */
async function paperPages(f){
  if(/^image\//.test(f.type)) return { pages:[URL.createObjectURL(f)], text:"" };
  await loadPdf();
  const doc=await window.pdfjsLib.getDocument({ data:new Uint8Array(await f.arrayBuffer()), cMapUrl:"vendor/pdfjs/cmaps/", cMapPacked:true }).promise, pages=[];
  for(let p=1;p<=Math.min(doc.numPages,10);p++){ const pg=await doc.getPage(p), vp=pg.getViewport({ scale:1.6 }), c=document.createElement("canvas");
    c.width=vp.width; c.height=vp.height; await pg.render({ canvasContext:c.getContext("2d"), viewport:vp }).promise; pages.push(c.toDataURL("image/jpeg",0.85)); }
  let text=""; try{ text=await pdfText(f); }catch(e){}
  return { pages, text };
}
function paperSheet({ title, inList, inListText = () => "موجودة أصلاً", note = "", addLabel = "ضيف", onAdd, back, extra = "" }){
  let text="", pages=[], zoom=1, busy=false;
  const HOW={ code:"رقم الحالة", nid:"الرقم القومي", name:"الاسم", name3:"أول 3 أسامي" };
  const res=()=>{ const { found, unknown } = pickFromText(text, people()), fresh=found.filter(x=>!inList(x.b.id));
    return { found, unknown, fresh }; };
  const results=()=>{ const { found, unknown, fresh } = res();
    if(!text.trim()) return `<div class="sub">اللي هتكتبه هيظهر هنا بالاسم عشان تتأكد إنه صح.</div>`;
    return `${unknown.length?`<div class="note red">${ic("alert")} <span>مش لاقيين: <b>${unknown.map(esc).join("، ")}</b> — راجع الرقم أو الاسم في الورقة.</span></div>`:""}
      <div class="list">${found.map(x=>`<div class="item ${inList(x.b.id)?"muted":""}"><span class="code">${esc(x.b.code)}</span><span class="grow"><span class="nm">${esc(x.b.name)}</span><br>
        <span class="sub">${HOW[x.how]}: ${esc(x.token)}${x.b.status!=="نشط"?` · <b>${esc(x.b.status)}</b>`:""}${inList(x.b.id)?` · ${esc(inListText(x.b.id))}`:""}</span></span></div>`).join("")}</div>
      <div class="bar" style="margin-top:10px"><button class="btn pri" id="pp_go" ${fresh.length&&!busy?"":"disabled"}>${busy?`<span class="spin"></span>`:`${ic("plus")}${addLabel} ${num(fresh.length)}`}</button></div>`; };
  const viewer=()=>pages.length?`<div class="row" style="margin-bottom:6px"><button class="btn sm" data-z="-1" aria-label="صغّر">−</button><button class="btn sm" data-z="1" aria-label="كبّر">+</button><span class="sub">كبّر عشان تقرا الخط</span></div>
      <div class="paperv">${pages.map(p=>`<img src="${p}" alt="الورقة" style="width:${zoom*100}%">`).join("")}</div>`
    :`<label class="btn" style="cursor:pointer">${ic("plus")}صورة الورقة أو PDF<input type="file" id="pp_f" accept="image/*,application/pdf" hidden></label>
      <p class="sub">من الموبايل تقدر تصوّر الورقة على طول. الصورة بتفضل على الجهاز ده ومش بتترفع.</p>`;
  const body=()=>`${note?`<p class="sub" style="margin-top:0">${note}</p>`:""}
    <div class="paper"><div id="pp_v">${viewer()}</div>
      <div><label class="f">اكتب اللي في الورقة: أرقام الحالات (مثال: 4 18 156)، أو اسم في كل سطر
        <textarea id="pp_t" rows="6" dir="auto" placeholder="4 18 156&#10;أمينة السيد محمد">${esc(text)}</textarea></label>
        <input type="search" id="pp_s" placeholder="مش فاكر الرقم؟ دوّر بالاسم" autocomplete="off"><div id="pp_sr"></div>
        ${extra}<div id="pp_r" style="margin-top:10px">${results()}</div>
        ${back?`<div class="bar" style="margin-top:6px"><button class="btn" id="pp_back">رجوع</button></div>`:""}</div></div>`;
  const mount=s=>{ const q=x=>s.querySelector(x);
    const drawRes=()=>{ q("#pp_r").innerHTML=results(); const go=q("#pp_go"); if(go) go.onclick=async()=>{ busy=true; drawRes();
        const ok=await onAdd(res().fresh.map(x=>x.b), s); busy=false; if(ok===false&&q("#pp_r")) drawRes(); }; };
    const drawV=()=>{ q("#pp_v").innerHTML=viewer(); bindV(); };
    const bindV=()=>{ const f=q("#pp_f"); if(f) f.onchange=async()=>{ const file=f.files[0]; if(!file) return; q("#pp_v").innerHTML=`<span class="spin"></span>`;
        try{ const r=await paperPages(file); pages=r.pages;
          const auto=r.text.trim()&&!text.trim()?pickFromText(r.text, people(), { codes:false }).found:[];
          if(auto.length){ text=auto.map(x=>x.b.code).join(" "); q("#pp_t").value=text; drawRes(); toast("الملف فيه كلام مكتوب — اتقرا لوحده، راجعه"); } }
        catch(e){ toast("مقدرناش نفتح الملف ده"); }
        drawV(); };
      s.querySelectorAll("[data-z]").forEach(b=>b.onclick=()=>{ zoom=Math.max(1,Math.min(3,zoom+(+b.dataset.z)*0.5)); s.querySelectorAll(".paperv img").forEach(i=>i.style.width=zoom*100+"%"); }); };
    bindV();
    let tm=null; q("#pp_t").oninput=e=>{ text=e.target.value; clearTimeout(tm); tm=setTimeout(drawRes,250); };
    q("#pp_s").oninput=e=>{ const qq=norm(e.target.value), out=q("#pp_sr"); if(qq.length<2){ out.innerHTML=""; return; }
      out.innerHTML=`<div class="list" style="margin:6px 0">${people().filter(b=>findsCase(b,qq)).slice(0,6).map(b=>`<button class="item" data-pk="${esc(b.code)}"><span class="code">${esc(fcode(b))}</span><span class="grow nm">${esc(b.name)}</span></button>`).join("")||`<div class="empty">لا نتائج</div>`}</div>`;
      out.querySelectorAll("[data-pk]").forEach(b=>b.onclick=()=>{ text=(text.trim()?text.trim()+"\n":"")+b.dataset.pk; q("#pp_t").value=text; q("#pp_s").value=""; out.innerHTML=""; drawRes(); }); };
    if(q("#pp_back")) q("#pp_back").onclick=back;
    drawRes(); };
  sheet(title, body(), mount);
}
function paperToBatch(id){
  const k0=K.get(id);
  paperSheet({ title:`${k0.title} — من ورقة بخط الإيد`, inList:bid=>K.get(id).items.some(i=>i.bid===bid), addLabel:"ضيف للكشف", back:()=>openBatch(id),
    onAdd:async list=>{ const k=K.get(id); let pos=k.items.reduce((m,i)=>Math.max(m,i.position??0),-1)+1;
      const rows=list.map(b=>{ const stu=studentsOf(b), v=k.basis?shareFor(k.basis,famSize(b),stu.n):(k.items[0]?.value??T.get(k.typeId)?.amount??1);
        return toI(itemFor(b,v,"من ورقة بخط الإيد",!stuOn(k)||stu.src==="none"?null:stu.n),id,pos++); });
      const saved=await insertItems(rows); if(!saved) return false;
      await logIt("batch",id,`من ورقة بخط الإيد: اتضاف ${saved} اسم`); toast(saved===rows.length?`اتضاف ${num(saved)} ✓`:partialMsg(saved,rows.length)); await refreshBatch(id); openBatch(id); } });
}
async function importToBatch(id, files){
  try{ if(!window.XLSX){ toast("بنجهّز قراية الإكسيل…"); await loadXlsx(); } }catch(e){ toast("مقدرناش نقرا الإكسيل — جرّب تاني"); return; }
  const k=K.get(id), all=people(), inList=new Set(k.items.map(i=>i.bid)), seen=new Map(), missing=[], dupInList=[];
  let rowsRead=0;
  for(const f of files){
    // .csv is read as text so Arabic isn't garbled; real Excel files are read as they are
    let wb; try{ wb=/\.csv$/i.test(f.name) ? XLSX.read(await f.text(), { type:"string" }) : XLSX.read(await f.arrayBuffer(), { type:"array" }); }catch(e){ toast(`الملف «${f.name}» مش إكسيل`); continue; }
    for(const sn of wb.SheetNames){
      for(const r of rowsFromSheet(XLSX.utils.sheet_to_json(wb.Sheets[sn], { header:1, raw:true, defval:"" }))){
        rowsRead++;
        const m=matchPerson(r, all), src=`${f.name}${wb.SheetNames.length>1?` · ${sn}`:""}`;
        if(!m.b){ if(!missing.some(x=>x.name===r.name&&x.nid===r.nid)) missing.push({...r, src}); continue; }
        if(inList.has(m.b.id)){ if(!dupInList.includes(m.b.id)) dupInList.push(m.b.id); continue; }
        if(!seen.has(m.b.id)) seen.set(m.b.id, { b:m.b, how:m.how, count:r.count, src, fileName:r.name });
      }
    }
  }
  const found=[...seen.values()], hasCount=found.some(x=>x.count!=null), pick=new Set(found.map(x=>x.b.id));
  let useCount=false;
  const valueOf=x=>{ if(useCount&&x.count!=null) return x.count; const stu=studentsOf(x.b); return k.basis?shareFor(k.basis,famSize(x.b),stu.n):(T.get(k.typeId)?.amount??1); };
  const HOW={nid:"بالرقم القومي",name:"بالاسم",name3:"بأول 3 أسامي"};
  const draw=()=>`
    <div class="note">${ic("info")} <span>قريت <b>${num(rowsRead)}</b> اسم من ${num(files.length)} ملف. <b>${num(found.length)}</b> متسجلين على الموقع ومش في الكشف${dupInList.length?` · ${num(dupInList.length)} موجودين في الكشف أصلاً`:""}${missing.length?` · <b>${num(missing.length)}</b> مش متسجلين`:""}.</span></div>
    ${hasCount?`<label style="display:flex;gap:8px;align-items:center;margin-bottom:10px"><input type="checkbox" id="im_c" ${useCount?"checked":""} style="width:20px;height:20px"> الكمية من عمود «عدد» في الملف (بدل طريقة الكشف)</label>`:""}
    <div class="bar"><button class="btn pri" id="im_go" ${pick.size?"":"disabled"}>${ic("plus")}ضيف ${num(pick.size)} للكشف</button></div>
    ${found.length?`<h3>هيتضافوا (${num(found.length)})</h3><div class="list">${found.map(x=>`<label class="item"><input type="checkbox" data-pick="${x.b.id}" ${pick.has(x.b.id)?"checked":""} style="width:20px;height:20px"><span class="code">${esc(x.b.code)}</span><span class="grow"><span class="nm">${esc(x.b.name)}</span><br><span class="sub">${HOW[x.how]}${x.how!=="nid"?` — في الملف: «${esc(x.fileName)}»`:""} · ${num(valueOf(x))} ${esc(k.unit)}</span></span></label>`).join("")}</div>`:""}
    ${missing.length?`<h3>مش متسجلين على الموقع (${num(missing.length)})</h3><p class="sub" style="margin-top:0">دول مش هيتضافوا. لو محتاجينهم سجّلوهم كحالة جديدة الأول، وبعدين ارفع الملف تاني.</p>
      <div class="list">${missing.map(x=>`<div class="item"><span class="grow"><span class="nm">${esc(x.name)}</span><br><span class="sub" dir="ltr" style="text-align:end;display:block">${esc(x.nid||x.sheetNid||"بدون رقم قومي")}</span></span><span class="sub">${esc(x.src)}</span></div>`).join("")}</div>`:""}`;
  const mount=s=>{
    const re=()=>{ s.querySelector(".sh-body").innerHTML=draw(); mount(s); };
    s.querySelectorAll("[data-pick]").forEach(el=>el.onchange=()=>{ el.checked?pick.add(el.dataset.pick):pick.delete(el.dataset.pick); re(); });
    const c=s.querySelector("#im_c"); if(c) c.onchange=()=>{ useCount=c.checked; re(); };
    s.querySelector("#im_go").onclick=async()=>{
      const go=s.querySelector("#im_go"); go.disabled=true; go.innerHTML=`<span class="spin"></span>`;
      let pos=k.items.reduce((m,i)=>Math.max(m,i.position??0),-1)+1;
      const rows=found.filter(x=>pick.has(x.b.id)).map(x=>{ const stu=studentsOf(x.b); return toI(itemFor(x.b,+valueOf(x)||0,`من ملف إكسيل: ${x.src}`,!stuOn(k)||stu.src==="none"?null:stu.n),id,pos++); });
      if(await run(sb.from("batch_items").insert(rows),`اتضاف ${num(rows.length)} ✓`)){ await logIt("batch",id,`رفع إكسيل: اتضاف ${rows.length} اسم${missing.length?` · ${missing.length} مش متسجلين`:""}`); await refreshBatch(id); openBatch(id); }
      else { go.disabled=false; re(); }
    };
  };
  sheet(`رفع إكسيل — ${k.title}`, draw(), mount);
}

/* ================= phone lists ================= */
function phoneChooser(){
  const ts=types();
  sheet("قائمة أرقام — لمين؟",`
    <p class="sub" style="margin-top:0">اختار المجموعة، وهيطلعلك الأسماء والأرقام تبعتها واتساب أو تنزلها على الموبايل.</p>
    <div class="list">
      <button class="item" data-ph="active"><span class="grow nm">كل الحالات النشطة</span></button>
      ${CASE_TYPES.filter(c=>c!=="غير محدد").map(c=>`<button class="item" data-ph="type:${c}"><span class="grow nm">حالات ${c}</span></button>`).join("")}
      <button class="item" data-ph="waiting"><span class="grow nm">حالات الانتظار</span></button>
      <button class="item" data-ph="due"><span class="grow nm">محتاجة مراجعة / بحث ميداني</span></button>
      ${batches().filter(counts).slice(0,8).map(k=>`<button class="item" data-ph="batch:${k.id}"><span class="grow"><span class="nm">${esc(k.title)}</span><br><span class="sub">اللي في الكشف ده</span></span></button>`).join("")}
      ${ts.map(t=>`<button class="item" data-ph="not:${t.id}"><span class="grow nm">لم يستلموا ${esc(t.name)} آخر 3 شهور</span></button>`).join("")}
    </div>`, s=>{
    s.querySelectorAll("[data-ph]").forEach(el=>el.onclick=()=>{
      const [kind,arg]=el.dataset.ph.split(/:(.*)/s); const Pm=b=>({bid:b.id,name:b.name,phone:b.phone,code:b.code});
      if(kind==="active") phoneSheet("كل الحالات النشطة", people().filter(b=>b.status==="نشط").map(Pm));
      if(kind==="type") phoneSheet(`حالات ${arg}`, people().filter(b=>b.status==="نشط"&&b.caseType===arg).map(Pm));
      if(kind==="waiting") phoneSheet("حالات الانتظار", people().filter(b=>b.status==="انتظار").map(Pm));
      if(kind==="due") phoneSheet("محتاجة مراجعة", people().filter(reviewDue).map(Pm));
      if(kind==="batch"){ const k=K.get(arg); phoneSheet(k.title,k.items.map(it=>({bid:it.bid,name:it.name,phone:it.phone||B.get(it.bid)?.phone,code:it.code,done:it.received})),true,k.id); }
      if(kind==="not"){ const t=T.get(arg); phoneSheet(`لم يستلموا ${t.name}`, notReceived(t,3).map(({b})=>Pm(b))); }
    });
  });
}
function phoneSheet(title, rows, hasDone, batchId){
  let onlyPending=!!hasDone, mode="call";   // "wa": every list / file below uses the WhatsApp numbers (for making a group)
  const build=()=>{ const list=rows.filter(r=>!onlyPending||!r.done).map(r=>mode==="wa"&&r.bid?{...r, phone:waNum(B.get(r.bid))||r.phone}:r); const ok=list.filter(r=>validPhone(r.phone)); const bad=list.filter(r=>!validPhone(r.phone)); return {ok,bad,text:`${title}\n\n`+ok.map((r,i)=>`${i+1}- ${r.name}: ${cleanPhone(r.phone)}`).join("\n")}; };
  const draw=()=>{ const {ok,bad,text}=build(); return `
    <div class="seg" role="group" aria-label="أنهي أرقام"><button class="${mode==="call"?"on":""}" data-mode="call">${ic("phone")} أرقام الاتصال</button><button class="${mode==="wa"?"on":""}" data-mode="wa">${ic("chat")} أرقام الواتساب</button></div>
    ${mode==="wa"?`<div class="note">${ic("info")} <span><b>عشان تعمل جروب واتساب:</b> اضغط «تسجيل الأرقام على الموبايل (.vcf)» تحت، وافتح الملف على الموبايل ← «استيراد». الأرقام هتتسجل باسم «دار الإكرام - …». بعدها في واتساب: جروب جديد ← اكتب «دار الإكرام» وعلّم عليهم.</span></div>`:""}
    <div class="note green">${num(ok.length)} رقم صالح${bad.length?` · <b>${num(bad.length)}</b> بدون رقم أو رقم غلط (تحت)`:""}</div>
    ${hasDone?`<label style="display:flex;gap:8px;align-items:center;margin-bottom:10px"><input type="checkbox" id="ph_p" ${onlyPending?"checked":""} style="width:20px;height:20px"> اللي لسه ما استلموش بس</label>`:""}
    <p class="sub" style="margin-top:0">اضغط ${ic("phone")} يفتحلك الاتصال على طول — مش محتاج تسجّل الأرقام. لما تخلص اختار: ردّت / ماردتش / رقم غلط، والصف بيتلوّن.</p>
    <div class="list calls">${ok.map(r=>`<div class="item ${r.bid?rowCallCls(r.bid,batchId):""}"><span class="code">${esc(r.code)}</span><span class="grow"><span class="nm">${esc(r.name)}</span><br><span class="sub" dir="ltr" style="text-align:end;display:block">${esc(cleanPhone(r.phone))}</span></span>${r.bid?callCell(r.bid,r.phone,batchId)+waBtn(B.get(r.bid)):`<a class="cdial" href="tel:${cleanPhone(r.phone)}">${ic("phone")}</a>`}</div>`).join("")||`<div class="empty">مفيش أرقام</div>`}</div>
    <details style="margin-top:14px" ${mode==="wa"?"open":""}><summary class="sub">نسخ القائمة / واتساب / Excel / تسجيل الأرقام على الموبايل</summary>
    <div class="bar">
      <button class="btn" id="ph_copy">${ic("copy")} نسخ القائمة</button>
      <a class="btn" id="ph_wa" target="_blank" rel="noopener" style="text-decoration:none;display:inline-flex;align-items:center">${ic("chat")}إرسال واتساب</a>
      <button class="btn" id="ph_vcf">${ic("user")}تسجيل الأرقام على الموبايل (.vcf)</button>
      <button class="btn" id="ph_x">Excel</button>
    </div>
    <textarea class="phones" id="ph_t" readonly aria-label="القائمة">${esc(text)}</textarea></details>
    ${bad.length?`<h3>من غير رقم صالح</h3><div class="list">${bad.map(r=>`<div class="item"><span class="code">${esc(r.code)}</span><span class="grow">${esc(r.name)}</span><span class="sub">${esc(r.phone||"لا يوجد")}</span></div>`).join("")}</div>`:""}`; };
  const mount=s=>{
    const q=x=>s.querySelector(x); const {ok,text}=build();
    if(q("#ph_p")) q("#ph_p").onchange=e=>{ onlyPending=e.target.checked; q(".sh-body").innerHTML=draw(); mount(s); };
    s.querySelectorAll("[data-mode]").forEach(el=>el.onclick=()=>{ mode=el.dataset.mode; q(".sh-body").innerHTML=draw(); mount(s); });
    bindCalls(s, ()=>{ const b=q(".sh-body"); if(b){ const sc=b.scrollTop; b.innerHTML=draw(); mount(s); b.scrollTop=sc; } });
    q("#ph_wa").href="https://wa.me/?text="+encodeURIComponent(text.length>6000?text.slice(0,6000)+"\n…":text);
    q("#ph_copy").onclick=async()=>{ try{ await navigator.clipboard.writeText(text); toast("اتنسخت ✓ الصقها في واتساب"); }catch(e){ const ta=q("#ph_t"); ta.focus(); ta.select(); try{ document.execCommand("copy"); toast("اتنسخت ✓"); }catch(_){ toast("علّم النص واضغط نسخ"); } } };
    q("#ph_vcf").onclick=()=>{ const v=ok.map(r=>`BEGIN:VCARD\r\nVERSION:3.0\r\nFN:دار الإكرام - ${r.name}\r\nN:${r.name};دار الإكرام;;;\r\nTEL;TYPE=CELL:${cleanPhone(r.phone)}\r\nNOTE:حالة رقم ${r.code}\r\nEND:VCARD`).join("\r\n"); saveFile(`${mode==="wa"?"واتساب ":""}${title}.vcf`, new Blob([v],{type:"text/vcard"})); };
    q("#ph_x").onclick=()=>{ const rs=[["م","رقم الحالة","الاسم",mode==="wa"?"واتساب":"التليفون"]]; ok.forEach((r,i)=>rs.push([i+1,r.code,r.name,cleanPhone(r.phone)])); xlsx({"أرقام":rs},`أرقام ${title}.xlsx`,[5,10,32,16]); };
  };
  sheet(title, draw(), mount);
}

/* ================= المخزن والحسابات =================
   Donations, accounts (ledger) and stock. A cash donation goes into the ledger by itself, an in-kind one into stock;
   closing a list («تم الصرف») records its money or stock going out. Nothing is deleted — a wrong entry is cancelled. */
const ACCOUNTS=["الخزينة","البنك"];
const CATS_IN=["تبرعات","اشتراكات","منح","رصيد أول المدة","أخرى"], CATS_OUT=["مساعدات نقدية","كفالات","شراء مواد","إيجار","كهرباء ومياه","مرتبات","نثريات","أخرى"];
const METHODS=["كاش","تحويل بنكي","شيك","فودافون كاش","إنستاباي"];
let mv={ tab:"donations", month:curMonth, q:"" };
const live = r => !r.cancelled_at && !r.archived_at;
const balances = memo(() => { const o={}; ACCOUNTS.forEach(a=>o[a]=0); for(const r of LG.values()) if(live(r)){ o[r.account]=(o[r.account]||0)+(r.direction==="in"?1:-1)*(+r.amount); } return o; });
const stockOf = memo(() => { const m=new Map(); for(const r of SM.values()) if(live(r)) m.set(r.item_id,(m.get(r.item_id)||0)+(+r.qty)); return m; });
const items = () => [...IT.values()].filter(i=>!i.archived_at).sort((a,b)=>a.name.localeCompare(b.name,"ar"));
const donors = () => [...DN.values()].filter(d=>!d.archived_at).sort((a,b)=>a.name.localeCompare(b.name,"ar"));
const lowStock = memo(() => items().filter(i=>(stockOf().get(i.id)||0) < (+i.min_qty||0)));
const money = n => `${num(Math.round(n*100)/100)} ج`;
const byDate = (a,b) => (b.date||"").localeCompare(a.date||"") || (b.created_at||"").localeCompare(a.created_at||"");
async function ins(table, row){ const { data, error } = await sb.from(table).insert(row).select().single(); if(error) throw error; ROW_TABLES[table].set(data.id, data); return data; }
/* Several money rows that belong together (a donation + its cash entry, a transfer's two sides…) are written in ONE
   database transaction: all of them or none — never a donation without its entry, or money that left the cash box
   but never reached the bank. "@name" in a row = the id of an earlier row in the same call. */
async function writeMany(ops){
  const { data, error } = await sb.rpc("write_many", { ops });
  if(error) throw error;
  for(const x of data.rows||[]) ROW_TABLES[x.t]?.set(x.row.id, x.row);
  return data.named||{};
}
async function cancelRow(table, id){ const { data, error } = await sb.from(table).update({ cancelled_at:new Date().toISOString(), cancelled_by:me.id }).eq("id",id).select().single(); if(error) throw error; MONEY_TABLES[table].set(id, data); }

function vMoney(){
  const tabs=[["donations","التبرعات"],["accounts","الحسابات"],["stock","المخزن"],["donors","المتبرعين"]];
  const bal=balances(), low=lowStock();
  return `<h2>المخزن والحسابات</h2>
  <div class="bal">${ACCOUNTS.map(a=>`<div class="${bal[a]<0?"neg":""}"><span>رصيد ${a}</span><strong>${money(bal[a]||0)}</strong></div>`).join("")}
    <div><span>أصناف في المخزن</span><strong>${num(items().length)}</strong></div><div class="${low.length?"neg":""}"><span>أصناف قربت تخلص</span><strong>${num(low.length)}</strong></div></div>
  <div class="seg">${tabs.map(([k,l])=>`<button class="${mv.tab===k?"on":""}" data-mtab="${k}">${l}</button>`).join("")}</div>
  ${mv.tab==="donations"?vDonations():mv.tab==="accounts"?vAccounts():mv.tab==="stock"?vStock():vDonors()}`;
}
const monthPick = () => `<input type="month" id="m_month" value="${mv.month}" style="flex:0 0 180px" aria-label="الشهر">`;
function vDonations(){
  const list=[...DO.values()].filter(d=>(d.date||"").startsWith(mv.month)).sort(byDate);
  const cash=list.filter(d=>live(d)&&d.kind==="نقدي").reduce((a,d)=>a+(+d.amount),0), kindN=list.filter(d=>live(d)&&d.kind==="عيني").length;
  return `<div class="row" style="margin:10px 0">${monthPick()}<span class="sub grow">${num(list.filter(live).length)} تبرع · نقدي ${money(cash)} · عيني ${num(kindN)}</span>
    ${canMoney()?`<button class="btn pri" id="m_newDon">${ic("plus")}تبرع جديد</button>`:""}<button class="btn sm" id="m_xDon">Excel</button></div>
  <div class="tbl"><table><thead><tr><th>إيصال</th><th>التاريخ</th><th>المتبرع</th><th>النوع</th><th>القيمة</th><th>لـ</th><th></th></tr></thead><tbody>
  ${list.map(d=>`<tr class="${live(d)?"":"cancel"}"><td class="n">${d.receipt_no}</td><td class="n">${dLabel(d.date)}</td><td>${esc(d.donor_name||"فاعل خير")}</td><td>${esc(d.kind)}</td>
    <td class="n">${d.kind==="نقدي"?money(+d.amount)+` <span class="sub">${esc(d.method)}</span>`:`${num(+d.qty)} ${esc(IT.get(d.item_id)?.unit||"")} ${esc(IT.get(d.item_id)?.name||"")}`}</td><td>${esc(d.purpose||"")}</td>
    <td style="white-space:nowrap"><button class="btn sm" data-rcpt="${d.id}">${ic("printer")}إيصال</button>${live(d)&&isMgr()?`<button class="btn sm danger" data-cdon="${d.id}" aria-label="إلغاء">×</button>`:""}</td></tr>`).join("")||`<tr><td colspan="7" class="empty">مفيش تبرعات في ${mLabel(mv.month)}</td></tr>`}
  </tbody></table></div>`;
}
function vAccounts(){
  const all=[...LG.values()].filter(r=>(r.date||"").startsWith(mv.month)).sort(byDate), L=all.filter(live);
  const inT=L.filter(r=>r.direction==="in").reduce((a,r)=>a+(+r.amount),0), outT=L.filter(r=>r.direction==="out").reduce((a,r)=>a+(+r.amount),0);
  const byCat=dir=>{ const m={}; L.filter(r=>r.direction===dir&&r.category!=="تحويل").forEach(r=>m[r.category||"أخرى"]=(m[r.category||"أخرى"]||0)+(+r.amount)); return Object.entries(m).sort((a,b)=>b[1]-a[1]); };
  return `<div class="row" style="margin:10px 0">${monthPick()}<span class="grow"></span>
    ${canMoney()?`<button class="btn pri" id="m_in">${ic("plus")}داخل</button><button class="btn" id="m_out">${ic("plus")}خارج</button><button class="btn" id="m_tr">تحويل بين الخزينة والبنك</button>`:""}<button class="btn sm" id="m_xLg">Excel</button></div>
  <div class="facts"><div><span>داخل ${mLabel(mv.month)}</span><strong>${money(inT)}</strong></div><div><span>خارج</span><strong>${money(outT)}</strong></div><div><span>الصافي</span><strong>${money(inT-outT)}</strong></div></div>
  <div class="dash-grid"><section><h4>الداخل حسب البند</h4><div class="tbl"><table><tbody>${byCat("in").map(([k,v])=>`<tr><td>${esc(k)}</td><td class="n in">${money(v)}</td></tr>`).join("")||`<tr><td class="empty">—</td></tr>`}</tbody></table></div></section>
    <section><h4>الخارج حسب البند</h4><div class="tbl"><table><tbody>${byCat("out").map(([k,v])=>`<tr><td>${esc(k)}</td><td class="n out">${money(v)}</td></tr>`).join("")||`<tr><td class="empty">—</td></tr>`}</tbody></table></div></section></div>
  <h4>كل الحركات</h4>
  <div class="tbl"><table><thead><tr><th>التاريخ</th><th>البند</th><th>من / لـ</th><th>الحساب</th><th>داخل</th><th>خارج</th><th>ملاحظة</th><th></th></tr></thead><tbody>
  ${all.map(r=>`<tr class="${live(r)?"":"cancel"}"><td class="n">${dLabel(r.date)}</td><td>${esc(r.category)}</td><td>${esc(r.party)}</td><td>${esc(r.account)}</td>
    <td class="n in">${r.direction==="in"?money(+r.amount):""}</td><td class="n out">${r.direction==="out"?money(+r.amount):""}</td><td class="why">${esc(r.note)}${r.donation_id?" · من تبرع":""}${r.batch_id?" · من كشف":""}</td>
    <td>${live(r)&&isMgr()&&!r.donation_id?`<button class="btn sm danger" data-clg="${r.id}" aria-label="إلغاء">×</button>`:""}</td></tr>`).join("")||`<tr><td colspan="8" class="empty">مفيش حركات في ${mLabel(mv.month)}</td></tr>`}
  </tbody></table></div>`;
}
function vStock(){
  const st=stockOf();
  return `<div class="row" style="margin:10px 0"><span class="grow"></span>${canMoney()?`<button class="btn pri" id="m_move">${ic("plus")}حركة مخزن</button><button class="btn" id="m_item">${ic("plus")}صنف جديد</button>`:""}</div>
  <div class="tbl"><table><thead><tr><th>الصنف</th><th>الموجود</th><th>أقل كمية</th><th></th><th></th></tr></thead><tbody>
  ${items().map(i=>{ const q=st.get(i.id)||0, low=q<(+i.min_qty||0); return `<tr><td><b>${esc(i.name)}</b></td><td class="n ${low?"out":""}">${num(q)} ${esc(i.unit)}</td><td class="n">${num(+i.min_qty)}</td>
    <td>${low?`<span class="chip red">قرب يخلص</span>`:`<span class="chip">كفاية</span>`}</td><td><button class="btn sm" data-item="${i.id}">الحركات</button></td></tr>`; }).join("")||`<tr><td colspan="5" class="empty">مفيش أصناف</td></tr>`}
  </tbody></table></div>
  <p class="sub">التبرع العيني بيدخل المخزن لوحده، ولما كشف عيني يتقفل «تم الصرف» الكمية اللي اتسلمت بتخرج لوحدها.</p>`;
}
function donorStats(d){
  const ds=[...DO.values()].filter(x=>live(x)&&(x.donor_id===d.id||(!x.donor_id&&norm(x.donor_name)===norm(d.name))));
  const lists=batches().filter(k=>k.donor&&norm(k.donor)===norm(d.name));
  return { ds, cash:ds.filter(x=>x.kind==="نقدي").reduce((a,x)=>a+(+x.amount),0), kind:ds.filter(x=>x.kind==="عيني"), lists,
    fams:new Set(lists.flatMap(k=>k.items.filter(i=>i.received).map(i=>i.bid))).size };
}
function vDonors(){
  return `<div class="row" style="margin:10px 0"><span class="grow"></span>${canMoney()?`<button class="btn pri" id="m_donor">${ic("plus")}متبرع جديد</button>`:""}</div>
  <div class="list">${donors().map(d=>{ const x=donorStats(d); return `<button class="item" data-donor="${d.id}"><span class="grow"><span class="nm">${esc(d.name)}</span> <span class="chip ${d.kind==="جهة"?"blue":""}">${esc(d.kind)}</span><br>
    <span class="sub">${num(x.ds.length)} تبرع${x.cash?` · نقدي ${money(x.cash)}`:""}${x.kind.length?` · ${num(x.kind.length)} عيني`:""}${x.lists.length?` · ${num(x.lists.length)} كشف · ${num(x.fams)} أسرة استلمت`:""}</span></span><span aria-hidden="true">‹</span></button>`; }).join("")||`<div class="empty">مفيش متبرعين لسه — بيتضافوا لوحدهم مع أول تبرع</div>`}</div>`;
}
function bindMoney(v){
  const on=(sel,fn)=>{ const el=v.querySelector(sel); if(el) el.onclick=fn; };
  v.querySelectorAll("[data-mtab]").forEach(el=>el.onclick=()=>{ mv.tab=el.dataset.mtab; render(); });
  const mm=v.querySelector("#m_month"); if(mm) mm.onchange=()=>{ if(mm.value){ mv.month=mm.value; render(); } };
  on("#m_newDon",()=>donationSheet()); on("#m_in",()=>entrySheet("in")); on("#m_out",()=>entrySheet("out")); on("#m_tr",()=>transferSheet());
  on("#m_move",()=>moveSheet()); on("#m_item",()=>itemSheet()); on("#m_donor",()=>donorSheet());
  v.querySelectorAll("[data-rcpt]").forEach(el=>el.onclick=()=>doPrint(receiptHTML(DO.get(el.dataset.rcpt))));
  v.querySelectorAll("[data-item]").forEach(el=>el.onclick=()=>itemHistory(el.dataset.item));
  v.querySelectorAll("[data-donor]").forEach(el=>el.onclick=()=>donorView(el.dataset.donor));
  v.querySelectorAll("[data-cdon]").forEach(el=>el.onclick=async()=>{ const d=DO.get(el.dataset.cdon);
    if(!await ask(`إيصال ${d.receipt_no} (${d.donor_name||"فاعل خير"}) هيتلغي، ومعاه ${d.kind==="نقدي"?"الفلوس اللي دخلت الحسابات":"الكمية اللي دخلت المخزن"}. هيفضل في السجل مشطوب.`,{title:"إلغاء التبرع؟",ok:"إلغاء التبرع",danger:true})) return;
    try{ await writeMany([{ t:"donations", op:"cancel", id:d.id }, { t:"ledger", op:"cancel", donation_id:d.id }, { t:"stock_moves", op:"cancel", donation_id:d.id }]); changed(); toast("اتلغى ✓"); }catch(e){ toast(`ماتلغاش (ولا حاجة اتغيرت) — ${errMsg(e,"money","cancel_donation")}`); } });
  v.querySelectorAll("[data-clg]").forEach(el=>el.onclick=async()=>{ if(!await ask("الحركة دي هتتلغي وتفضل في السجل مشطوبة.",{title:"إلغاء الحركة؟",ok:"إلغاء",danger:true})) return; try{ await cancelRow("ledger",el.dataset.clg); changed(); }catch(e){ toast(errMsg(e)); } });
  on("#m_xDon",()=>{ const rows=[["إيصال","التاريخ","المتبرع","النوع","المبلغ","الصنف","الكمية","طريقة الدفع","الحساب","لـ","ملاحظات","ملغي"]];
    [...DO.values()].filter(d=>(d.date||"").startsWith(mv.month)).sort(byDate).forEach(d=>rows.push([d.receipt_no,d.date,d.donor_name,d.kind,d.kind==="نقدي"?+d.amount:"",IT.get(d.item_id)?.name||"",d.kind==="عيني"?+d.qty:"",d.method,d.account,d.purpose,d.notes,d.cancelled_at?"ملغي":""]));
    xlsx({"التبرعات":rows},`التبرعات ${mLabel(mv.month)}.xlsx`); });
  on("#m_xLg",()=>{ const rows=[["التاريخ","البند","من / لـ","الحساب","داخل","خارج","ملاحظة","ملغي"]];
    [...LG.values()].filter(r=>(r.date||"").startsWith(mv.month)).sort(byDate).forEach(r=>rows.push([r.date,r.category,r.party,r.account,r.direction==="in"?+r.amount:"",r.direction==="out"?+r.amount:"",r.note,r.cancelled_at?"ملغي":""]));
    xlsx({"الحسابات":rows},`الحسابات ${mLabel(mv.month)}.xlsx`); });
}
function donationSheet(){
  const its=items();
  sheet("تبرع جديد",`
    <div class="grid2">
      <label class="f">اسم المتبرع (فاضي = فاعل خير)<input type="text" id="d_name" list="d_donors" autocomplete="off"><datalist id="d_donors">${donors().map(d=>`<option value="${esc(d.name)}">`).join("")}</datalist></label>
      <label class="f">فرد ولا جهة<select id="d_dk"><option>فرد</option><option>جهة</option></select></label>
      <label class="f">التاريخ<input type="date" id="d_date" value="${today}"></label>
      <label class="f">نوع التبرع<select id="d_kind"><option>نقدي</option><option>عيني</option></select></label>
    </div>
    <div id="d_cash" class="grid2">
      <label class="f">المبلغ (جنيه)<input type="number" id="d_amt" min="0" step="any"></label>
      <label class="f">طريقة الدفع<select id="d_meth">${METHODS.map(m=>`<option>${m}</option>`).join("")}</select></label>
      <label class="f">يدخل على<select id="d_acc">${ACCOUNTS.map(a=>`<option>${a}</option>`).join("")}</select></label>
    </div>
    <div id="d_kindbox" class="grid2" hidden>
      <label class="f">الصنف<select id="d_item">${its.map(i=>`<option value="${i.id}">${esc(i.name)} (${esc(i.unit)})</option>`).join("")}<option value="__new">+ صنف جديد…</option></select></label>
      <label class="f">الكمية<input type="number" id="d_qty" min="0" step="any"></label>
      <label class="f" id="d_newitem" hidden>اسم الصنف الجديد ووحدته<input type="text" id="d_inm" placeholder="مثال: زيت — زجاجة"></label>
    </div>
    <label class="f">التبرع ده لـ (اختياري)<input type="text" id="d_purpose" list="d_purp" placeholder="مثال: كفالة أيتام، شنط رمضان"><datalist id="d_purp">${[...types().map(t=>t.name),"عام"].map(x=>`<option value="${esc(x)}">`).join("")}</datalist></label>
    <label class="f">ملاحظات<input type="text" id="d_notes"></label>
    <div class="bar"><button class="btn pri" id="d_save">${ic("save")}حفظ</button><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="d_print" checked style="width:20px;height:20px"> اطبع الإيصال</label></div>`, s=>{
    const q=x=>s.querySelector(x);
    q("#d_kind").onchange=()=>{ const k=q("#d_kind").value==="عيني"; q("#d_cash").hidden=k; q("#d_kindbox").hidden=!k; };
    q("#d_item").onchange=()=>{ q("#d_newitem").hidden=q("#d_item").value!=="__new"; };
    q("#d_name").oninput=()=>{ const d=donors().find(x=>x.name===q("#d_name").value.trim()); if(d) q("#d_dk").value=d.kind; };
    q("#d_save").onclick=async()=>{
      const kind=q("#d_kind").value, name=q("#d_name").value.trim(), amount=+q("#d_amt").value||0, qty=+q("#d_qty").value||0;
      if(kind==="نقدي"&&amount<=0){ toast("اكتب المبلغ"); return; } if(kind==="عيني"&&qty<=0){ toast("اكتب الكمية"); return; }
      if(kind==="نقدي"&&!await bigOk(amount)) return;
      q("#d_save").disabled=true;
      try{
        const ops=[], donor=name?donors().find(x=>norm(x.name)===norm(name)):null;
        if(name&&!donor) ops.push({ t:"donors", op:"insert", as:"dn", row:{ name, kind:q("#d_dk").value, created_by:me.id } });
        let itemId=null;
        if(kind==="عيني"){ itemId=q("#d_item").value;
          if(itemId==="__new"){ const [nm,un]=q("#d_inm").value.split(/[—\-–]/).map(x=>x.trim()); if(!nm){ toast("اكتب اسم الصنف"); q("#d_save").disabled=false; return; } ops.push({ t:"items", op:"insert", as:"it", row:{ name:nm, unit:un||"قطعة" } }); itemId="@it"; } }
        const date=q("#d_date").value||today, dname=name||"فاعل خير", purpose=q("#d_purpose").value.trim(), method=q("#d_meth").value, account=q("#d_acc").value;
        ops.push({ t:"donations", op:"insert", as:"d", row:{ date, donor_id:donor?donor.id:name?"@dn":null, donor_name:dname, kind, amount:kind==="نقدي"?amount:0, item_id:itemId, qty:kind==="عيني"?qty:0,
          method, account, purpose, notes:q("#d_notes").value.trim(), created_by:me.id } });
        if(kind==="نقدي") ops.push({ t:"ledger", op:"insert", row:{ date, direction:"in", amount, account, category:"تبرعات", party:dname, donation_id:"@d", note:[purpose,method].filter(Boolean).join(" · "), created_by:me.id } });
        else ops.push({ t:"stock_moves", op:"insert", row:{ item_id:itemId, date, qty, reason:"تبرع", donation_id:"@d", note:dname, created_by:me.id } });
        const { d } = await writeMany(ops);
        changed(); closeSheet(); toast(`اتسجل ✓ إيصال رقم ${d.receipt_no}`); if(q("#d_print").checked) doPrint(receiptHTML(d));
      }catch(e){ q("#d_save").disabled=false; toast(`التبرع ماتسجلش خالص (ومفيش إيصال اتعمل) — ${errMsg(e,"money","donation")}`); }
    };
  });
}
function entrySheet(dir){
  const cats=dir==="in"?CATS_IN:CATS_OUT;
  sheet(dir==="in"?"فلوس داخلة":"فلوس خارجة",`
    <div class="grid2">
      <label class="f">المبلغ (جنيه)<input type="number" id="e_amt" min="0" step="any"></label>
      <label class="f">التاريخ<input type="date" id="e_date" value="${today}"></label>
      <label class="f">البند<input type="text" id="e_cat" list="e_cats" value="${cats[0]}"><datalist id="e_cats">${[...new Set([...cats,...[...LG.values()].filter(r=>r.direction===dir).map(r=>r.category)])].map(c=>`<option value="${esc(c)}">`).join("")}</datalist></label>
      <label class="f">${dir==="in"?"من":"لـ"}<input type="text" id="e_party" placeholder="${dir==="in"?"مثال: منحة الوزارة":"مثال: مورد الشنط"}"></label>
      <label class="f">الحساب<select id="e_acc">${ACCOUNTS.map(a=>`<option>${a}</option>`).join("")}</select></label>
    </div>
    <label class="f">ملاحظة<input type="text" id="e_note"></label>
    <div class="bar"><button class="btn pri" id="e_save">${ic("save")}حفظ</button></div>`, s=>{
    const q=x=>s.querySelector(x);
    q("#e_save").onclick=async()=>{ const amount=+q("#e_amt").value||0; if(amount<=0){ toast("اكتب المبلغ"); return; } if(!await bigOk(amount)) return;
      if(dir==="out"&&amount>(balances()[q("#e_acc").value]||0)&&!await ask(`الرصيد في ${q("#e_acc").value} ${money(balances()[q("#e_acc").value]||0)} بس.`,{title:"الرصيد مش مكفي",ok:"سجّل برضو"})) return;
      q("#e_save").disabled=true;
      try{ await ins("ledger",{ date:q("#e_date").value||today, direction:dir, amount, account:q("#e_acc").value, category:q("#e_cat").value.trim()||"أخرى", party:q("#e_party").value.trim(), note:q("#e_note").value.trim(), created_by:me.id }); changed(); closeSheet(); toast("اتسجل ✓"); }
      catch(e){ q("#e_save").disabled=false; toast(`ماتسجلش — ${errMsg(e,"money","entry")}`); } };
  });
}
// An amount far bigger than usual is most likely an extra zero: ask before saving it.
const bigOk = async amount => amount < 1e6 || ask(`المبلغ ${money(amount)} — كبير قوي. متأكد إنه مش زيادة صفر؟`,{ title:"راجع المبلغ", ok:"أيوه، سجّل", cancel:"أصلّحه" });
function transferSheet(){
  sheet("تحويل بين الخزينة والبنك",`<div class="grid2"><label class="f">من<select id="t_from">${ACCOUNTS.map(a=>`<option>${a}</option>`).join("")}</select></label><label class="f">المبلغ<input type="number" id="t_amt" min="0" step="any"></label>
    <label class="f">التاريخ<input type="date" id="t_date" value="${today}"></label></div><div class="bar"><button class="btn pri" id="t_go">تحويل</button></div>`, s=>{
    const q=x=>s.querySelector(x);
    q("#t_go").onclick=async()=>{ const amount=+q("#t_amt").value||0, from=q("#t_from").value, to=ACCOUNTS.find(a=>a!==from); if(amount<=0){ toast("اكتب المبلغ"); return; }
      if(amount>(balances()[from]||0)&&!await ask(`الرصيد في ${from} ${money(balances()[from]||0)} بس — التحويل هيخليه بالسالب.`,{ title:"الرصيد مش مكفي", ok:"حوّل برضو", cancel:"رجوع" })) return;
      q("#t_go").disabled=true; const date=q("#t_date").value||today;
      try{ await writeMany([{ t:"ledger", op:"insert", row:{ date, direction:"out", amount, account:from, category:"تحويل", party:to, note:`تحويل لـ${to}`, created_by:me.id } },
          { t:"ledger", op:"insert", row:{ date, direction:"in", amount, account:to, category:"تحويل", party:from, note:`تحويل من ${from}`, created_by:me.id } }]); changed(); closeSheet(); toast("اتحول ✓"); }
      catch(e){ q("#t_go").disabled=false; toast(`التحويل ماتسجلش (ولا جنيه اتحرك) — ${errMsg(e,"money","transfer")}`); } };
  });
}
function itemSheet(){
  sheet("صنف جديد في المخزن",`<div class="grid2"><label class="f">اسم الصنف<input type="text" id="i_n" placeholder="مثال: زيت"></label><label class="f">الوحدة<input type="text" id="i_u" list="units" value="قطعة"></label>
    <label class="f">نبّهني لما يقل عن<input type="number" id="i_min" min="0" value="0"></label><label class="f">الموجود دلوقتي (جرد أول مرة)<input type="number" id="i_q" min="0" value="0"></label></div>
    <div class="bar"><button class="btn pri" id="i_go">${ic("save")}حفظ</button></div>`, s=>{
    const q=x=>s.querySelector(x);
    q("#i_go").onclick=async()=>{ const name=q("#i_n").value.trim(); if(!name){ toast("اكتب اسم الصنف"); return; } q("#i_go").disabled=true;
      try{ const q0=+q("#i_q").value||0, ops=[{ t:"items", op:"insert", as:"it", row:{ name, unit:q("#i_u").value.trim()||"قطعة", min_qty:+q("#i_min").value||0 } }];
        if(q0) ops.push({ t:"stock_moves", op:"insert", row:{ item_id:"@it", qty:q0, reason:"جرد", note:"رصيد أول مدة", created_by:me.id } });
        await writeMany(ops); changed(); closeSheet(); toast("اتضاف ✓"); }
      catch(e){ q("#i_go").disabled=false; toast(`الصنف ماتضافش — ${errMsg(e,"money","item")}`); } };
  });
}
function moveSheet(itemId){
  const its=items(); if(!its.length){ toast("ضيف صنف الأول"); return; }
  sheet("حركة مخزن",`<div class="grid2">
      <label class="f">الصنف<select id="s_it">${its.map(i=>`<option value="${i.id}" ${i.id===itemId?"selected":""}>${esc(i.name)} — موجود ${num(stockOf().get(i.id)||0)} ${esc(i.unit)}</option>`).join("")}</select></label>
      <label class="f">داخل ولا خارج<select id="s_dir"><option value="in">داخل المخزن</option><option value="out">خارج من المخزن</option></select></label>
      <label class="f">الكمية<input type="number" id="s_q" min="0" step="any"></label>
      <label class="f">السبب<select id="s_r"><option>شراء</option><option>تبرع</option><option>صرف</option><option>تالف</option><option>جرد (تصحيح)</option></select></label>
      <label class="f">التاريخ<input type="date" id="s_d" value="${today}"></label>
      <label class="f" id="s_costbox">تكلفة الشراء (اختياري — بتتسجل مصروف)<input type="number" id="s_cost" min="0" step="any"></label>
    </div><label class="f">ملاحظة<input type="text" id="s_note"></label><div class="bar"><button class="btn pri" id="s_go">${ic("save")}حفظ</button></div>`, s=>{
    const q=x=>s.querySelector(x);
    const sync=()=>{ q("#s_costbox").hidden=!(q("#s_dir").value==="in"&&q("#s_r").value==="شراء"); }; q("#s_dir").onchange=()=>{ q("#s_r").value=q("#s_dir").value==="in"?"شراء":"صرف"; sync(); }; q("#s_r").onchange=sync; sync();
    q("#s_go").onclick=async()=>{ const n=+q("#s_q").value||0; if(n<=0){ toast("اكتب الكمية"); return; }
      const it=IT.get(q("#s_it").value), out=q("#s_dir").value==="out", have=stockOf().get(it.id)||0;
      if(out&&n>have&&!await ask(`الموجود ${num(have)} ${it.unit} بس.`,{title:"الكمية مش موجودة",ok:"سجّل برضو"})) return;
      q("#s_go").disabled=true; const date=q("#s_d").value||today, cost=+q("#s_cost").value||0;
      try{ const ops=[{ t:"stock_moves", op:"insert", row:{ item_id:it.id, date, qty:out?-n:n, reason:q("#s_r").value, note:q("#s_note").value.trim(), created_by:me.id } }];
        if(!out&&q("#s_r").value==="شراء"&&cost>0) ops.push({ t:"ledger", op:"insert", row:{ date, direction:"out", amount:cost, account:"الخزينة", category:"شراء مواد", party:"", note:`${num(n)} ${it.unit} ${it.name}`, created_by:me.id } });
        await writeMany(ops); changed(); closeSheet(); toast("اتسجل ✓"); }catch(e){ q("#s_go").disabled=false; toast(`الحركة ماتسجلتش — ${errMsg(e,"money","stock_move")}`); } };
  });
}
function itemHistory(id){
  const it=IT.get(id), moves=[...SM.values()].filter(m=>m.item_id===id).sort(byDate);
  sheet(`${it.name} — موجود ${num(stockOf().get(id)||0)} ${it.unit}`,`
    ${canMoney()?`<div class="bar"><button class="btn pri" id="h_mv">${ic("plus")}حركة</button></div>`:""}
    <div class="tbl"><table><thead><tr><th>التاريخ</th><th>داخل</th><th>خارج</th><th>السبب</th><th>ملاحظة</th></tr></thead><tbody>
    ${moves.map(m=>`<tr class="${live(m)?"":"cancel"}"><td class="n">${dLabel(m.date)}</td><td class="n in">${+m.qty>0?num(+m.qty):""}</td><td class="n out">${+m.qty<0?num(-m.qty):""}</td><td>${esc(m.reason)}</td><td class="why">${esc(m.note)}${m.batch_id&&K.get(m.batch_id)?` · ${esc(K.get(m.batch_id).title)}`:""}</td></tr>`).join("")||`<tr><td colspan="5" class="empty">مفيش حركات</td></tr>`}
    </tbody></table></div>`, s=>{ const b=s.querySelector("#h_mv"); if(b) b.onclick=()=>moveSheet(id); });
}
function donorSheet(){
  sheet("متبرع جديد",`<div class="grid2"><label class="f">الاسم<input type="text" id="o_n"></label><label class="f">فرد ولا جهة<select id="o_k"><option>فرد</option><option>جهة</option></select></label>
    <label class="f">التليفون<input type="text" id="o_p" inputmode="tel" dir="ltr"></label></div><label class="f">ملاحظات<input type="text" id="o_notes"></label><div class="bar"><button class="btn pri" id="o_go">${ic("save")}حفظ</button></div>`, s=>{
    const q=x=>s.querySelector(x);
    q("#o_go").onclick=async()=>{ const name=q("#o_n").value.trim(); if(!name){ toast("اكتب الاسم"); return; } q("#o_go").disabled=true;
      try{ await ins("donors",{ name, kind:q("#o_k").value, phone:q("#o_p").value.trim()||null, notes:q("#o_notes").value.trim(), created_by:me.id }); changed(); closeSheet(); toast("اتضاف ✓"); }catch(e){ q("#o_go").disabled=false; toast(errMsg(e)); } };
  });
}
// A donor's report: what they gave, and what was handed out from the lists carrying their name (totals only, no family names).
function donorView(id){
  const d=DN.get(id), x=donorStats(d);
  const body=`<div class="facts"><div><span>عدد التبرعات</span><strong>${num(x.ds.length)}</strong></div><div><span>نقدي</span><strong>${money(x.cash)}</strong></div><div><span>كشوف باسمه</span><strong>${num(x.lists.length)}</strong></div><div><span>أسر استلمت</span><strong>${num(x.fams)}</strong></div></div>
    <h4>التبرعات</h4><div class="tbl"><table><thead><tr><th>التاريخ</th><th>إيصال</th><th>القيمة</th><th>لـ</th></tr></thead><tbody>${x.ds.sort(byDate).map(v=>`<tr><td class="n">${dLabel(v.date)}</td><td class="n">${v.receipt_no}</td><td class="n">${v.kind==="نقدي"?money(+v.amount):`${num(+v.qty)} ${esc(IT.get(v.item_id)?.unit||"")} ${esc(IT.get(v.item_id)?.name||"")}`}</td><td>${esc(v.purpose)}</td></tr>`).join("")||`<tr><td colspan="4" class="empty">—</td></tr>`}</tbody></table></div>
    <h4>اتوزع إيه</h4><div class="tbl"><table><thead><tr><th>الكشف</th><th>أسر استلمت</th><th>الكمية</th></tr></thead><tbody>${x.lists.map(k=>{ const r=k.items.filter(i=>i.received); return `<tr><td>${esc(k.title)}</td><td class="n">${num(r.length)} من ${num(k.items.length)}</td><td class="n">${num(r.reduce((a,i)=>a+(+i.value||0),0))} ${esc(k.unit)}</td></tr>`; }).join("")||`<tr><td colspan="3" class="empty">مفيش كشوف مكتوب عليها اسمه (اكتب اسمه في «الجهة المتبرعة» في الكشف)</td></tr>`}</tbody></table></div>
    <div class="bar"><button class="btn" id="dv_print">${ic("printer")}طباعة تقرير المتبرع</button></div>`;
  sheet(d.name, body, s=>{ s.querySelector("#dv_print").onclick=()=>doPrint(`<div class="ps">${hdr()}<h1>تقرير المتبرع: ${esc(d.name)}</h1><div class="mo">حتى ${dLabel(today)}</div>${body.replace(/<div class="bar">[\s\S]*$/,"")}${signsHTML()}</div>`); });
}
function receiptHTML(d){
  const it=IT.get(d.item_id);
  return `<div class="ps">${hdr()}<h1>إيصال استلام تبرع رقم ${d.receipt_no}</h1><div class="mo">${dLabel(d.date)}${d.cancelled_at?" — <b>ملغي</b>":""}</div>
    <table class="kv"><tbody><tr><td>استلمنا من</td><td class="l">${esc(d.donor_name||"فاعل خير")}</td></tr>
    <tr><td>${d.kind==="نقدي"?"مبلغ وقدره":"تبرع عيني"}</td><td class="l"><b>${d.kind==="نقدي"?`${num(+d.amount)} جنيه (${esc(d.method)})`:`${num(+d.qty)} ${esc(it?.unit||"")} ${esc(it?.name||"")}`}</b></td></tr>
    ${d.purpose?`<tr><td>وذلك لـ</td><td class="l">${esc(d.purpose)}</td></tr>`:""}${d.notes?`<tr><td>ملاحظات</td><td class="l">${esc(d.notes)}</td></tr>`:""}</tbody></table>
    <p style="margin-top:14px">جزاكم الله خيرًا وجعله في ميزان حسناتكم.</p>
    <div class="signs"><div>المستلم<span></span><em>الاسم: <i></i></em><em>التوقيع: <i></i></em></div><div>أمين الصندوق<span></span><em>الاسم: <i></i></em><em>التوقيع: <i></i></em></div></div></div>`;
}
/* Closing a list: record what went out — cash lists into the accounts, in-kind lists out of their stock item. Only what was received. */
async function settleBatch(k){
  if(k.settledAt||!canMoney()) return;
  const got=k.items.filter(i=>i.received), total=got.reduce((a,i)=>a+(+i.value||0),0), t=T.get(k.typeId), item=t?.itemId?IT.get(t.itemId):null;
  if(!total) return;
  const cash=k.template==="cash"||k.unit==="جنيه";
  const msg=cash?`هيتسجل في الحسابات: خروج ${money(total)} من الخزينة (${got.length} أسرة استلمت).`:item?`هيخرج من المخزن: ${num(total)} ${item.unit} ${item.name} (${got.length} أسرة استلمت).`:"";
  if(!msg){ if(!cash&&!item) toast(`«${t?.name||k.typeName}» مش مربوط بصنف في المخزن — اربطه من «الإعدادات ← أنواع المساعدات» عشان الصرف يتخصم`); return; }
  if(!await ask(msg,{title:"نسجّل الصرف؟",ok:"سجّل",cancel:"مش دلوقتي"})) return;
  // Claim the list first (only if nobody recorded it yet), then write the entry — never two ledger rows for one list.
  const { data:claimed, error:ce } = await sb.from("batches").update({ settled_at:new Date().toISOString() }).eq("id",k.id).is("settled_at",null).select("id");
  if(ce){ toast(errMsg(ce)); return; }
  if(!claimed?.length){ toast("الكشف ده اتسجل صرفه قبل كده"); await refreshBatch(k.id); return; }
  try{
    if(cash) await ins("ledger",{ date:today, direction:"out", amount:total, account:"الخزينة", category:t?.name||k.typeName, party:k.title, batch_id:k.id, note:`${got.length} أسرة`, created_by:me.id });
    else await ins("stock_moves",{ item_id:item.id, date:today, qty:-total, reason:"صرف كشف", batch_id:k.id, note:`${got.length} أسرة`, created_by:me.id });
    await logIt("batch",k.id,cash?`تسجيل الصرف في الحسابات: ${money(total)}`:`خروج من المخزن: ${num(total)} ${item.unit}`);
    await refreshBatch(k.id); toast("اتسجل ✓");
  }catch(e){ await sb.from("batches").update({ settled_at:null }).eq("id",k.id); await refreshBatch(k.id); toast(errMsg(e)); }
}

/* ================= trips & activities =================
   A trip invites families; whoever calls records her answer and how many adults / kids are coming, right next to the
   call button. Everything saves as you tap (several people can call at once), and the totals update for everyone. */
const ANSWERS = { "جاية":{cls:"ok",label:"جاية ✓"}, "مش متأكدة":{cls:"maybe",label:"مش متأكدة"}, "مش جاية":{cls:"no",label:"مش جاية"} };
const events = memo(() => [...EV.values()].filter(e=>!e.archived_at).sort((a,b)=>(b.date||"").localeCompare(a.date||"")||(b.created_at||"").localeCompare(a.created_at||"")));
const rsvpsOf = memo(() => { const m=new Map(); for(const r of EP.values()) (m.get(r.event_id)||m.set(r.event_id,[]).get(r.event_id)).push(r); return m; });
const rsvps = id => rsvpsOf().get(id)||[];
// Children under 18, by the same rule as kidsInfo (birth date, or the school stage when there is no date — a university student is not a kid).
const kidsOf = b => kidsInfo(b).length;
// What she probably brings, to start from when she says «جاية»: herself + the kids on file (or the family minus her).
// her kids under 18 (or of unknown age), oldest first: [{ a: age or null, sex: "ولد" / "بنت" / null }]
const kidsInfo = b => (b.children||[]).map(k=>{ const st=inSchool(stageOf(k))||/رياض|حضانة/.test(stageOf(k))?stageOf(k):null, a=age(k.birth);
    return { a:a===""&&st?(stageAge(st)??""):a, stage:st, sex:kidSex(k)||null, name:(k.name||"").trim().split(/\s+/)[0]||null }; }).filter(k=>k.a===""||k.a<18).map(k=>({ ...k, a:k.a===""?null:k.a })).sort((x,y)=>(y.a??-1)-(x.a??-1));
const momAge = b => { const p=parseNID(b.nationalId||"",now), a=age(b.birth||p.birth||""); return a===""||a<15||a>100?null:a; };
// Family size is used to guess the kids only when no children are on file at all.
const guessCounts = b => { const k=kidsOf(b), kids=(b.children||[]).length?k:(famSize(b)?Math.max(famSize(b)-1,0):0); const ki=kidsInfo(b).slice(0,kids); return { adults:1, kids, kid_ages:ki.map(k=>k.a), kid_sexes:ki.map(k=>k.sex), kid_names:ki.map(k=>k.name), kid_stages:ki.map(k=>k.stage), mother_age:momAge(b) }; };
const kidBand = a => { const i=AGE_BANDS.findIndex(([lo,hi])=>a>=lo&&a<=hi); return i<0?"":AGE_BANDS[i][1]>=200?`${AGE_BANDS[i][0]} وأكبر`:`من ${AGE_BANDS[i][0]} لـ ${AGE_BANDS[i][1]}`; };
// the ages typed for the kids actually coming (the list can be longer if «أطفال» went down)
const agesComing = r => (r.kid_ages||[]).slice(0,+r.kids||0);
const kidsComing = r => Array.from({length:+r.kids||0},(_,i)=>({ a:(r.kid_ages||[])[i]??null, sex:(r.kid_sexes||[])[i]||null, name:(r.kid_names||[])[i]||"", stage:(r.kid_stages||[])[i]||"" }));
// standby people: one entry per «احتياطي» — who, age (or school year), and why they're standby
const RSV_WHY = ["مش من الأسرة","فوق السن","تحت السن","لو فيه مكان","مرافق للأم"];
const reserveOf = r => Array.from({length:+r.reserve||0},(_,i)=>{ const x=(r.reserve_list||[])[i]||{}; return { who:x.who??(i===0?r.reserve_who||"":""), age:x.age??null, stage:x.stage||"", why:x.why||"", coming:x.coming??null }; });
const reserveText = r => reserveOf(r).map(x=>[x.who||"؟",x.stage||(x.age!=null?`${x.age} سنة`:""),x.why?`(${x.why})`:"",x.coming===true?"— جاي ✓":x.coming===false?"— مش جاي":""].filter(Boolean).join(" ")).join("، ");
const ageTxt = k => k.stage?`${k.stage}${k.a!=null?` (${k.a} سنة)`:""}`:k.a!=null?`سن ${k.a}`:"السن ؟";
const kidsText = r => { const ks=kidsComing(r), known=ks.map(k=>[k.name, k.stage||k.a, k.sex].filter(x=>x!=null&&x!=="").join(" ")).filter(Boolean), n=ks.length-known.length;
  return [...known, ...(n?[`${num(n)} من غير بيانات`]:[])].join("، "); };   // a child with nothing on file is counted, not printed as «؟»
function eventTotals(id){
  const rs=rsvps(id), yes=rs.filter(r=>r.answer==="جاية"), maybe=rs.filter(r=>r.answer==="مش متأكدة");
  const sum=(a,f)=>a.reduce((s,r)=>s+(+r[f]||0),0);
  return { n:rs.length, yes:yes.length, sure:yes.filter(r=>r.sure).length, no:rs.filter(r=>r.answer==="مش جاية").length, maybe:maybe.length, open:rs.filter(r=>!r.answer).length,
    adults:sum(yes,"adults"), kids:sum(yes,"kids"), reserve:sum(yes,"reserve"), ...(()=>{ const all=yes.flatMap(reserveOf); return { rsvYes:all.filter(x=>x.coming===true).length, rsvNo:all.filter(x=>x.coming===false).length }; })(),
    people:sum(yes,"adults")+sum(yes,"kids")+yes.flatMap(reserveOf).filter(x=>x.coming===true).length, maybePeople:sum(maybe,"adults")+sum(maybe,"kids"),
    bands:(()=>{ const z=()=>({ n:0, ولد:0, بنت:0 }), m=new Map(AGE_BANDS.map(([lo])=>[kidBand(lo),z()])), none=z(), all=z();
      yes.forEach(r=>kidsComing(r).forEach(k=>{ const c=k.a==null?none:m.get(kidBand(k.a)); for(const x of [c,all]){ x.n++; if(k.sex) x[k.sex]++; } })); return { m, none, all }; })(),
    moms:yes.map(r=>r.mother_age).filter(a=>a!=null) };
}
const epName = id => B.get(EP.get(id)?.beneficiary_id)?.name || "";
const obHas = id => myOB().some(x => x.id === id);   // this family still has saves waiting: new ones queue behind them (never overtake)
const canRsvp = () => role==="manager"||role==="worker"||role==="helper";
// Save one family's answer. Taps show at once; the stepper waits half a second so + + + is one save.
const rsvpTimers=new Map(), rsvpPending=new Map(), rsvpInflight=new Map(), rsvpChain=new Map();
// Saves for one family go out one after another (never two at once), so an older save can't land after a newer one.
function setRsvp(id, patch, wait){
  const cur=EP.get(id); if(!cur) return; EP.set(id,{ ...cur, ...patch }); changed();
  rsvpPending.set(id,{ ...(rsvpPending.get(id)||{}), ...patch }); clearTimeout(rsvpTimers.get(id));
  return new Promise(res=>rsvpTimers.set(id,setTimeout(()=>{
    const run=async()=>{ const p=rsvpPending.get(id); if(!p) return; rsvpPending.delete(id);
      const queue=()=>{ enqueue({ kind:"rsvp", key:"rsvp:"+id, id, patch:p, label:epName(id) }); EP.set(id,{ ...EP.get(id), pending:true }); changed(); };
      if(obHas(id)){ queue(); flushOutbox(); return; }
      rsvpInflight.set(id,p);
      const { data, error } = await sb.from("event_people").update(p).eq("id",id).select().single();
      rsvpInflight.delete(id);
      if(error&&offlineErr(error)){ queue(); return; }
      if(error){ toast(errMsg(error)); const { data:fresh } = await sb.from("event_people").select("*").eq("id",id).single(); if(fresh) EP.set(id,{ ...fresh, ...(rsvpPending.get(id)||{}) }); }
      else if(data) EP.set(id,{ ...data, ...(rsvpPending.get(id)||{}) });
      changed(); };
    const next=(rsvpChain.get(id)||Promise.resolve()).then(run,run); rsvpChain.set(id,next); next.then(res,res);
  }, wait?500:0)));
}
/* One tick on trip day («أخد» / حضر) changes only its own slot in the database, so two phones ticking the same family
   never erase each other. Shows at once, then the row from the database (in order with this family's other saves). */
function epTick(id, local, fn, args){
  const cur=EP.get(id); if(!cur) return Promise.resolve(false);
  EP.set(id,{ ...cur, ...local }); changed();
  const go=async()=>{
    const queue=()=>{ enqueue({ kind:"ep", fn, args:{ ep:id, ...args }, id, local, label:epName(id) }); EP.set(id,{ ...EP.get(id), pending:true }); changed(); return true; };
    if(obHas(id)){ queue(); flushOutbox(); return true; }
    const { data, error } = await sb.rpc(fn, { ep:id, ...args });
    if(error&&offlineErr(error)) return queue();
    if(error){ toast(`العلامة ماتسجلتش — ${errMsg(error,"trip",fn)}`); const { data:fresh } = await sb.from("event_people").select("*").eq("id",id).single(); if(fresh) EP.set(id,{ ...fresh, ...(rsvpPending.get(id)||{}) }); changed(); return false; }
    EP.set(id,{ ...data, ...(rsvpPending.get(id)||{}) }); changed(); return true; };
  const next=(rsvpChain.get(id)||Promise.resolve()).then(go,go); rsvpChain.set(id,next); return next;
}
// A trip's supervisors / giveaway items are lists edited from several phones: apply this phone's change on top of the
// newest copy in the database (matched by id) instead of writing the whole list over it.
async function saveEventList(id, col, next, base){
  const { data:cur, error:e1 } = await sb.from("events").select(col).eq("id",id).single();
  if(e1){ toast(errMsg(e1,"trip",col)); return false; }
  const list=mergeById(base||[], next, cur[col]||[]);
  const { data, error } = await sb.from("events").update({ [col]:list }).eq("id",id).select().single();
  if(error){ toast(errMsg(error,"trip",col)); return false; } EV.set(id,data); changed(); return true;
}
// "ولاد 5 · بنات 4 — من 4 لـ 6: 3 (2 ولد، 1 بنت) · …"
function bandsText(bd, html){
  const B_=x=>html?`<b>${x}</b>`:x, sx=c=>c.ولد||c.بنت?` (${[c.ولد?`${num(c.ولد)} ولد`:"",c.بنت?`${num(c.بنت)} بنت`:""].filter(Boolean).join("، ")})`:"";
  const unk=bd.all.n-bd.all.ولد-bd.all.بنت;
  return `ولاد ${B_(num(bd.all.ولد))} · بنات ${B_(num(bd.all.بنت))}${unk?` · مش محدد ${num(unk)}`:""} — `+[...bd.m].filter(([,c])=>c.n).map(([l,c])=>`${l}: ${B_(num(c.n))}${sx(c)}`).concat(bd.none.n?[`من غير سن: ${num(bd.none.n)}${sx(bd.none)}`]:[]).join(" · ");
}
/* ---------- general lists (كشوف عامة) ----------
   Lists that have nothing to do with the cases: the general assembly's members, the board, volunteers… Each list has its own
   columns ({ id, name, blank }) and rows ({ id, v: { colId: value } }); «م» is always the row number. A blank column
   (التوقيع) is printed empty, to be filled by hand. Ticking rows (who actually came) makes a new list from them —
   e.g. «حضور الجمعية العمومية» with م · الاسم · رقم العضوية · التوقيع. */
const RS_TEMPLATES = [
  ["assembly", "أعضاء الجمعية العمومية", [["name","اسم العضو"],["no","رقم العضوية"]]],
  ["board", "أعضاء مجلس الإدارة", [["name","اسم العضو"],["role","الصفة"],["no","رقم العضوية"]]],
  ["blank", "كشف فاضي — الأعمدة من عندي", [["name","الاسم"]]],
];
const SIG_COL = () => ({ id:"sig", name:"التوقيع", blank:true });
const rosters = memo(() => [...RS.values()].filter(r=>!r.archived_at).sort((a,b)=>(b.updated_at||"").localeCompare(a.updated_at||"")));
const rsCols = r => (r.cols||[]).filter(c=>c&&c.id);
const rsVal = (row, c) => c.blank ? "" : String(row.v?.[c.id] ?? "");
const canRoster = () => canWrite();
const seeRosters = () => canWrite() || role === "viewer";
/* Saves on top of the newest copy in the database: rows and columns are merged by id, so two people adding members
   at the same time never erase each other. base = what this screen started from. */
async function saveRoster(id, next, base){
  const { data:cur, error:e1 } = await sb.from("rosters").select("*").eq("id",id).single();
  if(e1){ toast(errMsg(e1,"roster","save")); return false; }
  const patch = { updated_at:new Date().toISOString() };
  for(const k of ["title","note","archived_at"]) if(k in next) patch[k] = next[k];
  if(next.rows) patch.rows = mergeById(base?.rows||[], next.rows, cur.rows||[]);
  if(next.cols){ const order=next.cols.map(c=>c.id), at=c=>{ const i=order.indexOf(c.id); return i<0?order.length:i; };   // the order is the one chosen here
    patch.cols = mergeById(base?.cols||[], next.cols, cur.cols||[]).sort((a,b)=>at(a)-at(b)); }
  const { data, error } = await sb.from("rosters").update(patch).eq("id",id).select().single();
  if(error){ toast(errMsg(error,"roster","save")); return false; }
  RS.set(id, data); changed(); return data;
}
function vRosters(){
  const list=rosters();
  return `<div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">كشوف عامة</h2>${canRoster()?`<button class="btn pri" id="newRs">${ic("plus")}كشف جديد</button>`:""}</div>
  <p class="sub" style="margin-top:0">كشوف مالهاش علاقة بالحالات: أعضاء الجمعية العمومية، مجلس الإدارة، المتطوعين… بالأعمدة اللي تختارها، ومنها كشف حضور بخانة توقيع.</p>
  <div class="list">${list.map(r=>`<button class="item" data-roster="${r.id}"><span class="grow"><span class="nm">${esc(r.title||"كشف")}</span><br>
    <span class="sub">${num((r.rows||[]).length)} اسم · ${esc(rsCols(r).map(c=>c.name).join(" · "))}${r.note?` · ${esc(r.note)}`:""}</span></span></button>`).join("")||`<div class="empty">مفيش كشوف عامة لسه${canRoster()?" — اضغط «كشف جديد»":""}</div>`}</div>
  ${isMgr()?(()=>{ const old=[...RS.values()].filter(r=>r.archived_at); return old.length?`<details class="addbox"><summary>${ic("archive")} المؤرشفة (${num(old.length)})</summary><div class="list">${old.map(r=>`<div class="item"><span class="grow nm">${esc(r.title)}</span><button class="btn sm" data-rsback="${r.id}">${ic("undo")}رجّعه</button></div>`).join("")}</div></details>`:""; })():""}`;
}
function newRoster(from){
  const src=from?RS.get(from):null;
  sheet(src?"كشف جديد من «"+src.title+"»":"كشف جديد",`
    ${src?"":`<div class="seg" role="radiogroup" id="nr_t">${RS_TEMPLATES.map(([k,l],i)=>`<button class="${i?"":"on"}" data-t="${k}">${esc(l)}</button>`).join("")}</div>`}
    <label class="f">اسم الكشف<input type="text" id="nr_n" value="${esc(src?"حضور — "+src.title:RS_TEMPLATES[0][1])}"></label>
    <label class="f">سطر تحت العنوان (اختياري)<input type="text" id="nr_note" placeholder="مثال: اجتماع الجمعية العمومية العادي — ${dLabel(today)}" value="${esc(src?"":"")}"></label>
    <p class="sub">الأعمدة: <b id="nr_cols"></b> — تقدر تغيّرها بعدين من «أدوات الكشف ← الأعمدة».</p>
    <label class="chk"><input type="checkbox" id="nr_sig" ${src?"checked":""}> ضيف خانة «التوقيع» (بتتطبع فاضية)</label>
    <div class="bar"><button class="btn pri" id="nr_go">${ic("check")}اعمل الكشف</button></div>`,s=>{
    const q=x=>s.querySelector(x); let t=RS_TEMPLATES[0];
    const cols=()=>src?rsCols(src).filter(c=>!c.blank).map(c=>({ ...c })):t[2].map(([id,name])=>({ id, name }));
    const show=()=>{ q("#nr_cols").textContent=["م",...cols().map(c=>c.name),...(q("#nr_sig").checked?["التوقيع"]:[])].join(" · "); };
    s.querySelectorAll("#nr_t [data-t]").forEach(b=>b.onclick=()=>{ t=RS_TEMPLATES.find(x=>x[0]===b.dataset.t); s.querySelectorAll("#nr_t [data-t]").forEach(x=>x.classList.toggle("on",x===b)); if(t[0]!=="blank") q("#nr_n").value=t[1]; show(); });
    q("#nr_sig").onchange=show; show();
    q("#nr_go").onclick=async()=>{ const title=q("#nr_n").value.trim(); if(!title){ toast("اكتب اسم الكشف"); return; }
      const cs=[...cols(), ...(q("#nr_sig").checked?[SIG_COL()]:[])];
      const rows=src?(src.rows||[]).filter(r=>from&&newRoster.pick?.has(r.id)).map(r=>({ id:uuid4(), v:{ ...r.v } })):[];
      q("#nr_go").disabled=true;
      const { data, error } = await sb.from("rosters").insert({ title, note:q("#nr_note").value.trim(), cols:cs, rows, source:src?.id||null }).select().single();
      if(error){ q("#nr_go").disabled=false; toast(errMsg(error,"roster","new")); return; }
      RS.set(data.id, data); changed(); newRoster.pick=null; openRoster(data.id); toast(src?`اتعمل ✓ — ${num(rows.length)} اسم`:"اتعمل ✓ — ضيف الأسامي أو ارفعها من إكسيل"); };
  });
}
function rosterHTML(r, { cols, rows, title, note, signers }){
  return `<div class="ps">${hdr()}<h1>${esc(title)}</h1>${note?`<div class="mo">${esc(note)}</div>`:""}
    <table class="rs"><thead><tr><th style="width:6%">م</th>${cols.map(c=>`<th ${c.blank?`style="width:${c.id==="sig"?22:16}%"`:""}>${esc(c.name)}</th>`).join("")}</tr></thead><tbody>
    ${rows.map((row,i)=>`<tr><td>${i+1}</td>${cols.map(c=>`<td class="${/اسم/.test(c.name)?"nm":""}">${esc(rsVal(row,c))}</td>`).join("")}</tr>`).join("")}
    </tbody><tfoot><tr><td colspan="${cols.length+1}">الإجمالي: ${num(rows.length)}</td></tr></tfoot></table>
    ${signers.length?`<div class="signs">${signers.map(x=>`<div>${esc(x)}<span></span><em>الاسم: <i></i></em><em>التوقيع: <i></i></em></div>`).join("")}</div>`:""}</div>`;
}
// What to print: the title, which columns, extra empty columns (التوقيع…), only the ticked rows, signatures at the bottom.
function rosterPrint(r, picked, attend){
  const cols=rsCols(r), hasSig=cols.some(c=>c.blank);
  const w=document.createElement("div"); w.className="ask-scrim";
  w.innerHTML=`<div class="ask" role="dialog" aria-modal="true"><h2>${attend?"كشف حضور وتوقيع":"طباعة الكشف"}</h2>
    <label class="f">العنوان<input type="text" id="rp_t" value="${esc(attend&&!/حضور/.test(r.title)?"كشف حضور "+r.title:r.title)}"></label>
    <label class="f">سطر تحت العنوان<input type="text" id="rp_no" value="${esc(r.note||"")}" placeholder="مثال: اجتماع ${dLabel(today)}"></label>
    <div class="checks">${cols.map(c=>`<label><input type="checkbox" data-pc="${esc(c.id)}" checked> ${esc(c.name)}</label>`).join("")}
      ${hasSig?"":`<label><input type="checkbox" id="rp_sig" ${attend?"checked":""}> التوقيع (فاضية)</label>`}</div>
    <label class="f">خانات فاضية تانية (افصل بـ ،)<input type="text" id="rp_more" placeholder="مثال: ملاحظات، رقم التليفون"></label>
    ${picked.size?`<label class="chk"><input type="checkbox" id="rp_pick" checked> المختارين بس (${num(picked.size)} من ${num((r.rows||[]).length)})</label>`:""}
    <label class="f">توقيعات آخر الورقة (افصل بـ ،)<input type="text" id="rp_sg" value="${attend?"أمين السر، رئيس مجلس الإدارة":""}" placeholder="مثال: أمين السر، رئيس مجلس الإدارة"></label>
    <div class="bar"><button class="btn pri" data-a="1">${ic("printer")}كمّل</button><button class="btn" data-a="0">رجوع</button></div></div>`;
  const done=()=>{ w.remove(); document.removeEventListener("keydown",key,true); };
  const key=e=>{ if(e.key==="Escape"){ e.stopPropagation(); done(); } };
  const list=t=>t.split(/[،,]/).map(x=>x.trim()).filter(Boolean);
  w.onclick=e=>{ const a=e.target.closest("[data-a]"); if(!a){ if(e.target===w) done(); return; } if(a.dataset.a!=="1"){ done(); return; }
    const on=new Set([...w.querySelectorAll("[data-pc]:checked")].map(x=>x.dataset.pc));
    const cs=[...cols.filter(c=>on.has(c.id)), ...(w.querySelector("#rp_sig")?.checked?[SIG_COL()]:[]), ...list(w.querySelector("#rp_more").value).map((n,i)=>({ id:"x"+i, name:n, blank:true }))];
    if(!cs.length){ toast("اختار عمود واحد على الأقل"); return; }
    const rows=(w.querySelector("#rp_pick")?.checked?(r.rows||[]).filter(x=>picked.has(x.id)):(r.rows||[]));
    const title=w.querySelector("#rp_t").value.trim()||r.title;
    const html=rosterHTML(r,{ cols:cs, rows, title, note:w.querySelector("#rp_no").value.trim(), signers:list(w.querySelector("#rp_sg").value) });
    done(); doPrint(html, title); };
  document.addEventListener("keydown",key,true); document.body.appendChild(w); w.querySelector("#rp_t").focus();
}
function rosterXlsx(r){
  const cols=rsCols(r), rows=[[ORG],[ORG2],[r.title],...(r.note?[[r.note]]:[]),[],["م",...cols.map(c=>c.name)]];
  (r.rows||[]).forEach((row,i)=>rows.push([i+1,...cols.map(c=>{ const v=rsVal(row,c); return /^\d+$/.test(v)&&v.length<12?+v:v; })]));
  const box=document.createElement("div"); box.innerHTML=rosterHTML(r,{ cols, rows:r.rows||[], title:r.title, note:r.note, signers:[] });
  (async()=>{ try{ const sh=htmlToSheet(box,"زي الورقة"), lg=await logoPNG(); if(lg.png) sh.image=lg;
      saveFile(`${r.title}.xlsx`, new Blob([buildXlsx([sh, plainSheet("بيانات", rows, [6,...cols.map(c=>/اسم/.test(c.name)?32:16)])])],{ type:XLSX_TYPE })); }
    catch(e){ toast(`ماقدرناش نعمل الـExcel — ${errMsg(e,"roster","xlsx")}`); } })();
}
/* Rows from Excel (or pasted from it): the header row is the one with «اسم»; columns are matched by their title,
   new titles become new columns. A member already on the list (same membership no., or same name) is updated, not doubled. */
function rowsFromTable(r, table){
  const cols=rsCols(r).map(c=>({ ...c })), skip=/^(م|مسلسل|المسلسل|#|ن|رقم مسلسل)$/;
  const hi=table.findIndex(row=>row.some(c=>/اسم/.test(norm(String(c)))));
  let map;
  if(hi>=0) map=table[hi].map(c=>{ const h=String(c).trim(); if(!h||skip.test(norm(h))||/توقيع|امضاء|إمضاء/.test(h)) return null;
    let col=cols.find(c=>norm(c.name)===norm(h))||cols.find(c=>!c.blank&&(norm(c.name).includes(norm(h))||norm(h).includes(norm(c.name))));
    if(!col){ col={ id:"c"+uuid4().slice(0,6), name:h }; const at=cols.findIndex(c=>c.blank); at<0?cols.push(col):cols.splice(at,0,col); } return col.blank?null:col.id; });
  const body=hi>=0?table.slice(hi+1):table;
  if(hi<0){   // no titles: the list's own columns in order; a first column 1, 2, 3… is the «م»
    const data=cols.filter(c=>!c.blank).map(c=>c.id), serial=body.length>1&&body.every((row,i)=>String(row[0]).trim()===String(i+1));
    map=serial?[null,...data]:data; }
  const out=[]; for(const row of body){ const v={}; map.forEach((id,i)=>{ if(id&&String(row[i]??"").trim()) v[id]=String(row[i]).trim(); }); if(Object.keys(v).length) out.push(v); }
  return { cols, rows:out };
}
function mergeRosterRows(r, cols, incoming){
  const noCol=cols.find(c=>/عضوي|رقم/.test(c.name)&&!c.blank), nameCol=cols.find(c=>/اسم/.test(c.name));
  const rows=(r.rows||[]).map(x=>({ ...x, v:{ ...x.v } })); let added=0, updated=0;
  for(const v of incoming){
    const hit=rows.find(x=>(noCol&&v[noCol.id]&&String(x.v[noCol.id]||"")===v[noCol.id])||(!noCol||!v[noCol.id])&&nameCol&&v[nameCol.id]&&norm(x.v[nameCol.id]||"")===norm(v[nameCol.id]));
    if(hit){ if(JSON.stringify({ ...hit.v, ...v })!==JSON.stringify(hit.v)){ Object.assign(hit.v, v); updated++; } } else { rows.push({ id:uuid4(), v }); added++; } }
  return { rows, added, updated };
}
function openRoster(id){
  let q_="", picked=new Set(), toolsOpen=false, draftNew={}, base=JSON.parse(JSON.stringify(RS.get(id)||{}));
  const edit=()=>canRoster();
  const draw=()=>{ const r=RS.get(id); if(!r) return `<div class="empty">الكشف ده اتشال</div>`;
    const cols=rsCols(r), qq=norm(q_), rows=(r.rows||[]).map((x,i)=>({ x, i })).filter(({x})=>!qq||cols.some(c=>norm(rsVal(x,c)).includes(qq)));
    return `<div class="row" style="margin-bottom:8px"><span class="sub">${num((r.rows||[]).length)} اسم${r.note?` · ${esc(r.note)}`:""}${picked.size?` · <b>مختار ${num(picked.size)}</b>`:""}</span></div>
    <div class="bar"><button class="btn" id="rs_print">${ic("printer")}طباعة</button><button class="btn pri" id="rs_att">${ic("printer")}كشف حضور بالتوقيع</button><button class="btn" id="rs_xlsx">Excel</button>
      ${edit()&&picked.size?`<button class="btn gold" id="rs_fromPick">${ic("copy")}كشف جديد من المختارين (${num(picked.size)})</button>`:""}</div>
    ${edit()?`<details class="tools" ${toolsOpen?"open":""}><summary>${ic("edit")} أدوات الكشف <span class="sub">(الاسم، الأعمدة، رفع إكسيل، لصق، نسخة، أرشفة)</span></summary>
      <div class="grid2"><label class="f">اسم الكشف<input type="text" id="rs_t" value="${esc(r.title)}"></label><label class="f">سطر تحت العنوان<input type="text" id="rs_no" value="${esc(r.note||"")}"></label></div>
      <div class="sub" style="margin:6px 0">الأعمدة (م بيتكتب لوحده):</div>
      ${cols.map((c,i)=>`<div class="row" style="gap:6px;margin-bottom:6px;flex-wrap:nowrap"><input type="text" data-cn="${esc(c.id)}" value="${esc(c.name)}" aria-label="اسم العمود" style="flex:1">
        <select class="mini" data-ck="${esc(c.id)}" aria-label="نوع العمود"><option value="" ${c.blank?"":"selected"}>بيانات</option><option value="1" ${c.blank?"selected":""}>فاضية للكتابة باليد</option></select>
        <button class="btn sm" data-cu="${i}" ${i?"":"disabled"} aria-label="قبل">↑</button><button class="btn sm danger" data-cx="${esc(c.id)}" aria-label="شيل العمود">×</button></div>`).join("")}
      <div class="bar"><button class="btn sm" id="rs_addc">${ic("plus")}عمود</button>${cols.some(c=>c.id==="sig")?"":`<button class="btn sm" id="rs_addsig">${ic("plus")}خانة التوقيع</button>`}<button class="btn sm pri" id="rs_savec">${ic("save")}احفظ الاسم والأعمدة</button></div>
      <div class="bar"><label class="btn" style="cursor:pointer">${ic("sheet")}رفع إكسيل<input type="file" id="rs_up" accept=".xlsx,.xls,.csv" hidden></label><button class="btn" id="rs_paste">${ic("copy")}الصق من إكسيل</button><button class="btn" id="rs_copy">${ic("copy")}نسخة من الكشف</button>${isMgr()?`<button class="btn danger" id="rs_del">${ic("archive")}أرشفة</button>`:""}</div>
    </details>`:""}
    <input type="search" id="rs_q" placeholder="دوّر في الكشف" value="${esc(q_)}" style="margin-bottom:10px">
    <div class="tbl"><table class="rsT"><thead><tr>${edit()?`<th style="width:34px"><input type="checkbox" id="rs_all" aria-label="اختار الكل" ${picked.size&&picked.size===(r.rows||[]).length?"checked":""}></th>`:""}<th>م</th>${cols.map(c=>`<th>${esc(c.name)}</th>`).join("")}${edit()?"<th></th>":""}</tr></thead><tbody>
      ${rows.map(({x,i})=>`<tr>${edit()?`<td><input type="checkbox" data-pk="${x.id}" ${picked.has(x.id)?"checked":""} aria-label="اختار"></td>`:""}<td class="n">${i+1}</td>
        ${cols.map(c=>`<td>${c.blank?`<span class="sub">— باليد —</span>`:edit()?`<input type="text" class="fbin" data-rv="${x.id}" data-rc="${esc(c.id)}" value="${esc(rsVal(x,c))}" aria-label="${esc(c.name)}">`:esc(rsVal(x,c))}</td>`).join("")}
        ${edit()?`<td><button class="btn sm danger" data-rx="${x.id}" aria-label="شيل">×</button></td>`:""}</tr>`).join("")||`<tr><td colspan="${cols.length+3}" class="empty">${(r.rows||[]).length?"مفيش نتيجة":"الكشف فاضي — ضيف أسامي تحت أو ارفعها من إكسيل"}</td></tr>`}
      ${edit()?`<tr class="addrow"><td></td><td class="n">+</td>${cols.map(c=>`<td>${c.blank?"":`<input type="text" data-new="${esc(c.id)}" value="${esc(draftNew[c.id]||"")}" placeholder="${esc(c.name)}" aria-label="جديد — ${esc(c.name)}">`}</td>`).join("")}<td><button class="btn sm pri" id="rs_add" aria-label="ضيف">${ic("plus")}</button></td></tr>`:""}
    </tbody></table></div>`; };
  const s=sheet(RS.get(id)?.title||"كشف", draw(), mount, ()=>{ s.querySelector(".sh-body").innerHTML=draw(); mount(s); });
  function re(){ const b=s.querySelector(".sh-body"), sc=b.scrollTop; b.innerHTML=draw(); mount(s); b.scrollTop=sc; }
  async function save(next, msg){ const d=await saveRoster(id, next, base); if(d){ base=JSON.parse(JSON.stringify(d)); if(msg) toast(msg); re(); } return d; }
  function mount(s){ const q=x=>s.querySelector(x), r=RS.get(id); if(!r) return;
    printCtx=()=>({ html:rosterHTML(r,{ cols:rsCols(r), rows:r.rows||[], title:r.title, note:r.note, signers:[] }), title:r.title });
    q("#rs_print").onclick=()=>rosterPrint(RS.get(id), picked, false);
    q("#rs_att").onclick=()=>rosterPrint(RS.get(id), picked, true);
    q("#rs_xlsx").onclick=()=>rosterXlsx(RS.get(id));
    const sq=q("#rs_q"); sq.oninput=()=>{ q_=sq.value; re(); const n=s.querySelector("#rs_q"); n.focus(); n.setSelectionRange(n.value.length,n.value.length); };
    if(!edit()) return;
    const tl=q("details.tools"); if(tl) tl.ontoggle=()=>{ toolsOpen=tl.open; };
    q("#rs_all").onchange=e=>{ picked=e.target.checked?new Set((r.rows||[]).map(x=>x.id)):new Set(); re(); };
    s.querySelectorAll("[data-pk]").forEach(el=>el.onchange=()=>{ el.checked?picked.add(el.dataset.pk):picked.delete(el.dataset.pk); re(); });
    const fp=q("#rs_fromPick"); if(fp) fp.onclick=()=>{ newRoster.pick=new Set(picked); newRoster(id); };
    s.querySelectorAll("[data-rv]").forEach(el=>el.onchange=async()=>{ const cur=RS.get(id), rows=(cur.rows||[]).map(x=>x.id===el.dataset.rv?{ ...x, v:{ ...x.v, [el.dataset.rc]:el.value.trim() } }:x); await save({ rows }); });
    s.querySelectorAll("[data-rx]").forEach(el=>el.onclick=async()=>{ const cur=RS.get(id), gone=(cur.rows||[]).find(x=>x.id===el.dataset.rx); if(!gone) return;
      if(await save({ rows:(cur.rows||[]).filter(x=>x.id!==gone.id) })){ picked.delete(gone.id); const c0=rsCols(cur).find(c=>!c.blank);
        undoable(`اتشال ${c0?rsVal(gone,c0):""}`, async()=>!!(await save({ rows:[...(RS.get(id).rows||[]), gone] }))); } });
    const add=async()=>{ const v={}; s.querySelectorAll("[data-new]").forEach(el=>{ if(el.value.trim()) v[el.dataset.new]=el.value.trim(); });
      if(!Object.keys(v).length){ s.querySelector("[data-new]")?.focus(); return; }
      draftNew={}; if(await save({ rows:[...(RS.get(id).rows||[]), { id:uuid4(), v }] })) s.querySelector("[data-new]")?.focus(); else draftNew=v; };
    q("#rs_add").onclick=add; s.querySelectorAll("[data-new]").forEach(el=>{ el.oninput=()=>{ draftNew[el.dataset.new]=el.value; }; el.onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); add(); } }; });
    // columns
    let cs=rsCols(r).map(c=>({ ...c }));
    s.querySelectorAll("[data-cn]").forEach(el=>el.oninput=()=>{ cs.find(c=>c.id===el.dataset.cn).name=el.value.trim(); });
    s.querySelectorAll("[data-ck]").forEach(el=>el.onchange=()=>{ cs.find(c=>c.id===el.dataset.ck).blank=!!el.value; });
    const saveCols=async(list,msg)=>{ if(list.some(c=>!c.name)){ toast("كل عمود لازم يبقى ليه اسم"); return; }
      const d=await saveRoster(id,{ title:q("#rs_t").value.trim()||r.title, note:q("#rs_no").value.trim(), cols:list }, base); if(!d) return;
      base=JSON.parse(JSON.stringify(d)); toast(msg||"اتحفظ ✓"); s.querySelector(".sh-head h2").textContent=d.title; re(); };
    s.querySelectorAll("[data-cu]").forEach(el=>el.onclick=()=>{ const i=+el.dataset.cu; [cs[i-1],cs[i]]=[cs[i],cs[i-1]]; saveCols(cs); });
    s.querySelectorAll("[data-cx]").forEach(el=>el.onclick=async()=>{ const c=cs.find(x=>x.id===el.dataset.cx); if(cs.length<2){ toast("لازم يفضل عمود واحد على الأقل"); return; }
      if(!c.blank&&(r.rows||[]).some(x=>x.v?.[c.id])&&!await ask(`عمود «${c.name}» فيه بيانات. لو شلته هيختفي من الكشف والطباعة (البيانات بتفضل محفوظة لو رجّعته بنفس الاسم من «تراجع»).`,{ ok:"شيل العمود", danger:true })) return;
      const before=cs.map(x=>({ ...x })); await saveCols(cs.filter(x=>x.id!==c.id), `اتشال عمود «${c.name}»`); undoable(`اتشال عمود «${c.name}»`, async()=>{ const d=await saveRoster(id,{ cols:before }, base); if(d){ base=JSON.parse(JSON.stringify(d)); re(); } return !!d; }); });
    q("#rs_addc").onclick=()=>{ const c={ id:"c"+uuid4().slice(0,6), name:"عمود "+(cs.length+1) }, at=cs.findIndex(x=>x.blank); saveCols(at<0?[...cs,c]:[...cs.slice(0,at),c,...cs.slice(at)], "اتضاف عمود — غيّر اسمه واحفظ"); };
    const as=q("#rs_addsig"); if(as) as.onclick=()=>saveCols([...cs, SIG_COL()], "اتضافت خانة التوقيع ✓");
    q("#rs_savec").onclick=()=>saveCols(cs);
    const importRows=async table=>{ const { cols, rows }=rowsFromTable(RS.get(id), table); if(!rows.length){ toast("مالقيناش أسامي في الملف"); return; }
      const m=mergeRosterRows(RS.get(id), cols, rows);
      const newCols=cols.filter(c=>!rsCols(RS.get(id)).some(x=>x.id===c.id));
      if(!m.added&&!m.updated&&!newCols.length){ toast(`كل الأسامي اللي في الملف (${num(rows.length)}) موجودة في الكشف — مفيش جديد`); return; }
      if(!await ask(`هيتضاف ${num(m.added)} اسم${m.updated?` ويتحدّث ${num(m.updated)}`:""}${newCols.length?`، وأعمدة جديدة: ${newCols.map(c=>c.name).join("، ")}`:""}.`,{ ok:"تمام" })) return;
      const d=await saveRoster(id,{ cols, rows:m.rows }, base); if(d){ base=JSON.parse(JSON.stringify(d)); toast(`اتضاف ${num(m.added)} ✓`); re(); } };
    q("#rs_up").onchange=async e=>{ const f=e.target.files[0]; if(!f) return;
      try{ if(!window.XLSX){ toast("بنجهّز قراية الإكسيل…"); await loadXlsx(); } }catch(err){ toast("مقدرناش نقرا الإكسيل — جرّب تاني"); return; }
      let wb; try{ wb=/\.csv$/i.test(f.name)?XLSX.read(await f.text(),{ type:"string" }):XLSX.read(await f.arrayBuffer(),{ type:"array" }); }catch(err){ toast(`الملف «${f.name}» مش إكسيل`); return; }
      const table=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{ header:1, raw:false, defval:"" }).filter(row=>row.some(c=>String(c).trim()));
      importRows(table); };
    q("#rs_paste").onclick=()=>{ const w=document.createElement("div"); w.className="ask-scrim";
      w.innerHTML=`<div class="ask" role="dialog" aria-modal="true"><h2>الصق من إكسيل</h2><p class="sub" style="margin-top:0">انسخ الصفوف من الإكسيل (ومعاها صف العناوين لو موجود) والصقها هنا. من غير عناوين، الأعمدة بتتاخد بنفس ترتيب الكشف: ${esc(rsCols(r).filter(c=>!c.blank).map(c=>c.name).join("، "))}.</p>
        <textarea id="ps_t" rows="8" style="width:100%"></textarea><div class="bar"><button class="btn pri" data-a="1">ضيف</button><button class="btn" data-a="0">رجوع</button></div></div>`;
      w.onclick=e=>{ const a=e.target.closest("[data-a]"); if(!a){ if(e.target===w) w.remove(); return; } const t=w.querySelector("#ps_t").value; w.remove(); if(a.dataset.a!=="1"||!t.trim()) return;
        importRows(t.split(/\r?\n/).filter(l=>l.trim()).map(l=>l.split("\t"))); };
      document.body.appendChild(w); w.querySelector("#ps_t").focus(); };
    q("#rs_copy").onclick=()=>{ newRoster.pick=new Set((r.rows||[]).map(x=>x.id)); newRoster(id); };
    const del=q("#rs_del"); if(del) del.onclick=async()=>{ if(!await ask(`«${r.title}» هيتنقل للأرشيف (تقدر ترجّعه).`,{ ok:"أرشفة", danger:true })) return;
      if(await saveRoster(id,{ archived_at:new Date().toISOString() }, base)){ closeSheet(); undoable(`اتأرشف «${r.title}»`, async()=>!!(await saveRoster(id,{ archived_at:null }, RS.get(id)))); } };
  }
}
function vEvents(){
  const list=events();
  return `<div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">رحلات وأنشطة</h2>${canWrite()?`<button class="btn pri" id="newEv">${ic("plus")}رحلة / نشاط جديد</button>`:""}</div>
  <div class="list">${list.map(e=>{ const t=eventTotals(e.id); return `<button class="item" data-event="${e.id}"><span class="grow"><span class="nm">${esc(e.title)}</span><br>
    <span class="sub">${e.date?dLabel(e.date)+" · ":""}${e.place?esc(e.place)+" · ":""}جاية ${num(t.yes)} أسرة · ${num(t.people)} فرد (${num(t.adults)} مسؤول، ${num(t.kids)} من الأبناء) · اتردّ ${num(t.n-t.open)} من ${num(t.n)}</span></span>
    ${e.capacity?`<span class="chip ${t.people>e.capacity?"red":""}">${num(t.people)}/${num(e.capacity)} كرسي</span>`:""}</button>`; }).join("")||`<div class="empty">مفيش رحلات لسه${canWrite()?" — اضغط «رحلة / نشاط جديد»":""}</div>`}</div>`;
}
function newEvent(){
  const st={ types:new Set(CASE_TYPES), activeOnly:true, kidsOnly:false };
  const pick=()=>people().filter(b=>(!st.activeOnly||b.status==="نشط")&&st.types.has(b.caseType||"غير محدد")&&(!st.kidsOnly||kidsOf(b)>0||famSize(b)>1));
  sheet("رحلة / نشاط جديد",`
    <div class="grid2">
      <label class="f">الاسم<input type="text" id="ev_t" placeholder="مثال: رحلة الإسكندرية"></label>
      <label class="f">اليوم<input type="date" id="ev_d"></label>
      <label class="f">المكان (اختياري)<input type="text" id="ev_p"></label>
      <label class="f">عدد الكراسي / الأماكن (اختياري)<input type="number" id="ev_c" min="1" placeholder="مثال: 50"></label>
    </div>
    <h4>مين يتعزم</h4>
    <div class="seg" id="ev_types">${CASE_TYPES.map(t=>`<button class="on" data-ty="${esc(t)}">${esc(t)}</button>`).join("")}</div>
    <label class="chk"><input type="checkbox" id="ev_act" checked> الحالات النشطة بس</label>
    <label class="chk"><input type="checkbox" id="ev_kids"> اللي عندها أبناء بس</label>
    <div class="note" id="ev_n"></div>
    <label class="f">ملاحظات<input type="text" id="ev_notes" placeholder="مثال: التجمع 7 الصبح قدام الجمعية"></label>
    <div class="bar"><button class="btn pri" id="ev_go">${ic("save")}اعمل الكشف</button></div>`, s=>{
    const q=x=>s.querySelector(x);
    const cnt=()=>{ q("#ev_n").innerHTML=`${ic("info")} <span>هيتعزم <b>${num(pick().length)}</b> أسرة — تقدر تضيف أو تشيل بعدين.</span>`; };
    s.querySelectorAll("[data-ty]").forEach(el=>el.onclick=()=>{ const t=el.dataset.ty; st.types.has(t)?st.types.delete(t):st.types.add(t); el.classList.toggle("on"); cnt(); });
    q("#ev_act").onchange=e=>{ st.activeOnly=e.target.checked; cnt(); }; q("#ev_kids").onchange=e=>{ st.kidsOnly=e.target.checked; cnt(); }; cnt();
    q("#ev_go").onclick=async()=>{ const title=q("#ev_t").value.trim(); if(!title){ toast("اكتب اسم الرحلة"); return; } const fams=pick(); const go=q("#ev_go"); go.disabled=true;
      try{ const e=await ins("events",{ title, date:q("#ev_d").value||null, place:q("#ev_p").value.trim(), capacity:Math.max(0,Math.round(+q("#ev_c").value||0))||null, notes:q("#ev_notes").value.trim() });
        for(let i=0;i<fams.length;i+=300){ const { data, error } = await sb.from("event_people").insert(fams.slice(i,i+300).map(b=>({ event_id:e.id, beneficiary_id:b.id }))).select(); if(error) throw error; data.forEach(r=>EP.set(r.id,r)); }
        await logIt("event",e.id,`رحلة جديدة: ${title} (${fams.length} أسرة)`); changed(); openEvent(e.id); toast(`اتعمل ✓ ${num(fams.length)} أسرة`); }
      catch(err){ go.disabled=false; toast(errMsg(err)); } };
  });
}
/* A new trip list from an old one — e.g. the final list with only the families who said «جاية».
   Their answers, numbers, kids' names / ages and the supervisors come along; add or remove people after as usual. */
function copyEvent(id){
  const e=EV.get(id);
  const RULES={ sure:["جاية أكيد بس",r=>r.answer==="جاية"&&r.sure], yes:["جاية بس",r=>r.answer==="جاية"], yesmaybe:["جاية + مش متأكدة",r=>r.answer==="جاية"||r.answer==="مش متأكدة"], notno:["الكل ما عدا مش جاية",r=>r.answer!=="مش جاية"], all:["الكل",()=>true] };
  const cnt=k=>rsvps(id).filter(RULES[k][1]).length;
  sheet("نسخة جديدة من الرحلة",`
    <label class="f">اسم الكشف الجديد<input type="text" id="ec_t" value="${esc(e.title)} — الكشف النهائي"></label>
    <h4>مين ينزل في الكشف الجديد</h4>
    <div class="list">${Object.entries(RULES).map(([k,[l]],i)=>`<label class="item"><input type="radio" name="ec_r" value="${k}" ${k===(cnt("sure")?"sure":"yes")?"checked":""} style="width:20px;height:20px"><span class="grow">${l}</span><b>${num(cnt(k))} أسرة</b></label>`).join("")}</div>
    <label class="chk"><input type="checkbox" id="ec_keep" checked> انقل الردود والأعداد وأسماء وأعمار الأبناء</label>
    <label class="chk"><input type="checkbox" id="ec_sup" ${(e.supervisors||[]).length?"checked":""}> انقل المشرفين (${num((e.supervisors||[]).length)})</label>
    <div class="note">${ic("info")} <span>الكشف القديم بيفضل زي ما هو. وفي الجديد تقدر تضيف أو تشيل أسر عادي.</span></div>
    <div class="bar"><button class="btn pri" id="ec_go">${ic("save")}اعمل النسخة</button><button class="btn" id="ec_back">رجوع</button></div>`, s=>{
    const q=x=>s.querySelector(x);
    q("#ec_back").onclick=()=>openEvent(id);
    q("#ec_go").onclick=async()=>{ const title=q("#ec_t").value.trim(); if(!title){ toast("اكتب اسم الكشف"); return; }
      const rule=s.querySelector("input[name=ec_r]:checked").value, keep=q("#ec_keep").checked, rows=rsvps(id).filter(RULES[rule][1]); const go=q("#ec_go"); go.disabled=true;
      try{ const ne=await ins("events",{ title, date:e.date, place:e.place||"", capacity:e.capacity, notes:e.notes||"", supervisors:q("#ec_sup").checked?(e.supervisors||[]):[] });
        const pick=r=>({ event_id:ne.id, beneficiary_id:r.beneficiary_id, ...(keep?{ answer:r.answer, adults:r.adults, kids:r.kids, kid_ages:r.kid_ages||[], kid_sexes:r.kid_sexes||[], kid_names:r.kid_names||[], kid_stages:r.kid_stages||[], mother_age:r.mother_age??null, note:r.note||"", sure:!!r.sure, sure_at:r.sure?r.sure_at||null:null, reserve:+r.reserve||0, reserve_who:r.reserve_who||"", reserve_list:r.reserve_list||[] }:{}) });
        for(let i=0;i<rows.length;i+=300){ const { data, error } = await sb.from("event_people").insert(rows.slice(i,i+300).map(pick)).select(); if(error) throw error; data.forEach(r=>EP.set(r.id,r)); }
        await logIt("event",ne.id,`نسخة من «${e.title}» (${RULES[rule][0]}: ${rows.length} أسرة)`); changed(); openEvent(ne.id); toast(`اتعمل ✓ ${num(rows.length)} أسرة`); }
      catch(err){ go.disabled=false; toast(errMsg(err)); } };
  });
}
function editEvent(id){
  const e=EV.get(id);
  sheet("تعديل الرحلة",`<div class="grid2"><label class="f">الاسم<input type="text" id="ee_t" value="${esc(e.title)}"></label><label class="f">اليوم<input type="date" id="ee_d" value="${esc(e.date||"")}"></label>
    <label class="f">المكان<input type="text" id="ee_p" value="${esc(e.place||"")}"></label><label class="f">عدد الكراسي<input type="number" id="ee_c" min="1" value="${e.capacity||""}"></label><label class="f">عدد الباصات<input type="number" id="ee_b" min="1" max="20" value="${e.buses||2}"></label></div>
    <label class="f">ملاحظات<input type="text" id="ee_n" value="${esc(e.notes||"")}"></label>
    <div class="bar"><button class="btn pri" id="ee_go">${ic("save")}حفظ</button><button class="btn" id="ee_back">رجوع</button><span class="grow"></span><button class="btn danger" id="ee_arch">${ic("archive")}أرشفة الرحلة</button></div>`, s=>{
    const q=x=>s.querySelector(x);
    q("#ee_back").onclick=()=>openEvent(id);
    q("#ee_go").onclick=async()=>{ const patch={ title:q("#ee_t").value.trim()||e.title, date:q("#ee_d").value||null, place:q("#ee_p").value.trim(), capacity:Math.max(0,Math.round(+q("#ee_c").value||0))||null, buses:Math.max(1,Math.min(20,+q("#ee_b").value||2)), notes:q("#ee_n").value.trim() };
      const { data, error } = await sb.from("events").update(patch).eq("id",id).select().single(); if(error){ toast(errMsg(error)); return; } EV.set(id,data); changed(); openEvent(id); toast("اتحفظ ✓"); };
    q("#ee_arch").onclick=async()=>{ if(!await ask("الرحلة هتختفي من القايمة. تقدر ترجّعها بـ«تراجع».",{title:"أرشفة الرحلة؟",ok:"أرشفة"})) return;
      const { data, error } = await sb.from("events").update({ archived_at:new Date().toISOString(), archived_by:me.id }).eq("id",id).select().single(); if(error){ toast(errMsg(error)); return; }
      EV.set(id,data); changed(); closeSheet(); undoable(`«${e.title}» اتأرشفت`, async()=>{ const r=await sb.from("events").update({ archived_at:null, archived_by:null }).eq("id",id).select().single(); if(r.error){ toast(errMsg(r.error)); return false; } EV.set(id,r.data); changed(); }); };
  });
}
function openEvent(id){
  let q_="", only="all", addQ="", etab="fam", supEdit=null, dayF="all";
  const ctx="ev:"+id;
  const FIL={ all:"الكل", open:"لسه ماردّتش", noans:"ماردتش على التليفون", "جاية":"جاية", sure:"جاية أكيد ✓✓", unsure:"جاية ولسه مأكدتش", "مش متأكدة":"مش متأكدة", "مش جاية":"مش جاية" };
  const stp=(r,f,lbl,on)=>`<span class="stp"><small>${lbl}</small>${on?`<button data-st="${r.id}" data-f="${f}" data-d="-1" aria-label="${lbl} ناقص">−</button>`:""}<input type="number" min="0" max="50" inputmode="numeric" data-num="${r.id}" data-f="${f}" value="${+r[f]||0}" ${on?"":"disabled"} aria-label="${lbl}">${on?`<button data-st="${r.id}" data-f="${f}" data-d="1" aria-label="${lbl} زيادة">+</button>`:""}</span>`;
  const draw=()=>{
    const e=EV.get(id); if(!e) return ""; const t=eventTotals(id), edit=canRsvp(), cw=canWrite();
    const qq=norm(q_);
    const rows=rsvps(id).map(r=>({ r, b:B.get(r.beneficiary_id) })).filter(x=>x.b).sort(evOrder(id))
      .filter(({r,b})=>(findsCase(b,qq))
        &&(only==="all"||(only==="open"?!r.answer:only==="noans"?!r.answer&&lastCall(b.id,ctx)?.result==="مردش":only==="sure"?r.answer==="جاية"&&r.sure:only==="unsure"?r.answer==="جاية"&&!r.sure:r.answer===only)));
    const seats=e.capacity?e.capacity-t.people:null;
    return `<div class="sub">${e.date?dLabel(e.date):"من غير يوم"}${e.place?" · "+esc(e.place):""}${e.notes?" · "+esc(e.notes):""}</div>
    <div class="facts evfacts"><div class="ok"><span>جاية</span><strong>${num(t.yes)} أسرة</strong>${t.yes?`<small>أكيد ${num(t.sure)} من ${num(t.yes)}</small>`:""}</div><div><span>المسؤولين</span><strong>${num(t.adults)}</strong></div><div><span>الأبناء</span><strong>${num(t.kids)}</strong></div>
      <div class="${seats!=null&&seats<0?"neg":""}"><span>الإجمالي${e.capacity?` من ${num(e.capacity)} كرسي`:""}</span><strong>${num(t.people)}</strong>${seats!=null?`<small>${seats>=0?`فاضل ${num(seats)}`:`زيادة ${num(-seats)}`}</small>`:""}</div>
      ${t.reserve?(()=>{ const wait=t.reserve-t.rsvYes-t.rsvNo; return `<div class="rsv"><span>احتياطي</span><strong>${num(t.reserve)}</strong><small>جاي ${num(t.rsvYes)}${t.rsvNo?` · مش جاي ${num(t.rsvNo)}`:""}${wait?` · مستني ${num(wait)}`:""}</small>${wait?`<small>${seats==null?`لو جم: ${num(t.people+wait)}`:seats<=0?"مفيش كراسي للمستنيين":seats>=wait?"الكراسي تكفي المستنيين":`الكراسي تكفي ${num(seats)} من المستنيين`}</small>`:""}</div>`; })():""}
      <div><span>مش متأكدة</span><strong>${num(t.maybe)}</strong>${t.maybePeople?`<small>${num(t.maybePeople)} فرد</small>`:""}</div><div><span>مش جاية</span><strong>${num(t.no)}</strong></div><div><span>لسه</span><strong>${num(t.open)} من ${num(t.n)}</strong></div></div>
    ${t.kids||t.moms.length?`<div class="agesum">${t.kids?`<b>الأبناء:</b> ${bandsText(t.bands,true)}`:""}
      ${t.moms.length?`<br><b>المسؤولين:</b> من ${num(Math.min(...t.moms))} لـ ${num(Math.max(...t.moms))} سنة${t.moms.length<t.yes?` <span class="muted">(${num(t.yes-t.moms.length)} من غير سن)</span>`:""}`:""}</div>`:""}
    <div class="bar">${cw?`<button class="btn sm" id="e_edit">${ic("edit")}تعديل</button><button class="btn sm" id="e_copy">${ic("list")}نسخة جديدة</button>`:""}<button class="btn sm" id="e_print">${ic("printer")}طباعة اللي جايين</button><button class="btn sm" id="e_ages">${ic("printer")}الأبناء حسب السن</button><button class="btn sm" id="e_phones">${ic("phone")}أرقام اللي جايين (جروب)</button><button class="btn sm" id="e_x">Excel</button></div>
    <div class="seg etabs" role="tablist"><button class="${etab==="fam"?"on":""}" data-etab="fam">${ic("users")} الأسر</button><button class="${etab==="sup"?"on":""}" data-etab="sup">${ic("list")} المشرفين والمجموعات${(e.supervisors||[]).length?` (${num(e.supervisors.length)})`:""}</button><button class="${etab==="day"?"on":""}" data-etab="day">${ic("check")} يوم الرحلة (الباصات والحضور)</button><button class="${etab==="gift"?"on":""}" data-etab="gift">${ic("box")} توزيع</button></div>
    ${etab==="sup"?supPanel(id,supEdit):etab==="day"?dayPanel(id,dayF,q_):etab==="gift"?giftPanel(id):`
    <div class="row" style="margin:8px 0"><input type="search" id="e_q" placeholder="دوّر بالاسم أو الرقم أو التليفون" value="${esc(q_)}" style="flex:1 1 200px"></div>
    <div class="seg">${Object.entries(FIL).map(([k,l])=>`<button class="${only===k?"on":""}" data-evf="${k}">${l}</button>`).join("")}</div>
    <label class="sortl">مترتبة حسب <select id="e_sort"><option value="name">الاسم (أ ← ي)</option><option value="code" ${evSort.get(id)==="code"?"selected":""}>رقم الحالة</option><option value="sure" ${evSort.get(id)==="sure"?"selected":""}>ترتيب التأكيد (أكيد الأول)</option></select></label>
    <datalist id="rsv_why">${RSV_WHY.map(w=>`<option value="${w}">`).join("")}</datalist>
    <div class="list evlist">${rows.map(({r,b})=>{ const a=ANSWERS[r.answer], showN=r.answer==="جاية"||r.answer==="مش متأكدة", g=guessCounts(b);
      return `<div class="item col evrow ${a?"a-"+a.cls:rowCallCls(b.id,ctx)}${r.answer==="جاية"&&r.sure?" a-sure":""}">
        <div class="row" style="width:100%"><span class="code">${esc(fcode(b))}</span><span class="grow"><span class="nm">${esc(b.name)}</span><br><span class="sub">${kidsOf(b)?`${num(kidsOf(b))} أبناء متسجلين`:"مفيش أبناء متسجلين"}${famSize(b)?` · ${num(famSize(b))} أفراد`:""}</span></span>${callCell(b.id,b.phone,ctx)}${cw?`<button class="evrm" data-evrm="${r.id}" aria-label="شيل ${esc(b.name)} من الكشف">${ic("x")}شيل</button>`:""}</div>
        <div class="row evctl"><span class="seg ans" role="group" aria-label="ردها">${Object.entries(ANSWERS).map(([k,v])=>`<button class="${r.answer===k?"on "+v.cls:""}" data-ans="${k}" data-ep="${r.id}" ${edit?"":"disabled"}>${v.label}</button>`).join("")}</span>
          ${r.answer==="جاية"?`<button class="sure ${r.sure?"on":""}" data-sure="${r.id}" aria-pressed="${!!r.sure}" ${edit?"":"disabled"}>${r.sure?"أكيد ✓✓":"أكّدت؟ دوس هنا"}</button>${r.sure&&r.sure_at&&evSort.get(id)==="sure"?`<span class="sub">${esc(new Date(r.sure_at).toLocaleString("ar-EG",{day:"numeric",month:"numeric",hour:"numeric",minute:"2-digit"}))}</span>`:""}`:""}
          ${showN?`${stp(r,"adults","المسؤول",edit)}${stp(r,"kids","الأبناء",edit)}<span class="evsum">= <b>${num((+r.adults||0)+(+r.kids||0))}</b></span>${stp(r,"reserve","احتياطي",edit)}${+r.reserve?`<span class="ages rsvl"><small>الاحتياطي</small>${reserveOf(r).slice(0,20).map((x,i)=>`<span class="kid rsvp"><input type="text" class="kname" data-rv="${r.id}" data-i="${i}" data-k="who" value="${esc(x.who)}" placeholder="مين؟ (أختها)" ${edit?"":"disabled"} aria-label="الاحتياطي ${i+1} مين"><input type="text" class="kage" data-rv="${r.id}" data-i="${i}" data-k="age" value="${esc(x.stage||(x.age??""))}" placeholder="السن" ${edit?"":"disabled"} aria-label="سن الاحتياطي ${i+1}"><input type="text" class="rwhy" list="rsv_why" data-rv="${r.id}" data-i="${i}" data-k="why" value="${esc(x.why)}" placeholder="ليه احتياطي؟" ${edit?"":"disabled"} aria-label="سبب إنه احتياطي">${[["1","جاي ✓","boy"],["0","مش جاي","girl"]].map(([v,l,c])=>`<button class="sx ${String(x.coming===true?1:x.coming===false?0:"")===v?c:""}" data-rvc="${r.id}" data-i="${i}" data-v="${v}" aria-pressed="${String(x.coming===true?1:x.coming===false?0:"")===v}" ${edit?"":"disabled"}>${l}</button>`).join("")}</span>`).join("")}</span>`:""}`:""}
          ${showN?`<span class="ages"><small>سن المسؤولة</small><input type="number" min="10" max="110" inputmode="numeric" data-mom="${r.id}" value="${r.mother_age??""}" placeholder="؟" ${edit?"":"disabled"} aria-label="سن المسؤولة"></span>`:""}
          ${showN&&+r.kids?`<span class="ages"><small>الأبناء</small>${kidsComing(r).slice(0,20).map((k,i)=>`<span class="kid"><input type="text" class="kname" data-kn="${r.id}" data-i="${i}" value="${esc(k.name)}" placeholder="الاسم" ${edit?"":"disabled"} aria-label="اسم الطفل ${i+1}"><input type="text" class="kage" data-age="${r.id}" data-i="${i}" value="${esc(k.stage||(k.a??""))}" placeholder="السن / السنة" title="اكتب السن (مثلاً 9) أو السنة الدراسية (مثلاً 3 ثانوي)" ${edit?"":"disabled"} aria-label="سن الطفل ${i+1}">${["ولد","بنت"].map(x=>`<button class="sx ${k.sex===x?(x==="ولد"?"boy":"girl"):""}" data-sx="${r.id}" data-i="${i}" data-v="${x}" aria-pressed="${k.sex===x}" ${edit?"":"disabled"} aria-label="الطفل ${i+1} ${x}">${x}</button>`).join("")}</span>`).join("")}</span>`:""}
</div>
        ${showN||r.note?`<input type="text" class="evnote" data-note="${r.id}" value="${esc(r.note||"")}" placeholder="ملاحظة (مثال: معاها بنت أختها، محتاجة كرسي متحرك)" ${edit?"":"disabled"}>`:""}
        ${!showN&&!r.answer?`<span class="sub" style="font-size:12px">لو قالت جاية هنحط ${num(g.adults)} مسؤول و${num(g.kids)} من الأبناء وتقدر تعدّل</span>`:""}
      </div>`; }).join("")||`<div class="empty">مفيش نتيجة</div>`}</div>
    ${cw?`<details class="addbox" ${addQ?"open":""}><summary>${ic("plus")}ضيف أسرة للرحلة</summary><button class="btn sm" id="e_paper" style="margin-bottom:8px">${ic("edit")}من ورقة بخط الإيد</button><input type="search" id="e_add" placeholder="اكتب الاسم أو رقم الحالة" value="${esc(addQ)}"><div id="e_addRes"></div></details>`:""}`}`;
  };
  const mount=s=>{
    const q=x=>s.querySelector(x);
    bindCalls(s, ()=>refreshSheet());
    const es=q("#e_sort"); if(es) es.onchange=()=>{ evSort.set(id, es.value); refreshSheet(); };
    s.querySelectorAll("[data-evf]").forEach(el=>el.onclick=()=>{ only=el.dataset.evf; refreshSheet(); });
    s.querySelectorAll("[data-etab]").forEach(el=>el.onclick=()=>{ etab=el.dataset.etab; supEdit=null; refreshSheet(); });
    bindSup(s, id, v=>{ supEdit=v; refreshSheet(); });
    bindDay(s, id, v=>{ dayF=v; refreshSheet(); }, v=>{ q_=v; });
    bindGift(s, id);
    const eq=q("#e_q"); if(eq) eq.oninput=()=>{ q_=eq.value; const pos=eq.selectionStart; refreshSheet(); const n=$("#e_q"); if(n){ n.focus(); n.setSelectionRange(pos,pos); } };
    s.querySelectorAll("[data-ans]").forEach(el=>el.onclick=()=>{ const r=EP.get(el.dataset.ep), b=B.get(r.beneficiary_id), ans=el.dataset.ans, prev={ answer:r.answer, adults:r.adults, kids:r.kids, kid_ages:r.kid_ages||[], kid_sexes:r.kid_sexes||[], kid_names:r.kid_names||[], kid_stages:r.kid_stages||[], mother_age:r.mother_age??null };
      prev.sure=!!r.sure;
      const next=r.answer===ans?{ answer:"", sure:false }:ans==="مش جاية"?{ answer:ans, adults:0, kids:0, reserve:0, sure:false }:ans!=="جاية"?{ answer:ans, sure:false, ...((+r.adults||0)+(+r.kids||0)?{}:guessCounts(b)) }:{ answer:ans, ...((+r.adults||0)+(+r.kids||0)?(r.mother_age==null&&momAge(b)!=null?{ mother_age:momAge(b) }:{}):guessCounts(b)) };
      setRsvp(r.id,next); undoable(`${b.name}: ${next.answer?`«${next.answer}»`:"اتشال الرد"}`, ()=>setRsvp(r.id,prev)); });
    s.querySelectorAll("[data-st]").forEach(el=>el.onclick=()=>{ const r=EP.get(el.dataset.st), f=el.dataset.f; setRsvp(r.id,{ [f]:Math.max(0,Math.min(f==="reserve"?20:50,(+r[f]||0)+(+el.dataset.d))) }, true); });
    s.querySelectorAll("[data-rvc]").forEach(el=>el.onclick=()=>{ const r=EP.get(el.dataset.rvc), i=+el.dataset.i, list=reserveOf(r).map(x=>({ ...x })), v=el.dataset.v==="1";
      list[i].coming=list[i].coming===v?null:v; setRsvp(r.id,{ reserve_list:list }); });
    s.querySelectorAll("[data-rv]").forEach(el=>el.onchange=()=>{ const r=EP.get(el.dataset.rv), i=+el.dataset.i, list=reserveOf(r).map(x=>({ ...x }));
      if(el.dataset.k==="age"){ const p=parseKidAge(el.value); list[i].age=p.age; list[i].stage=p.stage||""; } else list[i][el.dataset.k]=el.value.trim();
      setRsvp(r.id,{ reserve_list:list, reserve_who:list.map(x=>x.who).filter(Boolean).join("، ") }); });
    s.querySelectorAll("[data-num]").forEach(el=>el.onchange=()=>setRsvp(el.dataset.num,{ [el.dataset.f]:Math.max(0,Math.min(el.dataset.f==="reserve"?20:50,Math.round(+el.value||0))) }));
    s.querySelectorAll("[data-note]").forEach(el=>el.onchange=()=>setRsvp(el.dataset.note,{ note:el.value.trim() }));
    s.querySelectorAll("[data-mom]").forEach(el=>el.onchange=()=>{ const v=el.value===""?null:Math.round(+el.value); if(v!=null&&(v<10||v>110)){ toast("السن لازم يبقى بين 10 و110"); return; } setRsvp(el.dataset.mom,{ mother_age:v }); });
    s.querySelectorAll("[data-kn]").forEach(el=>el.onchange=()=>{ const r=EP.get(el.dataset.kn), nm=Array.from({length:+r.kids||0},(_,i)=>(r.kid_names||[])[i]||null);
      nm[+el.dataset.i]=el.value.trim()||null; setRsvp(r.id,{ kid_names:nm }); });
    s.querySelectorAll("[data-sx]").forEach(el=>el.onclick=()=>{ const r=EP.get(el.dataset.sx), sx=Array.from({length:+r.kids||0},(_,i)=>(r.kid_sexes||[])[i]||null), i=+el.dataset.i;
      sx[i]=sx[i]===el.dataset.v?null:el.dataset.v; setRsvp(r.id,{ kid_sexes:sx }); });
    s.querySelectorAll("[data-age]").forEach(el=>el.onchange=()=>{ const r=EP.get(el.dataset.age), n=+r.kids||0, i=+el.dataset.i, p=parseKidAge(el.value);
      const ag=Array.from({length:n},(_,j)=>(r.kid_ages||[])[j]??null), st=Array.from({length:n},(_,j)=>(r.kid_stages||[])[j]||null);
      ag[i]=p.age; st[i]=p.stage; setRsvp(r.id,{ kid_ages:ag, kid_stages:st }); });
    s.querySelectorAll("[data-sure]").forEach(el=>el.onclick=()=>{ const r=EP.get(el.dataset.sure), b=B.get(r.beneficiary_id); setRsvp(r.id,{ sure:!r.sure, sure_at:r.sure?null:new Date().toISOString() });
      undoable(`${b.name}: ${r.sure?"اتشال «أكيد»":"جاية أكيد ✓✓"}`, ()=>setRsvp(r.id,{ sure:!!r.sure })); });
    s.querySelectorAll("[data-evrm]").forEach(el=>el.onclick=async()=>{ const r=EP.get(el.dataset.evrm), b=B.get(r.beneficiary_id);
      const { error } = await sb.from("event_people").delete().eq("id",r.id); if(error){ toast(errMsg(error)); return; } EP.delete(r.id); changed();
      undoable(`${b?.name||"الأسرة"} اتشالت من الرحلة`, async()=>{ const { id:_, updated_at, updated_by, ...row } = r; const { data, error:e2 } = await sb.from("event_people").insert({ ...row, id:r.id }).select().single(); if(e2){ toast(errMsg(e2)); return false; } EP.set(data.id,data); changed(); }); });
    if(q("#e_edit")) q("#e_edit").onclick=()=>editEvent(id);
    if(q("#e_copy")) q("#e_copy").onclick=()=>copyEvent(id);
    q("#e_print").onclick=async()=>{ const m=await pickTripPrint(); if(m) doPrint(eventHTML(id, m.mode, m.rsv, m.nid), EV.get(id).title); };
    q("#e_ages").onclick=()=>agesSheet(id);
    if(q("#e_paper")) q("#e_paper").onclick=()=>paperToEvent(id);
    q("#e_phones").onclick=()=>{ const rs=rsvps(id).filter(r=>r.answer==="جاية").map(r=>B.get(r.beneficiary_id)).filter(Boolean); phoneSheet(`${EV.get(id).title} — اللي جايين`, rs.map(b=>({ bid:b.id, name:b.name, phone:b.phone, code:b.code })), false, ctx); };
    q("#e_x").onclick=()=>eventXlsx(id);
    const ab=q("#e_add"); if(ab){ const res=()=>{ const qq=norm(addQ), inIt=new Set(rsvps(id).map(r=>r.beneficiary_id));
        const found=qq.length<2?[]:people().filter(b=>!inIt.has(b.id)&&findsCase(b,qq)).slice(0,8);
        q("#e_addRes").innerHTML=qq.length<2?"":`<div class="list" style="margin-top:6px">${found.map(b=>`<div class="item"><span class="code">${esc(fcode(b))}</span><span class="grow nm">${esc(b.name)}</span><button class="btn sm pri" data-evadd="${b.id}">${ic("plus")}ضيف</button></div>`).join("")||`<div class="empty">مفيش — أو موجودة أصلاً</div>`}</div>`;
        q("#e_addRes").querySelectorAll("[data-evadd]").forEach(el=>el.onclick=async()=>{ el.disabled=true; const { data, error } = await sb.from("event_people").insert({ event_id:id, beneficiary_id:el.dataset.evadd }).select().single();
          if(error){ el.disabled=false; toast(errMsg(error)); return; } EP.set(data.id,data); addQ=""; changed(); toast(`${B.get(data.beneficiary_id)?.name} اتضافت ✓`); }); };
      ab.oninput=()=>{ addQ=ab.value; res(); }; if(addQ) res(); }
  };
  if(!EV.get(id)) return;
  let mine=-1;
  // Redraw without losing the box being typed in (other callers' changes arrive while you type).
  const redraw=()=>{ const body=$("#scrim .sh-body"); if(!(body&&EV.get(id)&&sheetSeq===mine)) return;
    const ae=document.activeElement, keyOf=el=>["note","num","age","mom","kn","rv","k","f","i"].filter(k=>el.dataset[k]!=null).map(k=>`[data-${k}="${el.dataset[k]}"]`).join("");
    const key=ae&&body.contains(ae)&&ae.tagName==="INPUT"&&ae.type!=="search"?keyOf(ae):"", val=key?ae.value:null, pos=key&&ae.type==="text"?ae.selectionStart:null;
    body.innerHTML=draw(); mount($("#scrim"));
    if(key){ const n=body.querySelector(key); if(n){ const was=n.value; n.value=val; n.focus(); if(val!==was) n.addEventListener("blur",()=>{ if(n.isConnected) n.dispatchEvent(new Event("change")); },{ once:true }); if(pos!=null) n.setSelectionRange(pos,pos); } } };
  sheet(EV.get(id).title, draw(), mount, redraw); mine=sheetSeq;
}
/* ---------- trip supervisors & groups ---------- */
const supOpen = new Set();
const evSort = new Map();   // trip id → "sure": confirmed families first, in the order they were confirmed
const byCode2 = (a,b)=>String(a.b.code).localeCompare(String(b.b.code),"en",{numeric:true});
const evOrder = id => (evSort.get(id)||"name")==="name" ? (a,b)=>byName(a.b.name,b.b.name)||byCode2(a,b) : evSort.get(id)==="sure" ? (a,b)=>(+!(a.r.sure&&a.r.answer==="جاية")-+!(b.r.sure&&b.r.answer==="جاية"))||String(a.r.sure_at||"").localeCompare(String(b.r.sure_at||""))||byCode2(a,b) : byCode2;   // groups / the add form left open survive redraws
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const supRule = s => { const has=v=>v!==""&&v!=null, mn=esc(s.min), mx=esc(s.max);   // min/max come from the DB: escape before they reach innerHTML
  return `${s.sex==="ست"?"بتاخد":"بياخد"} ${s.takes==="الكل"?"ولاد وبنات":esc(s.takes)}${has(s.min)&&has(s.max)?` من ${mn} لـ ${mx} سنة`:has(s.min)?` من ${mn} سنة وأكبر`:has(s.max)?` لحد ${mx} سنة`:" كل الأعمار"}`; };
// the kids coming (one entry per child) and how they're split right now
function tripGroups(id){
  const kids=[];
  rsvps(id).filter(r=>r.answer==="جاية").forEach(r=>{ const b=B.get(r.beneficiary_id); if(!b) return;
    kidsComing(r).forEach((k,i)=>kids.push({ id:r.id+":"+i, fam:b.id, a:k.a, sex:k.sex, name:k.name, stage:k.stage, mom:b.name, code:b.code, phone:cleanPhone(b.phone) })); });
  const sups=EV.get(id)?.supervisors||[];
  return { kids, sups, ...assignKids(kids, sups) };
}
const kidLine = k => `${k.name?`<b>${esc(k.name)}</b> · `:""}${k.sex||"ولد/بنت ؟"} · ${esc(ageTxt(k))} — ${k.sex==="بنت"?"بنت":k.sex==="ولد"?"ابن":"ابن/بنت"} ${esc(k.mom)} (${esc(k.code)})`;
const sexCount = g => { const b=g.filter(k=>k.sex==="ولد").length, gi=g.filter(k=>k.sex==="بنت").length; return [b?`${num(b)} ولد`:"",gi?`${num(gi)} بنت`:""].filter(Boolean).join("، "); };
function supPanel(id, editing){
  const e=EV.get(id), cw=canWrite(), { kids, sups, groups, left } = tripGroups(id), ed=editing?(sups.find(x=>x.id===editing)||null):null;
  const form=cw?`<details class="addbox supform" data-keep="form" ${ed||!sups.length||supOpen.has("form")?"open":""}><summary>${ic(ed?"edit":"plus")}${ed?`تعديل «${esc(ed.name)}»`:"ضيف مشرف"}</summary>
    <div class="grid2"><label class="f">الاسم<input type="text" id="su_n" value="${esc(ed?.name||"")}"></label>
      <label class="f">راجل ولا ست<select id="su_s"><option ${ed?.sex==="راجل"?"selected":""}>راجل</option><option ${ed?.sex==="ست"?"selected":""}>ست</option></select></label>
      <label class="f">بياخد / بتاخد مين<select id="su_t">${["ولاد","بنات","الكل"].map(x=>`<option value="${x}" ${(ed?ed.takes:"ولاد")===x?"selected":""}>${x==="الكل"?"ولاد وبنات":x}</option>`).join("")}</select></label>
      <label class="f">التليفون (اختياري)<input type="tel" id="su_p" dir="ltr" value="${esc(ed?.phone||"")}"></label>
      <label class="f">السن من (اختياري)<input type="number" id="su_min" min="0" max="25" value="${ed?.min??""}"></label>
      <label class="f">لحد (اختياري)<input type="number" id="su_max" min="0" max="25" value="${ed?.max??""}"></label></div>
    <div class="bar"><button class="btn pri" id="su_go" data-sid="${ed?.id||""}">${ic("save")}${ed?"حفظ":"ضيف"}</button>${ed?`<button class="btn" id="su_cancel">إلغاء</button>`:""}</div></details>`:"";
  const placed=kids.length-left.length;
  return `${!kids.length?`<div class="note">${ic("info")} <span>لسه مفيش أبناء جايين — لما تسجل «جاية» وعدد الأبناء في تاب «الأسر»، هيتقسموا هنا.</span></div>`:
    `<div class="note ${left.length?"":"green"}">${ic("info")} <span>${num(kids.length)} من الأبناء جايين — اتوزع ${num(placed)} على ${num(sups.length)} مشرف${left.length?` · <b>${num(left.length)} مش متوزعين</b> (تحت)`:""}. التوزيع بيتعمل لوحده ويتحدّث مع أي تغيير.</span></div>`}
    ${form}
    <div class="list supgroups">${sups.map(sp=>{ const g=groups.get(sp.id)||[]; return `<details class="item col supg" data-keep="${sp.id}" ${supOpen.has(sp.id)?"open":""}><summary class="row" style="width:100%">
        <span class="chip ${sp.sex==="ست"?"girl":"boy"}">${esc(sp.sex)}</span><span class="grow"><span class="nm">${esc(sp.name)}</span><br><span class="sub">${supRule(sp)}${sp.phone?` · <span dir="ltr">${esc(sp.phone)}</span>`:""}</span></span>
        <span class="supn"><b>${num(g.length)}</b> فرد${g.length?`<small>${sexCount(g)}${(()=>{ const ag=g.filter(k=>k.a!=null).map(k=>k.a); if(!ag.length) return ""; const lo=Math.min(...ag), hi=Math.max(...ag); return lo===hi?` · سن ${num(lo)}`:` · من ${num(lo)} لـ ${num(hi)} سنة`; })()}</small>`:""}</span></summary>
        <div class="bar" style="margin:6px 0">${sp.phone?`<a class="btn sm" href="tel:${esc(cleanPhone(sp.phone))}">${ic("phone")}اتصل</a>`:""}${cw?`<button class="btn sm" data-sued="${sp.id}">${ic("edit")}تعديل</button><button class="btn sm danger" data-surm="${sp.id}">شيل</button>`:""}</div>
        <ol class="kids">${g.map(k=>`<li>${kidLine(k)}</li>`).join("")||`<li class="sub">مفيش أبناء لحد دلوقتي</li>`}</ol></details>`; }).join("")}</div>
    ${left.length?`<h4>مش متوزعين (${num(left.length)})</h4><div class="note red">${ic("alert")} <span>كمّل السن أو ولد/بنت في تاب «الأسر»، أو ضيف مشرف ليهم، أو وسّع سن مشرف.</span></div>
      <ol class="kids">${left.map(x=>`<li>${kidLine(x.kid)} — <b>${esc(x.why)}</b></li>`).join("")}</ol>`:""}
    ${sups.length&&kids.length?`<div class="bar"><button class="btn" id="su_print">${ic("printer")}طباعة المجموعات</button><button class="btn sm" id="su_x">Excel المجموعات</button></div>`:""}`;
}
async function saveSups(id, list, msg, undoPrev){
  if(!await saveEventList(id, "supervisors", list, EV.get(id).supervisors)) return false;
  if(undoPrev) undoable(msg, ()=>saveSups(id, undoPrev)); else if(msg) toast(msg);
  return true;
}
function bindSup(s, id, setEdit){
  const q=x=>s.querySelector(x);
  s.querySelectorAll("details[data-keep]").forEach(d=>d.ontoggle=()=>{ d.open?supOpen.add(d.dataset.keep):supOpen.delete(d.dataset.keep); });
  const sx=q("#su_s"), tk=q("#su_t"); if(sx&&tk) sx.onchange=()=>{ if(tk.value!=="الكل") tk.value=sx.value==="ست"?"بنات":"ولاد"; };
  if(q("#su_go")) q("#su_go").onclick=async()=>{ const name=q("#su_n").value.trim(); if(!name){ toast("اكتب اسم المشرف"); return; }
    const mn=q("#su_min").value, mx=q("#su_max").value; if(mn!==""&&mx!==""&&+mn>+mx){ toast("السن «من» أكبر من «لحد»"); return; }
    const cur=EV.get(id).supervisors||[], sid=q("#su_go").dataset.sid, row={ id:sid||newId(), name, sex:q("#su_s").value, takes:q("#su_t").value, phone:q("#su_p").value.trim(), min:mn===""?null:+mn, max:mx===""?null:+mx };
    if(await saveSups(id, sid?cur.map(x=>x.id===sid?row:x):[...cur,row], sid?"اتحفظ ✓":`${name} اتضاف ✓`)){ supOpen.delete("form"); setEdit(null); } };
  if(q("#su_cancel")) q("#su_cancel").onclick=()=>setEdit(null);
  s.querySelectorAll("[data-sued]").forEach(el=>el.onclick=e=>{ e.preventDefault(); setEdit(el.dataset.sued); });
  s.querySelectorAll("[data-surm]").forEach(el=>el.onclick=e=>{ e.preventDefault(); const cur=EV.get(id).supervisors||[], sp=cur.find(x=>x.id===el.dataset.surm);
    saveSups(id, cur.filter(x=>x.id!==sp.id), `${sp.name} اتشال — الأبناء اللي معاه اتوزعوا على الباقيين`, cur); });
  if(q("#su_print")) q("#su_print").onclick=()=>doPrint(groupsHTML(id), EV.get(id).title+" — المجموعات");
  if(q("#su_x")) q("#su_x").onclick=()=>{ const { sups, groups, left } = tripGroups(id), rows=[["المشرف","راجل/ست","الاسم","السن","السنة الدراسية","ولد/بنت","الأم / المسؤولة","رقم الحالة","تليفون المسؤولة"]];
    sups.forEach(sp=>(groups.get(sp.id)||[]).forEach(k=>rows.push([sp.name,sp.sex,k.name||"",k.a??"",k.stage||"",k.sex||"",k.mom,k.code,k.phone])));
    left.forEach(x=>rows.push(["مش متوزع: "+x.why,"",x.kid.name||"",x.kid.a??"",x.kid.stage||"",x.kid.sex||"",x.kid.mom,x.kid.code,x.kid.phone]));
    xlsx({"المجموعات":rows},`${EV.get(id).title} — المجموعات.xlsx`); };
}
function groupsHTML(id){
  const e=EV.get(id), { sups, groups, left } = tripGroups(id);
  return `<div class="ps">${hdr()}<h1>${esc(e.title)} — مجموعات المشرفين</h1><div class="mo">${e.date?dLabel(e.date):""}${e.place?" — "+esc(e.place):""}</div>
    ${sups.map(sp=>{ const g=groups.get(sp.id)||[]; return `<h3 style="margin:12px 0 4px">${esc(sp.name)} (${esc(sp.sex)})${sp.phone?` — ${esc(sp.phone)}`:""} — ${num(g.length)} فرد${g.length?` (${sexCount(g)})`:""}</h3>
      <table><thead><tr><th>م</th><th>الاسم</th><th>السن</th><th>ولد/بنت</th><th>الأم / المسؤولة</th><th>رقم الحالة</th><th>تليفون المسؤولة</th><th>حضر</th><th>رجع</th></tr></thead><tbody>
      ${g.map((k,i)=>`<tr><td>${i+1}</td><td class="nm">${esc(k.name||"")}</td><td>${esc(k.stage?ageTxt(k):k.a??"")}</td><td>${k.sex||""}</td><td class="nm">${esc(k.mom)}</td><td>${esc(k.code)}</td><td>${esc(k.phone)}</td><td class="sig"></td><td class="sig"></td></tr>`).join("")}</tbody></table>`; }).join("")}
    ${left.length?`<h3>مش متوزعين (${num(left.length)})</h3><table><tbody>${left.map((x,i)=>`<tr><td>${i+1}</td><td>${esc(x.kid.name||"")}</td><td>${esc(x.kid.stage?ageTxt(x.kid):x.kid.a??"")}</td><td>${x.kid.sex||""}</td><td class="nm">${esc(x.kid.mom)}</td><td>${esc(x.kid.code)}</td><td>${esc(x.why)}</td></tr>`).join("")}</tbody></table>`:""}
    ${signsHTML()}</div>`;
}
// Which paper: the usual table, one line per mother with her national ID and room for a stamp, or each mother with her kids under her.
/* ---------- trip day: buses and who actually came ----------
   came = { a:[…], k:[…], r:[…] } — one true/false per guardian, child and standby person; {} = not marked yet. */
const dayPeople = (r, b) => {
  const out=[];
  for(let i=0;i<(+r.adults||0);i++) out.push({ g:"a", i, label:i?`مسؤول ${i+1}`:b.name, kind:"المسؤول", age:i?null:r.mother_age??null });
  kidsComing(r).forEach((k,i)=>out.push({ g:"k", i, label:k.name||`ابن/بنت ${i+1}`, kind:k.sex==="بنت"?"بنت":k.sex==="ولد"?"ابن":"ابن/بنت", age:k.a }));
  reserveOf(r).forEach((x,i)=>{ if(x.coming!==false) out.push({ g:"r", i, label:x.who||`احتياطي ${i+1}`, kind:"احتياطي", age:x.age }); });
  return out.map(p=>({ ...p, came:Object.keys(r.came||{}).length?((r.came||{})[p.g]||[])[p.i]??null:null }));
};
const marked = r => Object.keys(r.came||{}).length>0;
function dayTotals(id){
  const e=EV.get(id), N=e.buses||2, rows=rsvps(id).filter(r=>r.answer==="جاية").map(r=>({ r, b:B.get(r.beneficiary_id) })).filter(x=>x.b);
  const z=()=>({ fams:0, planned:0, came:0, no:0, open:0, famsCame:0 }), per=new Map([...Array.from({length:N},(_,i)=>[i+1,z()]),["none",z()]]), all=z();
  for(const { r, b } of rows){ const ps=dayPeople(r,b), c=per.get(r.bus&&r.bus<=N?r.bus:"none");
    for(const x of [c,all]){ x.fams++; x.planned+=ps.length; x.came+=ps.filter(p=>p.came===true).length; x.no+=ps.filter(p=>p.came===false).length; x.open+=ps.filter(p=>p.came==null).length; if(ps.some(p=>p.came===true)) x.famsCame++; } }
  return { N, per, all, rows };
}
function dayPanel(id, f, q_){
  const e=EV.get(id), { N, per, all, rows } = dayTotals(id), edit=canRsvp(), qq=norm(q_||"");
  const list=rows.filter(({r,b})=>(!qq||norm(b.name).includes(qq)||String(b.code)===qq.padStart(3,"0"))
    &&(f==="all"||(f==="none"?!(r.bus&&r.bus<=N):f==="absent"?dayPeople(r,b).some(p=>p.came===false):f==="open"?!marked(r):r.bus===+f))).sort(dayOrder(id));
  const card=(l,x,cls="")=>`<div class="${cls}"><span>${l}</span><strong>${num(x.came)} حضر</strong><small>${num(x.fams)} أسرة · من ${num(x.planned)}${x.no?` · ماجاش ${num(x.no)}`:""}${x.open?` · لسه ${num(x.open)}`:""}</small></div>`;
  const F=[["all","الكل"],...Array.from({length:N},(_,i)=>[String(i+1),`باص ${i+1}`]),["none","من غير باص"],["open","لسه ماتعلّمش"],["absent","فيها حد ماجاش"]];
  return `<div class="facts evfacts">${card("الكل",all,"ok")}${Array.from({length:N},(_,i)=>card(`باص ${i+1}`,per.get(i+1))).join("")}${per.get("none").fams?card("من غير باص",per.get("none"),"neg"):""}</div>
    <div class="note">${ic("info")} <span>حط كل أسرة في الباص بتاعها، ودوس «✓ حضروا» وشيل العلامة من اللي ماجاش، أو «✗ ماجوش» لو الأسرة كلها ماجتش.</span></div>
    <div class="bar">${Array.from({length:N},(_,i)=>`<button class="btn sm" data-dprint="${i+1}">${ic("printer")}كشف باص ${i+1}</button>`).join("")}<button class="btn sm" id="d_rep">${ic("printer")}تقرير الحضور</button><button class="btn sm" id="d_x">Excel الحضور</button></div>
    <div class="row" style="margin:8px 0"><input type="search" id="d_q" placeholder="دوّر بالاسم أو الرقم" value="${esc(q_||"")}" style="flex:1 1 200px"></div>
    <div class="seg">${F.map(([k,l])=>`<button class="${f===k?"on":""}" data-df="${k}">${l}</button>`).join("")}</div>
    <label class="sortl">مترتبة حسب <select id="d_sort"><option value="name">الاسم (أ ← ي)</option><option value="code" ${dayOrd.get(id)==="code"?"selected":""}>رقم الحالة</option></select></label>
    <div class="list evlist">${list.map(({r,b})=>{ const ps=dayPeople(r,b), m=marked(r), came=ps.filter(p=>p.came===true).length;
      return `<div class="item col evrow ${m?(came?"a-ok":"a-no"):""}">
        <div class="row" style="width:100%"><span class="code">${esc(fcode(b))}</span><span class="grow"><span class="nm">${esc(b.name)}</span><br><span class="sub">${num(ps.length)} فرد${m?` · حضر ${num(came)}${came<ps.length?` · ماجاش ${num(ps.length-came)}`:""}`:""}</span></span>
          <span class="seg ans">${Array.from({length:N},(_,i)=>`<button class="${r.bus===i+1?"on ok":""}" data-dbus="${r.id}" data-v="${i+1}" ${edit?"":"disabled"}>باص ${i+1}</button>`).join("")}</span></div>
        ${m?`<div class="dpeople">${ps.map(p=>`<label class="dp ${p.came?"on":"off"}"><input type="checkbox" data-dp="${r.id}" data-g="${p.g}" data-i="${p.i}" ${p.came?"checked":""} ${edit?"":"disabled"}> ${esc(p.label)} <small>${p.kind}${p.age!=null?` · ${num(p.age)}`:""}</small></label>`).join("")}</div>
          <div class="bar" style="margin:4px 0 0"><button class="btn sm" data-dmark="${r.id}" data-v="reset" ${edit?"":"disabled"}>رجّعها مش متعلّمة</button></div>`
        :`<div class="bar" style="margin:4px 0 0"><button class="btn sm pri" data-dmark="${r.id}" data-v="1" ${edit?"":"disabled"}>✓ حضروا</button><button class="btn sm danger" data-dmark="${r.id}" data-v="0" ${edit?"":"disabled"}>✗ ماجوش</button></div>`}
      </div>`; }).join("")||`<div class="empty">مفيش</div>`}</div>`;
}
function bindDay(s, id, setF, setQ){
  s.querySelectorAll("[data-df]").forEach(el=>el.onclick=()=>setF(el.dataset.df));
  const ds=s.querySelector("#d_sort"); if(ds) ds.onchange=()=>{ dayOrd.set(id, ds.value); refreshSheet(); };
  const dq=s.querySelector("#d_q"); if(dq) dq.oninput=()=>{ setQ(dq.value); const pos=dq.selectionStart; refreshSheet(); const n=$("#d_q"); if(n){ n.focus(); n.setSelectionRange(pos,pos); } };
  s.querySelectorAll("[data-dbus]").forEach(el=>el.onclick=()=>{ const r=EP.get(el.dataset.dbus), v=+el.dataset.v; setRsvp(r.id,{ bus:r.bus===v?null:v }); });
  s.querySelectorAll("[data-dmark]").forEach(el=>el.onclick=async()=>{ const r=EP.get(el.dataset.dmark), b=B.get(r.beneficiary_id), v=el.dataset.v, prev=r.came||{};
    if(v==="reset"&&!await ask(`علامات الحضور بتاعة ${b.name} هتتشال (مين حضر ومين ماجاش) وترجع «مش متعلّمة».`,{title:"تشيل علامات الحضور؟",ok:"شيل العلامات",danger:true})) return;
    const came=v==="reset"?{}:{ a:Array.from({length:+r.adults||0},()=>v==="1"), k:Array.from({length:+r.kids||0},()=>v==="1"), r:reserveOf(r).map(x=>x.coming===false?false:v==="1") };
    setRsvp(r.id,{ came }); undoable(`${b.name}: ${v==="1"?"حضروا":v==="0"?"ماجوش":"اترجعت"}`, ()=>setRsvp(r.id,{ came:prev })); });
  s.querySelectorAll("[data-dp]").forEach(el=>el.onchange=()=>{ const r=EP.get(el.dataset.dp), g=el.dataset.g, i=+el.dataset.i, c=JSON.parse(JSON.stringify(r.came||{}));
    const len=g==="a"?+r.adults||0:g==="k"?+r.kids||0:+r.reserve||0; c[g]=Array.from({length:len},(_,j)=>(c[g]||[])[j]??false); c[g][i]=el.checked;
    epTick(r.id,{ came:c },"ep_came",{ grp:g, idx:i, len, val:el.checked }); });
  s.querySelectorAll("[data-dprint]").forEach(el=>el.onclick=()=>!rsvps(id).some(r=>r.answer==="جاية"&&r.bus===+el.dataset.dprint)?toast(`مفيش أسر في باص ${el.dataset.dprint} لسه — وزّع الأسر على الباصات الأول`):doPrint(eventHTML(id,"fam",true,false,+el.dataset.dprint,dayOrder(id)), `${EV.get(id).title} — باص ${el.dataset.dprint}`));
  const rp=s.querySelector("#d_rep"); if(rp) rp.onclick=()=>doPrint(attendanceHTML(id), `${EV.get(id).title} — الحضور`);
  const dx=s.querySelector("#d_x"); if(dx) dx.onclick=()=>attendanceXlsx(id);
}
/* ---------- giveaways on the trip day ----------
   events.gifts = [{ id, name }]; event_people.got = { "k:0": [giftId, …], "a:0": […], "r:1": […] } — who took what. */
const giftState = new Map(), giftOpen = new Set();
// the trip-day tab (buses, attendance) has its own order — alphabetical unless changed
const dayOrd = new Map();
const dayOrder = id => dayOrd.get(id)==="code" ? (a,b)=>String(a.b.code).localeCompare(String(b.b.code),"en",{numeric:true}) : (a,b)=>byName(a.b.name,b.b.name)||String(a.b.code).localeCompare(String(b.b.code),"en",{numeric:true});
// the giveaway log: every «أخد» tick / untick, newest first (activity_log, entity "gift", one trip per entity_id)
const giftLogs = new Map(), giftLogOpen = new Set();
async function loadGiftLog(id){ const { data } = await sb.from("activity_log").select("*").eq("entity","gift").eq("entity_id",id).order("at",{ ascending:false }).limit(300); giftLogs.set(id, data||[]); refreshSheet(); }
async function logGift(id, text){ if(!canWrite()) return; const { data } = await sb.from("activity_log").insert({ entity:"gift", entity_id:id, text }).select().single(); if(data&&giftLogs.has(id)){ giftLogs.get(id).unshift(data); refreshSheet(); } }   // giftOpen: trips whose «اللي أخد» box is open   // per trip: what the list is showing (item, who, ages, order, criterion)
const gst = id => giftState.get(id) || giftState.set(id, { item:"", who:"kids", min:"", max:"", order:"young", crit:"notthis", other:"", q:"", per:"person", fam:"any" }).get(id);
function giftPeople(id){
  const rows=rsvps(id).filter(r=>r.answer==="جاية").map(r=>({ r, b:B.get(r.beneficiary_id) })).filter(x=>x.b), out=[];
  for(const { r, b } of rows) for(const p of dayPeople(r,b)) if(p.came!==false) out.push({ ...p, r, b, key:`${p.g}:${p.i}`, got:(r.got||{})[`${p.g}:${p.i}`]||[] });
  return out;
}
// young / old: by age · name: the child's name · fam: the family (mother's) name · code: case number — ties by age then name
const giftSort = st => { const byAge=(x,y)=>(st.order==="old"?-1:1)*((x.age??(st.order==="old"?-1:99))-(y.age??(st.order==="old"?-1:99)));
  const byCodeP=(x,y)=>String(x.b.code).localeCompare(String(y.b.code),"en",{numeric:true});
  return (x,y)=>st.order==="name"?byName(x.label,y.label):st.order==="fam"?byName(x.b.name,y.b.name)||byAge(x,y):st.order==="code"?byCodeP(x,y)||byAge(x,y):byAge(x,y)||byName(x.label,y.label); };
function giftPanel(id){
  const e=EV.get(id), gifts=e.gifts||[], st=gst(id), cw=canWrite(), edit=canRsvp();
  if(st.item&&!gifts.some(g=>g.id===st.item)) st.item=""; if(!st.item&&gifts[0]) st.item=gifts[0].id;
  const all=giftPeople(id), qq=norm(st.q||""), has=v=>v!==""&&v!=null;
  // what the family's coming kids are: boys only, girls only, …
  const comp=new Map(); for(const p of all) if(p.g==="k"){ const c=comp.get(p.r.id)||comp.set(p.r.id,{ b:0, g:0 }).get(p.r.id); if(p.kind==="ابن") c.b++; if(p.kind==="بنت") c.g++; }
  const famOk=p=>{ const c=comp.get(p.r.id)||{ b:0, g:0 }; return st.fam==="any"||(st.fam==="hasBoys"?c.b>0:st.fam==="onlyBoys"?c.b>0&&!c.g:st.fam==="hasGirls"?c.g>0:c.g>0&&!c.b); };
  const famGot=(rid,gid)=>all.some(p=>p.r.id===rid&&p.got.includes(gid)), famAny=rid=>all.some(p=>p.r.id===rid&&p.got.length);
  // an item with a quantity rule (meals: one per person who came, or N per family) is always handed out per family
  const it=gifts.find(g=>g.id===st.item), qItem=it&&it.qty!=null, perFam=qItem||st.per==="family";
  // headcount for «على عدد الأفراد»: the guardian and the kids who came — the standby only if the item says so
  const heads=rid=>all.filter(p=>p.r.id===rid&&(p.g!=="r"||it?.withReserve)).length, qtyOf=rid=>!qItem?1:it.qty==="people"?heads(rid):(+it.qty||1);
  // a family item can carry more parts in the same tick (شاورما على العدد + زجاجة 1)
  const parts=qItem?[{ name:it.part||it.name, qty:it.qty }, ...(it.extra||[])]:[], partQty=(pt,rid)=>pt.qty==="people"?heads(rid):(+pt.qty||1);
  const partsTxt=rid=>parts.map(pt=>`${esc(pt.name)} ×${num(partQty(pt,rid))}`).join(" + ");
  const list=all.filter(p=>famOk(p)&&(st.who==="all"||(st.who==="kids"?p.g==="k":st.who==="boys"?p.kind==="ابن":st.who==="girls"?p.kind==="بنت":st.who==="adults"?p.g==="a":p.g==="r"))
      &&(!has(st.min)||(p.age!=null&&p.age>=+st.min))&&(!has(st.max)||(p.age!=null&&p.age<=+st.max))
      &&(st.crit==="all"||(perFam?(st.crit==="none"?!famAny(p.r.id):st.crit==="other"?!famGot(p.r.id,st.other||gifts[0]?.id):!famGot(p.r.id,st.item))
        :(st.crit==="none"?!p.got.length:st.crit==="other"?!p.got.includes(st.other||gifts[0]?.id):!p.got.includes(st.item))))
      &&(!qq||norm(p.label).includes(qq)||norm(p.b.name).includes(qq)||String(p.b.code)===qq.padStart(3,"0")))
    .sort(giftSort(st));
  const gname=gid=>gifts.find(g=>g.id===gid)?.name||"؟", took=gid=>all.filter(p=>p.got.includes(gid)).length;
  const famsTook=gid=>new Set(all.filter(p=>p.got.includes(gid)).map(p=>p.r.id)).size;
  // once per family: one row per family, its matching people listed in the chosen order (the first one is who gets it)
  const fams=[]; if(perFam){ const m=new Map(); for(const p of list){ if(!m.has(p.r.id)){ const f={ r:p.r, b:p.b, people:[] }; m.set(p.r.id,f); fams.push(f); } m.get(p.r.id).people.push(p); } }

  const sel=(idn,opts,v)=>`<select id="${idn}">${opts.map(([k,l])=>`<option value="${k}" ${String(v)===String(k)?"selected":""}>${l}</option>`).join("")}</select>`;
  return `<div class="note">${ic("info")} <span>ضيف الأصناف، اختار الصنف ومين ياخد وبالترتيب اللي يناسبك، وعلّم «أخد» وانت بتوزع. اللي متعلّم «ماجاش» مش بيظهر.</span></div>
    <div class="seg">${gifts.map(g=>`<button class="${st.item===g.id?"on":""}" data-gitem="${g.id}">${esc(g.name)}${g.qty==null?"":` (${[{ name:g.part||"", qty:g.qty },...(g.extra||[])].map(pt=>`${pt.name?esc(pt.name)+" ":""}${pt.qty==="people"?"×أفراد":`×${num(+pt.qty)}`}`).join(" + ")})`} <small>(${num(g.qty!=null?famsTook(g.id):took(g.id))})</small></button>`).join("")||`<span class="sub">مفيش أصناف لسه</span>`}</div>
    ${cw?`<div class="row" style="gap:6px;margin:6px 0"><input type="text" id="g_new" placeholder="صنف جديد (مثال: كورة، شاورما، زجاجة مياه)" style="flex:1 1 200px"><select id="g_qty" style="flex:0 0 auto;width:auto"><option value="one">لكل فرد</option><option value="people">لكل أسرة على عدد أفرادها</option><option value="fixed">لكل أسرة عدد ثابت…</option></select><input type="number" id="g_qn" min="1" value="1" style="width:64px;flex:0 0 auto" hidden aria-label="العدد لكل أسرة">
      <span id="g_extra" class="gextra" hidden><label class="chk" style="margin:0"><input type="checkbox" id="g_wr"> يحسب الاحتياطي</label><input type="text" id="g_xn" placeholder="ومعاه في نفس العلامة (مثال: زجاجة)" style="flex:1 1 160px"><input type="number" id="g_xq" min="1" value="1" style="width:64px;flex:0 0 auto" aria-label="عدده لكل أسرة"></span><button class="btn sm pri" id="g_add">${ic("plus")}ضيف</button>${st.item?`<button class="btn sm danger" id="g_del">شيل الصنف ده</button>`:""}</div>`:""}
    ${gifts.length?`<div class="grid2 gfil">
      <label class="f">مين${sel("g_who",[["kids","الأبناء كلهم"],["boys","الولاد"],["girls","البنات"],["adults","المسؤولين"],["reserve","الاحتياطي"],["all","الكل"]],st.who)}</label>
      <label class="f">الترتيب${sel("g_ord",[["young","الصغيرين الأول"],["old","الكبار الأول"],["fam","اسم الأسرة (أ ← ي)"],["name","اسم الطفل (أ ← ي)"],["code","رقم الحالة"]],st.order)}</label>
      ${qItem?`<label class="f">لكل مين<input type="text" value="لكل أسرة — ${it.qty==="people"?"على عدد اللي حضروا":`${num(+it.qty)} لكل أسرة`}" disabled></label>`:`<label class="f">لكل مين${sel("g_per",[["person","لكل فرد"],["family","مرة واحدة لكل أسرة"]],st.per)}</label>`}
      <label class="f">الأسر${sel("g_fam",[["any","كل الأسر"],["hasBoys","فيها ولاد"],["onlyBoys","ولاد بس (مفيهاش بنات)"],["hasGirls","فيها بنات"],["onlyGirls","بنات بس (مفيهاش ولاد)"]],st.fam)}</label>
      <label class="f">السن من<input type="number" id="g_min" min="0" max="99" value="${esc(st.min)}"></label>
      <label class="f">لحد<input type="number" id="g_max" min="0" max="99" value="${esc(st.max)}"></label>
      <label class="f">اللي يظهر${sel("g_crit",[["notthis",`مخدش ${esc(gname(st.item))}`],["none","مخدش أي حاجة خالص"],["other","مخدش صنف تاني…"],["all","الكل"]],st.crit)}</label>
      ${st.crit==="other"?`<label class="f">الصنف ده${sel("g_other",gifts.map(g=>[g.id,esc(g.name)]),st.other||gifts[0].id)}</label>`:""}
    </div>
    <div class="row" style="margin:6px 0"><input type="search" id="g_q" placeholder="دوّر بالاسم أو الأم أو رقم الحالة" value="${esc(st.q||"")}" style="flex:1 1 200px"></div>
    <div class="note green">${ic("box")} <span><b>${esc(gname(st.item))}</b>: ${qItem?(()=>{ const famIds=[...new Set(all.map(p=>p.r.id))], gave=famIds.filter(rid=>famGot(rid,st.item)), need=famIds.reduce((a,rid)=>a+qtyOf(rid),0), given=gave.reduce((a,rid)=>a+qtyOf(rid),0);
      if(parts.length<2) return `محتاج ${num(need)} لـ ${num(famIds.length)} أسرة · اتوزع ${num(given)} (${num(gave.length)} أسرة) · فاضل ${num(need-given)}`;
      return parts.map(pt=>{ const n=famIds.reduce((a,rid)=>a+partQty(pt,rid),0), g=gave.reduce((a,rid)=>a+partQty(pt,rid),0); return `${esc(pt.name)}: محتاج ${num(n)} · اتوزع ${num(g)} · فاضل ${num(n-g)}`; }).join(" — ")+` (${num(gave.length)} من ${num(famIds.length)} أسرة)`; })()+" — ":""}${perFam?`أخدت ${num(famsTook(st.item))} أسرة · في القايمة دي ${num(fams.length)} أسرة`:`أخد ${num(took(st.item))} · في القايمة دي ${num(list.length)}`}</span></div>
    ${perFam?`<div class="list">${fams.map((f,n)=>{ const on=famGot(f.r.id,st.item), who=all.find(p=>p.r.id===f.r.id&&p.got.includes(st.item));
      return `<label class="item gp ${on?"on":""}"><span class="code">${n+1}</span><input type="checkbox" data-gfam="${f.r.id}" data-k="${f.people[0].key}" ${on?"checked":""} ${edit?"":"disabled"} style="width:24px;height:24px">
        <span class="grow"><span class="nm">${esc(f.b.name)}</span> <span class="sub">${esc(f.b.code)}${f.r.bus?` · باص ${f.r.bus}`:""}</span><br>
        <span class="sub">${on&&who?`أخدها: ${esc(who.label)}`:f.people.map((p,i)=>`${i?"":"⭐ "}${esc(p.label)}${p.age!=null?` (${num(p.age)})`:""}`).join("، ")}</span></span>
        ${qItem?`<span class="chip gold qty">${parts.length>1?partsTxt(f.r.id):`×${num(qtyOf(f.r.id))}`}</span>`:""}<span class="chip ${on?"":"grey"}">${on?"أخدت ✓":"لسه"}</span></label>`; }).join("")||`<div class="empty">مفيش أسر بالشروط دي</div>`}</div>`
    :`<div class="list">${list.map((p,n)=>{ const on=p.got.includes(st.item);
      return `<label class="item gp ${on?"on":""}"><span class="code">${n+1}</span><input type="checkbox" data-gift="${p.r.id}" data-k="${p.key}" ${on?"checked":""} ${edit?"":"disabled"} style="width:24px;height:24px">
        <span class="grow"><span class="nm">${esc(p.label)}</span> <span class="sub">${p.kind}${p.age!=null?` · ${num(p.age)} سنة`:""}</span><br>
        <span class="sub">${p.g==="a"?"":`${p.kind==="احتياطي"?"مع":"ابن/بنت"} ${esc(p.b.name)} · `}${esc(p.b.code)}${p.r.bus?` · باص ${p.r.bus}`:""}${p.got.filter(g=>g!==st.item).length?` · أخد: ${p.got.filter(g=>g!==st.item).map(g=>esc(gname(g))).join("، ")}`:""}</span></span>
        <span class="chip ${on?"":"grey"}">${on?"أخد ✓":"لسه"}</span></label>`; }).join("")||`<div class="empty">مفيش حد بالشروط دي</div>`}</div>`}
    ${(()=>{ if(!st.item) return "";
      const tp=all.filter(p=>p.got.includes(st.item)).sort(giftSort(st));
      if(perFam){ const seen=new Set(), tf=tp.filter(p=>!seen.has(p.r.id)&&seen.add(p.r.id)).sort((x,y)=>st.order==="code"?String(x.b.code).localeCompare(String(y.b.code),"en",{numeric:true}):byName(x.b.name,y.b.name));
        return `<details class="addbox taken" ${giftOpen.has(id)?"open":""}><summary>${ic("check")}اللي أخدت ${esc(gname(st.item))} (${num(tf.length)} أسرة) — اتأكد</summary><div class="list">${tf.map((p,n)=>`<label class="item gp on"><span class="code">${n+1}</span><input type="checkbox" data-gfam="${p.r.id}" data-k="${p.key}" checked ${edit?"":"disabled"} style="width:22px;height:22px"><span class="grow"><span class="nm">${esc(p.b.name)}</span> <span class="sub">${esc(p.b.code)}${p.r.bus?` · باص ${p.r.bus}`:""} · أخدها: ${esc(p.label)}${qItem?` · ${parts.length>1?partsTxt(p.r.id):`×${num(qtyOf(p.r.id))}`}`:""}</span></span></label>`).join("")||`<div class="empty">لسه محدش</div>`}</div></details>`; }
      return `<details class="addbox taken" ${giftOpen.has(id)?"open":""}><summary>${ic("check")}اللي أخد ${esc(gname(st.item))} (${num(tp.length)}) — اتأكد</summary><div class="list">${tp.map((p,n)=>`<label class="item gp on"><span class="code">${n+1}</span><input type="checkbox" data-gift="${p.r.id}" data-k="${p.key}" checked ${edit?"":"disabled"} style="width:22px;height:22px"><span class="grow"><span class="nm">${esc(p.label)}</span> <span class="sub">${p.kind}${p.age!=null?` · ${num(p.age)} سنة`:""} · ${p.g==="a"?"":"ابن/بنت "}${esc(p.b.name)} · ${esc(p.b.code)}</span></span></label>`).join("")||`<div class="empty">لسه محدش</div>`}</div></details>`; })()}
    <details class="addbox glog" ${giftLogOpen.has(id)?"open":""}><summary>${ic("list")}سجل التوزيع — مين اتعلّم إمتى</summary>
      ${!giftLogs.has(id)?`<div class="empty"><span class="spin"></span></div>`:`<div class="bar" style="margin:4px 0"><button class="btn sm" id="g_logr">${ic("refresh")}تحديث</button></div>
      <div class="list">${giftLogs.get(id).map(l=>`<div class="item"><span class="code">${esc(new Date(l.at).toLocaleTimeString("ar-EG",{ hour:"numeric", minute:"2-digit" }))}</span><span class="grow">${esc(l.text)}<br><span class="sub">${esc(who(l.by))}</span></span></div>`).join("")||`<div class="empty">لسه مفيش</div>`}</div>`}</details>
    <div class="bar"><button class="btn sm" id="g_print">${ic("printer")}طباعة القايمة دي</button><button class="btn sm" id="g_x">Excel التوزيع</button></div>`:""}`;
}
function bindGift(s, id){
  const q=x=>s.querySelector(x), st=gst(id);
  s.querySelectorAll("[data-gitem]").forEach(el=>el.onclick=()=>{ st.item=el.dataset.gitem; const g=(EV.get(id).gifts||[]).find(x=>x.id===st.item); if(g?.qty!=null&&st.who!=="all"){ st.who="all"; } refreshSheet(); });
  const tk=q("details.taken"); if(tk) tk.ontoggle=()=>{ tk.open?giftOpen.add(id):giftOpen.delete(id); };
  const gl=q("details.glog"); if(gl) gl.ontoggle=()=>{ if(gl.open){ giftLogOpen.add(id); if(!giftLogs.has(id)) loadGiftLog(id); } else giftLogOpen.delete(id); };
  if(gl&&gl.open&&!giftLogs.has(id)) loadGiftLog(id);
  if(q("#g_logr")) q("#g_logr").onclick=()=>loadGiftLog(id);
  const gn=gid=>(EV.get(id).gifts||[]).find(g=>g.id===gid)?.name||"";
  const save=gifts=>saveEventList(id, "gifts", gifts, EV.get(id).gifts);
  const gq2=q("#g_qty"); if(gq2) gq2.onchange=()=>{ q("#g_qn").hidden=gq2.value!=="fixed"; q("#g_extra").hidden=gq2.value==="one"; };
  if(q("#g_add")) q("#g_add").onclick=async()=>{ const name=q("#g_new").value.trim(); if(!name){ toast("اكتب اسم الصنف"); return; }
    const k=q("#g_qty").value, xn=k!=="one"?q("#g_xn").value.trim():"";
    const g={ id:newId(), name:xn?`${name} + ${xn}`:name, ...(k==="people"?{ qty:"people", ...(q("#g_wr").checked?{ withReserve:true }:{}) }:k==="fixed"?{ qty:Math.max(1,Math.round(+q("#g_qn").value||1)) }:{}), ...(xn?{ part:name, extra:[{ name:xn, qty:Math.max(1,Math.round(+q("#g_xq").value||1)) }] }:{}) };
    if(await save([...(EV.get(id).gifts||[]),g])){ st.item=g.id; if(g.qty!=null){ st.who="all"; st.min=""; st.max=""; st.fam="any"; } toast(`${name} اتضاف ✓`); } };
  if(q("#g_new")) q("#g_new").onkeydown=e=>{ if(e.key==="Enter") q("#g_add").click(); };
  if(q("#g_del")) q("#g_del").onclick=async()=>{ const cur=EV.get(id).gifts||[], g=cur.find(x=>x.id===st.item); if(!g) return;
    if(!await ask(`«${g.name}» هيتشال من الأصناف (واللي اتعلّم إنه أخده بيفضل محفوظ لو رجّعته بـ«تراجع»).`,{title:"شيل الصنف؟",ok:"شيل",danger:true})) return;
    if(await save(cur.filter(x=>x.id!==g.id))){ st.item=""; undoable(`${g.name} اتشال`, ()=>save(cur)); } };
  const bindSel=(sel,k)=>{ const el=q(sel); if(el) el.onchange=()=>{ st[k]=el.value; refreshSheet(); }; };
  bindSel("#g_who","who"); bindSel("#g_ord","order"); bindSel("#g_per","per"); bindSel("#g_fam","fam"); bindSel("#g_crit","crit"); bindSel("#g_other","other"); bindSel("#g_min","min"); bindSel("#g_max","max");
  const gq=q("#g_q"); if(gq) gq.oninput=()=>{ st.q=gq.value; const pos=gq.selectionStart; refreshSheet(); const n=$("#g_q"); if(n){ n.focus(); n.setSelectionRange(pos,pos); } };
  // got after one tick (on/off) — what the database will do, shown right away
  const gotWith=(got,k,item,on,fam)=>{ const g=JSON.parse(JSON.stringify(got||{}));
    if(on) g[k]=[...new Set([...(g[k]||[]),item])]; else for(const x of Object.keys(g)) if(fam||x===k){ g[x]=g[x].filter(y=>y!==item); if(!g[x].length) delete g[x]; }
    return g; };
  const tick=(r,k,item,on,fam=false)=>epTick(r.id,{ got:gotWith(EP.get(r.id).got,k,item,on,fam) },"ep_got",{ item, slot:k, is_on:on, whole_family:fam });
  s.querySelectorAll("[data-gift]").forEach(el=>el.onchange=()=>{ const r=EP.get(el.dataset.gift), k=el.dataset.k, item=st.item, on=el.checked;
    const b=B.get(r.beneficiary_id), pp=dayPeople(r,b).find(x=>`${x.g}:${x.i}`===k);
    tick(r,k,item,on); logGift(id, `${on?"✓":"✗ اتشالت علامة"} ${pp?.label||""} (${pp?.kind||""}، ${b.name} ${b.code}) — ${gn(item)}`);
    // undo takes back this one tick only (not the whole family's ticks from before)
    if(on) undoable("اتعلّم «أخد»", ()=>{ tick(EP.get(r.id),k,item,false); logGift(id, `↶ تراجع: ${pp?.label||""} (${b.code}) — ${gn(item)}`); }); });
  // once per family: tick = the first one listed (⭐) gets it; untick = nobody in the family has it
  s.querySelectorAll("[data-gfam]").forEach(el=>el.onchange=()=>{ const r=EP.get(el.dataset.gfam), item=st.item, k=el.dataset.k, on=el.checked;
    const b=B.get(r.beneficiary_id), pp=on?dayPeople(r,b).find(x=>`${x.g}:${x.i}`===k):null;
    tick(r,k,item,on,!on); logGift(id, on?`✓ أسرة ${b.name} (${b.code}) — ${gn(item)}${pp?` — أخدها ${pp.label}`:""}`:`✗ اتشالت علامة أسرة ${b.name} (${b.code}) — ${gn(item)}`);
    if(on) undoable("الأسرة اتعلّمت «أخدت»", ()=>{ tick(EP.get(r.id),k,item,false); logGift(id, `↶ تراجع: أسرة ${b.name} (${b.code}) — ${gn(item)}`); }); });
  if(q("#g_print")) q("#g_print").onclick=()=>{ const html=giftPanel(id), tmp=document.createElement("div"); tmp.innerHTML=html;
    const e=EV.get(id), name=(e.gifts||[]).find(g=>g.id===st.item)?.name||"";
    tmp.querySelectorAll("details.taken").forEach(d=>d.remove()); const rows=[...tmp.querySelectorAll(".gp")].map(l=>[l.querySelector(".nm").textContent, l.querySelectorAll(".sub")[0].textContent, l.querySelectorAll(".sub")[1].textContent]);
    doPrint(`<div class="ps">${hdr()}<h1>${esc(e.title)} — توزيع ${esc(name)}</h1><table><thead><tr><th>م</th>${st.per==="family"?"<th>الأسرة</th><th>رقم الحالة / الباص</th><th>الأبناء</th><th>أخدت</th>":"<th>الاسم</th><th></th><th>الأسرة</th><th>أخد</th>"}</tr></thead><tbody>${rows.map((r,i)=>`<tr><td>${i+1}</td><td class="nm">${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td class="sig">☐</td></tr>`).join("")}</tbody></table></div>`, `توزيع ${name}`); };
  if(q("#g_x")) q("#g_x").onclick=()=>{ const e=EV.get(id), gifts=e.gifts||[], all=giftPeople(id), rows=[["الاسم","صفته","السن","الأسرة","رقم الحالة","الباص",...gifts.map(g=>g.name)]];
    all.sort((x,y)=>byName(x.b.name,y.b.name)||x.g.localeCompare(y.g)||x.i-y.i).forEach(p=>rows.push([p.label,p.kind,p.age??"",p.b.name,p.b.code,p.r.bus?`باص ${p.r.bus}`:"",...gifts.map(g=>p.got.includes(g.id)?"✓":"")]));
    rows.push(["الإجمالي","","","","","",...gifts.map(g=>all.filter(p=>p.got.includes(g.id)).length)]);
    const qg=gifts.filter(g=>g.qty!=null), gp=g=>[{ name:g.part||g.name, qty:g.qty },...(g.extra||[])], fam=[["الأسرة","رقم الحالة","الباص","اللي حضروا (من غير الاحتياطي)",...qg.flatMap(g=>[...gp(g).map(pt=>pt.name),`${g.name} — أخدت؟`])]], fr=new Map();
    for(const p of all){ if(!fr.has(p.r.id)) fr.set(p.r.id,{ r:p.r, b:p.b, n:0, nr:0, got:new Set() }); const f=fr.get(p.r.id); if(p.g==="r") f.nr++; else f.n++; p.got.forEach(x=>f.got.add(x)); }
    [...fr.values()].sort((x,y)=>byName(x.b.name,y.b.name)).forEach(f=>fam.push([f.b.name,f.b.code,f.r.bus?`باص ${f.r.bus}`:"",f.n,...qg.flatMap(g=>[...gp(g).map(pt=>pt.qty==="people"?f.n+(g.withReserve?f.nr:0):+pt.qty), f.got.has(g.id)?"✓":""])]));
    xlsx(qg.length?{"التوزيع":rows,"الوجبات لكل أسرة":fam}:{"التوزيع":rows},`${e.title} — التوزيع.xlsx`); };
}
function attendanceHTML(id){
  const e=EV.get(id), { N, per, all, rows } = dayTotals(id);
  const sec=(label,list)=>!list.length?"":`<h3 style="margin:12px 0 4px">${label} — ${num(list.length)} أسرة</h3>
    <table class="famprint"><thead><tr><th>م</th><th>رقم الحالة</th><th>الأسرة</th><th>حضر</th><th>ماجاش</th><th>العدد</th></tr></thead><tbody>
    ${list.map(({r,b},i)=>{ const ps=dayPeople(r,b), y=ps.filter(p=>p.came===true), n=ps.filter(p=>p.came===false);
      return `<tr><td>${i+1}</td><td>${esc(b.code)}</td><td class="nm">${esc(b.name)}</td><td class="kids">${marked(r)?y.map(p=>esc(p.label)).join("، "):"<i>مش متعلّم</i>"}</td><td class="kids">${n.map(p=>esc(p.label)).join("، ")}</td><td>${marked(r)?`${num(y.length)} من ${num(ps.length)}`:num(ps.length)}</td></tr>`; }).join("")}</tbody></table>`;
  const byBus=k=>rows.filter(({r})=>k==="none"?!(r.bus&&r.bus<=N):r.bus===k).sort(dayOrder(id));
  return `<div class="ps">${hdr()}<h1>${esc(e.title)} — الحضور</h1><div class="mo">${e.date?dLabel(e.date):""}${e.place?" — "+esc(e.place):""}</div>
    <p><b>الإجمالي:</b> حضر ${num(all.came)} من ${num(all.planned)}${all.no?` · ماجاش ${num(all.no)}`:""}${all.open?` · مش متعلّم ${num(all.open)}`:""} — ${Array.from({length:N},(_,i)=>`باص ${i+1}: ${num(per.get(i+1).came)} حضر (${num(per.get(i+1).fams)} أسرة)`).join(" · ")}</p>
    ${Array.from({length:N},(_,i)=>sec(`باص ${i+1}`,byBus(i+1))).join("")}${sec("من غير باص",byBus("none"))}${signsHTML()}</div>`;
}
function attendanceXlsx(id){
  const e=EV.get(id), { N, rows } = dayTotals(id), out=[["الباص","رقم الحالة","الأسرة","الاسم","صفته","السن","حضر؟"]];
  rows.sort((x,y)=>((x.r.bus&&x.r.bus<=N?x.r.bus:99)-(y.r.bus&&y.r.bus<=N?y.r.bus:99))||dayOrder(id)(x,y)).forEach(({r,b})=>dayPeople(r,b).forEach(p=>out.push([r.bus&&r.bus<=N?`باص ${r.bus}`:"من غير باص", b.code, b.name, p.label, p.kind, p.age??"", p.came===true?"حضر":p.came===false?"ماجاش":"مش متعلّم"])));
  xlsx({"الحضور":out},`${e.title} — الحضور.xlsx`);
}
const TRIP_PRINTS = [["normal","عادي","كل الأعمدة: الأعداد والأبناء والملاحظات"],["nid","بالرقم القومي ومكان الختم","كل أم في سطر: الاسم والرقم القومي وعدد الأفراد ومكان للختم / التوقيع (اختار «مكان ختم» في ارتفاع الصف)"],["fam","كل أسرة بأبنائها","سطر لكل أسرة: المسؤولة والأبناء في نفس السطر بخط صغير وجنب كل واحد ☐ — من غير ملاحظات"]];
// → { mode, rsv } or null. rsv: print the standby people (and count the ones marked «جاي»).
function pickTripPrint(){
  return new Promise(resolve=>{
    let last="normal", rsv=true, nid=false; try{ last=localStorage.getItem("tripPrint")||"normal"; rsv=localStorage.getItem("tripPrintRsv")!=="0"; nid=localStorage.getItem("tripPrintNid")==="1"; }catch(e){}
    const w=document.createElement("div"); w.className="ask-scrim";
    w.innerHTML=`<div class="ask" role="dialog" aria-modal="true" aria-labelledby="tpT"><h2 id="tpT">طباعة اللي جايين</h2>
      <div class="list">${TRIP_PRINTS.map(([k,l,d])=>`<label class="item"><input type="radio" name="tp" value="${k}" ${k===last?"checked":""} style="width:20px;height:20px"><span class="grow"><b>${l}</b><br><span class="sub">${d}</span></span></label>`).join("")}</div>
      <h4 style="margin:12px 0 4px">في الورقة</h4>
      <label class="chk"><input type="checkbox" id="tp_rsv" ${rsv?"checked":""}> اطبع الاحتياطي</label>
      <label class="chk" id="tp_nidl"><input type="checkbox" id="tp_nid" ${nid?"checked":""}> اطبع الرقم القومي</label>
      <div class="bar"><button class="btn pri" data-a="1">التالي</button><button class="btn" data-a="0">رجوع</button></div></div>`;
    const done=v=>{ w.remove(); document.removeEventListener("keydown",key,true); resolve(v); };
    const key=e=>{ if(e.key==="Escape"){ e.stopPropagation(); done(null); } };
    const sync=()=>{ const v=w.querySelector("input[name=tp]:checked").value; w.querySelector("#tp_nidl").hidden=v==="nid"; };   // that layout always has it
    w.querySelectorAll("input[name=tp]").forEach(x=>x.onchange=sync); sync();
    w.onclick=e=>{ const a=e.target.closest("[data-a]"); if(e.target===w||a?.dataset.a==="0") return done(null);
      if(a){ const v=w.querySelector("input[name=tp]:checked").value; rsv=w.querySelector("#tp_rsv").checked; nid=w.querySelector("#tp_nid").checked;
        try{ localStorage.setItem("tripPrint",v); localStorage.setItem("tripPrintRsv",rsv?"1":"0"); localStorage.setItem("tripPrintNid",nid?"1":"0"); }catch(err){} done({ mode:v, rsv, nid }); } };
    document.addEventListener("keydown",key,true); document.body.appendChild(w);
  });
}
function eventHTML(id, mode="normal", rsv=true, nid=false, bus=null, order=null){
  const e=EV.get(id), t0=eventTotals(id), rows=rsvps(id).filter(r=>r.answer==="جاية"&&(bus==null||r.bus===bus)).map(r=>({ r, b:B.get(r.beneficiary_id) })).filter(x=>x.b).sort(order||evOrder(id));
  // one bus: the totals are that bus's families only
  const t=bus==null?t0:(()=>{ const rr=rows.map(x=>x.r), sum=f=>rr.reduce((a,r)=>a+(+r[f]||0),0), all=rr.flatMap(reserveOf), rsvYes=all.filter(x=>x.coming===true).length;
    return { ...t0, yes:rr.length, adults:sum("adults"), kids:sum("kids"), reserve:sum("reserve"), rsvYes, rsvNo:all.filter(x=>x.coming===false).length, people:sum("adults")+sum("kids")+rsvYes }; })();
  const head=`<div class="ps">${hdr()}<h1>${esc(e.title)}${bus!=null?` — باص ${bus}`:""}</h1><div class="mo">${e.date?dLabel(e.date):""}${e.place?" — "+esc(e.place):""}${rsv?"":" — من غير احتياطي"}</div>`;
  // with standby: the ones marked «جاي» count; without: only the family itself
  const cnt=r=>(+r.adults||0)+(+r.kids||0)+(rsv?reserveOf(r).filter(x=>x.coming===true).length:0);
  const total=t.adults+t.kids+(rsv?t.rsvYes:0), wait=t.reserve-t.rsvYes-t.rsvNo;
  const rsvLine=rsv&&t.reserve?` · احتياطي جاي ${num(t.rsvYes)}${wait?` · مستني ${num(wait)}`:""}`:"";
  if(mode==="nid") return `${head}
    <table><thead><tr><th>م</th><th>رقم الحالة</th><th>الاسم</th><th>الرقم القومي</th><th>عدد الأفراد</th>${rsv?"<th>احتياطي</th>":""}<th style="width:28%">الختم / التوقيع</th></tr></thead><tbody>
    ${rows.map(({r,b},i)=>`<tr><td>${i+1}</td><td>${esc(b.code)}</td><td class="nm">${esc(b.name)}</td><td>${esc(b.nationalId||"")}</td><td>${num(cnt(r))}</td>${rsv?`<td>${esc(reserveOf(r).filter(x=>x.coming!==false).map(x=>x.who||"؟").join("، "))}</td>`:""}<td class="sig"></td></tr>`).join("")}
    </tbody><tfoot><tr><td colspan="4">الإجمالي: ${num(t.yes)} أسرة${rsvLine}</td><td>${num(total)}</td>${rsv?"<td></td>":""}<td></td></tr></tfoot></table>${signsHTML()}</div>`;
  if(mode==="fam"){ const box=x=>`<span class="cb">☐ ${x}</span>`;
    return `${head}
    <table class="famprint"><thead><tr><th>م</th><th>الأم / المسؤولة</th><th>الأبناء</th>${rsv?"<th>احتياطي</th>":""}<th>العدد</th></tr></thead><tbody>
    ${rows.map(({r,b},i)=>`<tr><td>${i+1}</td><td class="nm">${+r.adults?box(`<b>${esc(b.name)}</b>`):`<b>${esc(b.name)}</b> <small>(مش جاية)</small>`}<br><small>${esc(b.code)}${b.phone?` · ${esc(cleanPhone(b.phone))}`:""}${r.mother_age!=null?` · ${num(r.mother_age)} سنة`:""}</small>${nid&&b.nationalId?`<br><small>الرقم القومي: ${esc(b.nationalId)}</small>`:""}</td>
        <td class="kids">${kidsComing(r).map(k=>box(`${esc(k.name||"طفل")} <small>${[k.stage||(k.a!=null?k.a:""),k.sex||""].filter(x=>x!=="").map(esc).join("، ")}</small>`)).join(" ")}</td>
        ${rsv?`<td class="kids">${reserveOf(r).filter(x=>x.coming!==false).map(x=>box(`${esc(x.who||"؟")} <small>${[x.stage||(x.age??""),x.coming===true?"جاي":""].filter(v=>v!=="").map(esc).join("، ")}</small>`)).join(" ")}</td>`:""}
        <td>${num(cnt(r))}</td></tr>`).join("")}
    </tbody></table>
    <p><b>الإجمالي:</b> ${num(t.yes)} أسرة · ${num(t.adults)} مسؤول · ${num(t.kids)} من الأبناء${rsv&&t.rsvYes?` · ${num(t.rsvYes)} احتياطي جاي`:""} = ${num(total)}${rsv&&wait?` · احتياطي مستني ${num(wait)}`:""}</p>${signsHTML()}</div>`; }
  return `${head}
    <table class="tripT"><thead><tr><th style="width:4%">م</th><th style="width:6%">رقم الحالة</th><th style="width:${nid?15:18}%">الاسم</th>${nid?`<th style="width:12%">الرقم القومي</th>`:""}<th style="width:11%">التليفون</th><th style="width:5%">المسؤول</th><th style="width:5%">سن المسؤولة</th><th style="width:5%">الأبناء</th><th>الأبناء (الاسم والسن)</th><th style="width:6%">الإجمالي</th>${rsv?`<th style="width:8%">احتياطي</th>`:""}<th style="width:8%">ملاحظة</th><th style="width:5%">حضر</th></tr></thead><tbody>
    ${rows.map(({r,b},i)=>`<tr><td>${i+1}</td><td>${esc(b.code)}</td><td class="nm">${esc(b.name)}${r.sure?" ✓✓":""}</td>${nid?`<td>${esc(b.nationalId||"")}</td>`:""}<td>${esc(cleanPhone(b.phone))}</td><td>${num(+r.adults||0)}</td><td>${r.mother_age??""}</td><td>${num(+r.kids||0)}</td><td>${esc(kidsText(r))}</td><td>${num(cnt(r))}</td>${rsv?`<td>${+r.reserve?`${num(+r.reserve)}: ${esc(reserveText(r))}`:""}</td>`:""}<td>${esc(r.note||"")}</td><td class="sig"></td></tr>`).join("")}
    </tbody><tfoot><tr><td colspan="${nid?5:4}">الإجمالي: ${num(t.yes)} أسرة</td><td>${num(t.adults)}</td><td></td><td>${num(t.kids)}</td><td></td><td>${num(total)}</td>${rsv?`<td>${t.reserve?num(t.reserve):""}</td>`:""}<td colspan="2">${e.capacity?`الكراسي: ${num(e.capacity)}`:""}</td></tr></tfoot></table>
    ${t.kids?`<p><b>الأبناء:</b> ${bandsText(t.bands)}${rsvLine}</p>`:""}
    ${signsHTML()}</div>`;
}
/* The kids coming, one age at a time: each child by name, with the mother she or he belongs to. */
function kidsByAge(id, { noName = true } = {}){
  const kids=tripGroups(id).kids.filter(k=>noName||k.name), m=new Map();
  for(const k of kids) (m.get(k.a)||m.set(k.a,[]).get(k.a)).push(k);
  const byCode=(x,y)=>byName(x.name,y.name)||byName(x.mom,y.mom);   // alphabetical by the child's name
  const ages=[...m.keys()].filter(a=>a!=null).sort((x,y)=>x-y);
  return { kids, groups:[...ages.map(a=>({ a, label:`سن ${a} ${a>=3&&a<=10?"سنين":"سنة"}`, list:m.get(a).sort(byCode) })), ...(m.has(null)?[{ a:null, label:"السن مش مكتوب", list:m.get(null).sort(byCode) }]:[])] };
}
/* Who is on a paper list for the trip: added if not invited, and marked «جاية» — with no kids filled in (who comes is typed by hand).
   An answer someone already gave is left as it is and listed, so nobody's call gets overwritten. */
function paperToEvent(id){
  const row=bid=>rsvps(id).find(r=>r.beneficiary_id===bid);
  paperSheet({ title:`${EV.get(id).title} — من ورقة بخط الإيد`, addLabel:"علّم «جاية»", back:()=>openEvent(id),
    note:"اللي في الورقة هيتعلّم «جاية» (ولو مش معزومة هتتضاف). الأبناء مش هيتملوا لوحدهم — بيتكتبوا بعد كده. اللي ليها رد قبل كده مش هيتغيّر.",
    inList:bid=>!!row(bid)?.answer, inListText:bid=>`ردها من قبل: «${row(bid).answer}» — مش هيتغيّر`,
    onAdd:async list=>{ const note="من ورقة بخط الإيد", add=list.filter(b=>!row(b.id)), upd=list.map(b=>row(b.id)).filter(r=>r&&!r.answer);
      if(add.length){ const { data, error } = await sb.from("event_people").insert(add.map(b=>({ event_id:id, beneficiary_id:b.id, answer:"جاية", adults:1, kids:0, note }))).select(); if(error){ toast(errMsg(error)); return false; } data.forEach(r=>EP.set(r.id,r)); }
      for(const r of upd){ const { data, error } = await sb.from("event_people").update({ answer:"جاية", adults:1, kids:0, note:r.note||note }).eq("id",r.id).select().single(); if(error){ toast(errMsg(error)); return false; } EP.set(data.id,data); }
      await logIt("event",id,`من ورقة بخط الإيد: ${list.length} أسرة «جاية»`); changed(); openEvent(id); toast(`اتعلّم ${num(list.length)} «جاية» ✓ — كمّل الأبناء`); } });
}
function agesSheet(id){
  const o={ noName:true, pages:false };
  const body=()=>{ const { kids, groups } = kidsByAge(id,o), noNm=tripGroups(id).kids.filter(k=>!k.name).length;
    return `<p class="sub" style="margin-top:0">الأبناء اللي أسرهم «جاية»، كل سن لوحده: الاسم وهو ابن/بنت مين.</p>
    <label class="chk"><input type="checkbox" id="ag_nn" ${o.noName?"checked":""}> ضمّ اللي اسمهم مش مكتوب (${num(noNm)})</label>
    <label class="chk"><input type="checkbox" id="ag_pg" ${o.pages?"checked":""}> كل سن في ورقة لوحده</label>
    <div class="tbl"><table><thead><tr><th>السن</th><th>بنات</th><th>ولاد</th><th>مش محدد</th><th>الإجمالي</th></tr></thead><tbody>
      ${groups.map(g=>`<tr><td>${g.label}</td><td class="n">${num(g.list.filter(k=>k.sex==="بنت").length)}</td><td class="n">${num(g.list.filter(k=>k.sex==="ولد").length)}</td><td class="n">${num(g.list.filter(k=>!k.sex).length)}</td><td class="n"><b>${num(g.list.length)}</b></td></tr>`).join("")||`<tr><td colspan="5" class="empty">مفيش أبناء جايين لسه</td></tr>`}
    </tbody><tfoot><tr><td>الكل</td><td></td><td></td><td></td><td class="n"><b>${num(kids.length)}</b></td></tr></tfoot></table></div>
    <div class="bar"><button class="btn pri" id="ag_print" ${kids.length?"":"disabled"}>${ic("printer")}طباعة</button><button class="btn" id="ag_x" ${kids.length?"":"disabled"}>Excel</button><button class="btn" id="ag_back">رجوع للرحلة</button></div>`; };
  const mount=s=>{ const q=x=>s.querySelector(x), re=()=>{ s.querySelector(".sh-body").innerHTML=body(); mount(s); };
    q("#ag_nn").onchange=e=>{ o.noName=e.target.checked; re(); }; q("#ag_pg").onchange=e=>{ o.pages=e.target.checked; };
    q("#ag_back").onclick=()=>openEvent(id);
    q("#ag_print").onclick=()=>doPrint(agesHTML(id,o), EV.get(id).title+" — حسب السن");
    q("#ag_x").onclick=()=>{ const rows=[["السن","الاسم","ولد/بنت","السنة الدراسية","الأم / المسؤولة","رقم الحالة","تليفون المسؤولة"]];
      kidsByAge(id,o).groups.forEach(g=>g.list.forEach(k=>rows.push([g.a??"مش مكتوب",k.name||"(الاسم مش مكتوب)",k.sex||"",k.stage||"",k.mom,k.code,k.phone])));
      xlsx({"حسب السن":rows},`${EV.get(id).title} — الأبناء حسب السن.xlsx`,[8,18,8,16,30,9,14]); }; };
  sheet(EV.get(id).title+" — الأبناء حسب السن", body(), mount);
}
function agesHTML(id, o){
  const e=EV.get(id), { kids, groups } = kidsByAge(id,o);
  return `<div class="ps">${hdr()}<h1>${esc(e.title)} — الأبناء حسب السن</h1><div class="mo">${e.date?dLabel(e.date)+" — ":""}${num(kids.length)} من الأبناء (${sexCount(kids)})</div>
    ${groups.map((g,gi)=>`<div style="${o.pages&&gi?"page-break-before:always":""}"><h3 style="margin:12px 0 4px">${g.label} — ${num(g.list.length)} فرد${sexCount(g.list)?` (${sexCount(g.list)})`:""}</h3>
      <table><thead><tr><th>م</th><th>الاسم</th><th>ولد/بنت</th><th>السنة الدراسية</th><th>الأم / المسؤولة</th><th>رقم الحالة</th><th>تليفون المسؤولة</th><th>حضر</th></tr></thead><tbody>
      ${g.list.map((k,i)=>`<tr><td>${i+1}</td><td class="nm">${k.name?esc(k.name):"<i>الاسم مش مكتوب</i>"}</td><td>${k.sex||""}</td><td>${esc(k.stage||"")}</td><td class="nm">${esc(k.mom)}</td><td>${esc(k.code)}</td><td>${esc(k.phone)}</td><td class="sig"></td></tr>`).join("")}</tbody></table></div>`).join("")}
    ${signsHTML()}</div>`;
}
function eventXlsx(id){
  const e=EV.get(id), rows=[["رقم الحالة","الاسم","التليفون","واتساب","الرد","المسؤول","سن المسؤولة","الأبناء","الأبناء (السن والنوع)","ولاد","بنات","الإجمالي","احتياطي","الاحتياطي (مين، السن، ليه)","ملاحظة","آخر مكالمة","أبناء متسجلين","عدد الأفراد"]];
  rsvps(id).map(r=>({ r, b:B.get(r.beneficiary_id) })).filter(x=>x.b).sort((a,b)=>String(a.b.code).localeCompare(String(b.b.code),"en",{numeric:true}))
    .forEach(({r,b})=>{ const c=lastCall(b.id,"ev:"+id); rows.push([b.code,b.name,cleanPhone(b.phone),waNum(b),r.answer==="جاية"&&r.sure?"جاية أكيد":r.answer||"لسه",+r.adults||0,r.mother_age??"",+r.kids||0,kidsText(r),kidsComing(r).filter(k=>k.sex==="ولد").length,kidsComing(r).filter(k=>k.sex==="بنت").length,(+r.adults||0)+(+r.kids||0),+r.reserve||0,reserveText(r),r.note||"",c?CALL_RES[c.result].label:"",kidsOf(b),famSize(b)||""]); });
  xlsx({"الرحلة":rows, "بيانات الأسر":familySheet(rsvps(id).map(r=>({ r, b:B.get(r.beneficiary_id) })).filter(x=>x.b))},`${e.title}.xlsx`);
}
/* The families' own data for a trip, one row per family: the mother and her age (from her birth date, or from the national ID),
   then her daughters and her sons in separate columns, each with an age — exact when a birth date is known,
   «~9 (تالتة ابتدائي)» when it's only estimated from the school year. */
function kidAge(k){
  const birth=k.birth||parseNID(k.nid||"",now).birth||"", a=age(birth);
  if(a!=="") return { a, txt:a };
  const st=stageOf(k), sa=st?stageAge(st):null;
  return sa!=null ? { a:sa, txt:`~${sa} (تقريبي من ${st})` } : { a:null, txt:"مش معروف" };
}
function familySheet(list){
  const fams=list.sort((x,y)=>String(x.b.code).localeCompare(String(y.b.code),"en",{numeric:true})).map(({r,b})=>{
    const p=parseNID(b.nationalId||"",now), fromBirth=age(b.birth||""), fromNid=p.ok?age(p.birth):"";
    const mom=fromBirth!==""?{a:fromBirth,src:"تاريخ الميلاد"}:fromNid!==""?{a:fromNid,src:"الرقم القومي"}:{a:"",src:""};
    const kids=(b.children||[]).map(k=>({ name:(k.name||"").trim()||"—", sex:kidSex(k), ...kidAge(k) })).sort((x,y)=>(y.a??-1)-(x.a??-1));
    return { r, b, mom, girls:kids.filter(k=>k.sex==="بنت"), boys:kids.filter(k=>k.sex==="ولد"), other:kids.filter(k=>!k.sex) };
  });
  const G=Math.max(0,...fams.map(f=>f.girls.length)), Bn=Math.max(0,...fams.map(f=>f.boys.length)), O=Math.max(0,...fams.map(f=>f.other.length));
  const cols=(n,label)=>Array.from({length:n},(_,i)=>[`${label} ${i+1}`,`سن ${label} ${i+1}`]).flat();
  const head=["رقم الحالة","الأم / المسؤولة","سن المسؤولة","السن من","الرد","التليفون","عدد البنات","عدد الولاد",...cols(G,"بنت"),...cols(Bn,"ولد"),...cols(O,"ابن/بنت (النوع مش متسجل)")];
  const cells=(arr,n)=>Array.from({length:n},(_,i)=>arr[i]?[arr[i].name,arr[i].txt]:["",""]).flat();
  return [head, ...fams.map(f=>[f.b.code,f.b.name,f.mom.a,f.mom.src,f.r.answer||"لسه",cleanPhone(f.b.phone),f.girls.length,f.boys.length,...cells(f.girls,G),...cells(f.boys,Bn),...cells(f.other,O)])];
}

/* ================= printing ================= */
const PRINT_CSS=`
.ps .famprint td.kids{font-size:11px;line-height:1.9}.ps .famprint .cb{white-space:nowrap;margin-inline-end:10px;display:inline-block}.ps .famprint small{font-weight:normal;font-size:10px;color:#333}
.ps{font-family:"Baloo Bhaijaan 2",Tahoma,sans-serif;color:#000;direction:rtl;font-size:12.5px}
.ps .hd{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #962A25;padding-bottom:8px;margin-bottom:10px}
.ps .orgw{display:flex;align-items:center;gap:10px}.ps .orgw img{width:62px;height:auto}
.ps .org{font-family:"Baloo Bhaijaan 2",Tahoma,sans-serif;font-size:20px;font-weight:800;line-height:1.3;color:#962A25}
.ps .org small{display:block;font-family:"Baloo Bhaijaan 2",Tahoma,sans-serif;font-size:12px;font-weight:400;color:#000}
.ps h1{text-align:center;font-size:17px;margin:6px 0 2px}.ps .mo{text-align:center;margin-bottom:10px}
.ps table{width:100%;border-collapse:collapse;margin-bottom:10px}
.ps th,.ps td{border:1px solid #000;padding:5px 6px;text-align:center}.ps th{background:#eee}
.ps td.nm,.ps td.l{text-align:right}.ps table.bt{table-layout:fixed}.ps .bt .cn{width:4%}.ps .bt .cc{width:8%;font-size:11px}.ps .bt .cid{width:15%;font-size:11.5px}.ps .bt .cf{width:6%}.ps .bt .cv{width:8%}.ps .bt .fbc{width:15%}.ps .bt .sig{width:12%}.ps .bt th{font-size:10.5px;padding:3px 2px;white-space:normal;overflow-wrap:anywhere;line-height:1.25}.ps .bt td.nm{overflow-wrap:anywhere}.ps .sig{height:26px}.ps .tg{font-size:9.5px;color:#444;font-weight:normal}.ps .fbc{text-align:right}
.ps .tot{margin-top:10px;display:flex;gap:30px;font-weight:600}
.ps table.tripT{table-layout:fixed}.ps .tripT th{font-size:10px;padding:3px 2px;white-space:normal;line-height:1.25;overflow-wrap:anywhere}.ps .tripT td{font-size:11px;padding:4px 3px;overflow-wrap:anywhere}
.ps .signs{display:flex;justify-content:space-between;gap:16px;margin-top:26px;page-break-inside:avoid}.ps .signs div{text-align:center;flex:1;font-weight:700}
.ps .signs span{display:block;height:34px}.ps .signs em{display:flex;align-items:flex-end;gap:6px;font-style:normal;font-weight:400;margin-top:10px}
.ps .signs em i{flex:1;border-bottom:1px solid #000;height:1em}
.ps h1 small{font-size:13px;font-weight:400}.ps tfoot td{font-weight:700;background:#f3f3f3}
.ps h2{font-size:14px;margin:14px 0 6px;border-bottom:1px solid #000}
.ps .kv td:nth-child(odd){background:#f3f3f3;font-weight:600;width:18%}
@page{size:A4;margin:12mm}
thead{display:table-header-group} tr{page-break-inside:avoid}`;
// .ps only exists inside #print, so the same rules draw the on-screen preview and the paper
(()=>{ const st=document.createElement("style"); st.textContent=PRINT_CSS; document.head.appendChild(st); })();
const hdr=()=>{ const d=new Date(); return `<div class="hd"><div class="orgw"><img src="${$("#logoImg").src}" alt=""><div class="org">${ORG}<small>${ORG2}</small></div></div><div>التاريخ: ${d.getDate()}/${d.getMonth()+1}/${d.getFullYear()}</div></div>`; };
// Same layout as the office's Excel lists: م · الاسم · الرقم القومي · عدد · الكمية · التوقيع, then the committee's signatures.
const SIGNERS = ["لجنة التوزيع","أمين الصندوق","مجلس الإدارة"];
const signsHTML = () => `<div class="signs">${SIGNERS.map(x=>`<div>${x}<span></span><em>الاسم: <i></i></em><em>التوقيع: <i></i></em></div>`).join("")}</div>`;
function batchHTML(k){
  const cash=k.template==="cash"; const total=k.items.reduce((s,i)=>s+(+i.value||0),0); const mem=k.items.reduce((s,i)=>s+(+i.familySize||0),0);
  const stu=k.items.some(i=>i.students!=null), stuT=k.items.reduce((s,i)=>s+(+i.students||0),0);
  return `<div class="ps">${hdr()}<h1>${k.single?"إيصال صرف":"كشف صرف"} ${esc(k.typeName)}${k.donor?` <small>(${esc(k.donor)})</small>`:""}</h1>${k.left?`<div class="mo"><b>اللي لسه ماستلموش — ${dLabel(today)}</b></div>`:""}<div class="mo">${k.days?.length?`يوم ${daysText(k.days)} ${k.days[k.days.length-1].slice(0,4)}`:`عن شهر ${mLabel(k.month)}${k.week?` — الأسبوع ${k.week}`:""}`}</div>
    <table class="bt"><thead><tr><th class="cn">م</th><th class="cc">رقم الحالة</th><th class="nm">الاسم</th><th class="cid">الرقم القومي</th><th class="cf">عدد الأفراد</th>${stu?`<th class="cf">عدد الطلاب</th>`:""}<th class="cv">${cash?"المبلغ بالجنيه":"الكمية ("+esc(k.unit)+")"}</th>${partsOf(k).map(p=>`<th class="cv">${esc(partHead(p))}</th>`).join("")}${fbOn(k)?`<th class="fbc">${esc(k.feedback)}</th>`:""}<th class="sig">التوقيع</th></tr></thead><tbody>
    ${k.items.map((it,i)=>`<tr><td class="cn">${i+1}</td><td class="cc">${esc(fcodeIt(it))}</td><td class="nm">${esc(it.name)}</td><td class="cid">${esc(it.nationalId)}</td><td class="cf">${esc(it.familySize)}</td>${stu?`<td class="cf">${it.students??""}</td>`:""}<td class="cv">${num(it.value)}</td>${partsOf(k).map(p=>`<td class="cv">${num(partVal(it,p))}</td>`).join("")}${fbOn(k)?`<td class="fbc">${esc(it.feedback||"")}</td>`:""}<td class="sig"></td></tr>`).join("")}
    </tbody><tfoot><tr><td colspan="4">الإجمالي: ${num(k.items.length)} أسرة</td><td>${num(mem)}</td>${stu?`<td>${num(stuT)}</td>`:""}<td>${num(total)}</td>${partsOf(k).map(p=>`<td>${num(k.items.reduce((a,it)=>a+partVal(it,p),0))}</td>`).join("")}${fbOn(k)?"<td></td>":""}<td></td></tr></tfoot></table>
    ${signsHTML()}</div>`;
}
function caseHTML(b,logs){
  const hist=receipts().filter(r=>r.bid===b.id).sort((a,c)=>c.month.localeCompare(a.month));
  const kv=pairs=>`<table class="kv"><tbody>${pairs.reduce((rows,p,i)=>{ if(i%2===0) rows.push([p]); else rows[rows.length-1].push(p); return rows; },[]).map(r=>`<tr>${r.map(([l,v])=>`<td>${esc(l)}</td><td class="l">${esc(v??"")}</td>`).join("")}${r.length<2?"<td></td><td></td>":""}</tr>`).join("")}</tbody></table>`;
  return `<div class="ps">${hdr()}<h1>ملف حالة رقم ${esc(b.code)}</h1><div class="mo">${esc(b.status)} · ${esc(b.caseType||"غير محدد")}</div>
    <h2>البيانات الأساسية</h2>
    ${kv([["الاسم",b.name],["الرقم القومي",b.nationalId],["تاريخ الميلاد",b.birth],["السن",age(b.birth)],["التليفون",cleanPhone(b.phone)],["واتساب",waNum(b)],[b.phone2Owner?`تليفون تاني (${b.phone2Owner})`:"تليفون تاني",b.phone2],["الحالة الاجتماعية",b.marital],["المشروع",b.project],["العمل",b.job],["الدخل",b.income],["المعاش",b.pension],["السكن",b.housing],["أفراد الأسرة",b.familySize],["التقدير",b.grade],["آخر مراجعة",b.lastReview],["المراجعة الجاية",b.nextReview]])}
    ${kv([["العنوان",b.address||b.area],["ملاحظات",b.notes]])}
    <h2>الأبناء</h2><table><thead><tr><th>م</th><th>الاسم</th><th>النوع</th><th>تاريخ الميلاد</th><th>السن</th><th>المرحلة الدراسية</th></tr></thead><tbody>
    ${(b.children||[]).map((k,i)=>`<tr><td>${i+1}</td><td class="nm">${esc(k.name)}</td><td>${esc(k.gender)}</td><td>${esc(k.birth)}</td><td>${age(k.birth)}</td><td>${esc(k.school)}</td></tr>`).join("")||`<tr><td colspan="6">لا يوجد</td></tr>`}</tbody></table>
    <h2>سجل المساعدات</h2><table><thead><tr><th>الشهر</th><th>النوع</th><th>القيمة</th><th>استلم</th></tr></thead><tbody>
    ${hist.map(r=>`<tr><td>${mLabel(r.month)}</td><td>${esc(r.typeName)}</td><td>${num(r.value)} ${esc(r.unit)}</td><td>${r.received?"✓":""}</td></tr>`).join("")||`<tr><td colspan="4">لا يوجد</td></tr>`}</tbody></table>
    <h2>سجل التغييرات</h2><table><tbody>${logs.slice(0,20).map(l=>`<tr><td style="width:22%">${dLabel(l.at)}</td><td class="l">${esc(l.text)}</td></tr>`).join("")||`<tr><td>لا يوجد</td></tr>`}</tbody></table>
    <div class="signs"><div>الباحث الاجتماعي<span></span></div><div>مجلس الإدارة<span></span></div></div></div>`;
}
/* Before printing: how many rows on each sheet of paper (empty = as many as fit). Remembered on this computer.
   Long tables are cut into pages of that many rows; each page repeats the table's header row, and the totals go on the last. */
const ROWS_KEY="printRows", ROWH_KEY="printRowH";
function printRows(){ try{ return +localStorage.getItem(ROWS_KEY)||0; }catch(e){ return 0; } }
function printRowH(){ try{ return +localStorage.getItem(ROWH_KEY)||0; }catch(e){ return 0; } }
// row height in mm: room for a signature, a thumbprint or the stamp
const ROW_H=[[0,"عادي"],[10,"أعلى شوية (1 سم)"],[15,"مكان توقيع (1.5 سم)"],[20,"مكان ختم (2 سم)"],[25,"ختم كبير (2.5 سم)"]];
function askRows(rowsInTables){
  return new Promise(resolve=>{
    const w=document.createElement("div"); w.className="ask-scrim";
    w.innerHTML=`<div class="ask" role="dialog" aria-modal="true" aria-labelledby="prT"><h2 id="prT">طباعة</h2>
      <label class="f">عدد الصفوف في كل ورقة<input type="number" id="pr_n" min="1" max="200" inputmode="numeric" value="${printRows()||""}" placeholder="فاضي = على قد ما الورقة تساع"></label>
      <label class="f">ارتفاع الصف<select id="pr_hgt">${ROW_H.map(([v,l])=>`<option value="${v}" ${printRowH()===v?"selected":""}>${l}</option>`).join("")}</select></label>
      <p class="sub" id="pr_h" style="margin-top:0"></p>
      <div class="bar"><button class="btn pri" data-a="1">${ic("printer")}اطبع</button><button class="btn" data-a="0">رجوع</button></div></div>`;
    const inp=w.querySelector("#pr_n"), hint=()=>{ const n=+inp.value||0; w.querySelector("#pr_h").textContent=n&&rowsInTables?(p=>`${num(rowsInTables)} صف ← حوالي ${num(p)} ${p>2&&p<11?"ورقات":"ورقة"}`)(Math.ceil(rowsInTables/n)):`${num(rowsInTables)} صف`; };
    const done=v=>{ w.remove(); document.removeEventListener("keydown",key,true); resolve(v); };
    const key=e=>{ if(e.key==="Escape"){ e.stopPropagation(); done(null); } else if(e.key==="Enter"&&e.target===inp){ e.preventDefault(); go(); } };
    const go=()=>{ const n=Math.max(0,Math.min(200,Math.round(+inp.value||0))), h=+w.querySelector("#pr_hgt").value||0;
      try{ n?localStorage.setItem(ROWS_KEY,n):localStorage.removeItem(ROWS_KEY); h?localStorage.setItem(ROWH_KEY,h):localStorage.removeItem(ROWH_KEY); }catch(e){} done({ n, h }); };
    w.onclick=e=>{ const a=e.target.closest("[data-a]"); if(a) a.dataset.a==="1"?go():done(null); else if(e.target===w) done(null); };
    inp.oninput=hint; hint(); document.addEventListener("keydown",key,true); document.body.appendChild(w); inp.focus(); inp.select();
  });
}
function splitRows(root, n){
  if(!n) return;
  root.querySelectorAll("table").forEach(t=>{ const rows=[...(t.tBodies[0]?.rows||[])]; if(rows.length<=n) return;
    const foot=t.tFoot; if(foot) foot.remove();
    for(let i=n;i<rows.length;i+=n){ const p=t.cloneNode(false); if(t.tHead) p.appendChild(t.tHead.cloneNode(true)); const b=document.createElement("tbody");
      rows.slice(i,i+n).forEach(r=>b.appendChild(r)); p.appendChild(b); p.style.pageBreakBefore="always"; (t._last||t).after(p); t._last=p; }
    if(foot) (t._last||t).appendChild(foot); delete t._last; });
}
/* Printing opens a full-screen preview with «اطبع», «اطبع في صفحة لوحدها», «Excel زي الورقة» and «رجوع». If the dialog doesn't open,
   comes back blank, or the phone's app can't print, you still see the pages and «رجوع» (or the phone's back button)
   always brings you back to where you were — never a white screen that needs a refresh.
   On a computer the preview closes by itself after the print dialog. */
let pvClose=null;
/* Ctrl+P (or the browser's own «Print») used to print an empty page: the pages only exist after tapping «طباعة».
   Now Ctrl+P goes through the same print button of whatever is open (a list, a case, a trip…);
   and the browser menu's Print fills the pages of an open list on the spot. Nothing open → the screen as it is. */
const PRINT_BTNS=["#b_print","#rs_print","#v_print","#e_print","#d_rep","#su_print","#g_print","#ag_print","#dv_print"];
const openPrintBtn=()=>PRINT_BTNS.map(x=>$("#scrim "+x)).find(b=>b&&b.offsetParent);
let printCtx=null;   // set by an open list: () => { html, title }
document.addEventListener("keydown",e=>{ if(!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=="p"&&e.code!=="KeyP"||e.altKey) return;
  if(document.body.classList.contains("pv")){ e.preventDefault(); window.print(); return; }
  const b=openPrintBtn(); if(b){ e.preventDefault(); b.click(); } },true);
window.addEventListener("beforeprint",()=>{ if(document.body.classList.contains("pv")||!printCtx||!$("#scrim")) return;
  const c=printCtx(); if(!c) return; $("#print").innerHTML=c.html; document.body.classList.add("pvq"); });
window.addEventListener("afterprint",()=>{ if(document.body.classList.contains("pvq")){ document.body.classList.remove("pvq"); if(!document.body.classList.contains("pv")) $("#print").innerHTML=""; } });
async function doPrint(html, title){
  if(pvClose) pvClose();
  const box=$("#print"); box.innerHTML=html;
  const rows=[...box.querySelectorAll("table")].reduce((s,t)=>s+(t.tBodies[0]?.rows.length||0),0);
  const o=await askRows(rows); if(o==null){ box.innerHTML=""; return; }
  if(o.h) box.querySelectorAll("table:not(.kv) tbody tr").forEach(tr=>tr.style.height=o.h+"mm");
  splitRows(box,o.n);
  const phone=/Android|iPhone|iPad/i.test(navigator.userAgent), oldTitle=document.title, scroll=window.scrollY;
  const bar=document.createElement("div"); bar.id="pvbar";
  bar.innerHTML=`<button class="btn pri" data-pv="print">${ic("printer")}اطبع</button><button class="btn" data-pv="alone">${ic("printer")}اطبع في صفحة لوحدها</button><button class="btn" data-pv="xlsx">${ic("sheet")}Excel زي الورقة</button><button class="btn" data-pv="back">${ic("undo")}رجوع</button>
    <span class="sub">${phone?"لو الطباعة مافتحتش: من قايمة المتصفح ⋮ اختار «مشاركة» ← «طباعة» أو «حفظ PDF».":"اختار الطابعة أو «حفظ كـ PDF»."}</span>`;
  const close=()=>{ if(pvClose!==close) return; pvClose=null; document.body.classList.remove("pv"); bar.remove(); box.innerHTML=""; box.removeAttribute("style"); document.title=oldTitle;
    window.removeEventListener("afterprint",after); window.removeEventListener("popstate",onBack); document.removeEventListener("keydown",key,true);
    if(history.state?.pv) history.back(); window.scrollTo(0,scroll); };
  const after=()=>{ if(!phone) setTimeout(close,100); };
  const onBack=()=>{ if(pvClose===close){ history.replaceState(null,""); pvClose=null; document.body.classList.remove("pv"); bar.remove(); box.innerHTML=""; box.removeAttribute("style"); document.title=oldTitle;
    window.removeEventListener("afterprint",after); window.removeEventListener("popstate",onBack); document.removeEventListener("keydown",key,true); window.scrollTo(0,scroll); } };
  const key=e=>{ if(e.key==="Escape"){ e.stopPropagation(); close(); } };
  bar.onclick=e=>{ const b=e.target.closest("[data-pv]"); if(!b) return; if(b.dataset.pv==="print") window.print(); else if(b.dataset.pv==="xlsx") printXlsx(box, title||"طباعة"); else if(b.dataset.pv==="alone") printAlone(box.innerHTML, title||"طباعة"); else close(); };
  pvClose=close; document.body.appendChild(bar); document.body.classList.add("pv"); box.scrollTop=0;
  // the page is drawn at paper width and shrunk to fit a phone screen; the pages start below the bar
  box.style.setProperty("--pvz", String(Math.min(1, (innerWidth-28)/703))); box.style.paddingTop=(bar.offsetHeight+14)+"px";
  if(title) document.title=title.replace(/[\\/:*?"<>|]/g,"-");   // the name a saved PDF gets
  history.pushState({ pv:1 },""); window.addEventListener("popstate",onBack); window.addEventListener("afterprint",after); document.addEventListener("keydown",key,true);
  // the print window opens only when «اطبع» is tapped: on some computers it comes up white, so the choice stays with you
}

/* ================= excel / files ================= */
function batchXlsx(k){
  const cash=k.template==="cash", su=k.items.some(i=>i.students!=null), S=a=>su?a:[];
  const rows=[[ORG],[ORG2],[`${k.single?"إيصال صرف":"كشف صرف"} ${k.typeName}${k.donor?` (${k.donor})`:""}`],[k.days?.length?`يوم ${daysText(k.days)} ${k.days[k.days.length-1].slice(0,4)}`:`عن شهر ${mLabel(k.month)}${k.week?` — الأسبوع ${k.week}`:""}`],[],["م","رقم الحالة","الاسم","الرقم القومي","عدد الأفراد",...S(["عدد الطلاب"]),cash?"المبلغ بالجنيه":"الكمية",...partsOf(k).map(partHead),"التليفون","استلم","سبب الإدراج",...(fbOn(k)?[k.feedback]:[]),"التوقيع"]];
  k.items.forEach((it,i)=>rows.push([i+1,it.code,it.name,it.nationalId,+it.familySize||"",...S([it.students??""]),+it.value||0,...partsOf(k).map(p=>partVal(it,p)),cleanPhone(it.phone),it.received?"✓":"",it.reason||"",...(fbOn(k)?[it.feedback||""]:[]),""]));
  rows.push(["الإجمالي","",`${k.items.length} أسرة`,"",k.items.reduce((s,i)=>s+(+i.familySize||0),0),...S([k.items.reduce((s,i)=>s+(+i.students||0),0)]),k.items.reduce((s,i)=>s+(+i.value||0),0),...partsOf(k).map(p=>k.items.reduce((s,i)=>s+partVal(i,p),0))],[],SIGNERS.flatMap(x=>[x,"",""]),SIGNERS.flatMap(()=>["التوقيع: ..........","",""]));
  // first sheet: exactly like the printed page; second: the data (phone, received, reason…) for working on
  const box=document.createElement("div"); box.innerHTML=batchHTML(k); const rh=printRowH();
  if(rh) box.querySelectorAll("table:not(.kv) tbody tr").forEach(tr=>tr.style.height=rh+"mm"); splitRows(box, printRows());
  (async()=>{ try{ const sh=htmlToSheet(box,"زي الورقة"), lg=await logoPNG(); if(lg.png) sh.image=lg;
      saveFile(`${k.title||k.typeName}.xlsx`, new Blob([buildXlsx([sh, plainSheet("بيانات", rows, [5,10,30,18,10,...S([10]),12,...partsOf(k).map(()=>12),14,7,30,...(fbOn(k)?[34]:[]),16])])],{ type:XLSX_TYPE })); }
    catch(e){ toast(`ماقدرناش نعمل الـExcel — ${errMsg(e,"batch","xlsx")}`); } })();
}
function peopleRows(list){
  const rows=[["رقم الحالة","كود الأسرة","الاسم","الرقم القومي","تاريخ الميلاد","السن","التليفون","واتساب","تليفون 2","تليفون 2 رقم مين","نوع الحالة","الحالة","الحالة الاجتماعية","المشروع","المنطقة","العنوان","العمل","الدخل","المعاش","السكن","أفراد الأسرة","عدد الأبناء","التقدير","آخر مراجعة","المراجعة الجاية","ملاحظات"]];
  list.forEach(b=>rows.push([b.code,b.fcode||"",b.name,b.nationalId||"",b.birth||"",age(b.birth),cleanPhone(b.phone),waNum(b),b.phone2||"",b.phone2Owner||"",b.caseType||"",b.status,b.marital||"",b.project||"",b.area||"",b.address||"",b.job||"",b.income||"",b.pension||"",b.housing||"",b.familySize??"",(b.children||[]).length||"",b.grade||"",b.lastReview||"",b.nextReview||"",b.notes||""]));
  return rows;
}
function backup(){
  const kids=[["رقم الحالة","الأم / المستفيد","اسم الابن","النوع","تاريخ الميلاد","السن","الدراسة"]];
  people().forEach(b=>(b.children||[]).forEach(k=>kids.push([b.code,b.name,k.name,k.gender,k.birth,age(k.birth),k.school])));
  const give=[["الشهر","النوع","الكشف","الحالة","رقم الحالة","الاسم","القيمة","الوحدة","استلم","تاريخ الاستلام"]];
  batches().forEach(k=>k.items.forEach(it=>give.push([k.month,k.typeName,k.title,k.status,it.code,it.name,+it.value||0,k.unit,it.received?"✓":"",it.receivedAt?it.receivedAt.slice(0,10):""])));
  xlsx({"الحالات":peopleRows(people()),"الأبناء":kids,"سجل الصرف":give},`نسخة احتياطية دار الإكرام ${today}.xlsx`);
}
// The Excel library is ~900 KB — loaded on first export only, not on every page load.
let xlsxLoading=null;
const loadXlsx=()=>window.XLSX?Promise.resolve():(xlsxLoading||=new Promise((res,rej)=>{ const sc=document.createElement("script"); sc.src="vendor/xlsx.full.min.js"; sc.onload=res; sc.onerror=()=>{ xlsxLoading=null; rej(new Error("xlsx")); }; document.head.appendChild(sc); }));
async function xlsx(sheets,filename,widths){
  try{ if(!window.XLSX){ toast("بنجهّز ملف Excel…"); await loadXlsx(); } }catch(e){ toast("مقدرناش نجهّز Excel — جرّب تاني"); return; }
  const wb=XLSX.utils.book_new(); wb.Workbook={Views:[{RTL:true}]};
  for(const [name,rows] of Object.entries(sheets)){ const ws=XLSX.utils.aoa_to_sheet(rows); ws["!cols"]=(widths||rows[0].map(()=>16)).map(w=>({wch:w})); XLSX.utils.book_append_sheet(wb,ws,name); }
  saveFile(filename, new Blob([XLSX.write(wb,{bookType:"xlsx",type:"array"})],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
}
/* ---------- «Excel زي الورقة» ----------
   Turns a print page (the same HTML the printer gets) into a styled Excel sheet: logo, the association's name, the
   title, the table with borders and grey header, totals, signatures, page breaks and repeated table header.
   Works without internet, so it's the way out when the print dialog hangs, or to keep a copy for later. */
let logoPng=null;
async function logoPNG(){
  if(logoPng) return logoPng;
  try{ const img=$("#logoImg"); if(img.decode) await img.decode().catch(()=>{}); const w=124, h=Math.round(w*(img.naturalHeight||210)/(img.naturalWidth||250));
    const c=document.createElement("canvas"); c.width=w; c.height=h; c.getContext("2d").drawImage(img,0,0,w,h);
    const blob=await new Promise(r=>c.toBlob(r,"image/png")); logoPng={ png:new Uint8Array(await blob.arrayBuffer()), w:62, h:Math.round(62*h/w) }; }
  catch(e){ logoPng={}; }
  return logoPng;
}
const isNum=t=>/^-?\d{1,9}(\.\d+)?$/.test(t)&&!/^0\d/.test(t);
// rowMM: height of each family's row in the Excel (1.5 cm by default — room to sign or stamp)
const EXCEL_ROW_MM=15;
function htmlToSheet(root, name, { rowMM=EXCEL_ROW_MM }={}){
  const rows=[], merges=[], breaks=[]; let ncol=1, titles=null; const widths=[];
  root.querySelectorAll("table").forEach(t=>{ for(const tr of t.rows){ let n=0; for(const td of tr.cells) n+=td.colSpan||1; ncol=Math.max(ncol,n); } });
  const L=colName(ncol-1), add=(cells,h)=>{ rows.push({ cells, h }); return rows.length; };
  const full=(v,st,h)=>{ const t=String(v||"").replace(/\s+/g," ").trim(); if(!t) return; const r=add([{ v:t, s:st }],h); if(ncol>1) merges.push(`A${r}:${L}${r}`); };
  const seg=(r,a,b)=>{ if(b>a) merges.push(`${colName(a)}${r}:${colName(b)}${r}`); };
  const tableRows=t=>{ if(t.style.pageBreakBefore==="always"&&rows.length) breaks.push(rows.length);
    const grid=[]; let first=true;
    for(const tr of t.rows){ const sec=tr.parentElement.tagName, cells=[], r=rows.length+1, taken=grid[rows.length]||[]; let c=0;
      for(const td of tr.cells){ while(taken[c]) c++;
        const tg=td.querySelector(".tg"), txt=(tg?[...td.childNodes].filter(n=>n!==tg).map(n=>n.textContent).join(""):td.textContent).replace(/\s+/g," ").trim();
        const st=sec==="THEAD"||td.tagName==="TH"?"th":sec==="TFOOT"?"foot":td.classList.contains("nm")||td.classList.contains("l")||td.classList.contains("fbc")?"tdr":"td";
        const n=latinDigits(txt).replace(/,/g,"");
        cells[c]=tg?{ s:st, rich:[{ t:txt },{ t:"\n"+tg.textContent.trim(), small:true }] }:{ v:(st==="td"||st==="foot")&&isNum(n)?+n:txt, s:st };
        const cs=td.colSpan||1, rs=td.rowSpan||1;
        for(let i=0;i<rs;i++){ const g=(grid[rows.length+i]||=[]); for(let j=0;j<cs;j++) if(i||j) g[c+j]=1; }
        for(let j=1;j<cs;j++) cells[c+j]={ v:"", s:st };
        if(cs>1||rs>1) merges.push(`${colName(c)}${r}:${colName(c+cs-1)}${r+rs-1}`);
        const cl=td.classList, len=cl.contains("fbc")?26:cl.contains("sig")?14:cl.contains("cn")?2:cl.contains("cc")?6:cl.contains("nm")?Math.max(30,txt.length):sec==="THEAD"?txt.length/2:txt.length/cs; widths[c]=Math.max(widths[c]||0, Math.min(46, len));
        c+=cs; }
      for(let j=0;j<ncol;j++) if(!cells[j]&&(grid[rows.length]||[])[j]) cells[j]={ v:"", s:sec==="TFOOT"?"foot":"td" };
      const mm=Math.max(parseFloat(tr.style.height)||0, sec==="TBODY"?rowMM:0), h=mm?Math.round(mm*2.835):tr.querySelector(".tg")?30:undefined;
      add(cells,h); if(sec==="THEAD"&&first&&!titles){ titles=[r,r]; } }
    first=false; add([]); };
  const walk=el=>{
    if(el.matches(".hd")){ const org=el.querySelector(".org"), small=org?.querySelector("small")?.textContent||"", orgT=org?[...org.childNodes].filter(n=>n.nodeName!=="SMALL").map(n=>n.textContent).join("").trim():"", date=el.lastElementChild?.textContent?.trim()||"";
      if(ncol>=3){ const r1=add([{ v:"" },{ v:orgT, s:"org" },...Array(ncol-3).fill(null),{ v:date, s:"date" }],30); seg(r1,1,ncol-2); const r2=add([{ v:"" },{ v:small, s:"small" }],18); seg(r2,1,ncol-2); }
      else { full(orgT,"org",30); full(small,"small"); full(date,"date"); }
      add(Array.from({ length:ncol },()=>({ v:"", s:"hdline" })),6); add([],8); return; }
    if(el.matches("table")) return tableRows(el);
    if(el.matches("h1")) return full(el.textContent,"title",26);
    if(el.matches(".mo")) return full(el.textContent,"sub");
    if(el.matches("h2,h3")) return full(el.textContent,"h2",22);
    if(el.matches(".signs")){ const ds=[...el.children], k=ds.length||1, per=Math.max(1,Math.floor(ncol/k)); add([],14);
      for(const line of [null,"الاسم: ................................","التوقيع: ..............................."]){ const cells=[], r=rows.length+1;
        ds.forEach((d,i)=>{ const a=i*per, b=i===k-1?ncol-1:a+per-1; cells[a]={ v:line||d.firstChild?.textContent?.trim()||d.textContent.trim(), s:line?"line":"sign" }; seg(r,a,b); });
        add(cells,line?30:22); } return; }
    if(el.querySelector("table,.signs,.hd,h1,h2")) { [...el.children].forEach(walk); return; }
    full(el.textContent,"def");
  };
  const blocks=root.querySelectorAll(".ps"); (blocks.length?[...blocks]:[root]).forEach((ps,i)=>{ if(i&&rows.length) breaks.push(rows.length); [...ps.children].forEach(walk); });
  const cols=Array.from({ length:ncol },(_,i)=>Math.round(Math.max(6, Math.min(48, (widths[i]||8)*1.1+3))));
  return { name:name||"زي الورقة", rtl:true, cols, rows, merges, breaks, titles, landscape:ncol>8 };
}
const XLSX_TYPE="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const plainSheet=(name,rows,widths)=>({ name, rtl:true, cols:widths||(rows[0]||[]).map(()=>16), rows:rows.map((r,i)=>({ cells:(r||[]).map(v=>({ v:typeof v==="number"?v:String(v??"") })) })) });
/* If the browser's print window comes up white (it happens on some computers when the page behind is big),
   print from a new tab that holds only the pages — nothing else from the site. */
function printAlone(html, title){
  const base=location.href.replace(/[^/]*$/,"");
  const doc=`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)}</title><base href="${esc(base)}">
<link rel="stylesheet" href="vendor/fonts/fonts.css"><style>body{margin:0;background:#fff}${PRINT_CSS}</style></head>
<body>${html}<script>addEventListener("load",function(){ setTimeout(function(){ window.print(); },400); });<\/script></body></html>`;
  const url=URL.createObjectURL(new Blob([doc],{ type:"text/html" })), w=window.open(url,"_blank");
  if(!w){ toast("المتصفح منع فتح صفحة جديدة — اسمح بالنوافذ المنبثقة للموقع، أو استخدم «Excel زي الورقة»"); }
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
async function printXlsx(root, filename){
  try{ const sh=htmlToSheet(root,"زي الورقة"); sh.image=(await logoPNG()).png?await logoPNG():null;
    saveFile(filename.replace(/\.xlsx$/i,"")+".xlsx", new Blob([buildXlsx([sh])],{ type:XLSX_TYPE })); }
  catch(e){ toast(`ماقدرناش نعمل الـExcel — ${errMsg(e,"print","xlsx")}`); }
}
async function saveFile(filename,blob){
  filename=filename.replace(/[\\/:*?"<>|]/g,"-");
  const file=new File([blob],filename,{type:blob.type});
  if(/Android|iPhone|iPad/i.test(navigator.userAgent) && navigator.canShare?.({files:[file]})){ try{ await navigator.share({files:[file],title:filename}); return; }catch(e){ if(e.name==="AbortError") return; } }
  const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=filename; document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },1500);
}

/* ================= boot ================= */
try{ if(localStorage.getItem("big")) document.body.classList.add("big"); }catch(e){}
document.querySelectorAll("#tabs button").forEach(b=>b.onclick=()=>{ view=b.dataset.v; window.scrollTo(0,0); render(); });
if("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(()=>{});
// Signed out by itself (session ended, password reset from another device…): say so plainly instead of letting every save
// fail with «مش مسموحلك». Deliveries waiting on this device and form drafts stay; they go up after signing in again.
sb.auth.onAuthStateChange((ev)=>{
  if(ev==="SIGNED_OUT"){ const was=me; me=null; if(was&&!loggingOut){ authLost=true; closeSheet(); loginScreen(); toast(ERR_TEXT.auth_expired); } }
  else if(ev==="SIGNED_IN"||ev==="TOKEN_REFRESHED"){ authLost=false; if(me) flushQueue().then(flushOutbox); }
});
netBanner();
boot();
