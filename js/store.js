import { registerKindle } from "./register.js";
import { classificationFields } from "./classification.js";
import { fill } from "./lookup.js";
import { GitHubError, load, save } from "./github.js";

/*
 * 本棚の持ち方。
 *   base … GitHub から最後に読んだ内容
 *   ops  … この端末で行い、まだ GitHub に届いていない変更
 * 画面には base に ops を重ねたものを出す。送るときは最新を読み直してから ops を重ねるので、
 * PC とスマホで別々に変えても、片方の変更が消えることはない。つながらない間の変更も残る。
 */

export const demo = new URLSearchParams(location.search).has("demo");
const KEY = "spine:";
const read = (k, d) => { if (demo) return d; try { return JSON.parse(localStorage.getItem(KEY + k)) ?? d; } catch { return d; } };
const write = (k, v) => { if (!demo) try { localStorage.setItem(KEY + k, JSON.stringify(v)); return true; } catch { return false; } };

let base = read("base", []);
let ops = read("ops", []);
let cfg = read("github", null);
let view = null;
const listeners = new Set();

/** 同期の状態: off（未接続）/ ok / busy / error */
export const sync = { state: demo || cfg ? "busy" : "off", message: "", get pending() { return ops.length; } };

function apply(list, changes, strict=false) {
  const map = new Map(list.map((b) => [b.id, b]));
  for (const op of changes) {
    if (op.type === "put") map.set(op.book.id, op.book);
    else if (op.type === "kindle") {
      const b=op.book;
      const same=[...map.values()].filter(x=>x.id===b.id || (x.medium==="kindle" && x.asin===b.asin));
      if (!same.length) map.set(b.id,b);
      else if (strict && (same.length!==1 || same[0].medium!=="kindle" || same[0].asin!==b.asin || same[0].ownership!==b.ownership)) throw new GitHubError("同じASINの利用区分が競合しています。既存の記録を上書きしません。",-1);
    }
    else if (op.type === "del") map.delete(op.id);
    else if (op.type === "patch" && map.has(op.id)) map.set(op.id, { ...map.get(op.id), ...op.patch });
    else if (op.type === "tag" && map.has(op.id)) {
      const b = map.get(op.id);
      const rest = b.tags.filter((t) => t !== op.tag);
      map.set(op.id, { ...b, tags: op.on ? [...rest, op.tag] : rest });
    }
  }
  return [...map.values()];
}

export const books = () => (view ??= apply(base, ops));
export const onChange = (fn) => listeners.add(fn);
const emit = (changed) => listeners.forEach((fn) => fn(changed));

function commit(changes) {
  ops = [...ops, ...changes];
  view = null;
  // つなぐ前は送り先が無いので、変更の積み重ねを1冊1件にまとめておく
  if (!cfg && !base.length) ops = books().map((book) => ({ type: book.medium==="kindle"&&book.asin?"kindle":"put", book }));
  const kept = write("ops", ops);
  if (kept === false) { sync.state = "error"; sync.message = "この端末に保存できませんでした。ブラウザの空き容量を確かめてください。"; }
  emit(true);
  schedule();
}

export const add = (list) => {
  const now = Date.now();
  const made = list.map((b, i) => ({ ...b, id: crypto.randomUUID(), tags: b.tags ?? [], medium: b.medium ?? "paper", addedAt: new Date(now + i).toISOString() }));
  commit(made.map((book) => ({ type: "put", book })));
  fillDrafts();
};
export function addKindle(fields) {
  const {book}=registerKindle(books(),fields);
  if (!demo) {
    // Do not promise success if local persistence is unavailable.
    const next=[...ops,{type:"kindle",book}];
    if(!write("ops",next)) throw Error("端末に保存できませんでした。空き容量を確認してください。");
  }
  commit([{type:"kindle",book}]);
  return book;
}
export const patch = (id, p) => commit([{ type: "patch", id, patch: p }]);
export function setClassification(id,value) {
  const book=books().find(b=>b.id===id);
  if(!book||book.medium!=="kindle") throw Error("Kindle本が見つかりません。");
  const f=classificationFields(value);
  // Nulls survive serialization and clear obsolete provenance on another device.
  const change={type:"patch",id,patch:{ndc:f.ndc??null,ndcSource:f.ndcSource??null,ndcReference:f.ndcReference??null}};
  if(!demo&&!write("ops",[...ops,change]))throw Error("端末に保存できませんでした。");
  commit([change]);
}
export const setTag = (ids, tag, on) => commit(ids.map((id) => ({ type: "tag", id, tag, on })));
/** 外した本を返す。restore に渡すと元に戻る */
export const remove = (ids) => {
  const gone = books().filter((b) => ids.includes(b.id));
  commit(ids.map((id) => ({ type: "del", id })));
  return gone;
};
export const restore = (list) => commit(list.map(book=>({type:book.medium==="kindle"&&book.asin?"kindle":"put",book})));

/* ---- 裏での補完 ---- */

let filling = false, fillTimer;
/** 仮の情報で入れた本（draft）を、1冊ずつ国会図書館の書誌に置き換える。閉じても、次に開いたとき続きから進む */
async function fillDrafts() {
  if (filling || demo) return;
  filling = true;
  clearTimeout(fillTimer);
  try {
    for (let b; (b = books().find((x) => x.medium !== "kindle" && x.draft && x.isbn)); ) {
      const data = await fill(b.isbn);
      if (data === undefined) { await new Promise((r) => setTimeout(r, 3000)); continue; }
      // まだ国会図書館に無い新刊は、いまの情報のままにする（詳細の「書誌を取り直す」でいつでも引ける）
      if (books().some((x) => x.id === b.id)) patch(b.id, { ...data, draft: false });
    }
  } catch {
    fillTimer = setTimeout(fillDrafts, 90000);
  }
  filling = false;
}

/* ---- 取り込み ---- */

const num = (v) => (Number.isFinite(Number(v)) && v !== "" && v != null ? Number(v) : undefined);
const str = (v) => (typeof v === "string" ? v : "");

/** 書き出したファイルや、以前の spine の控えを受け取る。形の合わない行は捨て、同じ本は足さない */
export function importBooks(json) {
  if (!Array.isArray(json)) throw new Error("本の一覧として読めませんでした。");
  const key = (b) => b.medium==="kindle"&&b.asin ? "asin:"+b.asin : `${b.isbn || [b.title, b.publisher, b.year].join("|")}/${b.medium}`;
  const seen = new Set(books().flatMap((b) => [b.id, key(b)]));
  const fresh = [];
  for (const r of json) {
    if (!r || typeof r !== "object" || !str(r.title) || r.record || r.ownership==="record") continue;
    const b = {
      id: str(r.id) || crypto.randomUUID(), isbn: str(r.isbn) || undefined, title: r.title, titleKana: str(r.titleKana ?? r.title_kana) || undefined,
      author: str(r.author), publisher: str(r.publisher), label: str(r.label), year: num(r.year), pages: num(r.pages),
      heightCm: num(r.heightCm ?? r.height_cm), ndc: str(r.ndc) || undefined, medium: r.medium === "kindle" ? "kindle" : "paper",
      draft: r.draft === true || undefined,
      tags: Array.isArray(r.tags) ? [...new Set(r.tags.filter((t) => typeof t === "string" && t))] : [],
      addedAt: Number.isNaN(Date.parse(r.addedAt ?? r.added_at)) ? new Date().toISOString() : new Date(r.addedAt ?? r.added_at).toISOString(),
    };
    if (b.medium==="kindle") {
      if(r.asin!=null && !/^[A-Z0-9]{10}$/.test(r.asin)) continue;
      if(r.asin) b.asin=r.asin;
      if(r.ndcSource&&r.ndc) {
        try {Object.assign(b,classificationFields({ndc:r.ndc,ndcSource:r.ndcSource,ndcReference:r.ndcReference}));}
        catch { /* keep original classification, omit invalid provenance */ }
      }
      if(["purchase","prime","subscription"].includes(r.ownership)) b.ownership=r.ownership;
      if(["amazon","manual"].includes(r.source)) b.source=r.source;
      if(typeof r.indexAgreement==="boolean") b.indexAgreement=r.indexAgreement;
      for(const k of ["genres","authors"]) if(Array.isArray(r[k])) b[k]=r[k].filter(x=>typeof x==="string");
    }
    if (seen.has(b.id) || seen.has(key(b))) continue;
    seen.add(b.id).add(key(b));
    fresh.push(b);
  }
  if (fresh.length) commit(fresh.map(book=>({type:book.medium==="kindle"&&book.asin?"kindle":"put",book})));
  fillDrafts();
  return fresh.length;
}

/* ---- GitHub との同期 ---- */

export const config = () => cfg;

/** 接続を試し、読めたら設定を残す */
export async function connect(next) {
  await load(next);
  // 初めてつなぐときや置き場所を変えるときは、いま見えている本を新しい置き場所へ持っていく。
  // 同じ置き場所へつなぎ直すだけなら base をそのまま使い、他の端末で外した本を復活させない
  const place = `${next.owner}/${next.repo}`.toLowerCase();
  if (read("place", null) !== place) {
    const all = books();
    base = [];
    ops = all.map((book) => ({ type: book.medium==="kindle"&&book.asin?"kindle":"put", book }));
    view = null;
    write("base", base); write("ops", ops); write("place", place);
  }
  cfg = next;
  write("github", cfg);
  await syncNow();
}

export function disconnect() {
  cfg = null;
  localStorage.removeItem(KEY + "github");
  sync.state = "off"; sync.message = "";
  emit(false);
}

let timer, running = null;
function schedule() { if (cfg) { clearTimeout(timer); timer = setTimeout(syncNow, 2000); } }

export function syncNow() {
  if (!cfg || demo) return Promise.resolve();
  return (running ??= run().finally(() => { running = null; }));
}

async function run() {
  clearTimeout(timer);
  sync.state = "busy"; emit(false);
  const before = JSON.stringify(books());
  try {
    for (let attempt = 0; ; attempt++) {
      const remote = await load(cfg);
      const sending = ops;
      let list = remote.books;
      if (sending.length) {
        list = apply(remote.books, sending, true);
        try {
          await save(cfg, list, remote.sha, describe(sending));
        } catch (e) {
          if ((e.status === 409 || e.status === 422) && attempt < 4) continue; // 他の端末が先に書いた。読み直して重ね直す
          throw e;
        }
      }
      base = list;
      ops = ops.slice(sending.length); // 送っている間に増えた変更は残す
      break;
    }
    write("base", base); write("ops", ops);
    sync.state = "ok"; sync.message = "";
    if (ops.length) schedule();
  } catch (e) {
    sync.state = "error";
    sync.message = e instanceof GitHubError ? e.message : "同期できませんでした。";
  }
  view = null;
  emit(JSON.stringify(books()) !== before);
}

/** GitHub の履歴に残る説明 */
function describe(list) {
  const puts = list.filter((o) => o.type === "put" || o.type === "kindle"), dels = list.filter((o) => o.type === "del").length;
  const edits = new Set(list.filter((o) => o.type === "patch" || o.type === "tag").map((o) => o.id)).size;
  return [
    puts.length === 1 ? `「${puts[0].book.title}」を入れる` : puts.length && `${puts.length}冊を入れる`,
    dels && `${dels}冊を外す`, edits && `${edits}冊を直す`,
  ].filter(Boolean).join("、");
}

export async function start() {
  if (demo) {
    base = await (await fetch("data/sample.json")).json();
    view = null;
    sync.state = "off";
    return emit(true);
  }
  navigator.storage?.persist?.();
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && syncNow());
  addEventListener("online", () => { syncNow(); fillDrafts(); });
  // 同じブラウザの別のタブで変えたとき、古い内容で上書きしないよう読み直す
  addEventListener("storage", (e) => {
    if (!e.key?.startsWith(KEY)) return;
    base = read("base", []); ops = read("ops", []); cfg = read("github", null); view = null;
    if (!cfg) sync.state = "off"; else if (sync.state === "off") sync.state = "ok";
    emit(true);
  });
  await syncNow();
  fillDrafts();
}
