/** 要素を作る。文字は必ずテキストとして入れるので、書誌データに何が入っていても HTML として動かない */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === "style") for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);

let timer;
/** 画面下の短い知らせ。action を渡すと「元に戻す」などのボタンがつく */
export function toast(text, action) {
  const el = $("#toast");
  clearTimeout(timer);
  el.replaceChildren(h("span", {}, text), action ? h("button", { type: "button", onclick: () => { el.className = ""; action.run(); } }, action.label) : "");
  el.className = "on";
  timer = setTimeout(() => (el.className = ""), action ? 7000 : 3500);
}
