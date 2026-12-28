import { classificationFields } from "./classification.js";
// Isolated registration trial: no storage, fetch, or mutation of the input catalog.
const ASIN = /^[A-Z0-9]{10}$/;
const OWNERSHIP = new Set(["purchase", "prime", "subscription"]);
const AMAZON_HOSTS = new Set(["amazon.co.jp", "www.amazon.co.jp", "amazon.com", "www.amazon.com", "m.amazon.co.jp", "m.amazon.com"]);
export function parseAsin(input) {
  const value = String(input ?? "").trim();
  if (ASIN.test(value.toUpperCase())) return value.toUpperCase();
  let u;
  try { u = new URL(value); } catch { throw Error("Amazonの商品URLか10桁のASINを入力してください。"); }
  if (u.protocol !== "https:" || !AMAZON_HOSTS.has(u.hostname) || u.username || u.password || u.port) {
    throw Error("Amazonの正式な商品ページのURLを使ってください。短縮URLは展開してから入力してください。");
  }
  // Match a product-path segment only; ignore query/tracking parameters entirely.
  const found = [...u.pathname.matchAll(/(?:^|\/)(?:dp|gp\/product|gp\/aw\/d)\/([A-Za-z0-9]{10})(?=\/|$)/g)].map(m => m[1].toUpperCase());
  if (found.length !== 1) throw Error("商品URLからASINを特定できません。Kindle版の商品ページのURLを使ってください。");
  return found[0];
}
export function findRegistration(books, input) {
  const asin = parseAsin(input);
  const same = books.filter(b => b.medium === "kindle" && String(b.asin ?? "").toUpperCase() === asin);
  if (same.length > 1) throw Error("同じASINの記録が複数あります。登録せず確認してください。");
  return {asin, existing: same[0] ?? null, status: !same.length ? "new" : same[0].ownership === "record" ? "note" : "registered"};
}
export function registerKindle(books, fields, now = new Date()) {
  const {asin, existing, status} = findRegistration(books, fields.asin);
  if (status === "registered") throw Error("このKindle版はすでに登録されています。");
  if (!OWNERSHIP.has(fields.ownership)) throw Error("購入・Prime・Unlimitedのいずれかを選んでください。");
  if (fields.confirmed !== true) throw Error("Kindle版と利用区分を確認してください。");
  const title = String(fields.title ?? "").trim(), author = String(fields.author ?? "").trim();
  if (!title || title.length > 500 || author.length > 500) throw Error("書名を入力してください（書名・著者は各500文字まで）。");
  const book = {id:"kindle-"+asin, asin, medium:"kindle", tags:[], genres:[], publisher:"",label:"",
    title, author, authors: author ? [author] : [],
    ownership:fields.ownership, source:"manual", addedAt:now.toISOString(), ...classificationFields(fields.classification)};
  if (books.some(b => b.id === book.id)) throw Error("登録IDが重複しています。");
  const next = existing ? books.map(b => b === existing ? book : b) : [...books,book];
  return {books:next, book};
}
