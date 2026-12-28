import { h } from "./dom.js";
import { CLASSES, classOf, divisionOf, ndcName } from "./ndc.js";
import { FACETS, arrange, bookColor, classColor, count, facetLabel, formatName, heightMm, inkOn, thicknessMm, ownershipLabel } from "./book.js";

/*
 * 見かた。それぞれ (books, ctx) を受け取って要素を返す。
 * ctx: { state, open(book), go({view, filter}), set(patch) }
 */

const paint = (b) => { const c = bookColor(b); return { "--c": c, "--t": inkOn(c) }; };
const name = (b) => [b.title, b.author].filter(Boolean).join(" / ");
const pages = (list) => list.reduce((s, b) => s + (b.pages ?? 0), 0);
const heading = (title, list, extra) => h("div", { class: "head" }, h("h2", {}, title || "すべての本"), h("small", {}, `${list.length}件`, extra));

export function cover(b, tag = "span", props = {}) {
  return h(tag, { class: "cover", style: paint(b), ...props }, h("b", {}, b.title), h("span", {}, b.author));
}

/* ---- 書架: 背表紙を並べる ---- */

function spine(b, ctx) {
  const mm = heightMm(b), px = thicknessMm(b) * 1.5;
  const size = Math.max(8, Math.min(14, px * 0.54, (mm * 0.62) / Math.max(b.title.length, 1)));
  return h("button", {
    type: "button", class: `spine${px < 21 ? " thin" : ""} kind-${b.medium} ownership-${b.ownership}${(b.relatedIds?.length || b.notePath) ? " has-related" : ""}`, "data-id": b.id, "aria-label": name(b), title: name(b),
    style: { ...paint(b), "--h": mm, "--w": px.toFixed(1), "--fs": `${size.toFixed(1)}px` }, onclick: () => ctx.open(b),
  }, h("b", {}, b.title), h("span", {}, b.author), b.medium !== "paper" && h("i", { title: ownershipLabel(b) }), (b.relatedIds?.length > 0 || b.notePath) && h("em",{class:"link-dot", title:b.notePath?"読書ノートあり":"関連候補あり"}));
}

export function shelf(books, ctx) {
  return h("div", { class: "cases" }, arrange(books, ctx.state.group, ctx.state.sort).map((c) =>
    h("section", { class: "case" }, heading(c.name, c.books, pages(c.books) ? `　${pages(c.books).toLocaleString()}ページ（既知分）` : ""),
      h("div", { class: "row" }, c.books.map((b) => spine(b, ctx))))));
}

/* ---- 目録: 文字の一覧。まとめて分類をつけるのもここ ---- */

export function list(books, ctx) {
  const editable = books.filter(b => !b.record);
  const picked = editable.length ? ctx.state.picked : null;
  const tools = h("div", { class: "tools" });
  const refresh = () => {
    const n = picked?.size ?? 0;
    tools.replaceChildren(...(picked
      ? [h("span", {}, `${n}冊を選択中`),
         h("button", { type: "button", onclick: () => { const on = n < editable.length; picked.clear(); if (on) editable.forEach((b) => picked.add(b.id)); ctx.set({}); } }, n < editable.length ? "すべて選ぶ" : "選択を外す"),
         h("button", { type: "button", disabled: !n, onclick: () => ctx.bulk([...picked]) }, "まとめて直す"),
         h("button", { type: "button", onclick: () => ctx.set({ picked: null }) }, "やめる")]
      : [h("button", { type: "button", onclick: () => ctx.set({ picked: new Set() }) }, "まとめて選ぶ")]));
  };
  refresh();
  const row = (b) => {
    const div = divisionOf(b) ?? classOf(b);
    const cells = [
      h("i", { class: "chip", style: { "--c": classColor(classOf(b)) } }),
      h("span", { class: "l-title" }, b.title, b.notePath && h("small",{class:"inline-related"},"ノート")), h("span", { class: "l-author" }, b.author || "—"),
      h("span", { class: "l-label" }, b.label || b.publisher || "—"), h("span", { class: "l-ndc" }, div ? ndcName(div) : "—"),
      h("span", { class: "l-year" }, b.year ?? "—"), h("span", { class: "l-pages" }, b.pages ? `${b.pages}p` : "—"),
      h("span", { class: "l-medium" }, ({paper:"紙",purchase:"Kindle",prime:"Prime",subscription:"Unlimited",record:"記録",unknown:"区分不明"})[b.ownership]),
    ];
    if (!picked || b.record) return h("li", {}, h("button", { type: "button", class: "line", onclick: () => ctx.open(b) }, cells));
    const box = h("input", { type: "checkbox", checked: picked.has(b.id), "aria-label": b.title, onchange: () => { box.checked ? picked.add(b.id) : picked.delete(b.id); refresh(); } });
    cells[0] = box;
    return h("li", {}, h("label", { class: "line" }, cells));
  };
  return h("div", {}, editable.length > 0 && tools, arrange(books, ctx.state.group, ctx.state.sort).map((c) =>
    h("section", { class: "block" }, heading(c.name, c.books), h("ul", { class: "lines" }, c.books.map(row)))));
}

/* ---- 年表: 刊行年ごとの平積み ---- */

export function timeline(books, ctx) {
  const byYear = new Map(), unknown = [];
  for (const b of books) b.year ? byYear.set(b.year, [...(byYear.get(b.year) ?? []), b]) : unknown.push(b);
  for (const pile of byYear.values()) pile.sort((a, b) => thicknessMm(a) - thicknessMm(b));
  const flat = (b) => h("button", {
    type: "button", class: "flat", "aria-label": name(b), title: name(b), onclick: () => ctx.open(b),
    style: { ...paint(b), "--len": `${Math.round(Math.min(1, heightMm(b) / 220) * 100)}%`, "--thick": `${Math.max(18, thicknessMm(b) * 1.15).toFixed(0)}px` },
  }, b.title);
  const decades = [...new Set([...byYear.keys()].map((y) => Math.floor(y / 10) * 10))].sort((a, b) => b - a);
  return h("div", {},
    decades.map((d, i) => {
      const years = Array.from({ length: 10 }, (_, n) => d + n);
      const skipped = i > 0 && decades[i - 1] - d > 10;
      return [
        skipped && h("p", { class: "skipped" }, `${d + 10}年から${decades[i - 1] - 1}年までの本はありません`),
        h("section", { class: "block" }, heading(`${d}年代`, years.flatMap((y) => byYear.get(y) ?? [])),
          h("div", { class: "years" }, years.map((y) => h("div", { class: "year" },
            h("div", { class: "pile" }, (byYear.get(y) ?? []).map(flat)), h("span", { class: byYear.has(y) ? "" : "none" }, y))))),
      ];
    }),
    unknown.length > 0 && h("section", { class: "block" }, heading("年不明", unknown), h("div", { class: "pile loose" }, unknown.map(flat))));
}

/* ---- 地図: 分類表に冊数を置く ---- */

const step = (n) => (n >= 8 ? 4 : n >= 4 ? 3 : n >= 2 ? 2 : n);
export function map(books, ctx) {
  const n = count(books, "ndc");
  const go = (value) => ctx.go({ view: "shelf", filter: { key: "ndc", value } });
  const held = [...n.keys()].filter((k) => k.length === 2 && k !== "none").length;
  return h("div", {},
    h("p", { class: "lead" }, `100の分野のうち、${held}の分野の本があります。マスを押すと、その分野の棚へ移ります。`),
    h("div", { class: "map" }, CLASSES.map((cls, i) => h("div", { class: "map-row", style: { "--c": classColor(i) } },
      h("button", { type: "button", class: "map-head", disabled: !n.get(String(i)), onclick: () => go(String(i)) }, h("span", {}, cls), h("small", {}, n.get(String(i)) ?? 0)),
      Array.from({ length: 10 }, (_, j) => {
        const code = `${i}${j}`, c = n.get(code) ?? 0, label = `${ndcName(code)} ${c}件`;
        return h("button", { type: "button", class: `cell s${step(c)}`, disabled: !c, title: label, "aria-label": label, onclick: () => go(code) },
          h("span", {}, ndcName(code)), c > 0 && h("b", {}, c));
      })))),
    h("div", { class: "map-foot" },
      h("div", { class: "legend" }, ["0件", "1件", "2〜3件", "4〜7件", "8件以上"].map((t, i) => h("span", {}, h("i", { class: `cell s${i}` }), t))),
      n.get("none") && h("button", { type: "button", class: "text", onclick: () => go("none") }, `分類なし ${n.get("none")}件`)));
}

/* ---- 内訳: 何が多いか ---- */

export function breakdown(books, ctx) {
  const kindle = books.filter(b=>b.ownership==="purchase").length;
  const prime=books.filter(b=>b.ownership==="prime"||b.ownership==="subscription").length;
  const paper = books.filter((b) => b.medium === "paper");
  const notes = books.filter(b=>b.ownership==="record").length;
  const width = paper.reduce((s, b) => s + thicknessMm(b), 0) / 1000;
  const thickest = [...paper].sort((a, b) => (b.pages ?? 0) - (a.pages ?? 0))[0];
  const dated = books.filter((b) => b.year).sort((a, b) => a.year - b.year);
  const fact = (value, unit, note, b) => h(b ? "button" : "div", { class: "fact", type: b && "button", onclick: b && (() => ctx.open(b)) }, h("b", {}, value, h("small", {}, unit)), h("span", {}, note));
  const bars = (key) => {
    const skip = ["未分類", "著者不明", "出版社不明", "レーベルなし", "none"];
    const rows = [...count(books, key)].filter(([v]) => !skip.includes(v) && (key !== "ndc" || v.length === 1)).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(b[0], "ja"));
    if (!rows.length) return null;
    const max = rows[0][1];
    return h("section", { class: "bars" }, h("h2", {}, FACETS[key].name), rows.slice(0, 10).map(([v, n]) =>
      h("button", { type: "button", class: "barline", onclick: () => ctx.go({ view: "shelf", filter: { key, value: v } }) },
        h("span", {}, facetLabel(key, v)), h("i", { style: { "--p": `${(n / max) * 100}%`, "--c": key === "ndc" ? classColor(v) : null } }), h("b", {}, n))),
      rows.length > 10 && h("p", { class: "lead" }, `ほか${rows.length - 10}件`));
  };
  return h("div", {},
    h("div", { class: "facts" },
      fact(books.length, "件", `紙 ${paper.length}冊、Kindle購入権 ${kindle}冊、利用権 ${prime}冊、記録のみ ${notes}件`),
      fact(pages(books).toLocaleString(), "ページ", `ページ数が確認できる ${books.filter(b=>b.pages).length}件の合計`),
      paper.length > 0 && fact(width.toFixed(1), "m", "紙の本の推定表示幅（仮の寸法を含む）"),
      thickest?.pages && fact(thickest.pages, "ページ", `いちばん厚い本「${thickest.title}」`, thickest),
      dated.length > 0 && fact(dated[0].year, "年", `いちばん古い版「${dated[0].title}」`, dated[0])),
    h("div", { class: "bar-grid" }, ["ndc", "genre", "author", "label", "publisher", "tag"].map(bars)));
}

/* ---- 散策: 1件から、つながりのある本へ渡り歩く ---- */

export function walk(books, ctx) {
  const now = books.find((b) => b.id === ctx.state.at) ?? books[Math.floor(Math.random() * books.length)];
  ctx.state.at = now.id;
  const shown = new Set([now.id]);
  const trail = (title, list) => {
    const some = list.filter((b) => !shown.has(b.id)).slice(0, 6);
    some.forEach((b) => shown.add(b.id));
    return some.length > 0 && h("section", {}, h("h3", {}, title), h("div", { class: "trail" }, some.map((b) =>
      cover(b, "button", { type: "button", "aria-label": name(b), onclick: () => ctx.set({ at: b.id }, true) }))));
  };
  const near = (value, dist) => (value == null ? [] : books.filter((b) => b.id !== now.id && dist(b) != null).sort((a, b) => dist(a) - dist(b)));
  const num = (b) => (b.ndc?.match(/^\d{3}/) ? Number.parseFloat(b.ndc) : null);
  const order = [...books].sort((a, b) => a.addedAt.localeCompare(b.addedAt)), at = order.indexOf(now);
  const another = () => { const rest = books.filter((b) => b.id !== now.id); if (rest.length) ctx.set({ at: rest[Math.floor(Math.random() * rest.length)].id }, true); };
  const div = divisionOf(now) ?? classOf(now);
  return h("div", { class: "walk" },
    h("div", { class: "here" }, cover(now),
      h("div", {}, h("h2", {}, now.title), h("p", {}, now.author),
        h("p", { class: "quiet" }, [now.label || now.publisher, now.year && `${now.year}年`, now.pages && `${now.pages}ページ`, div && ndcName(div), now.medium==="paper" ? formatName(now) : ownershipLabel(now)].filter(Boolean).join("　")),
        h("div", { class: "acts" }, h("button", { type: "button", class: "solid", onclick: another }, "別の本へ"), h("button", { type: "button", class: "line-btn", onclick: () => ctx.open(now) }, "この本を開く")))),
    h("div", { class: "trails" },
      trail("同じ作品かもしれない記録", books.filter(b=>now.relatedIds?.includes(b.id))),
      trail("同じ著者", now.author ? books.filter((b) => b.author === now.author) : []),
      trail("同じマイ分類", books.filter((b) => b.tags.some((t) => now.tags.includes(t)))),
      trail("内容が近い", near(divisionOf(now), (b) => {
        const a=num(now), n=num(b);
        if(a==null||n==null) return divisionOf(b)===divisionOf(now)?9.99:null;
        const d=Math.abs(a-n);return d<10?d:null;
      })),
      trail("同じころに出た", near(now.year, (b) => (b.year && Math.abs(b.year - now.year) <= 3 ? Math.abs(b.year - now.year) : null))),
      trail("同じころ棚に入れた", now.addedAt ? [at - 1, at + 1, at - 2, at + 2, at - 3, at + 3].map((i) => order[i]).filter(b=>b?.addedAt) : [])));
}

/** group・sort は、その見かたで棚分けや並びの操作が効くか */
export const VIEWS = {
  shelf:     { name: "書架", draw: shelf,     group: true, sort: true, icon: "M4 20V5h4v15M8 20V8h4v12M12 20V4h3v16M16 19.5 14.8 7l3-.4L19.5 19M3 20h18" },
  list:      { name: "目録", draw: list,      group: true, sort: true, icon: "M4 6h2M9 6h11M4 12h2M9 12h11M4 18h2M9 18h11" },
  timeline:  { name: "年表", draw: timeline,  icon: "M3 19h18M5 19v-4h4v4M10 19V9h4v10M15 19v-7h4v7" },
  map:       { name: "地図", draw: map,       icon: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" },
  breakdown: { name: "内訳", draw: breakdown, icon: "M4 6h15M4 12h10M4 18h6" },
  walk:      { name: "散策", draw: walk,      icon: "M6 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM18 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 16h5a3 3 0 0 0 3-3v-3" },
};
