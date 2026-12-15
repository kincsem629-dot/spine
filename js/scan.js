import { h } from "./dom.js";

/** 読み取り部品は重いので、カメラを使うときだけ読み込む。iPhone の Safari には標準で入っていないため同梱している */
let detector;
async function loadDetector() {
  if (detector) return detector;
  await new Promise((ok, ng) => {
    const s = h("script", { src: "vendor/barcode-detector.js", onload: ok, onerror: () => ng(new Error("読み取りの部品を読み込めませんでした。")) });
    document.head.append(s);
  });
  const api = globalThis.BarcodeDetectionAPI;
  api.prepareZXingModule({ overrides: { locateFile: (p, prefix) => (p.endsWith(".wasm") ? new URL("vendor/zxing_reader.wasm", document.baseURI).href : prefix + p) } });
  return (detector = new api.BarcodeDetector({ formats: ["ean_13"] }));
}

/**
 * カメラを開いたまま、本のバーコードを次々に読む。
 * 日本の本は上下2段で、上段が ISBN（978/979）、下段は価格（192）なので上段だけを拾う。
 */
export function scanner(onIsbn) {
  const video = h("video", { playsInline: true, muted: true });
  const label = h("p", {}, "カメラを準備しています");
  const el = h("div", { class: "scanner" }, video, h("i"), label);
  const seen = new Set();
  let stream, timer, stopped = false;

  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } } });
    } catch {
      label.textContent = "カメラを使えませんでした。ブラウザの設定でカメラを許可してください。";
      return;
    }
    if (stopped) return stream.getTracks().forEach((t) => t.stop());
    video.srcObject = stream;
    let d;
    try { await video.play(); d = await loadDetector(); } catch (e) { label.textContent = e.message; return; }
    label.textContent = "上の段のバーコード（978…）を枠に入れてください";
    const tick = async () => {
      if (stopped) return;
      const codes = video.readyState >= 2 ? await d.detect(video).catch(() => []) : [];
      const isbn = codes.map((c) => c.rawValue).find((v) => /^97[89]\d{10}$/.test(v) && !seen.has(v));
      if (isbn && !stopped) {
        seen.add(isbn);
        navigator.vibrate?.(40);
        el.classList.remove("hit"); void el.offsetWidth; el.classList.add("hit");
        label.textContent = `${seen.size}冊読みました。次の本をどうぞ`;
        onIsbn(isbn);
      }
      timer = setTimeout(tick, 150);
    };
    tick();
  })();

  return { el, stop() { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); } };
}
