/* Sincronização offline-first, independente do serviço na nuvem (window.PQRSync / module.exports).
 *
 * O localStorage continua sendo a fonte para o app. Aqui guardamos, por registro, a hora da última mudança e se
 * falta enviar. Depois de cada gravação, mudou() compara os dados com esse índice: registro novo ou diferente vira
 * pendente, e o que sumiu vira marcação de exclusão. Conflito: vence o atualizado_em maior (empate: o maior hash).
 *
 * local: { ler() -> {colecao: {chave: dado}} ou null se os dados não puderem ser lidos; aplicar(colecao, chave, dado|null) }
 * guarda: { ler() -> índice|null, gravar(índice) }
 * nuvem: { enviar(colecao, doc) -> Promise<doc que ficou>, ouvir(colecao, fn(doc), erro) -> parar }
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PQRSync = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const COLECOES = ["gabaritos", "correcoes", "listas"];
  function hash(s) { // 53 bits (cyrb53)
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }
  // JSON com chaves em ordem fixa: o mesmo dado dá o mesmo hash em qualquer aparelho
  const canonico = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((c) => [c, x[c]])) : x));
  const APAGADO = "-";
  const hashDoc = (d) => (d.apagado ? APAGADO : hash(d.json));
  const vence = (t1, h1, t2, h2) => t1 > t2 || (t1 === t2 && h1 > h2);
  const docVence = (a, b) => vence(a.atualizado_em, hashDoc(a), b.atualizado_em, hashDoc(b));

  function criar({ local, guarda, agora = Date.now, dataDe = () => 0, avisar = () => {} }) {
    const salvo = guarda.ler();
    let idx = salvo || { uid: null, itens: {} };
    let nuvem = null, parar = [], enviando = false, repetir = null, falha = null, espera = 2000;
    const salvar = () => guarda.gravar(idx);
    const pendentes = () => Object.values(idx.itens).filter((m) => m.p).length;

    // compara os dados com o índice. migracao: dados de antes da sincronização usam a própria data, não "agora"
    function mudou(migracao) {
      const dados = local.ler();
      if (!dados) return; // dados ilegíveis não significam exclusão
      let alterou = false;
      const vistos = new Set();
      for (const col of COLECOES) for (const [k, v] of Object.entries(dados[col] || {})) {
        const id = col + "/" + k, h = hash(canonico(v)), m = idx.itens[id];
        vistos.add(id);
        if (m && m.h === h) continue;
        const t = migracao ? dataDe(col, v) || 1 : Math.max(agora(), m ? m.t + 1 : 0);
        idx.itens[id] = { t, h, p: 1 }; alterou = true;
      }
      for (const [id, m] of Object.entries(idx.itens)) if (!vistos.has(id) && m.h !== APAGADO) {
        idx.itens[id] = { t: Math.max(agora(), m.t + 1), h: APAGADO, p: 1 }; alterou = true;
      }
      if (alterou || migracao) salvar();
      if (alterou) { enviarPendentes(); avisar(); }
    }

    function receber(col, d) {
      if (!d || typeof d.chave !== "string") return;
      const id = col + "/" + d.chave, h = hashDoc(d), m = idx.itens[id];
      if (m && m.t === d.atualizado_em && m.h === h) { if (m.p) { delete m.p; salvar(); } avisar(); return; }
      if (m && !vence(d.atualizado_em, h, m.t, m.h)) return;
      let dado = null;
      if (!d.apagado) { try { dado = JSON.parse(d.json); } catch { return; } }
      if (!m || m.h !== h) if (local.aplicar(col, d.chave, dado) === false) { falha = new Error("armazenamento cheio"); avisar(); return; }
      idx.itens[id] = { t: d.atualizado_em, h };
      salvar(); avisar();
    }

    async function enviarPendentes() {
      if (!nuvem || enviando) return;
      enviando = true; clearTimeout(repetir); falha = null;
      const minha = nuvem;
      try {
        for (let rodada = 0; rodada < 50 && minha === nuvem; rodada++) {
          const lote = Object.entries(idx.itens).filter(([, m]) => m.p);
          const dados = lote.length && local.ler();
          if (!dados) break;
          for (const [id] of lote) {
            if (minha !== nuvem) return;
            const m = idx.itens[id];
            if (!m || !m.p) continue;
            const i = id.indexOf("/"), col = id.slice(0, i), chave = id.slice(i + 1);
            const apagado = m.h === APAGADO, v = (dados[col] || {})[chave];
            if (!apagado && (v === undefined || hash(canonico(v)) !== m.h)) continue; // mudou no meio: a próxima rodada pega
            const { t, h } = m;
            const ficou = await minha.enviar(col, { chave, json: apagado ? null : canonico(v), apagado, atualizado_em: t });
            if (minha !== nuvem) return;
            const d = idx.itens[id];
            if (ficou && vence(ficou.atualizado_em, hashDoc(ficou), d.t, d.h)) receber(col, ficou);
            else if (d.t === t && d.h === h && d.p) { delete d.p; salvar(); }
          }
        }
        espera = 2000;
      } catch (e) {
        if (minha === nuvem) {
          falha = e; espera = Math.min(espera * 2, 60000); repetir = setTimeout(enviarPendentes, espera);
          if (repetir.unref) repetir.unref();
        }
      } finally {
        enviando = false; avisar();
        if (nuvem && minha !== nuvem) enviarPendentes();
      }
    }

    const outraConta = (uid) => !!idx.uid && idx.uid !== uid; // quem decide o que fazer é a tela
    function conectar(uid, backend) {
      desconectar();
      if (outraConta(uid)) { idx = { uid, itens: {} }; mudou(true); } // envia tudo à conta nova, sem mexer na antiga
      idx.uid = uid; salvar();
      nuvem = backend;
      parar = COLECOES.map((c) => backend.ouvir(c, (d) => { if (nuvem === backend) receber(c, d); }, (e) => { falha = e; avisar(); }));
      enviarPendentes(); avisar();
    }
    function desconectar() { parar.forEach((f) => f()); parar = []; nuvem = null; falha = null; clearTimeout(repetir); avisar(); }
    const estado = () => (!nuvem ? "desligado" : falha ? "erro" : pendentes() ? "pendente" : "sincronizado");

    mudou(!salvo);
    return { mudou: () => mudou(false), conectar, desconectar, enviarPendentes, outraConta, pendentes, estado, erro: () => falha };
  }
  return { criar, hash, docVence };
});
