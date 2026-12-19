"use strict";
const VERSAO_APP = "2.1.3";
const $ = (s) => document.querySelector(s);
const R = window.PQRReader;
const A = window.PQRAlunos;

// ---------------- armazenamento ----------------
function ler(chave, padrao) {
  try { const v = localStorage.getItem(chave); return v ? JSON.parse(v) : padrao; } catch { return padrao; }
}
function gravar(chave, v) {
  try { localStorage.setItem(chave, JSON.stringify(v)); window.dispatchEvent(new Event("pqr-gravou")); return true; }
  catch { alert("Não foi possível salvar neste aparelho (armazenamento cheio ou bloqueado)."); return false; }
}
let gabaritos = ler("pqr_gabaritos", {});
let turmas = ler("pqr_turmas", {}); // id -> [registro]
let listas = ler("pqr_listas", {}); // id -> {id, nome, alunos:[{nome, matricula}], provas:[id da prova]}
const listaDe = (prova) => Object.values(listas).find((l) => l.provas.includes(prova));
// alunos conhecidos da prova: lista da turma ou, na falta dela, os nomes usados na geração
const alunosDe = (prova) => listaDe(prova)?.alunos || (gabaritos[prova]?.alunos || []).map((a) => ({ nome: a.nome, matricula: a.matricula || "" }));
const salvarTurmas = () => gravar("pqr_turmas", turmas);

const fmt = (x) => (Math.round(x * 100) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ---------------- abas ----------------
document.querySelectorAll("nav button").forEach((b) => b.addEventListener("click", () => abrirAba(b.dataset.aba)));
function abrirAba(nome) {
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b.dataset.aba === nome));
  ["criar", "corrigir", "turma", "gabaritos"].forEach((a) => $("#aba-" + a).classList.toggle("hide", a !== nome));
  if (nome === "turma") desenharTurma();
  if (nome === "gabaritos") desenharGabaritos();
  if (nome !== "corrigir") pararCamera();
}

// ---------------- gabaritos ----------------
$("#in-gab").addEventListener("change", async (e) => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  try {
    const g = JSON.parse(await f.text());
    if (g.formato !== "provas-qr/1" || !g.id || !g.versoes) throw new Error("arquivo não é um gabarito provas-qr");
    gabaritos[g.id] = g;
    gravar("pqr_gabaritos", gabaritos);
    $("#msg-gab").innerHTML = `<div class="msg ok">Gabarito <b>${esc(g.id)}</b> carregado (${Object.keys(g.versoes).length} versões).</div>`;
    desenharGabaritos(); atualizarAviso();
  } catch (err) {
    $("#msg-gab").innerHTML = `<div class="msg err">Não consegui ler: ${esc(err.message)}</div>`;
  }
});
document.querySelectorAll("[data-exemplo]").forEach((b) => b.addEventListener("click", async () => {
  try {
    const g = await fetch("exemplo/gabarito.json", { cache: "no-store" }).then((r) => r.json());
    gabaritos[g.id] = g; gravar("pqr_gabaritos", gabaritos);
    $("#msg-gab").innerHTML = `<div class="msg ok">Prova de exemplo carregada.</div>`;
    $("#msg-inicio").innerHTML = `<div class="msg ok">Prova de exemplo carregada. Toque em Abrir câmera.</div>`;
    desenharGabaritos(); atualizarAviso();
  } catch { alert("Não consegui baixar o exemplo. Verifique a internet."); }
}));
function desenharGabaritos() {
  const ids = Object.keys(gabaritos);
  $("#lista-gab").innerHTML = ids.length ? ids.map((id) => {
    const g = gabaritos[id];
    return `<div class="card"><b>${esc(g.titulo || id)}</b><div class="mut">${esc(id)} · ${Object.keys(g.versoes).length} versões · ` +
      `múltiplas: ${esc(g.pontuacao.multipla_varias)} · V/F: ${esc(g.pontuacao.vf)}</div>` +
      `<div class="row" style="margin-top:8px"><button class="btn err" data-rm="${esc(id)}">Remover</button></div></div>`;
  }).join("") : '<p class="mut">Nenhum gabarito carregado.</p>';
  document.querySelectorAll("[data-rm]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("Remover o gabarito " + b.dataset.rm + "? As notas já salvas continuam.")) return;
    delete gabaritos[b.dataset.rm]; gravar("pqr_gabaritos", gabaritos); desenharGabaritos(); atualizarAviso();
  }));
}
function atualizarAviso() { $("#aviso-sem-gab").classList.toggle("hide", Object.keys(gabaritos).length > 0); }

// ---------------- leitura ----------------
const cv = document.createElement("canvas");
const ctx = cv.getContext("2d", { willReadFrequently: true });
function lerFonte(fonte, fw, fh, maxLado) {
  const e = Math.min(1, maxLado / Math.max(fw, fh));
  cv.width = Math.round(fw * e); cv.height = Math.round(fh * e);
  ctx.drawImage(fonte, 0, 0, cv.width, cv.height);
  const d = ctx.getImageData(0, 0, cv.width, cv.height);
  return R.lerFolha(d.data, cv.width, cv.height, jsQR, gabaritos);
}
function lerImagemCompleta(fonte, fw, fh) {
  let res = null;
  for (const lado of [1400, 2000, 1000]) {
    res = lerFonte(fonte, fw, fh, lado);
    if (res.ok) break;
    if (res.id && !gabaritos[res.id]) break; // QR lido mas gabarito ausente: não adianta tentar de novo
  }
  return res;
}

$("#in-foto").addEventListener("change", async (e) => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  $("#msg-inicio").innerHTML = '<p class="mut">Lendo…</p>';
  const img = await carregarImagem(f);
  const res = lerImagemCompleta(img, img.naturalWidth, img.naturalHeight);
  if (!res.ok) { $("#msg-inicio").innerHTML = `<div class="msg err">${esc(res.erro)}</div>`; return; }
  $("#msg-inicio").innerHTML = "";
  abrirRevisao(res, cv);
});
function carregarImagem(f) {
  return new Promise((ok, falha) => {
    const img = new Image();
    img.onload = () => ok(img); img.onerror = () => falha(new Error("imagem inválida"));
    img.src = URL.createObjectURL(f);
  });
}

// ---------------- câmera ----------------
let stream = null, timer = null;
$("#bt-camera").addEventListener("click", async () => {
  $("#msg-inicio").innerHTML = "";
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false,
    });
  } catch (err) {
    $("#msg-inicio").innerHTML = `<div class="msg err">Não consegui abrir a câmera (${esc(err.name)}). ` +
      `Verifique a permissão do navegador ou use “Usar uma foto”.</div>`;
    return;
  }
  const v = $("#video");
  v.srcObject = stream; await v.play();
  mostrar("camera");
  $("#video-status").textContent = "Procurando a folha…";
  const tick = () => {
    if (!stream) return;
    if (v.videoWidth) {
      const res = lerFonte(v, v.videoWidth, v.videoHeight, 1280);
      if (res.ok) {
        // relê em resolução máxima para a revisão
        const fim = lerFonte(v, v.videoWidth, v.videoHeight, 2000);
        const usar = fim.ok ? fim : (lerFonte(v, v.videoWidth, v.videoHeight, 1280));
        if (usar.ok) {
          if (navigator.vibrate) navigator.vibrate(80);
          pararCamera(); abrirRevisao(usar, cv); return;
        }
      }
      $("#video-status").textContent = res.erro || "Procurando a folha…";
    }
    timer = setTimeout(tick, 250);
  };
  tick();
});
$("#bt-parar").addEventListener("click", () => { pararCamera(); mostrar("inicio"); });
function pararCamera() {
  clearTimeout(timer); timer = null;
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
}
function mostrar(tela) {
  ["inicio", "camera", "revisao"].forEach((t) => $("#tela-" + t).classList.toggle("hide", t !== tela));
  window.scrollTo(0, 0);
}

// ---------------- revisão ----------------
let atual = null; // {gab, ver, versao, marc: [[estado...]], abertas: {}, editando}
function abrirRevisao(res, canvasFonte) {
  const alunoQR = res.aluno || (res.ver.aluno ? { n: null, ...res.ver.aluno } : null);
  const regAnterior = alunoQR ? (turmas[res.id] || []).find((r) => (res.aluno ? r.alunoN === res.aluno.n : r.versao === res.versao)) : null;
  atual = {
    id: res.id, versao: res.versao, gab: res.gab, ver: res.ver,
    estado: res.linhas.map((l) => l.estado.slice()),
    abertas: regAnterior ? { ...regAnterior.abertas } : {},
    alunoN: res.aluno ? res.aluno.n : null, nomeImg: null,
  };
  // foto com sobreposição
  const f = $("#foto");
  f.width = canvasFonte.width; f.height = canvasFonte.height;
  const c = f.getContext("2d");
  c.drawImage(canvasFonte, 0, 0);
  const r = res.gab.layout.bolha_r;
  res.ver.linhas.forEach((ln, i) => ln.bolhas.forEach(([bx, by], k) => {
    const [x, y] = R.aplicar(res.H, bx, by);
    const [x2] = R.aplicar(res.H, bx + r, by);
    const e = res.linhas[i].estado[k];
    c.lineWidth = 3;
    c.strokeStyle = e === "x" ? "#1a7f37" : e === "?" ? "#e3963e" : "rgba(31,78,121,.35)";
    c.beginPath(); c.arc(x, y, Math.max(4, Math.abs(x2 - x) * 1.25), 0, 7); c.stroke();
  }));
  res.marcadores.forEach(([x, y]) => { c.fillStyle = "#e3963e"; c.beginPath(); c.arc(x, y, 6, 0, 7); c.fill(); });

  const aluno = alunoQR;
  // recorte do nome escrito à mão (quando a folha não tem nome impresso)
  const img = $("#rev-nomeimg");
  atual.nomeImg = !aluno && res.gab.layout.nome ? recorteNome(res, canvasFonte) : null;
  img.classList.toggle("hide", !atual.nomeImg);
  if (atual.nomeImg) img.src = atual.nomeImg;
  const alunos = alunosDe(res.id);
  $("#lista-nomes").innerHTML = alunos.map((a) => `<option value="${esc(a.nome)}">`).join("");
  $("#rev-nome").value = aluno ? aluno.nome : (regAnterior ? regAnterior.nome : "");
  $("#rev-mat").value = (aluno && aluno.matricula) || (regAnterior && regAnterior.matricula) || "";
  marcarOrigem(aluno ? "impresso" : null);
  $("#rev-sugestoes").innerHTML = "";
  identificar(res, alunos);
  $("#rev-prova").textContent = `${res.gab.titulo || res.id} · versão ${res.versao}`;
  const ab = res.ver.abertas || [];
  $("#rev-abertas-box").classList.toggle("hide", !ab.length);
  $("#rev-abertas").innerHTML = ab.map((a) =>
    `<div><label for="ab-${a.q}">Questão ${a.q} (máx. ${fmt(a.peso)})</label>` +
    `<input type="number" id="ab-${a.q}" data-q="${a.q}" min="0" max="${a.peso}" step="0.05" inputmode="decimal" value="${atual.abertas[a.q] ?? ""}"></div>`).join("");
  $("#rev-abertas").querySelectorAll("input").forEach((inp) => inp.addEventListener("input", () => {
    atual.abertas[inp.dataset.q] = inp.value.replace(",", "."); atualizarNota();
  }));
  desenharGrade();
  mostrar("revisao");
  if (regAnterior) $("#rev-detalhe").textContent += " · já corrigida antes; salvar substitui";
  setTimeout(avisarDuvidas, 150);
}
function linhasDuvidosas() {
  return atual.estado.map((est, i) => (est.includes("?") ? atual.ver.linhas[i].rotulo : null)).filter(Boolean);
}
function avisarDuvidas() {
  const d = linhasDuvidosas();
  if (navigator.vibrate) navigator.vibrate(d.length ? [200, 100, 200] : 80);
  if (!d.length) { alert("✅ Leitura OK: nenhuma marcação duvidosa."); return; }
  // aviso de dúvida: o botão leva direto a uma nova foto
  const fundo = document.createElement("div");
  fundo.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px";
  fundo.innerHTML = `<div style="background:#fff;color:#1d1d1b;border-radius:14px;padding:20px;max-width:380px;width:100%;box-shadow:0 8px 30px rgba(0,0,0,.3)">
    <div style="font-size:18px;font-weight:800;margin-bottom:8px">⚠️ ATENÇÃO</div>
    <div style="font-size:16px;margin-bottom:16px">Marcação duvidosa em ${d.length === 1 ? "1 questão" : d.length + " questões"}: <b>${esc(d.join(", "))}</b>.</div>
    <button type="button" data-refazer style="display:block;width:100%;padding:16px;border:0;border-radius:10px;background:#1f5f8b;color:#fff;font-size:17px;font-weight:700">📷 Corrigir novamente</button>
    <button type="button" data-manual style="display:block;width:100%;margin-top:10px;padding:8px;border:0;background:none;color:#6b6a65;font-size:14px;text-decoration:underline">ajustar as bolhas à mão</button>
  </div>`;
  document.body.appendChild(fundo);
  fundo.querySelector("[data-refazer]").addEventListener("click", () => { fundo.remove(); mostrar("inicio"); $("#in-foto").click(); });
  fundo.querySelector("[data-manual]").addEventListener("click", () => fundo.remove());
}
const ORIGENS = { impresso: "nome impresso na folha", matricula: "matrícula", ocr: "OCR – confirme", manual: "manual" };
function marcarOrigem(o) {
  atual.origem = o;
  $("#rev-origem").textContent = o ? "Origem: " + ORIGENS[o] : "";
}
function usarAluno(a, origem) {
  $("#rev-nome").value = a.nome;
  if (a.matricula) $("#rev-mat").value = a.matricula;
  marcarOrigem(origem);
}
function mostrarSugestoes(lista, titulo) {
  if (!lista.length) return;
  $("#rev-sugestoes").innerHTML = `<div class="mut">${esc(titulo)}</div><div class="row">` +
    lista.map((a, i) => `<button class="btn" data-sug="${i}">${esc(a.nome)}</button>`).join("") + "</div>";
  $("#rev-sugestoes").querySelectorAll("[data-sug]").forEach((b) => b.addEventListener("click", () => {
    usarAluno(lista[+b.dataset.sug], "manual"); $("#rev-sugestoes").innerHTML = "";
  }));
}
// nome pela matrícula em bolhas; se não der, OCR do nome como sugestão
async function identificar(res, alunos) {
  const esta = atual;
  if (res.aluno || res.ver.aluno) return;
  if (res.matricula && res.matricula.texto) {
    $("#rev-mat").value = res.matricula.texto;
    const a = res.matricula.completa && A.buscarMatricula(alunos, res.matricula.texto);
    if (a) { usarAluno(a, "matricula"); return; }
    const cand = A.candidatosMatricula(alunos, res.matricula.texto);
    if (cand.length) { mostrarSugestoes(cand, "Matrícula com dígito ilegível. É um destes?"); return; }
  }
  if (!atual.nomeImg || !alunos.length || PQROcr.config().modo === "off") return;
  let texto = "";
  try { texto = await PQROcr.ler(atual.nomeImg); } catch (e) { console.warn("OCR:", e); }
  if (atual !== esta || esta.origem || $("#rev-nome").value.trim()) return; // já saiu desta folha ou digitou
  const s = A.sugerir(alunos, texto);
  if (s.alta) usarAluno(s.sugestoes[0].aluno, "ocr");
  mostrarSugestoes(s.sugestoes.map((x) => x.aluno), "Sugestões pelo nome escrito (toque para confirmar):");
}
$("#rev-nome").addEventListener("input", () => atual && marcarOrigem($("#rev-nome").value.trim() ? "manual" : null));
$("#rev-mat").addEventListener("input", () => {
  if (!atual || ($("#rev-nome").value.trim() && atual.origem !== "matricula")) return;
  const a = A.buscarMatricula(alunosDe(atual.id), $("#rev-mat").value);
  if (a) { $("#rev-nome").value = a.nome; marcarOrigem("matricula"); }
  else if (atual.origem === "matricula") { $("#rev-nome").value = ""; marcarOrigem(null); }
});
function marcadas() { return atual.estado.map((est) => est.map((e, k) => (e === "x" ? k : -1)).filter((k) => k >= 0)); }
function desenharGrade() {
  const pts = R.pontuar(atual.gab, atual.ver, marcadas(), atual.abertas);
  const porQ = Object.fromEntries(pts.detalhes.map((d) => [d.q, d]));
  let ultimoQ = null;
  $("#rev-grade").innerHTML = atual.ver.linhas.map((ln, i) => {
    const primeira = ln.q !== ultimoQ; ultimoQ = ln.q;
    const d = porQ[ln.q];
    const botoes = ln.opcoes.map((o, k) => {
      const e = atual.estado[i][k];
      const cls = ["b", e === "x" ? "x" : e === "?" ? "q" : "", ln.corretas.includes(k) ? "c" : ""].join(" ");
      return `<button class="${cls}" data-i="${i}" data-k="${k}">${o.toUpperCase()}</button>`;
    }).join("");
    return `<div class="linha"><span class="rot">${ln.rotulo}</span>${botoes}` +
      `<span class="pts">${primeira ? fmt(d.pontos) + " / " + fmt(d.peso) : ""}</span></div>`;
  }).join("");
  $("#rev-grade").querySelectorAll(".b").forEach((b) => b.addEventListener("click", () => {
    const i = +b.dataset.i, k = +b.dataset.k;
    atual.estado[i][k] = atual.estado[i][k] === "x" ? "" : "x";
    desenharGrade();
  }));
  atualizarNota(pts);
}
function atualizarNota(pts) {
  pts = pts || R.pontuar(atual.gab, atual.ver, marcadas(), atual.abertas);
  atual.pts = pts;
  $("#rev-nota").textContent = `${fmt(pts.total)} / ${fmt(pts.totalPossivel)}`;
  const duv = atual.estado.flat().filter((e) => e === "?").length;
  $("#rev-detalhe").textContent = `objetivas ${fmt(pts.objetivas)} · discursivas ${fmt(pts.abertas)}` +
    (duv ? ` · ${duv} bolha(s) duvidosa(s): confira` : "");
  // atualiza só os pontos por linha se a grade já existe
  const porQ = Object.fromEntries(pts.detalhes.map((d) => [d.q, d]));
  let ultimoQ = null;
  $("#rev-grade").querySelectorAll(".linha").forEach((el, i) => {
    const ln = atual.ver.linhas[i]; const primeira = ln.q !== ultimoQ; ultimoQ = ln.q;
    if (primeira) el.querySelector(".pts").textContent = fmt(porQ[ln.q].pontos) + " / " + fmt(porQ[ln.q].peso);
  });
}
$("#bt-descartar").addEventListener("click", () => { atual = null; mostrar("inicio"); });
$("#bt-salvar").addEventListener("click", () => {
  const nome = $("#rev-nome").value.trim();
  const matricula = $("#rev-mat").value.trim();
  if (!nome && !confirm("Salvar sem nome?")) return;
  if (nome && atual.origem === "ocr" && !confirm(`O nome “${nome}” foi sugerido pelo OCR. Está certo?`)) return;
  const duv = linhasDuvidosas();
  if (duv.length && !confirm(`Ainda há marcação duvidosa em: ${duv.join(", ")}.\nSe salvar agora, essas bolhas contam como NÃO marcadas. Salvar mesmo assim?`)) return;
  const pendentes = (atual.ver.abertas || []).filter((a) => atual.abertas[a.q] === undefined || atual.abertas[a.q] === "");
  if (pendentes.length && !confirm(`Discursiva(s) ${pendentes.map((a) => a.q).join(", ")} sem nota. Salvar com zero?`)) return;
  const lista = (turmas[atual.id] = turmas[atual.id] || []);
  const reg = {
    id: novoId(),
    nome, matricula, nomeOrigem: atual.origem, versao: atual.versao,
    marcadas: marcadas(), abertas: { ...atual.abertas },
    objetivas: atual.pts.objetivas, discursivas: atual.pts.abertas, total: atual.pts.total,
    detalhes: atual.pts.detalhes, data: new Date().toISOString(),
    alunoN: atual.alunoN, nomeImg: nome ? null : atual.nomeImg,
  };
  // mesma prova personalizada (versão por aluno) ou mesmo nome+versão: substitui
  const idx = lista.findIndex((r) => (reg.alunoN && r.alunoN === reg.alunoN) || (atual.ver.aluno && r.versao === reg.versao) ||
    (!reg.alunoN && A.mesmoAluno(r, reg)));
  if (idx >= 0) {
    if (!confirm(`Já existe uma correção de ${lista[idx].nome || "versão " + lista[idx].versao}. Substituir?`)) return;
    reg.id = lista[idx].id || reg.id; lista[idx] = reg;
  } else lista.push(reg);
  if (!salvarTurmas()) return;
  $("#msg-inicio").innerHTML = `<div class="msg ok">Salvo: ${esc(nome || "(sem nome)")} — ${fmt(reg.total)}</div>`;
  atual = null; mostrar("inicio");
});

// ---------------- turma ----------------
function desenharTurma() {
  const ids = Array.from(new Set([...Object.keys(turmas), ...Object.keys(gabaritos)]));
  const sel = $("#sel-prova-turma");
  const antes = sel.value;
  sel.innerHTML = ids.map((id) => `<option value="${esc(id)}">${esc(id)} (${(turmas[id] || []).length})</option>`).join("");
  if (ids.includes(antes)) sel.value = antes;
  const id = sel.value, lista = (turmas[id] || []).slice().sort((a, b) => A.nomeDe(a, alunosDe(id)).localeCompare(A.nomeDe(b, alunosDe(id)), "pt-BR"));
  desenharListas(id);
  if (!id) { $("#turma-tab").innerHTML = ""; $("#turma-resumo").textContent = "Nenhuma prova."; $("#turma-stats").innerHTML = ""; return; }
  const media = lista.length ? lista.reduce((s, r) => s + r.total, 0) / lista.length : 0;
  const gT = gabaritos[id];
  const lst = listaDe(id), sit = A.situacao(lista, lst ? lst.alunos : []);
  const faltam = lst ? sit.faltam : gT && gT.alunos ? gT.alunos.filter((a, i) => !lista.some((r) => r.alunoN === i + 1)).map((a) => a.nome) : [];
  $("#turma-resumo").textContent = `${lista.length} prova(s) corrigida(s) · média ${fmt(media)}` + (faltam.length ? ` · faltam ${faltam.length}: ${faltam.join(", ")}` : "");
  const semNome = A.situacao(lista, alunosDe(id)).semNome.length;
  $("#turma-semnome").textContent = semNome ? `${semNome} folha(s) sem nome: veja as linhas com “—” ou com o recorte e toque em ✎.` : "";
  $("#turma-tab").innerHTML = "<tr><th>Nome</th><th>Versão</th><th class='n'>Obj.</th><th class='n'>Disc.</th><th class='n'>Total</th><th></th></tr>" +
    lista.map((r) => `<tr><td>${A.nomeDe(r, alunosDe(id)) ? esc(A.nomeDe(r, alunosDe(id))) : r.nomeImg ? `<img class="nomeimg" style="max-width:160px;margin:0" src="${r.nomeImg}">` : "—"}<div class="mut">${esc(r.matricula || "")}</div></td><td>${esc(r.versao)}</td>` +
      `<td class="n">${fmt(r.objetivas)}</td><td class="n">${fmt(r.discursivas)}</td><td class="n"><b>${fmt(r.total)}</b></td>` +
      `<td style="white-space:nowrap"><button class="btn" style="padding:4px 8px" data-ed="${esc(r.data)}" title="Corrigir nome">✎</button> <button class="btn" style="padding:4px 8px" data-del="${esc(r.data)}">✕</button></td></tr>`).join("");
  $("#turma-tab").querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("Remover esta correção?")) return;
    turmas[id] = turmas[id].filter((r) => r.data !== b.dataset.del); salvarTurmas(); desenharTurma();
  }));
  $("#turma-tab").querySelectorAll("[data-ed]").forEach((b) => b.addEventListener("click", () => {
    const r = turmas[id].find((x) => x.data === b.dataset.ed);
    const nome = prompt("Nome do aluno (ou matrícula da lista):", A.nomeDe(r, alunosDe(id)));
    if (nome === null) return;
    const a = A.buscarMatricula(alunosDe(id), /^[\d.\-/ ]+$/.test(nome.trim()) ? nome : "") || alunosDe(id).find((x) => A.normNome(x.nome) === A.normNome(nome));
    r.nome = a ? a.nome : nome.trim(); if (a && a.matricula) r.matricula = a.matricula;
    r.nomeOrigem = "manual"; if (r.nome) r.nomeImg = null;
    salvarTurmas(); desenharTurma();
  }));
  // estatística por questão original
  const g = gabaritos[id];
  const stats = {};
  lista.forEach((r) => {
    const ver = g && g.versoes[r.versao];
    r.detalhes.forEach((d) => {
      let qid = "Q" + d.q;
      if (ver) {
        const ln = ver.linhas.find((l) => l.q === d.q) || (ver.abertas || []).find((a) => a.q === d.q);
        if (ln) qid = ln.id;
      }
      const s = (stats[qid] = stats[qid] || { pts: 0, peso: 0, n: 0, tipo: d.tipo });
      s.pts += d.pontos; s.peso += d.peso; s.n++;
    });
  });
  $("#turma-stats").innerHTML = "<tr><th>Questão</th><th>Tipo</th><th class='n'>Aproveitamento</th></tr>" +
    Object.entries(stats).map(([q, s]) => `<tr><td>${esc(q)}</td><td>${s.tipo}</td><td class="n">${s.peso ? Math.round(100 * s.pts / s.peso) : 0}%</td></tr>`).join("");
}
$("#sel-prova-turma").addEventListener("change", desenharTurma);
function csvTurma() {
  const id = $("#sel-prova-turma").value;
  return A.montarCSV(turmas[id] || [], alunosDe(id));
}
// ---------------- lista da turma e OCR ----------------
function desenharListas(prova) {
  const l = listaDe(prova);
  $("#sel-lista").innerHTML = '<option value="">(sem lista)</option>' + Object.values(listas).map((x) => `<option value="${esc(x.id)}">${esc(x.nome)} (${x.alunos.length})</option>`).join("");
  $("#sel-lista").value = l ? l.id : "";
  $("#bt-lista-rm").classList.toggle("hide", !l);
}
function ligarLista(prova, idLista) {
  for (const l of Object.values(listas)) l.provas = l.provas.filter((p) => p !== prova);
  if (idLista && prova) listas[idLista].provas.push(prova);
  gravar("pqr_listas", listas); desenharTurma();
}
$("#sel-lista").addEventListener("change", (e) => ligarLista($("#sel-prova-turma").value, e.target.value));
$("#bt-lista-rm").addEventListener("click", () => {
  const l = listaDe($("#sel-prova-turma").value);
  if (!l || !confirm(`Apagar a lista “${l.nome}”? As correções continuam.`)) return;
  delete listas[l.id]; gravar("pqr_listas", listas); desenharTurma();
});
function importarLista(texto) {
  const alunos = A.parseLista(texto), prova = $("#sel-prova-turma").value;
  const nome = $("#lista-nome").value.trim() || "Turma " + (Object.keys(listas).length + 1);
  if (!alunos.length) { $("#msg-lista").innerHTML = '<div class="msg err">Não achei alunos. Use uma linha por aluno: nome;matrícula.</div>'; return; }
  const igual = Object.values(listas).find((l) => l.nome.toLowerCase() === nome.toLowerCase());
  if (igual && !confirm(`Já existe a lista “${igual.nome}”. Substituir os alunos dela?`)) return;
  const l = igual || { id: novoId(), nome, provas: [] };
  l.alunos = alunos; listas[l.id] = l;
  const sem = alunos.filter((a) => !a.matricula).length;
  $("#msg-lista").innerHTML = `<div class="msg ok">${alunos.length} aluno(s) em “${esc(nome)}”${sem ? `; ${sem} sem matrícula` : ""}.</div>`;
  $("#lista-texto").value = "";
  ligarLista(prova, l.id);
}
$("#bt-lista").addEventListener("click", () => importarLista($("#lista-texto").value));
$("#in-lista").addEventListener("change", async (e) => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  const buf = await f.arrayBuffer();
  let t;
  try { t = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { t = new TextDecoder("windows-1252").decode(buf); } // CSV do Excel
  if (!$("#lista-nome").value.trim()) $("#lista-nome").value = f.name.replace(/\.[^.]+$/, "");
  importarLista(t);
});
function mostrarOCR() {
  const c = PQROcr.config();
  $("#sel-ocr").value = c.modo; $("#ocr-url").value = c.url || "";
  $("#ocr-nuvem").classList.toggle("hide", c.modo !== "nuvem");
}
$("#sel-ocr").addEventListener("change", (e) => {
  const c = PQROcr.config(), modo = e.target.value;
  if (modo !== "nuvem" || confirm("Privacidade: a imagem do nome de cada aluno será enviada ao endereço que você informar. São dados pessoais; use só com autorização da instituição. Ativar?")) PQROcr.salvar({ ...c, modo });
  mostrarOCR();
});
$("#ocr-url").addEventListener("change", (e) => {
  const url = e.target.value.trim();
  if (url && !/^https:\/\//i.test(url)) alert("Use um endereço https://");
  else PQROcr.salvar({ ...PQROcr.config(), url });
  mostrarOCR();
});
mostrarOCR();

$("#bt-csv").addEventListener("click", () => {
  const id = $("#sel-prova-turma").value; if (!id) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csvTurma()], { type: "text/csv;charset=utf-8" }));
  a.download = `notas-${id}.csv`; a.click();
});
$("#bt-copiar").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(csvTurma().slice(1)); alert("CSV copiado. Cole numa planilha."); }
  catch { alert("Não consegui copiar; use o botão de baixar."); }
});
$("#bt-limpar").addEventListener("click", () => {
  const id = $("#sel-prova-turma").value; if (!id) return;
  if (!confirm(`Apagar todas as ${(turmas[id] || []).length} correções de ${id}? Não dá para desfazer. Baixe o CSV antes.`)) return;
  delete turmas[id]; salvarTurmas(); desenharTurma();
});

function recorteNome(res, fonte) {
  const [x0, y0, w, h] = res.gab.layout.nome, k = 4; // 4 px por mm
  const src = fonte.getContext("2d").getImageData(0, 0, fonte.width, fonte.height);
  const out = document.createElement("canvas"); out.width = w * k; out.height = h * k;
  const oc = out.getContext("2d"), od = oc.createImageData(out.width, out.height);
  for (let j = 0; j < out.height; j++) for (let i = 0; i < out.width; i++) {
    const [x, y] = R.aplicar(res.H, x0 + i / k, y0 + j / k);
    const xi = Math.round(x), yi = Math.round(y), o = (j * out.width + i) * 4;
    od.data[o + 3] = 255;
    if (xi < 0 || yi < 0 || xi >= fonte.width || yi >= fonte.height) { od.data[o] = od.data[o + 1] = od.data[o + 2] = 255; continue; }
    const q = (yi * fonte.width + xi) * 4;
    od.data[o] = src.data[q]; od.data[o + 1] = src.data[q + 1]; od.data[o + 2] = src.data[q + 2];
  }
  oc.putImageData(od, 0, 0);
  return out.toDataURL("image/jpeg", 0.6);
}
const novoId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])); }

$("#versao-app").textContent = VERSAO_APP;
atualizarAviso();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js");
