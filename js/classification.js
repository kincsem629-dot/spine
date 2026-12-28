import { h } from "./dom.js";
import { CLASSES, ndcName } from "./ndc.js";
import { classificationCandidates } from "./lookup.js";

const SOURCES = new Set(["ndl","other_catalog","provisional","manual"]);
export const validNdc = v => typeof v === "string" && /^(?:\d{2}|\d{3}(?:\.\d{1,7})?)$/.test(v);
export function validReference(v) {
  try {
    const u = new URL(v);
    return u.protocol==="https:" && !u.username && !u.password && !u.port &&
      ["ndlsearch.ndl.go.jp","ci.nii.ac.jp","www.kinokuniya.co.jp","books.rakuten.co.jp","goryugo.com","bookplus.nikkei.com","note.com"].includes(u.hostname) ? u.href : "";
  } catch { return ""; }
}
export function classificationFields(value={}) {
  if (value.ndc == null || value.ndc === "") return {};
  if (!validNdc(value.ndc) || !SOURCES.has(value.ndcSource)) throw Error("分類番号または分類の出典を確認してください。");
  const fields={ndc:value.ndc,ndcSource:value.ndcSource};
  if (value.ndcReference) {
    const ref=validReference(value.ndcReference);
    if(!ref) throw Error("分類の出典URLが正しくありません。");
    fields.ndcReference=ref;
  }
  return fields;
}
export function classificationText(b) {
  if(!validNdc(b.ndc)) return "分類なし";
  return b.ndc+"　"+ndcName(b.ndc.slice(0,2));
}
export const sourceLabel = s => ({ndl:"国立国会図書館サーチ",other_catalog:"他の書誌資料",provisional:"仮分類（見直し可）",manual:"手動分類"})[s] ?? "";

// Shared by the registration page and book detail. Lookup never blocks saving,
// and results never update a book until explicitly selected and saved.
export function classificationControl({book={},getQuery,lookup=classificationCandidates,demo=false}={}) {
  let selected=validNdc(book.ndc) ? {ndc:book.ndc,ndcSource:book.ndcSource||"manual",...(book.ndcReference?{ndcReference:book.ndcReference}:{})} : {};
  let run=0;
  const box=h("section",{class:"classification-control"});
  const status=h("p",{class:"quiet",role:"status"});
  const selection=h("p",{class:"classification-value","aria-live":"polite"});
  const results=h("div",{class:"classification-results"});
  const select=h("select",{"aria-label":"分類を選ぶ"});
  function draw(){
    const current=selected.ndc;
    select.replaceChildren(h("option",{value:""},"分類なし"),
      ...(current&&current.length>2?[h("option",{value:current},classificationText(selected))]:[]),
      ...CLASSES.map((name,i)=>h("optgroup",{label:name},
        Array.from({length:10},(_,j)=>{const n=String(i)+String(j);return h("option",{value:n},n+"　"+ndcName(n));}))));
    select.value=current??"";
    selection.replaceChildren(classificationText(selected),selected.ndcSource&&h("small",{},sourceLabel(selected.ndcSource)),
      validReference(selected.ndcReference)&&h("a",{href:validReference(selected.ndcReference),target:"_blank",rel:"noopener noreferrer"},"出典"));
  }
  function invalidate(){
    run++; results.replaceChildren(); status.textContent=""; search.disabled=false; 
  }
  function reset(){ invalidate();selected={}; draw(); }
  select.addEventListener("change",()=>{ invalidate();selected=select.value?{ndc:select.value,ndcSource:"manual"}:{};draw(); });
  const search=h("button",{type:"button",class:"line-btn",onclick:async()=>{
    const q=getQuery?.()??{};
    if(!String(q.title??"").trim()){status.textContent="先に書名を入力してください。";return;}
    const seq=++run;
    const identity=JSON.stringify(q);
    search.disabled=true;results.replaceChildren();status.textContent="分類候補を調べています。待たずに手動で選ぶこともできます。";
    try {
      const candidates=demo?[{title:"見本の小説",author:"架空著者",ndc:"913.6",publisher:"見本出版",year:2025}]:await lookup(q.title,q.author);
      if(seq!==run||!box.isConnected||identity!==JSON.stringify(getQuery?.()??{})) return;
      status.textContent=candidates.length?"書名・著者が合う候補を選んでください。分類番号だけを使用します。":"分類候補が見つかりません。手動で選べます。";
      results.replaceChildren(...candidates.map(c=>h("button",{type:"button",class:"line-btn classification-result",onclick:()=>{
        invalidate();selected=classificationFields({ndc:c.ndc,ndcSource:demo?"manual":"ndl",ndcReference:c.reference});draw();status.textContent="分類を選びました。";
      }},h("strong",{},c.title),h("span",{},[c.author,c.publisher,c.year].filter(Boolean).join("　")),h("span",{},classificationText(c)))));
    }catch{if(seq===run&&box.isConnected)status.textContent="書誌を取得できませんでした。手動で選べます。";}
    finally{if(seq===run)search.disabled=false;}
  }},"分類を調べる");
  box.append(h("h3",{},"分類（紙の本と共通）"),selection,search,status,results,h("label",{class:"registration-field"},"手動で選ぶ",select));
  draw();
  return {el:box, value:()=>classificationFields(selected), reset};
}
