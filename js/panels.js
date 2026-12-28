import { $, h, toast } from "./dom.js";
import { FACETS, formatName, thicknessMm, ownershipLabel } from "./book.js";
import { divisionOf, classOf, ndcName } from "./ndc.js";
import { classificationControl, classificationText, sourceLabel } from "./classification.js";
import { byIsbn, byWords, fromNdl, parseIsbns } from "./lookup.js";
import { scanner } from "./scan.js";
import { cover } from "./views.js";
import * as store from "./store.js";
import { loadGardenIndex } from "./github.js";
import { validateIndex, relate, noteHref, searchRecords } from "./garden.js";

/* ---- 右から出る面（スマホでは下から） ---- */

const panel = $("#panel");
let cleanup = null;
function show(label, ...content) {
  cleanup?.(); cleanup = null;
  panel.setAttribute("aria-label", label);
  panel.replaceChildren(h("button", { type: "button", class: "close", "aria-label": "閉じる", onclick: () => panel.close() }, "×"), h("div", { class: "inner" }, content));
  if (!panel.open) panel.showModal();
  panel.scrollTop = 0;
}
panel.addEventListener("close", () => { if (panel.open) return; /* 閉じた直後に別の面が開いている */ cleanup?.(); cleanup = null; panel.replaceChildren(); });
panel.addEventListener("click", (e) => e.target === panel && panel.close());

const allTags = () => [...new Set(store.books().flatMap((b) => b.tags))].sort((a, b) => a.localeCompare(b, "ja"));
const details = (b) => [
  ["出版社", b.publisher], ["レーベル", b.label], ["刊行年", b.year && `${b.year}年`],
  ["ページ", b.pages && `${b.pages}ページ（厚さ 約${thicknessMm(b).toFixed(0)}mm）`],
  ["判型", b.heightCm && `${formatName(b)}（${b.heightCm}cm）`],
  ["分類", classOf(b) && `${b.ndc}　${ndcName(divisionOf(b) ?? classOf(b))}`], ["ISBN", b.isbn],
];
const mediumSwitch = (value, onPick) => {
  const el = h("div", { class: "seg" });
  const draw = (v) => el.replaceChildren(...[["paper", "紙"], ["kindle", "Kindle"]].map(([k, t]) => h("button", { type: "button", "aria-pressed": String(v === k), onclick: () => { draw(k); onPick(k); } }, t)));
  draw(value);
  return el;
};
/** 分類の付け外し。state(tag) は true / false */
function tagPicker(isOn, toggle) {
  const box = h("div", { class: "tags" });
  const draw = () => box.replaceChildren(...allTags().map((t) => h("button", { type: "button", "aria-pressed": String(isOn(t)), onclick: () => { toggle(t, !isOn(t)); draw(); } }, t)));
  const input = h("input", { placeholder: "新しい分類の名前", "aria-label": "新しい分類の名前", maxlength: "30" });
  draw();
  return h("div", {}, box, h("form", { class: "inline", onsubmit: (e) => { e.preventDefault(); const t = input.value.trim(); if (t && !isOn(t)) toggle(t, true); input.value = ""; draw(); } }, input, h("button", { class: "line-btn" }, "つける")));
}
const takeOut = (ids, after) => {
  const gone = store.remove(ids);
  after();
  toast(gone.length === 1 ? `「${gone[0].title}」を棚から外しました` : `${gone.length}冊を棚から外しました`, { label: "元に戻す", run: () => store.restore(gone) });
};

/* ---- gardenの読書記録: 独立した読み取り専用データ ---- */
let gardenCache = null;
export async function readGarden(force = false) {
  const cfg = store.config();
  if (!store.demo && !cfg) return null;
  const key = store.demo ? "demo" : cfg;
  if (force || !gardenCache || gardenCache.key !== key || Date.now() - gardenCache.when > 60000) {
    const cache = {key, when:Date.now()};
    cache.promise = (store.demo
      ? fetch("data/garden-index.demo.json",{cache:"no-store"}).then(r=>{if(!r.ok)throw Error("見本を読み込めませんでした。");return r.json();})
      : loadGardenIndex(cfg)).then(d=>{
        if (!store.demo && store.config() !== cfg) return null;
        return d ? validateIndex(d) : null;
      }).catch(e=>{if(gardenCache===cache)gardenCache=null;throw e;});
    gardenCache = cache;
  }
  return gardenCache.promise;
}
function gardenLink(r) {
  if(store.demo) return h("span",{class:"quiet"},"見本（リンク無効）");
  const mobile = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform==="MacIntel" && navigator.maxTouchPoints>1);
  const vault = mobile ? "center" : "garden";
  return h("div",{class:"acts"},h("a",{class:"line-btn",href:noteHref(r,vault)},"Obsidianで開く"),
    h("a",{class:"text",href:noteHref(r,mobile?"garden":"center")},"別の保管庫名で開く"));
}
function gardenCard(r, reason) {
  const relation = reason ? h("p",{class:"quiet"},reason+"（蔵書は統合しません）") : null;
  const owned=store.books().flatMap(b=>relate(b,[r]).map(m=>({b,reason:m.reason})));
  return h("section",{class:"garden-record"},
    h("p",{class:"quiet"},r.kind==="kindle"?"Kindle読書記録（所有・利用権は別管理）":"読書メモ（媒体・所有未確認）"),
    h("h3",{},r.title),h("p",{class:"quiet"},r.authors.join("・")),
    r.kind==="kindle"&&h("p",{class:"quiet"},r.highlightCount==null?"":`ハイライト ${r.highlightCount}件`,r.noteCount==null?"":`　メモ ${r.noteCount}件`),
    relation,
    !reason&&owned.length>0&&h("p",{class:"quiet"},"蔵書の関連候補：",owned.map(({b,reason},i)=>h("span",{},i?"／":"",b.title,"（",b.medium==="kindle"?"Kindle":"紙","・",reason,"）"))),
    gardenLink(r),r.asin&&!owned.some(m=>m.reason==="ASIN一致")&&h("button",{type:"button",class:"line-btn",onclick:()=>{panel.close();dispatchEvent(new CustomEvent("kindle-register",{detail:r}));}},"このKindle版を本棚に登録する"));
}
export function openReadingRecord(r) {
  show(r.title,gardenCard(r));
}
export function openGarden() {
  const q=h("input",{type:"search",placeholder:"読書記録をさがす","aria-label":"読書記録をさがす"});
  const results=h("div",{class:"garden-records"});
  const status=h("p",{class:"lead","aria-live":"polite"},"読み込み中…");
  const refresh=h("button",{type:"button",class:"line-btn",onclick:()=>load(true)},"再読み込み");
  let data=null;
  const draw=()=>{
    if(!data)return;
    const rows=searchRecords(data.records,q.value);
    results.replaceChildren(...(rows.length?rows.map(r=>gardenCard(r)):[h("p",{class:"lead"},"該当する記録がありません。")]));
  };
  async function load(force) {
    refresh.disabled=true;data=null;results.replaceChildren();status.textContent="読み込み中…";
    try {
      data=await readGarden(force);
      if(force)dispatchEvent(new CustomEvent("garden-reloaded",{detail:data}));
      status.textContent=data?`読書記録 ${data.records.length}件（Kindle ${data.records.filter(r=>r.kind==="kindle").length}件）。索引の作成日時：${new Date(data.snapshotAt).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo"})}`:"gardenの索引はまだ接続されていません。";
      draw();
    } catch {status.textContent="読書記録を読み込めませんでした。蔵書は変更されていません。";}
    finally {refresh.disabled=false;}
  }
  q.addEventListener("input",draw);
  show("gardenの読書記録",h("h2",{},"gardenの読書記録"),h("p",{class:"lead"},"蔵書の冊数には含めません。Kindle全蔵書や読了を表す記録ではありません。"),h("div",{class:"garden-controls"},q,refresh),status,results);
  load(false);
}
function relatedGarden(book) {
  const box=h("div",{class:"garden-related"},h("h3",{},"gardenの読書記録"),h("p",{class:"quiet"},"確認中…"));
  readGarden().then(doc=>{
    if (!doc) {box.replaceChildren(h("h3",{},"gardenの読書記録"),h("p",{class:"quiet"},"索引はまだ接続されていません。"));return;}
    const related=relate(book,doc.records);
    box.replaceChildren(h("h3",{},"gardenの読書記録"),...(related.length?related.map(m=>gardenCard(m.record,m.reason)):[h("p",{class:"quiet"},"関連する記録は見つかりませんでした。")]));
  }).catch(()=>box.replaceChildren(h("h3",{},"gardenの読書記録"),h("p",{class:"quiet"},"読書記録を取得できませんでした。")));
  return box;
}

/* ---- 本の詳細 ---- */

export function openBook(id, go) {
  const b = store.books().find((x) => x.id === id);
  if (!b) return;
  const link = (key, value) => h("button", { type: "button", class: "text", onclick: () => { panel.close(); go({ view: "shelf", filter: { key, value } }); } }, value);
  const again = h("button", { type: "button", class: "text", onclick: async () => {
    again.disabled = true; again.textContent = "調べています";
    try {
      const d = await fromNdl(b.isbn);
      if (d) { store.patch(id, { ...d, draft: false }); if (panel.open && $(".detail", panel)?.dataset.id === id) openBook(id, go); toast("書誌を取り直しました"); }
      else toast("見つかりませんでした");
    } catch (e) { toast(e.message); }
    again.disabled = false; again.textContent = "書誌を取り直す";
  } }, "書誌を取り直す");
  const current = () => store.books().find((x) => x.id === id) ?? b;
  const classifier=b.medium==="kindle"?classificationControl({book:b,getQuery:()=>({title:b.title,author:b.author}),demo:store.demo}):null;
  const editor=classifier&&h("details",{class:"classification-edit"},
    h("summary",{},"分類を調べる・変更する"),classifier.el,h("button",{type:"button",class:"solid",onclick:()=>{
      try {
        store.setClassification(id,classifier.value());
        toast("分類を更新しました");openBook(id,go);
      } catch(e){toast(e.message);}
    }},"分類を保存"));
  show(b.title, h("div", { class: "detail", "data-id": id },
    cover(b), h("h2", {}, b.title), h("p", { class: "by" }, b.author ? link("author", b.author) : "著者不明"),
    b.draft && h("p", { class: "lead" }, "分類やページ数を国会図書館で調べています。わかり次第ここに入ります。"),
    h("dl", {}, details(b).filter(([k, v]) => v && !(b.medium==="kindle"&&k==="分類")).map(([k, v]) => [h("dt", {}, k), h("dd", {}, k === "出版社" ? link("publisher", v) : k === "レーベル" ? link("label", v) : v)]),
      b.medium==="kindle"&&[h("dt",{},"分類"),h("dd",{},classificationText(b),sourceLabel(b.ndcSource)&&h("small",{class:"classification-source"},sourceLabel(b.ndcSource)))],
      h("dt", {}, "形態"), h("dd", {}, b.medium==="kindle" ? ownershipLabel(b) : "紙"),
      b.asin && [h("dt",{},"ASIN"),h("dd",{},b.asin)],
      b.source==="amazon" && [h("dt",{},"出典"),h("dd",{},"Amazon取得データ（現在の利用可否は未確認）")],
      b.source==="manual" && [h("dt",{},"出典"),h("dd",{},"本人が登録")],
      b.indexAgreement===false && [h("dt",{},"確認事項"),h("dd",{},"利用権と蔵書索引の状態が不一致")],
      h("dt", {}, "マイ分類"), h("dd", {}, tagPicker((t) => current().tags.includes(t), (t, on) => store.setTag([id], t, on)))),
    editor,relatedGarden(b),
    h("div", { class: "foot" }, b.medium==="paper" && b.isbn && again, h("button", { type: "button", class: "text", onclick: () => takeOut([id], () => panel.close()) }, "棚から外す"))));
}

/* ---- まとめて直す ---- */

export function openBulk(ids, done) {
  const picked = () => store.books().filter((b) => ids.includes(b.id));
  show("まとめて直す", h("h2", {}, `${ids.length}冊をまとめて直す`),
    h("h3", {}, "マイ分類"), tagPicker((t) => picked().every((b) => b.tags.includes(t)), (t, on) => store.setTag(ids, t, on)),
    h("div", { class: "foot" }, h("button", { type: "button", class: "text", onclick: () => takeOut(ids, () => { panel.close(); done(); }) }, `${ids.length}冊を棚から外す`)));
}

/* ---- 本を入れる ---- */

export function openAdd() {
  let medium = "paper", cam = null, alive = true, run = 0;
  const results = h("div", { class: "results", "aria-live": "polite" });
  const input = h("textarea", { rows: "2", placeholder: "ISBN、または書名と著者", "aria-label": "ISBN、または書名と著者", autocomplete: "off",
    onkeydown: (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } } });
  const camBox = h("div");
  const camBtn = h("button", { type: "button", class: "line-btn", onclick: () => {
    if (cam) { cam.stop(); cam = null; camBox.replaceChildren(); camBtn.textContent = "カメラで読む"; return; }
    results.replaceChildren(); run++;
    cam = scanner((isbn) => addIsbn(isbn));
    camBox.replaceChildren(cam.el); camBtn.textContent = "カメラを閉じる";
  } }, "カメラで読む");

  const owned = (b) => store.books().some((x) => x.medium === medium && (b.isbn ? x.isbn === b.isbn : x.title === b.title && x.publisher === b.publisher && x.year === b.year));
  const meta = (b) => [b.author, b.label || b.publisher, b.year && `${b.year}年`, b.pages && `${b.pages}p`].filter(Boolean).join("　");

  function candidate(b, { refine = false } = {}) {
    const btn = h("button", { type: "button", class: "line-btn" });
    const label = () => { btn.textContent = owned(b) ? "もう1冊入れる" : "入れる"; };
    label();
    btn.onclick = () => {
      btn.disabled = true;
      // 書名で探した候補は大きさなどが欠けやすいので、ISBN があればあとから補う
      store.add([{ ...b, medium, ...(refine && b.isbn && !(b.heightCm && b.pages && b.ndc) && { draft: true }) }]);
      row.classList.add("in"); btn.textContent = "入れました";
    };
    const row = h("div", { class: "cand" }, cover(b), h("div", {}, h("b", {}, b.title), h("span", {}, meta(b)), owned(b) && h("em", {}, "もう棚にあります")), btn);
    return Object.assign(row, { book: b, take: () => btn.onclick(), ready: () => !btn.disabled && !owned(b) });
  }
  const message = (text) => h("p", { class: "lead" }, text);

  async function addIsbn(isbn) {
    const slot = h("div", { class: "cand wait" }, `${isbn} を調べています`);
    results.prepend(slot);
    try {
      const b = await byIsbn(isbn);
      const row = b ? candidate(b) : h("div", { class: "cand miss" }, `${isbn} は見つかりませんでした。書名でもさがせます。`);
      slot.replaceWith(row);
      return b ? row : null;
    } catch (e) {
      slot.replaceWith(h("div", { class: "cand miss" }, h("span", {}, `${isbn}　${e.message}`), h("button", { type: "button", class: "line-btn", onclick: (ev) => { ev.target.parentElement.remove(); addIsbn(isbn); } }, "もう一度")));
      return null;
    }
  }

  async function submit() {
    const value = input.value.trim();
    if (!value) return input.focus();
    const mine = ++run;
    results.replaceChildren();
    const isbns = parseIsbns(value);
    if (!isbns) {
      results.append(message("国会図書館で探しています。混み合っていると30秒ほどかかります。"));
      try {
        const found = await byWords(value);
        if (mine !== run || !alive) return;
        results.replaceChildren(...(found.length ? found.map((b) => candidate(b, { refine: true })) : [message("見つかりませんでした。言葉を減らすか、ISBN でお試しください。")]));
      } catch (e) { if (mine === run) results.replaceChildren(message(e.message)); }
      return;
    }
    if (isbns.bad.length) results.append(message(`ISBN の形になっていない番号があります。裏表紙の978から始まる13桁を確かめてください: ${isbns.bad.join("、")}`));
    const rows = (await Promise.all(isbns.ok.map(addIsbn))).filter(Boolean);
    if (mine !== run || !alive || rows.length < 2) return;
    const allBtn = h("button", { type: "button", class: "solid wide", onclick: () => { const todo = rows.filter((r) => r.ready()); todo.forEach((r) => r.take()); allBtn.remove(); toast(`${todo.length}冊を棚に入れました`); } }, "まだ棚にない本をすべて入れる");
    results.prepend(allBtn);
  }

  show("本を入れる", h("h2", {}, "本を入れる"),
    h("form", { class: "add-form", onsubmit: (e) => { e.preventDefault(); submit(); } }, input,
      h("div", { class: "acts" }, h("button", { class: "solid" }, "調べる"), navigator.mediaDevices && camBtn, h("button",{type:"button",class:"line-btn",onclick:()=>{panel.close();dispatchEvent(new CustomEvent("kindle-register"));}},"Kindle本を入れる"))),
    h("p", { class: "lead" }, "ISBN は何冊分でもまとめて貼れます。ISBN のない古い本は、書名と著者でさがせます。"), camBox, results);
  cleanup = () => { alive = false; cam?.stop(); };
  if (!matchMedia("(pointer: coarse)").matches) input.focus();
}

/* ---- 保存と設定 ---- */

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const today = () => new Date().toLocaleDateString("sv-SE");
function csv(books) {
  // 先頭が = などの値は、表計算ソフトで式として動かないよう ' をつける
  const cell = (v) => `"${String(v ?? "").replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const rows = books.map((b) => [b.title, b.author, b.publisher, b.label, b.year, b.pages, b.ndc, FACETS.medium.label(b.medium), b.tags.join("・"), b.isbn, b.addedAt.slice(0, 10),b.asin,b.ownership,b.source]);
  return "﻿" + [["書名", "著者", "出版社", "レーベル", "刊行年", "ページ", "分類番号", "形態", "マイ分類", "ISBN", "入れた日","ASIN","利用区分","出典"], ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}

export function openSettings() {
  const cfg = store.config();
  const guess = location.hostname.endsWith(".github.io") ? location.hostname.split(".")[0] : "";
  const field = (label, props) => { const i = h("input", { autocomplete: "off", spellcheck: false, required: true, ...props }); return [i, h("label", {}, label, i)]; };
  const [owner, ownerL] = field("GitHub のユーザー名", { value: cfg?.owner ?? guess });
  const [repo, repoL] = field("データを置くリポジトリ", { value: cfg?.repo ?? "spine-data" });
  const [token, tokenL] = field("鍵（アクセストークン）", { type: "password", placeholder: "github_pat_…", value: "" });
  const msg = h("p", { class: "lead", role: "status" });
  const btn = h("button", { class: "solid" }, "つなぐ");
  const form = h("form", { class: "stack", onsubmit: async (e) => {
    e.preventDefault(); btn.disabled = true; msg.textContent = "確かめています";
    try { await store.connect({ owner: owner.value.trim(), repo: repo.value.trim(), token: token.value.trim() }); if (store.sync.state === "error") throw new Error(store.sync.message); openSettings(); toast("GitHub につながりました"); }
    catch (err) { msg.textContent = err.message; btn.disabled = false; }
  } }, ownerL, repoL, tokenL, btn, msg);

  const file = h("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: async () => {
    try { const n = store.importBooks(JSON.parse(await file.files[0].text())); toast(n ? `${n}冊を取り込みました` : "新しく取り込む本はありませんでした"); }
    catch (e) { toast(e instanceof SyntaxError ? "JSON ファイルとして読めませんでした" : e.message); }
    file.value = "";
  } });

  show("保存と設定", h("h2", {}, "保存と設定"),
    store.demo ? h("p", { class: "lead" }, "見本を表示しています。ここでの変更は保存されません。") : cfg
      ? [h("p", {}, `${cfg.owner}/${cfg.repo} に保存しています。`), store.sync.message && h("p", { class: "warn" }, store.sync.message),
         store.sync.pending > 0 && h("p", { class: "lead" }, `まだ送っていない変更が${store.sync.pending}件あります。`),
         h("div", { class: "acts" }, h("button", { type: "button", class: "line-btn", onclick: async () => { await store.syncNow(); openSettings(); } }, "いま同期する"),
           h("a", { class: "line-btn", href: `https://github.com/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/commits`, target: "_blank", rel: "noopener" }, "変更の履歴を見る"),
           h("button", { type: "button", class: "line-btn", onclick: () => { store.disconnect(); openSettings(); } }, "この端末の接続を切る")),
         h("details", {}, h("summary", {}, "鍵を入れ直す"), form)]
      : [h("p", { class: "lead" }, "いまはこの端末のブラウザだけに保存しています。GitHub につなぐと、PC とスマホで同じ本棚になり、変更の履歴も残ります。"), form,
         h("details", {}, h("summary", {}, "鍵の作り方"), h("ol", {},
           h("li", {}, h("a", { href: "https://github.com/settings/personal-access-tokens/new", target: "_blank", rel: "noopener" }, "GitHub の鍵を作るページ"), "を開きます。"),
           h("li", {}, "Repository access で Only select repositories を選び、データを置くリポジトリだけを指定します。"),
           h("li", {}, "Permissions で Contents を Read and write にします。"),
           h("li", {}, "作られた鍵を上の欄に貼ります。鍵はこの端末のブラウザにだけ保存します。")))],
    h("h3", {}, "控え"), h("div", { class: "acts" },
      h("button", { type: "button", class: "line-btn", onclick: () => download(`spine-${today()}.json`, JSON.stringify(store.books(), null, 1), "application/json") }, "JSONで書き出す"),
      h("button", { type: "button", class: "line-btn", onclick: () => download(`spine-${today()}.csv`, csv(store.books()), "text/csv") }, "表（CSV）で書き出す"),
      h("button", { type: "button", class: "line-btn", onclick: () => file.click() }, "JSONを取り込む"), file),
    h("h3", {}, "明るさ"), themeSwitch());
}

function themeSwitch() {
  const el = h("div", { class: "seg" });
  const draw = () => el.replaceChildren(...[["", "端末に合わせる"], ["light", "明るい"], ["dark", "暗い"]].map(([k, t]) =>
    h("button", { type: "button", "aria-pressed": String((localStorage.getItem("spine:theme") ?? "") === k), onclick: () => { localStorage.setItem("spine:theme", k); applyTheme(); draw(); } }, t)));
  draw();
  return el;
}
export function applyTheme() {
  const t = localStorage.getItem("spine:theme");
  document.documentElement.style.colorScheme = t || "light dark";
}
