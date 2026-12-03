"use strict";
// Liga o app (localStorage) ao PQRSync e ao Firebase. Sem configuração em firebase-config.js, nada é carregado da rede.
(function () {
  const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  function recarregar() { gabaritos = ler("pqr_gabaritos", {}); turmas = ler("pqr_turmas", {}); listas = ler("pqr_listas", {}); }
  const local = {
    ler() {
      try {
        const [g, t, l, idx] = ["pqr_gabaritos", "pqr_turmas", "pqr_listas", "pqr_sync"].map((k) => JSON.parse(localStorage.getItem(k) || "null"));
        // chave ausente só é normal se nunca houve dado; se o índice conhece registros vivos, não é exclusão
        const vivos = (col) => idx && Object.entries(idx.itens).some(([k, m]) => k.startsWith(col + "/") && m.h !== "-");
        if ((!g && vivos("gabaritos")) || (!t && vivos("correcoes")) || (!l && vivos("listas"))) return null;
        const correcoes = {};
        for (const [prova, regs] of Object.entries(t || {})) for (const reg of regs) correcoes[reg.id] = { prova, reg };
        return { gabaritos: g || {}, correcoes, listas: l || {} };
      } catch { return null; }
    },
    aplicar(col, chave, dado) {
      recarregar();
      let ok;
      if (col === "correcoes") {
        for (const p of Object.keys(turmas)) {
          turmas[p] = turmas[p].filter((r) => r.id !== chave);
          if (!turmas[p].length) delete turmas[p];
        }
        if (dado) (turmas[dado.prova] = turmas[dado.prova] || []).push(dado.reg);
        ok = guardar("pqr_turmas", turmas);
      } else {
        const obj = col === "gabaritos" ? gabaritos : listas;
        if (dado) obj[chave] = dado; else delete obj[chave];
        ok = guardar("pqr_" + col, obj);
      }
      if (!ok) { recarregar(); return false; }
      agendarTela();
    },
  };
  let tTela = null;
  function agendarTela() {
    clearTimeout(tTela);
    tTela = setTimeout(() => {
      atualizarAviso();
      if (!$("#aba-turma").classList.contains("hide")) desenharTurma();
      if (!$("#aba-gabaritos").classList.contains("hide")) desenharGabaritos();
    }, 100);
  }

  // correções antigas não tinham id: deriva da própria correção, igual em qualquer aparelho
  let semId = false;
  for (const [p, regs] of Object.entries(turmas)) for (const r of regs) if (!r.id) {
    r.id = "a" + PQRSync.hash(p + "|" + r.data + "|" + r.versao + "|" + r.nome); semId = true;
  }
  if (semId) guardar("pqr_turmas", turmas);

  const sync = PQRSync.criar({
    local,
    guarda: { ler: () => ler("pqr_sync", null), gravar: (i) => guardar("pqr_sync", i) },
    dataDe: (col, v) => Date.parse(col === "gabaritos" ? v.criado : col === "correcoes" ? v.reg.data : "") || 0,
    avisar: () => setTimeout(mostrarEstado, 0),
  });
  window.PQR_SYNC = sync;
  window.addEventListener("pqr-gravou", () => sync.mudou());
  // outra aba do mesmo aparelho gravou: não trabalhar com cópia velha
  window.addEventListener("storage", (e) => { if (/^pqr_(gabaritos|turmas|listas)$/.test(e.key || "")) { recarregar(); agendarTela(); } });

  // ---------------- conta ----------------
  let usuario = null, backend = null, msg = "";
  function mostrarEstado() {
    $("#sync-caixa").classList.toggle("hide", !window.PQR_BACKEND && !window.PQR_FIREBASE);
    const e = sync.estado(), n = sync.pendentes(), erro = sync.erro();
    const txt = !usuario ? "sem login: os dados ficam só neste aparelho" : !navigator.onLine ? `offline${n ? ` · ${n} pendente(s)` : ""}`
      : e === "erro" ? `pendente: ${erro.code || erro.message || "erro"}` : e === "pendente" ? `pendente (${n})` : "sincronizado";
    $("#sync-estado").textContent = txt;
    $("#sync-estado").style.color = !usuario ? "var(--mut)" : txt === "sincronizado" ? "var(--ok)" : "var(--warn)";
    $("#sync-conta").textContent = usuario ? usuario.email || "" : "";
    $("#sync-msg").textContent = msg;
    $("#bt-entrar").classList.toggle("hide", !!usuario);
    $("#bt-sair").classList.toggle("hide", !usuario);
  }
  window.addEventListener("online", () => { if (usuario) sync.enviarPendentes(); mostrarEstado(); });
  window.addEventListener("offline", mostrarEstado);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && usuario) sync.enviarPendentes(); });

  function aoMudarUsuario(u) {
    if (!u) { usuario = null; sync.desconectar(); mostrarEstado(); return; }
    if (sync.outraConta(u.uid) && !confirm("Este aparelho tem provas de outra conta. Enviar TODOS os dados deste aparelho para " + u.email + "?")) {
      msg = "Login cancelado: os dados deste aparelho são de outra conta."; backend.sair(); return;
    }
    usuario = u; msg = "";
    sync.conectar(u.uid, backend.banco(u.uid));
    mostrarEstado();
  }
  $("#bt-entrar").addEventListener("click", async () => {
    try { msg = ""; await iniciar(); await backend.entrar(); }
    catch (e) { msg = "Não consegui entrar: " + (e.code || e.message); mostrarEstado(); }
  });
  $("#bt-sair").addEventListener("click", () => {
    const n = sync.pendentes();
    if (n && !confirm(`${n} mudança(s) ainda não enviada(s). Sair assim mesmo? Elas ficam neste aparelho.`)) return;
    backend.sair();
  });

  // ---------------- Firebase ----------------
  function script(src) {
    return new Promise((ok, falha) => {
      const s = document.createElement("script"); s.src = src; s.onload = ok;
      s.onerror = () => { s.remove(); falha(new Error("sem conexão para carregar " + src)); };
      document.head.appendChild(s);
    });
  }
  async function firebaseBackend(cfg) {
    for (const p of ["app", "auth", "firestore"]) await script(`vendor/firebase/firebase-${p}-compat.js`);
    if (!firebase.apps.length) firebase.initializeApp(cfg);
    const auth = firebase.auth(), db = firebase.firestore();
    return {
      observar: (fn) => auth.onAuthStateChanged(fn),
      entrar: () => auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()),
      sair: () => auth.signOut(),
      banco: (uid) => {
        const col = (c) => db.collection("usuarios").doc(uid).collection(c);
        return {
          // transação: só grava se ganhar do que já está lá (quem ficou offline não atropela o mais novo)
          enviar: (c, d) => {
            const ref = col(c).doc("k_" + encodeURIComponent(d.chave));
            return db.runTransaction(async (tx) => {
              const s = await tx.get(ref), r = s.exists ? s.data() : null;
              if (r && PQRSync.docVence(r, d)) return r;
              tx.set(ref, d); return d;
            });
          },
          ouvir: (c, fn, erro) => col(c).onSnapshot((s) => s.docChanges().forEach((m) => { if (m.type !== "removed") fn(m.doc.data()); }), erro),
        };
      },
    };
  }
  let inicio = null;
  function iniciar() {
    inicio = inicio || (async () => {
      backend = window.PQR_BACKEND || await firebaseBackend(window.PQR_FIREBASE); // PQR_BACKEND: só nos testes
      backend.observar(aoMudarUsuario);
    })().catch((e) => { inicio = null; throw e; });
    return inicio;
  }
  if (window.PQR_BACKEND || window.PQR_FIREBASE) iniciar().catch((e) => { msg = e.message; mostrarEstado(); });
  mostrarEstado();
})();
