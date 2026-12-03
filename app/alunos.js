/* Lista da turma, busca por matrícula, sugestão de nome e planilha.
 * Sem DOM: funciona no navegador (window.PQRAlunos) e no Node (module.exports).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PQRAlunos = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const semAcento = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const normNome = (s) => semAcento(s).replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  const digitos = (s) => String(s ?? "").replace(/\D/g, "");
  const semZeros = (s) => digitos(s).replace(/^0+/, "");

  // "nome;matrícula" por linha (também tabulação ou vírgula; cabeçalho opcional; só nome também vale)
  function parseLista(texto) {
    const linhas = String(texto || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
    const alunos = [];
    let iNome = 0, iMat = 1;
    linhas.forEach((l, n) => {
      const sep = l.includes(";") ? ";" : l.includes("\t") ? "\t" : /,\s*"?[\d.\-/]+"?\s*$/.test(l) || (n === 0 && /matr/i.test(l)) ? "," : null;
      const cs = (sep ? l.split(sep) : [l]).map((c) => c.trim().replace(/^"(.*)"$/, "$1").replace(/""/g, '"').trim());
      if (n === 0) {
        const h = cs.map(semAcento), m = h.findIndex((c) => /^(matricula|n[ou]?\.? ?de matricula|ra)$/.test(c)), k = h.findIndex((c) => /^(nome|aluno|aluna|aluno\(a\)|discente|nome completo)$/.test(c));
        if (k >= 0) { iNome = k; iMat = m >= 0 ? m : -1; return; }
        // sem cabeçalho: se a 1ª coluna é que é numérica, a ordem está trocada
        if (cs.length > 1 && digitos(cs[0]) && !/[a-z]/i.test(cs[0]) && /[a-z]/i.test(cs[1])) { iNome = 1; iMat = 0; }
      }
      const nome = (cs[iNome] || "").replace(/\s+/g, " "), matricula = iMat >= 0 ? digitos(cs[iMat]) : "";
      if (!nome) return;
      if (alunos.some((a) => (matricula ? a.matricula === matricula : !a.matricula && normNome(a.nome) === normNome(nome)))) return;
      alunos.push({ nome, matricula });
    });
    return alunos;
  }

  // devolve o aluno só quando a correspondência é única
  function buscarMatricula(lista, matricula) {
    const m = digitos(matricula);
    if (!m || /\?/.test(String(matricula))) return null;
    const exatos = lista.filter((a) => digitos(a.matricula) === m);
    if (exatos.length) return exatos.length === 1 ? exatos[0] : null;
    const soltos = semZeros(m) ? lista.filter((a) => a.matricula && semZeros(a.matricula) === semZeros(m)) : [];
    return soltos.length === 1 ? soltos[0] : null;
  }
  // matrícula lida com falhas ("2023?0012"): "?" vale qualquer dígito. Só serve de sugestão.
  function candidatosMatricula(lista, lida, n = 3) {
    const s = String(lida || "");
    if (digitos(s).length < 4 || !/^[\d?]+$/.test(s)) return [];
    const re = new RegExp("^" + s.replace(/\?/g, "\\d") + "$");
    return lista.filter((a) => re.test(digitos(a.matricula))).slice(0, n);
  }

  function levenshtein(a, b) {
    let ant = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const at = [i];
      for (let j = 1; j <= b.length; j++) at[j] = Math.min(ant[j] + 1, at[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      ant = at;
    }
    return ant[b.length];
  }
  function similaridade(x, y) {
    const a = normNome(x).replace(/^nome /, ""), b = normNome(y), c = Math.max(a.length, b.length);
    return c ? 1 - levenshtein(a, b) / c : 0;
  }
  // as n melhores; alta = parecida o bastante e bem à frente da segunda
  function sugerir(lista, textoOCR, n = 3) {
    if (normNome(textoOCR).length < 3) return { sugestoes: [], alta: false };
    const s = lista.map((a) => ({ aluno: a, sim: similaridade(textoOCR, a.nome) })).sort((p, q) => q.sim - p.sim);
    const alta = s.length > 0 && s[0].sim >= 0.85 && (s.length < 2 || s[0].sim - s[1].sim >= 0.15);
    return { sugestoes: s.slice(0, n), alta };
  }

  // nome do registro; sem nome, procura pela matrícula na lista
  function nomeDe(reg, lista) {
    if (reg.nome) return reg.nome;
    const a = buscarMatricula(lista || [], reg.matricula);
    return a ? a.nome : "";
  }
  const mesmoAluno = (reg, a) => {
    const m1 = semZeros(reg.matricula), m2 = semZeros(a.matricula);
    return m1 && m2 ? m1 === m2 : !!normNome(reg.nome) && normNome(reg.nome) === normNome(a.nome);
  };
  function situacao(regs, lista) {
    return { faltam: (lista || []).filter((a) => !regs.some((r) => mesmoAluno(r, a))).map((a) => a.nome),
      semNome: regs.filter((r) => !nomeDe(r, lista)) };
  }

  function montarCSV(regs, lista) {
    const qs = Array.from(new Set(regs.flatMap((r) => r.detalhes.map((d) => d.q)))).sort((a, b) => a - b);
    const c = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const n = (x) => String(Math.round(x * 100) / 100).replace(".", ",");
    const linhas = [["Nome", "Matrícula", "Versão", ...qs.map((q) => "Q" + q), "Objetivas", "Discursivas", "Total"].map(c).join(";")];
    regs.forEach((r) => {
      const porQ = Object.fromEntries(r.detalhes.map((d) => [d.q, d.pontos]));
      let mat = r.matricula;
      if (!mat && r.nome) { // nome único na lista: completa a matrícula
        const iguais = (lista || []).filter((a) => normNome(a.nome) === normNome(r.nome));
        if (iguais.length === 1) mat = iguais[0].matricula;
      }
      linhas.push([c(nomeDe(r, lista)), c(mat), c(r.versao), ...qs.map((q) => n(porQ[q] ?? 0)), n(r.objetivas), n(r.discursivas), n(r.total)].join(";"));
    });
    return "\uFEFF" + linhas.join("\r\n");
  }

  return { parseLista, buscarMatricula, candidatosMatricula, sugerir, similaridade, nomeDe, mesmoAluno, situacao, montarCSV, normNome };
});
