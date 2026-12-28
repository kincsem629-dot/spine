/*
 * 本の情報を引く。
 * 国会図書館サーチは分類番号・ページ数・大きさまで揃うが、1件に30秒近くかかることがあり、混み合うと 429 を返す。
 * そこで ISBN が分かる本は、すぐ返る openBD の情報でまず棚に入れ（draft: true）、あとから国会図書館の情報で補う。
 * 国会図書館への問い合わせは1件ずつ間をあけて送り、断られたら待って送り直す。
 */

const NDL = "https://ndlsearch.ndl.go.jp/api/opensearch";
const GAP = 1200;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let queue = Promise.resolve();
let background = null;

/** signal を渡すのは裏での補完だけ。人が待っている問い合わせが来たら、補完は中断して順番を譲る */
function ndl(params, signal) {
  if (!signal) background?.abort();
  const run = queue.then(() => request(params, signal));
  queue = run.catch(() => {}).then(() => wait(GAP));
  return run;
}

async function request(params, signal) {
  for (let attempt = 0; ; attempt++) {
    let res;
    signal?.throwIfAborted();
    try {
      res = await fetch(`${NDL}?${new URLSearchParams(params)}`, { signal: AbortSignal.any([AbortSignal.timeout(60000), ...(signal ? [signal] : [])]) });
    } catch (e) {
      signal?.throwIfAborted();
      if (attempt >= 1) throw new Error(e.name === "TimeoutError" ? "国会図書館から返事がありません。少し待ってからお試しください。" : "国会図書館につながりませんでした。通信状況を確かめてください。");
    }
    if (res?.ok) {
      const xml = new DOMParser().parseFromString(await res.text(), "application/xml");
      return [...xml.getElementsByTagName("item")].filter((it) => {
        const c = all(it, "category").map((e) => e.textContent);
        return c.includes("図書") && !c.includes("記録メディア");
      });
    }
    if (res && res.status !== 429 && res.status < 500) throw new Error(`国会図書館で調べられませんでした（${res.status}）。`);
    if (attempt >= 5) throw new Error("国会図書館が混み合っています。少し待ってからお試しください。");
    await wait(3000 + attempt * 2000);
  }
}

/** 国会図書館で1冊を引く。見つからなければ null */
export async function fromNdl(isbn, signal) {
  const items = await ndl({ isbn, cnt: "20" }, signal);
  return items.length ? { ...merge(items), isbn } : null;
}

/** ISBN で1冊を引く。openBD にあればすぐ返し、無ければ国会図書館の返事を待つ */
export async function byIsbn(isbn) {
  const quick = await openBd(isbn).catch(() => null);
  return quick ? { ...quick, draft: true } : fromNdl(isbn);
}

/** 裏での補完。譲るために中断されたときは undefined を返す */
export async function fill(isbn) {
  background = new AbortController();
  try { return await fromNdl(isbn, background.signal); }
  catch (e) { if (background.signal.aborted) return undefined; throw e; }
}

/** 書名や著者の言葉で探し、版ごとにまとめた候補を返す */
export async function byWords(words) {
  const items = await ndl({ any: words, mediatype: "books", cnt: "60" });
  const editions = new Map();
  for (const it of items) {
    const b = merge([it]);
    if (!b.title) continue;
    const key = b.isbn || [b.title, b.publisher, b.year].join("|");
    editions.set(key, [...(editions.get(key) ?? []), it]);
  }
  const q = plain(words).split(" ");
  const score = (b) => q.filter((w) => plain(b.title + " " + b.author).includes(w)).length * 10 + (plain(b.title).startsWith(q[0]) ? 5 : 0) + (b.isbn ? 2 : 0) + (b.pages ? 1 : 0);
  return [...editions.values()].map((its) => merge(its)).sort((a, b) => score(b) - score(a) || (b.year ?? 0) - (a.year ?? 0)).slice(0, 24);
}
const plain = (s) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/** Kindleの分類だけを探す。書誌候補と分類番号を返し、紙のISBN・寸法等は返さない。 */
export async function classificationCandidates(title, author="") {
  // Kindleのレーベルや販促用末尾の表記は検索から外す。元データは変更しない。
  const query=String(title).normalize("NFKC").trim().replace(/\s*\([^()]*?(?:文庫|新書|単行本|e-book|読者特典)[^()]*?\)\s*$/i,"");
  if(!query) return [];
  const items=await ndl({title:query,mediatype:"books",cnt:"30"});
  const out=[],seen=new Set();
  const folded=s=>String(s??"").normalize("NFKC").replace(/[\s・,、]/g,"").toLowerCase();
  for(const it of items){
    const b=merge([it]);
    if(!b.title||!/^(?:\d{2}|\d{3}(?:\.\d{1,7})?)$/.test(b.ndc??""))continue;
    const key=[b.title,b.author,b.ndc].join("|");
    if(seen.has(key))continue;
    seen.add(key);
    let reference;
    try{const u=new URL(text(it,"link"));if(u.protocol==="https:"&&u.hostname==="ndlsearch.ndl.go.jp")reference=u.href;}catch{}
    out.push({title:b.title,author:b.author,publisher:b.publisher,year:b.year,ndc:b.ndc,reference});
  }
  const rank=b=>(folded(b.title)===folded(query)?10:folded(b.title).includes(folded(query))?5:0)+(b.author&&folded(author).includes(folded(b.author))?3:0);
  return out.sort((a,b)=>rank(b)-rank(a)).slice(0,12);
}

/* ---- 書誌の読み取り ---- */

const all = (it, tag) => [...it.getElementsByTagName(tag)];
const text = (it, tag) => all(it, tag)[0]?.textContent?.trim() ?? "";
const typed = (it, tag, type) => all(it, tag).filter((e) => (e.getAttribute("xsi:type") ?? "").includes(type)).map((e) => e.textContent.trim());

/** 同じ本に複数の図書館の書誌があるので、国会図書館のものを優先し、欠けた項目を他で補う */
function merge(items) {
  const rank = (it) => (text(it, "link").includes("R100000002") ? 2 : 0) + (all(it, "dc:extent").length ? 1 : 0);
  const sorted = [...items].sort((a, b) => rank(b) - rank(a));
  const pick = (fn) => { for (const it of sorted) { const v = fn(it); if (v) return v; } };
  const extents = sorted.flatMap((it) => all(it, "dc:extent").map((e) => e.textContent.normalize("NFKC")));
  const raw = pick((it) => text(it, "dc:title")) ?? "";
  const creator = pick((it) => text(it, "dc:creator"));
  return clean({
    isbn: pick((it) => typed(it, "dc:identifier", "ISBN").map(toIsbn13).find(Boolean)),
    title: title(raw, pick((it) => text(it, "dcndl:volume"))),
    titleKana: pick((it) => text(it, "dcndl:titleTranscription").split(" : ")[0]),
    author: pick((it) => statedAuthor(text(it, "description"))) ?? (creator ? personName(creator) : ""),
    publisher: pick((it) => text(it, "dc:publisher")) ?? "",
    label: pick((it) => text(it, "dcndl:seriesTitle").replace(/\s*;.*$/, "")) ?? "",
    year: pick((it) => Number(text(it, "dc:date").slice(0, 4)) || null),
    pages: pages(extents),
    heightCm: Number(extents.map((s) => s.match(/(\d+(?:\.\d+)?)\s*cm/i)?.[1]).find(Boolean)) || undefined,
    ndc: pick((it) => typed(it, "dc:subject", "NDC").find((s) => /^\d{2,3}(\.\d+)?$/.test(s))),
  });
}

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && !Number.isNaN(v)));

/** 「207,3p ; 18cm」から本文のページ数（いちばん大きい数）を取る */
function pages(extents) {
  for (const s of extents) {
    const m = s.split(";")[0].match(/([\d,\s]+)p/i);
    const n = m && Math.max(...m[1].split(/[,\s]+/).map(Number).filter(Boolean));
    if (n > 0) return n;
  }
}

/** 責任表示「ユヴァル・ノア・ハラリ 著,柴田裕之 訳」から著者だけを取る */
function statedAuthor(description) {
  const m = description.match(/責任表示：([^<]*)/)?.[1].match(/^(.*?)\s*(?:共著|編著|著|作|編|文|監修)(?=[,;、\s]|$)/);
  if (!m?.[1]) return;
  return m[1].replace(/[\[\]]/g, "").split(/\s*[,、]\s*/).map((s) => s.replace(/(?<=[^\x00-\x7F])\s+(?=[^\x00-\x7F])/g, "")).join("・");
}

/** 「夏目, 漱石, 1867-1916」→「夏目漱石」 */
function personName(raw) {
  const [family, given] = raw.split(/,\s*/).filter((p) => p && !/^\d/.test(p));
  if (!given) return family ?? "";
  if (/^[゠-ヿ・ー\s]+$/.test(family)) return `${given}・${family}`;
  return /^[A-Za-z]/.test(family) ? `${given} ${family}` : family + given;
}

/** 副題を落とし、巻を揃える: 「サピエンス全史 : 文明の…」と「上」→「サピエンス全史（上）」 */
function title(raw, volume) {
  const re = /\.\s*(上|中|下|\d+)$/;
  const main = raw.split(" : ")[0].replace(re, "").trim();
  const vol = volume || raw.match(re)?.[1];
  return vol ? `${main}（${vol}）` : main;
}

async function openBd(isbn) {
  const res = await fetch(`https://api.openbd.jp/v1/get?isbn=${isbn}`, { signal: AbortSignal.timeout(15000) });
  const s = (await res.json())[0]?.summary;
  if (!s?.title) return null;
  return clean({
    isbn, title: title(s.title, s.volume), author: personName((s.author ?? "").split(/[／\/]|[\s　](?:著|編|訳|作|文)/)[0].replace(/\s+/g, " ").trim()),
    publisher: s.publisher, label: s.series ?? "", year: Number(String(s.pubdate).slice(0, 4)) || undefined,
  });
}

/* ---- ISBN ---- */

const digit13 = (s) => String((10 - ([...s].reduce((n, c, i) => n + c * (i % 2 ? 3 : 1), 0) % 10)) % 10);

/** 10桁・13桁、ハイフンの有無を問わず検査して13桁に揃える。正しくなければ null */
export function toIsbn13(input) {
  const s = input.normalize("NFKC").replace(/[^0-9Xx]/g, "").toUpperCase();
  if (/^97[89]\d{10}$/.test(s)) return digit13(s.slice(0, 12)) === s[12] ? s : null;
  if (!/^\d{9}[\dX]$/.test(s)) return null;
  if ([...s].reduce((n, c, i) => n + (c === "X" ? 10 : +c) * (10 - i), 0) % 11) return null;
  const body = "978" + s.slice(0, 9);
  return body + digit13(body);
}

/** 入力から ISBN をすべて拾う。言葉が混じっていれば書名とみなして null */
export function parseIsbns(input) {
  const tokens = input.normalize("NFKC").split(/[\s,、;]+/).filter((t) => t && !/^ISBN(?:-?1[03])?:?$/i.test(t)).map((t) => t.replace(/^ISBN(?:-?1[03])?:?/i, ""));
  if (!tokens.length || !tokens.every((t) => /^[\d-]{9,}[\dXx]$/.test(t))) return null;
  return { ok: [...new Set(tokens.map(toIsbn13).filter(Boolean))], bad: tokens.filter((t) => !toIsbn13(t)) };
}
