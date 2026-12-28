import { CLASSES, classOf, divisionOf, ndcName } from "./ndc.js";

/*
 * 1冊のデータ:
 * { id, isbn, title, titleKana, author, publisher, label, year, pages, heightCm, ndc, medium: "paper"|"kindle", tags: [], addedAt }
 */

/* ---- 見た目（背の高さ・厚み・色）は書誌から決める ---- */

export function heightMm(b) {
  if (b.heightCm) return Math.max(120, Math.min(b.heightCm * 10 - 2, 240));
  if (/文庫/.test(b.label ?? "")) return 148;
  if (/新書/.test(b.label ?? "")) return 173;
  return 188;
}

/** 本文の紙の厚さに表紙の厚さを足す（mm） */
export const thicknessMm = (b) => (b.pages ?? 250) * 0.06 + (heightMm(b) >= 185 ? 4 : 1.2);

export function formatName(b) {
  const mm = heightMm(b);
  if (mm <= 160) return "文庫";
  if (mm <= 180) return "新書";
  if (mm <= 200) return "四六判";
  if (mm <= 220) return "A5判";
  return "大型本";
}
export const FORMATS = ["文庫", "新書", "四六判", "A5判", "大型本"];

// 色は分類（類）で決める。どの見かたでも同じ色が同じ分野を指す
const CLASS_COLORS = ["#6c7773", "#6b5691", "#8d6234", "#35708f", "#3a7c67", "#6f7b35", "#b98a2c", "#b0557a", "#4a5aa5", "#a8473b"];
const NO_CLASS = "#8b8f8a";
export const classColor = (cls) => (cls == null ? NO_CLASS : CLASS_COLORS[Number(cls)]);

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (hex, to, t) => "#" + rgb(hex).map((v, i) => Math.round(v + (rgb(to)[i] - v) * t).toString(16).padStart(2, "0")).join("");
const luminance = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

// 同じ分野の中では、レーベルごとに濃淡を変えて棚が一色にならないようにする
const SHADES = [["#101413", 0.42], ["#101413", 0.22], ["#101413", 0.06], ["#f6f1e6", 0.22], ["#f6f1e6", 0.5], ["#f6f1e6", 0.72]];
export function bookColor(b) {
  const key = b.label || b.publisher || b.title;
  let n = 7;
  for (const ch of key) n = (n * 31 + ch.codePointAt(0)) >>> 0;
  const [to, t] = SHADES[((n ^ (n >>> 9)) >>> 0) % SHADES.length];
  return mix(classColor(classOf(b)), to, t);
}
/** 背の色の上で読める文字色 */
export const inkOn = (hex) => (luminance(hex) > 0.2 ? "#1a1f1e" : "#f7f4ec");

/* ---- 探す・絞る ---- */

const fold = (s) =>
  s.normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

function haystack(b) {
  const cls = classOf(b), div = divisionOf(b);
  return fold([
    b.title, b.titleKana, b.titleKana?.replace(/\s+/g, ""), b.author, b.publisher, b.label, b.isbn, b.year,
    ...b.tags, ...(b.genres??[]), ownershipLabel(b), b.asin, b.notePath, cls && ndcName(cls), div && ndcName(div),
  ].filter(Boolean).join("\n"));
}

/** 空白で区切った言葉をすべて含む本を返す */
export function search(books, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return words.length ? books.filter((b) => { const t = haystack(b); return words.every((w) => t.includes(w)); }) : books;
}

/** 絞り込みの種類。values は1冊がその項目で持つ値の一覧 */
export const OWNERSHIP = {paper:"紙の蔵書",purchase:"Kindle 購入権",prime:"Prime 利用権",subscription:"Kindle Unlimited 利用",unknown:"Kindle 利用区分不明",record:"読書記録のみ"};
export const ownershipLabel = (b) => OWNERSHIP[b.ownership] ?? (b.medium==="paper"?OWNERSHIP.paper:OWNERSHIP.unknown);
export const FACETS = {
  scope: { name:"表示対象", values:b=>[...(b.ownership!=="record"?["library"]:[]), ...(b.notePath?["notes"]:[])], label:v=>({library:"いまの本棚",notes:"gardenの読書記録"})[v] },
  ownership: { name:"所有・利用", values:b=>[b.ownership], label:v=>OWNERSHIP[v]??v },
  genre: { name:"Amazonのジャンル", values:b=>b.genres?.length?b.genres:["未分類"] },
  ndc:       { name: "分類",     values: (b) => [classOf(b) ?? "none", divisionOf(b)].filter(Boolean), label: (v) => (v === "none" ? "分類なし" : ndcName(v)) },
  tag:       { name: "マイ分類", values: (b) => (b.tags.length ? b.tags : ["未分類"]) },
  medium:    { name: "形態",     values: (b) => [b.medium], label: (v) => ({paper:"紙の蔵書",kindle:"Kindle",unknown:"読書メモ"})[v] ?? v },
  related:   { name: "関連候補", values: (b) => [b.relatedIds?.length ? "yes" : "no"], label: (v) => v === "yes" ? "同じ作品の候補" : "候補なし" },
  author:    { name: "著者",     values: (b) => [b.author || "著者不明"] },
  publisher: { name: "出版社",   values: (b) => [b.publisher || "出版社不明"] },
  label:     { name: "レーベル", values: (b) => [b.label || "レーベルなし"] },
  year:      { name: "刊行年",   values: (b) => [b.year ? String(b.year) : "不明"], label: (v) => (v === "不明" ? "年不明" : `${v}年`) },
};
export const facetLabel = (key, v) => FACETS[key].label?.(v) ?? v;
export const matches = (b, filter) => !filter || FACETS[filter.key].values(b).includes(filter.value);

/* ---- 棚分けと並び ---- */

export const GROUPS = {
  none:      { name: "分けない", keys: () => [""] },
  ownership: { name:"所有・利用",keys:b=>[ownershipLabel(b)],order:Object.values(OWNERSHIP) },
  genre: { name:"Amazonジャンル",keys:FACETS.genre.values },
  ndc:       { name: "分類",     keys: (b) => [classOf(b) ? CLASSES[classOf(b)] : "分類なし"], order: [...CLASSES, "分類なし"] },
  tag:       { name: "マイ分類", keys: FACETS.tag.values },
  author:    { name: "著者",     keys: FACETS.author.values },
  publisher: { name: "出版社",   keys: FACETS.publisher.values },
  label:     { name: "レーベル", keys: FACETS.label.values },
  format:    { name: "判型",     keys: (b) => [b.medium === "paper" ? formatName(b) : "電子・読書記録"], order: [...FORMATS,"電子・読書記録"] },
  medium:    { name: "記録の種類", keys: (b) => [facetLabel("medium", b.medium)], order: ["紙の蔵書", "Kindle", "読書メモ"] },
};
const LAST = ["未分類", "分類なし", "著者不明", "出版社不明", "レーベルなし"];

const kana = (b) => fold(b.titleKana || b.title);
const byKana = (a, b) => kana(a).localeCompare(kana(b), "ja");
export const SORTS = {
  added:  { name: "登録・取得順",   fn: (a, b) => b.addedAt.localeCompare(a.addedAt) },
  ndc:    { name: "分類",       fn: (a, b) => (a.ndc ?? "~").localeCompare(b.ndc ?? "~") || byKana(a, b) },
  title:  { name: "書名",       fn: byKana },
  author: { name: "著者",       fn: (a, b) => (a.author || "~").localeCompare(b.author || "~", "ja") || byKana(a, b) },
  year:   { name: "刊行年",     fn: (a, b) => (a.year ?? 9999) - (b.year ?? 9999) || byKana(a, b) },
  thick:  { name: "背の厚さ（表示）",       fn: (a, b) => thicknessMm(b) - thicknessMm(a) },
  height: { name: "背の高さ（表示）",   fn: (a, b) => heightMm(b) - heightMm(a) || thicknessMm(b) - thicknessMm(a) },
};

export function arrange(books, group, sort) {
  const g = GROUPS[group];
  const map = new Map();
  for (const b of [...books].sort(SORTS[sort].fn)) for (const k of g.keys(b)) map.set(k, [...(map.get(k) ?? []), b]);
  const rank = (k) => (g.order ? g.order.indexOf(k) : -map.get(k).length);
  return [...map.keys()]
    .sort((a, b) => LAST.includes(a) - LAST.includes(b) || rank(a) - rank(b) || a.localeCompare(b, "ja"))
    .map((name) => ({ name, books: map.get(name) }));
}

export const count = (books, key) => {
  const m = new Map();
  for (const b of books) for (const v of FACETS[key].values(b)) m.set(v, (m.get(v) ?? 0) + 1);
  return m;
};
