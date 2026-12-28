import { $, h, toast } from "./dom.js";
import { FACETS, GROUPS, SORTS, count, facetLabel, matches, search } from "./book.js";
import { VIEWS } from "./views.js";
import { applyTheme, openAdd, openBook, openBulk, openSettings, openGarden, readGarden, openReadingRecord } from "./panels.js";
import { catalog } from "./catalog.js";
import { findRegistration } from "./register.js";
import { classificationControl } from "./classification.js";
import * as store from "./store.js";

const pref = (k, d, ok) => { const v = localStorage.getItem("spine:" + k); return v && ok[v] ? v : d; };
const state = { view: "shelf", filter: null, query: "", group: pref("group", "none", GROUPS), sort: pref("sort", "added", SORTS), picked: null, at: null };
const main = $("#main"), q = $("#q");
let garden=null, gardenError=false, gardenKey, gardenLoading=false, gardenAt=0;
async function refreshGarden(force=false) {
  const key=store.demo?"demo":store.config();
  if(key!==gardenKey){garden=null;gardenKey=key;gardenAt=0;gardenError=false;}
  if(gardenLoading || (!force && Date.now()-gardenAt<60000)) return;
  gardenLoading=true;gardenAt=Date.now();
  try {const doc=await readGarden(force);if(key===(store.demo?"demo":store.config())){garden=doc;gardenError=false;}}
  catch {if(key===(store.demo?"demo":store.config())){gardenError=true;garden=null;}}
  finally {gardenLoading=false;draw();if(key!==(store.demo?"demo":store.config()))refreshGarden(true);}
}
const allBooks=()=>catalog(store.books(),garden);


/* ---- 見かたと絞り込みは URL に持たせ、ブラウザの「戻る」で前の眺めに戻れるようにする ---- */

const href = ({ view = state.view, filter = state.filter }) => `#${view}${filter ? `?${new URLSearchParams({ [filter.key]: filter.value })}` : ""}`;
function readUrl() {
  const [view, params] = location.hash.slice(1).split("?");
  const [key, value] = [...new URLSearchParams(params)][0] ?? [];
  state.view = Object.hasOwn(VIEWS,view) ? view : "shelf";
  state.filter = Object.hasOwn(FACETS,key) ? { key, value } : null;
  state.picked = null;
}
const go = (to) => { location.hash = href(to); };

const ctx = {
  state, go,
  open: (b) => b.record ? openReadingRecord(b.gardenRecord) : openBook(b.id, go),
  bulk: (ids) => openBulk(ids, () => ctx.set({ picked: null })),
  set(p, top) { Object.assign(state, p); draw(); if (top) scrollTo({ top: 0 }); },
};

/* ---- 描く ---- */

function draw() {
  const all = allBooks();
  const records = state.filter?.key==="scope"&&state.filter?.value==="notes" || state.filter?.key==="ownership"&&state.filter?.value==="record";
  const shown = search(all.filter(b=>(records||!b.record)&&matches(b,state.filter)),state.query);
  drawSummary(all);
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
    narrowed && h("span", { class: "found" }, state.filter && h("button", { type: "button", "aria-label": "絞り込みを外す", onclick: () => go({ filter: null }) }, `${FACETS[state.filter.key].name}: ${facetLabel(state.filter.key, state.filter.value)}　×`), `${shown.length}${records?"件":"冊"}`),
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

function drawSummary(all) {
  const n=k=>all.filter(b=>b.ownership===k).length;
  const chips=[["いまの本棚",all.filter(b=>!b.record).length,null,null,"冊"],["紙",n("paper"),"ownership","paper","冊"],["Kindle購入権",n("purchase"),"ownership","purchase","冊"],["Prime利用権",n("prime"),"ownership","prime","冊"],...(n("subscription")?[["Unlimited利用",n("subscription"),"ownership","subscription","冊"]]:[]),...(n("unknown")?[["利用区分不明",n("unknown"),"ownership","unknown","冊"]]:[]),["読書ノート",garden?garden.records.length:"—","scope","notes","件"],["記録のみ",garden?n("record"):"—","ownership","record","件"]];
  $("#summary").replaceChildren(...chips.map(([label,total,key,value,unit])=>{const selected=key?state.filter?.key===key&&state.filter?.value===value:!state.filter;return h("button",{type:"button",class:"summary-chip","aria-pressed":String(selected),onclick:()=>{go({filter:selected||!key?null:{key,value}});}} ,h("span",{},label),h("strong",{},total,h("small",{},unit)));}));
}
function drawFacets(all) {
  const item = (key, value, n) => {
    const on = state.filter?.key === key && state.filter.value === value;
    return h("a", { href: href({ filter: on ? null : { key, value } }), "aria-current": on && "true" }, facetLabel(key, value), h("small", {}, n));
  };
  const group = (key, entries) => entries.length > 0 && h("section", {}, h("h2", {}, FACETS[key].name), entries.map(([v, n]) => item(key, v, n)));
  all=all.filter(b=>!b.record);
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
  if(gardenError) $("#notice").append(h("p",{},"読書ノートの索引を読み込めません。蔵書はそのままです。",h("button",{type:"button",class:"text",onclick:()=>refreshGarden(true)},"再試行")));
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
addEventListener("keydown", (e) => { if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !$("#panel").open && $("#registration-page").hidden) { e.preventDefault(); q.focus(); } });
$("#add").addEventListener("click", openAdd);
$("#sync").addEventListener("click", openSettings);
$("#garden").addEventListener("click", openGarden);
// 空の棚では「読み込み中」と「空」を出し分けるので、状態だけの変化でも描き直す
store.onChange((changed) => {if(changed||!store.books().length)draw();else drawSync();if(gardenKey!==(store.demo?"demo":store.config()))refreshGarden(true);});
readUrl();
draw();
store.start().then(()=>refreshGarden(true));
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")refreshGarden();});

const panel=$("#panel"), registerPage=$("#registration-page"), shelfSections=[$(".side"),$(".page")];
let registrationReturn=null,shelfScroll=0;
function leaveRegistration({returnToBook=false,restoreScroll=true}={}){
  const book=registrationReturn;
  registrationReturn=null;
  registerPage.hidden=true;
  registerPage.replaceChildren();
  document.body.classList.remove("registering");
  shelfSections.forEach(el=>el.hidden=false);
  if(restoreScroll)scrollTo({top:shelfScroll,behavior:"instant"});
  if(returnToBook&&book)ctx.open(book);
}
function openRegistration(initial="",returnBook=null){
  shelfScroll=window.scrollY;
  registrationReturn=returnBook;
  if(panel.open)panel.close();
  panel.replaceChildren();
  shelfSections.forEach(el=>el.hidden=true);
  document.body.classList.add("registering");
  registerPage.hidden=false;
  
  const entry=h("input",{type:"text",value:initial,placeholder:"Amazonの商品URL または ASIN",autocomplete:"off",maxLength:3000});
  const result=h("div",{class:"registration-result"});
  const message=h("p",{class:"lead","role":"status"});
  function inspect(){
    result.replaceChildren();message.textContent="";
    try{
      const match=findRegistration(allBooks(),entry.value);
      if(match.status==="registered"){
        message.textContent="すでに本棚にあるKindle版です。二重登録はしません。";
        result.append(h("button",{class:"line-btn",type:"button",onclick:()=>{leaveRegistration();ctx.open(match.existing);}},"登録済みの本を開く"));
        return;
      }
      const note=match.existing;
      const title=h("input",{type:"text",value:note?.title??"",required:true,maxLength:500,placeholder:"書名"});
      const author=h("input",{type:"text",value:note?.author??"",maxLength:500,placeholder:"著者（任意）"});
      const kind=h("select",{"aria-label":"利用区分"},h("option",{value:""},"選択してください"),h("option",{value:"purchase"},"購入した"),h("option",{value:"prime"},"Prime Readingで借りた"),h("option",{value:"subscription"},"Kindle Unlimitedで借りた"));
      const classification=classificationControl({getQuery:()=>({title:title.value,author:author.value}),demo:store.demo});
      title.addEventListener("input",classification.reset);author.addEventListener("input",classification.reset);
      const confirmed=h("input",{type:"checkbox"});
      const error=h("p",{class:"registration-error",role:"alert"});
      const field=(label,input)=>h("label",{class:"registration-field"},h("span",{},label),input);
      message.textContent="ASIN："+match.asin;
      result.append(
        h("p",{class:"lead"},note?"gardenの読書ノートと一致しました。書誌を引き継ぎ、ノートとのリンクを保持します。":"URLから書誌は取得していません。商品ページのKindle版を確認し、書名を入力してください。"),
        field("書名",title),field("著者",author),field("利用区分",kind),classification.el,
        h("label",{class:"registration-confirm"},confirmed,"Kindle版であり、選択した利用区分が正しいことを確認した"),
        error,h("button",{class:"solid",type:"button",onclick:()=>{
          try{
            const book=store.addKindle({asin:match.asin,title:title.value,author:author.value,ownership:kind.value,confirmed:confirmed.checked,classification:classification.value()});
            state.query=q.value="";state.view="shelf";state.filter={key:"ownership",value:book.ownership};
            leaveRegistration({restoreScroll:false});
            go({view:"shelf",filter:state.filter});draw();
            toast(store.demo?"見本内で登録しました":store.config()?"端末に登録しました。同期状態をご確認ください。":"この端末に登録しました。");
            scrollTo({top:0,behavior:"instant"});
          }catch(e){error.textContent=e.message;}
        }},"本棚に登録"));
    }catch(e){message.textContent=e.message;}
  }
  entry.addEventListener("input",()=>{result.replaceChildren();message.textContent="";});
  entry.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();inspect();}});
  registerPage.replaceChildren(
    h("div",{class:"registration-top"},h("button",{type:"button",class:"line-btn",onclick:()=>leaveRegistration({returnToBook:true})},returnBook?"本の詳細に戻る":"本棚に戻る"),h("span",{class:"preview-status"},store.demo?"見本":"spine")),
    h("div",{class:"registration"},h("h2",{id:"registration-title",tabindex:"-1"},returnBook?"このKindle版を本棚に登録する":"Kindle本を入れる"),
      h("p",{class:"lead"},store.demo?"見本では再読み込みすると消えます。":"書名と利用区分を確認して登録します。"),
      h("label",{class:"registration-field"},h("span",{},"Kindle版の商品URL または ASIN"),entry),
      h("button",{type:"button",class:"line-btn",onclick:inspect},"ASINを確認"),
      message,result));
  if(initial)inspect();
  // Keep the keyboard closed until the user explicitly taps an input.
  scrollTo({top:0,behavior:"instant"});
  $("#registration-title").focus({preventScroll:true});
}

$("#register").addEventListener("click",()=>openRegistration());
addEventListener("kindle-register",e=>{const r=e.detail;openRegistration(r?.asin??"",r?{record:true,gardenRecord:r}:null);});
addEventListener("hashchange",()=>{if(!registerPage.hidden)leaveRegistration({restoreScroll:false});});

addEventListener("garden-reloaded",e=>{garden=e.detail;gardenError=false;gardenAt=Date.now();draw();});
