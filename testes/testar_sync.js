// node testes/testar_sync.js  (vários "aparelhos" e uma nuvem de mentira)
const assert = require("assert");
const S = require("../app/sync.js");
const pausa = () => new Promise((r) => setTimeout(r, 15));
let relogio = 1000;
function nuvemFalsa() {
  const docs = {}, ouv = new Set();
  return { docs, caiu: false, envios: 0,
    de(uid) {
      const n = this;
      return {
        async enviar(c, d) {
          await null;
          if (n.caiu) throw new Error("offline");
          n.envios++;
          const k = uid + "/" + c + "/" + d.chave;
          if (docs[k] && S.docVence(docs[k], d)) return docs[k];
          docs[k] = { ...d };
          for (const o of ouv) if (o.uid === uid && o.c === c) o.fn({ ...d });
          return d;
        },
        ouvir(c, fn) {
          const o = { uid, c, fn }; ouv.add(o);
          Promise.resolve().then(() => Object.entries(docs).forEach(([k, d]) => k.startsWith(uid + "/" + c + "/") && fn({ ...d })));
          return () => ouv.delete(o);
        },
      };
    } };
}
function aparelho(dados = {}, guardado = null) {
  const a = { d: { gabaritos: {}, correcoes: {}, listas: {}, ...dados }, g: guardado, ilegivel: false };
  a.s = S.criar({ agora: () => ++relogio, dataDe: (c, v) => v.t0 || 0,
    local: { ler: () => (a.ilegivel ? null : JSON.parse(JSON.stringify(a.d))), aplicar: (c, k, v) => { if (a.cheio) return false; if (v) a.d[c][k] = v; else delete a.d[c][k]; } },
    guarda: { ler: () => a.g && JSON.parse(a.g), gravar: (i) => (a.g = JSON.stringify(i)) } });
  a.por = (c, k, v) => { a.d[c][k] = v; a.s.mudou(); };
  a.tirar = (c, k) => { delete a.d[c][k]; a.s.mudou(); };
  return a;
}
(async () => {
  const N = nuvemFalsa();
  // migração sem duplicar
  const A = aparelho({ gabaritos: { P: { b: 1, a: 2, t0: 50 } }, correcoes: { c1: { x: 1 } } });
  const B = aparelho({ gabaritos: { P: { a: 2, b: 1, t0: 50 } }, correcoes: { c2: { x: 2 } } });
  A.s.conectar("u", N.de("u")); await pausa(); B.s.conectar("u", N.de("u")); await pausa();
  assert.deepStrictEqual(Object.keys(A.d.correcoes).sort(), ["c1", "c2"]);
  assert.deepStrictEqual(Object.keys(B.d.correcoes).sort(), ["c1", "c2"]);
  assert.strictEqual(Object.keys(A.d.gabaritos).length, 1);
  assert.strictEqual(A.s.estado(), "sincronizado"); assert.strictEqual(B.s.estado(), "sincronizado");
  // sem eco infinito
  const n0 = N.envios; await pausa(); assert.strictEqual(N.envios, n0);
  // tempo real e exclusão (a nuvem não guarda o conteúdo apagado)
  A.por("gabaritos", "Q", { v: 1 }); await pausa(); assert.deepStrictEqual(B.d.gabaritos.Q, { v: 1 });
  B.tirar("correcoes", "c1"); await pausa(); assert(!A.d.correcoes.c1); assert.strictEqual(N.docs["u/correcoes/c1"].json, null);
  // recriar depois de apagar
  A.por("correcoes", "c1", { x: 9 }); await pausa(); assert.deepStrictEqual(B.d.correcoes.c1, { x: 9 });
  // offline: o mais recente vence, por registro
  B.s.desconectar(); B.por("gabaritos", "Q", { v: "antigo" }); B.por("correcoes", "c3", { x: 3 });
  A.por("gabaritos", "Q", { v: "novo" }); await pausa(); B.s.conectar("u", N.de("u")); await pausa();
  assert.deepStrictEqual([A.d.gabaritos.Q.v, B.d.gabaritos.Q.v], ["novo", "novo"]); assert(A.d.correcoes.c3 && B.d.correcoes.c3);
  // apagar a turma num aparelho não leva a correção feita offline no outro
  B.s.desconectar(); B.por("correcoes", "c4", { x: 4 });
  for (const k of Object.keys(A.d.correcoes)) delete A.d.correcoes[k];
  A.s.mudou(); await pausa(); B.s.conectar("u", N.de("u")); await pausa();
  assert.deepStrictEqual(Object.keys(A.d.correcoes), ["c4"]); assert.deepStrictEqual(Object.keys(B.d.correcoes), ["c4"]);
  // nuvem fora do ar: fica pendente e depois envia
  N.caiu = true; A.por("listas", "l", { n: 1 }); await pausa(); assert.strictEqual(A.s.estado(), "erro"); assert.strictEqual(A.s.pendentes(), 1);
  N.caiu = false; await A.s.enviarPendentes(); await pausa(); assert.deepStrictEqual(B.d.listas.l, { n: 1 }); assert.strictEqual(A.s.estado(), "sincronizado");
  // dados ilegíveis não viram exclusão; a pendência sobrevive a reabrir o app
  A.ilegivel = true; A.s.mudou(); assert.strictEqual(A.s.pendentes(), 0); A.ilegivel = false;
  A.s.desconectar(); A.por("listas", "l", { n: 2 });
  const A2 = aparelho(A.d, A.g); assert.strictEqual(A2.s.pendentes(), 1);
  A2.s.conectar("u", N.de("u")); await pausa(); assert.deepStrictEqual(B.d.listas.l, { n: 2 });
  // armazenamento cheio: não marca como recebido nem apaga na nuvem
  const C = aparelho(); C.cheio = true; C.s.conectar("u", N.de("u")); await pausa(); C.s.mudou(); await pausa();
  assert(!N.docs["u/listas/l"].apagado); assert.strictEqual(C.s.estado(), "erro");
  // outra conta: separada, e trocar de conta não apaga a primeira
  const D = aparelho(); D.s.conectar("w", N.de("w")); await pausa(); assert.deepStrictEqual(D.d.gabaritos, {});
  assert(B.s.outraConta("w")); B.s.conectar("w", N.de("w")); await pausa(); assert(D.d.gabaritos.Q); assert(!N.docs["u/gabaritos/Q"].apagado);
  // empate de horário converge
  const N2 = nuvemFalsa(), E = aparelho({ gabaritos: { Z: { v: 1, t0: 7 } } }), F = aparelho({ gabaritos: { Z: { v: 2, t0: 7 } } });
  E.s.conectar("u", N2.de("u")); F.s.conectar("u", N2.de("u")); await pausa();
  assert.deepStrictEqual(E.d.gabaritos, F.d.gabaritos);
  console.log("ok sync");
})().catch((e) => { console.error(e); process.exit(1); });
