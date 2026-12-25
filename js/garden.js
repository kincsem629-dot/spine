// Separate, read-only index. Never passes a record to store.add/patch/restore.
const required = ["id", "title", "authors", "kind", "notePath"];
const allowed = new Set([...required, "asin", "highlightCount", "noteCount"]);
const validString = (v, limit=500) => typeof v === "string" && v.length <= limit;
export function validateIndex(doc) {
  if (!doc || doc.schemaVersion !== 1 || typeof doc.snapshotAt !== "string" || !Number.isFinite(Date.parse(doc.snapshotAt)) || !Array.isArray(doc.records) || doc.records.length > 10000) throw Error("読書記録の形式が違います。");
  const ids=new Set(), paths=new Set(), asins=new Set();
  const records=doc.records.map(r => {
    if (!r || typeof r !== "object" || Object.keys(r).some(k=>!allowed.has(k)) || required.some(k=>!Object.hasOwn(r,k))
      || !/^[a-f0-9]{24}$/.test(r.id) || !validString(r.title) || !r.title.trim() || !Array.isArray(r.authors) || r.authors.some(a=>!validString(a))
      || !["kindle","note"].includes(r.kind) || !validString(r.notePath) || !/^05_Sources\/Books\/[^/\\\x00-\x1f\x7f]+\.md$/.test(r.notePath)
      || ids.has(r.id) || paths.has(r.notePath)
      || (r.kind==="kindle" && (!/^[A-Z0-9]{10}$/.test(r.asin) || asins.has(r.asin)))
      || (r.kind==="note" && ["asin","highlightCount","noteCount"].some(k=>Object.hasOwn(r,k)))
      || ["highlightCount","noteCount"].some(k=>Object.hasOwn(r,k)&&(!Number.isInteger(r[k])||r[k]<0||r[k]>1000000))) throw Error("読書記録の形式が違います。");
    ids.add(r.id); paths.add(r.notePath); if(r.asin)asins.add(r.asin);
    return Object.freeze({...r, authors:Object.freeze([...r.authors])});
  });
  return Object.freeze({schemaVersion:1, snapshotAt:doc.snapshotAt, records:Object.freeze(records)});
}
const fold = s=>String(s??"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu,"");
const titles = s=> {
  const main=String(s??"").normalize("NFKC").trim().replace(/\s*\([^()]*\)\s*$/,"").trim();
  return new Set([fold(main),fold(main.split(/――|——|―|:|：/,1)[0])].filter(Boolean));
};
export function relation(book, record) {
  if (book.medium==="kindle" && book.asin && record.asin && String(book.asin).toUpperCase()===record.asin) return "ASIN一致";
  const author=fold(book.author);
  if(!author || author!==fold(record.authors.join("・")))return null;
  const t=titles(book.title);
  return [...titles(record.title)].some(x=>t.has(x))?"同じ作品の候補":null;
}
export const relate = (book, records)=>records.flatMap(r=>{const reason=relation(book,r);return reason?[{record:r,reason}]:[];});
export function noteHref(record,vault) {
  if (!["garden","center"].includes(vault)) throw Error("保管庫名が違います。");
  return "obsidian://open?vault="+encodeURIComponent(vault)+"&file="+encodeURIComponent(record.notePath);
}
export function searchRecords(records,query) {
  const terms=String(query).normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean);
  return records.filter(r=>{const s=[r.title,...r.authors,r.asin||"",r.kind==="kindle"?"Kindle":"読書メモ"].join(" ").normalize("NFKC").toLowerCase();return terms.every(t=>s.includes(t));});
}
