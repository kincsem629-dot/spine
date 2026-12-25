import { $, h } from "./dom.js";
import { FACETS, GROUPS, SORTS, count, facetLabel, matches, search } from "./book.js";
import { VIEWS } from "./views.js";
import { applyTheme, openAdd, openBook, openBulk, openSettings, openGarden } from "./panels.js";
import * as store from "./store.js";

const pref = (k, d, ok) => { const v = localStorage.getItem("spine:" + k); return v && ok[v] ? v : d; };
const state = { view: "shelf", filter: null, query: "", group: pref("group", "none", GROUPS), sort: pref("sort", "added", SORTS), picked: null, at: null };
const main = $("#main"), q = $("#q");

/* ---- 見かたと絞り込みは URL に持たせ、ブラウザの「戻る」で前の眺めに戻れるようにする ---- */

const href = ({ view = state.view, filter = state.filter }) => `#${view}${filter ? `?${new URLSearchParams({ [filter.key]: filter.value })}` : ""}`;
function readUrl() {
  const [view, params] = location.hash.slice(1).split("?");
  const [key, value] = [...new URLSearchParams(params)][0] ?? [];
  state.view = VIEWS[view] ? view : "shelf";
  state.filter = FACETS[key] ? { key, value } : null;
  state.picked = null;
}
const go = (to) => { location.hash = href(to); };

const ctx = {
  state, go,
  open: (b) => openBook(b.id, go),
  bulk: (ids) => openBulk(ids, () => ctx.set({ picked: null })),
  set(p, top) { Object.assign(state, p); draw(); if (top) scrollTo({ top: 0 }); },
};

/* ---- 描く ---- */

function draw() {
  const all = store.books();
  const shown = search(all.filter((b) => matches(b, state.filter)), state.query);
  const view = VIEWS[state.view];
  const narrowed = state.filter || state.query.trim();

  $("#nav").replaceChildren(...Object.entries(VIEWS).map(([k, v]) => {
    const a = h("a", { href: href({ view: k }), "aria-current": k === state.view && "page" }, v.name);
    a.insertAdjacentHTML("afterbegin", `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${v.icon}"/></svg>`);
    return a;
  }));
  drawFacets(all);
  drawSync();

  const before = positions();
  const controls = all.length > 0 && h("div", { class: "controls" },
    narrowed && h("span", { class: "found" }, state.filter && h("button", { type: "button", "aria-label": "絞り込みを外す", onclick: () => go({ filter: null }) }, `${FACETS[state.filter.key].name}: ${facetLabel(state.filter.key, state.filter.value)}　×`), `${shown.length}冊`),
    view.group && select("棚分け", GROUPS, "group"), view.sort && select("並び", SORTS, "sort"));
  main.replaceChildren(...[controls, shown.length ? view.draw(shown, ctx) : empty(all.length)].filter(Boolean));
  slide(before);
}

const select = (label, options, key) => h("label", { class: "select" }, label, h("select", {
  onchange: (e) => { localStorage.setItem("spine:" + key, e.target.value); ctx.set({ [key]: e.target.value }); main.querySelector(`[data-k=${key}]`)?.focus({ preventScroll: true }); }, "data-k": key,
}, Object.entries(options).map(([k, o]) => h("option", { value: k, selected: state[key] === k }, o.name))));

const empty = (hasBooks) => h("div", { class: "empty" }, hasBooks
  ? [h("p", {}, "合う本が見つかりませんでした。"), h("button", { type: "button", class: "line-btn", onclick: () => { q.value = state.query = ""; state.filter ? go({ filter: null }) : draw(); } }, "すべての本に戻る")]
  : store.sync.state === "busy" ? [h("p", {}, "本棚を読み込んでいます。")]
  : [h("p", {}, "棚はまだ空です。"), h("button", { type: "button", class: "solid", onclick: openAdd }, "最初の本を入れる"),
     h("p", { class: "lead" }, h("a", { href: "?demo" }, "見本の本棚を見る"), "　", h("button", { type: "button", class: "text", onclick: openSettings }, "GitHub につなぐ"))]);

function drawFacets(all) {
  const item = (key, value, n) => {
    const on = state.filter?.key === key && state.filter.value === value;
    return h("a", { href: href({ filter: on ? null : { key, value } }), "aria-current": on && "true" }, facetLabel(key, value), h("small", {}, n));
  };
  const group = (key, entries) => entries.length > 0 && h("section", {}, h("h2", {}, FACETS[key].name), entries.map(([v, n]) => item(key, v, n)));
  const media = [...count(all, "medium")];
  const tags = [...count(all, "tag")].sort((a, b) => (a[0] === "未分類") - (b[0] === "未分類") || b[1] - a[1]);
  $("#facets").replaceChildren(...[group("medium", media.length > 1 ? media : []), group("tag", tags.some(([t]) => t !== "未分類") ? tags : [])].filter(Boolean));
}

function drawSync() {
  const { state: s, message, pending } = store.sync;
  const el = $("#sync");
  el.dataset.state = store.demo ? "off" : s;
  el.textContent = store.demo ? "見本" : { off: "この端末のみ", ok: pending ? "保存待ち" : "保存済み", busy: "同期中", error: "未同期" }[s];
  el.title = "保存と設定";
  $("#notice").replaceChildren(...(store.demo
    ? [h("p", {}, "見本の本棚です。変更は保存されません。", h("a", { href: location.pathname }, "自分の本棚へ"))]
    : s === "error" ? [h("p", {}, message, pending ? `変更${pending}件はこの端末に残っています。` : "", h("button", { type: "button", class: "text", onclick: openSettings }, "確かめる"))] : []));
}

/* ---- 棚分けや並びを変えたとき、本が元の場所から滑って動く ---- */

const positions = () => new Map([...main.querySelectorAll(".spine")].map((el) => [el.dataset.id, el.getBoundingClientRect()]));
function slide(before) {
  if (!before.size || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const moves = [...main.querySelectorAll(".spine")].map((el) => [el, before.get(el.dataset.id), el.getBoundingClientRect()]);
  moves.forEach(([el, from, to], i) => {
    if (from && (from.left !== to.left || from.top !== to.top))
      el.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: "none" }], { duration: 650, delay: Math.min(i * 6, 300), easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" });
  });
}

/* ---- はじめる ---- */

applyTheme();
addEventListener("hashchange", () => { readUrl(); draw(); scrollTo({ top: 0 }); });
q.addEventListener("input", () => { state.query = q.value; state.picked = null; draw(); });
addEventListener("keydown", (e) => { if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !$("#panel").open) { e.preventDefault(); q.focus(); } });
$("#add").addEventListener("click", openAdd);
$("#sync").addEventListener("click", openSettings);
$("#garden").addEventListener("click", openGarden);
// 空の棚では「読み込み中」と「空」を出し分けるので、状態だけの変化でも描き直す
store.onChange((changed) => (changed || !store.books().length ? draw() : drawSync()));
readUrl();
draw();
store.start();
