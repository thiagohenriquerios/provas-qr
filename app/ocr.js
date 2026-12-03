/* OCR opcional do nome manuscrito. Desligado por padrão; o resultado é sempre só sugestão.
 * modo "local": Tesseract.js servido pelo próprio app (nada sai do aparelho).
 * modo "nuvem": POST {imagem: dataURL} para um endereço do professor, que responde {texto}.
 */
(function (root) {
  "use strict";
  const CHAVE = "pqr_ocr";
  const config = () => { try { return JSON.parse(localStorage.getItem(CHAVE)) || { modo: "off" }; } catch { return { modo: "off" }; } };
  const salvar = (c) => localStorage.setItem(CHAVE, JSON.stringify(c));
  let worker = null;

  function script(src) {
    return new Promise((ok, falha) => {
      const s = document.createElement("script");
      s.src = src; s.onload = ok; s.onerror = () => falha(new Error("não consegui carregar " + src));
      document.head.appendChild(s);
    });
  }
  function local() {
    worker = worker || (async () => {
      if (!root.Tesseract) await script("vendor/tesseract/tesseract.min.js");
      const base = new URL("vendor/tesseract/", location.href).href;
      const w = await root.Tesseract.createWorker("por", 1, { workerPath: base + "worker.min.js", corePath: base + "tesseract-core-simd-lstm.wasm.js", langPath: base.replace(/\/$/, "") });
      await w.setParameters({ tessedit_pageseg_mode: "7" });
      return w;
    })().catch((e) => { worker = null; throw e; });
    return worker;
  }
  async function ler(dataURL) {
    const c = config();
    if (c.modo === "local") {
      const w = await local();
      // pula a palavra "Nome:" impressa (recorte de 4 px/mm; o campo começa ~11 mm à direita)
      const { data } = await w.recognize(dataURL, { rectangle: { left: 46, top: 0, width: 402, height: 42 } });
      return data.text.trim();
    }
    if (c.modo === "nuvem" && c.url) {
      const r = await fetch(c.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ imagem: dataURL }) });
      if (!r.ok) throw new Error("serviço de OCR respondeu " + r.status);
      return String((await r.json()).texto || "");
    }
    return "";
  }
  root.PQROcr = { ler, config, salvar };
})(self);
