"""Dois aparelhos no app de verdade, com uma nuvem de mentira no lugar do Firebase."""
import json
from pathlib import Path
from navegador import app

RAIZ = Path(__file__).resolve().parent.parent
EX = json.loads((RAIZ / "app/exemplo/gabarito.json").read_text(encoding="utf-8"))
ID = EX["id"]
NUVEM = {}
FALSO = """(() => { let fn; const ouv = {}; window._recebe = (c, d) => ouv[c] && ouv[c](d);
 window.PQR_BACKEND = { observar: f => { fn = f; }, entrar: async () => fn({uid: 'u', email: 'prof@exemplo.test'}), sair: () => fn(null),
  banco: () => ({ enviar: (c, d) => window.nuvemEnviar(c, d), ouvir: (c, f) => { ouv[c] = f; window.nuvemTudo(c).then(l => l.forEach(f)); return () => delete ouv[c]; } }) }; })()"""

with app() as pagina:
    ap = []

    def enviar(c, d):
        r = NUVEM.get((c, d["chave"]))
        if r and r["atualizado_em"] > d["atualizado_em"]:
            return r
        NUVEM[(c, d["chave"])] = d
        return d

    def aparelho(semente=None):
        pg = pagina("icone.svg")  # mesma origem, antes de abrir o app
        pg.expose_function("nuvemEnviar", enviar)
        pg.expose_function("nuvemTudo", lambda c: [d for (k, _), d in list(NUVEM.items()) if k == c])
        if semente:
            pg.evaluate("s => Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v)))", semente)
        pg.add_init_script(FALSO)
        pg.goto(pg.url.replace("icone.svg", ""))
        ap.append(pg)
        return pg

    def propagar():
        for _ in range(3):
            for pg in ap:
                pg.wait_for_timeout(150)
                pg.evaluate("l => l.forEach(([c, d]) => window._recebe(c, d))", [[c, d] for (c, _), d in list(NUVEM.items())])
        for pg in ap:
            pg.wait_for_timeout(200)

    def entrar(pg):
        pg.click("[data-aba=gabaritos]"); pg.click("#bt-entrar"); pg.wait_for_selector("#sync-estado:text-is('sincronizado')")

    # sem configuração, nada muda na tela
    limpo = pagina("icone.svg"); limpo.route("**/firebase-config.js", lambda r: r.fulfill(body="window.PQR_FIREBASE = null;", content_type="text/javascript")); limpo.goto(limpo.url.replace("icone.svg", "")); limpo.click("[data-aba=gabaritos]"); assert not limpo.is_visible("#sync-caixa"); assert not limpo.erros

    reg = {"nome": "Ana", "matricula": "1", "versao": list(EX["versoes"])[0], "marcadas": [], "abertas": {}, "objetivas": 1, "discursivas": 0, "total": 1,
           "detalhes": [{"q": 1, "tipo": "multipla", "peso": 1, "pontos": 1}], "data": "2026-12-01T10:00:00.000Z"}
    note = aparelho({"pqr_gabaritos": {ID: EX}, "pqr_turmas": {ID: [reg]}})  # dados de antes da sincronização (sem id)
    cel = aparelho()
    entrar(note); entrar(cel); propagar()
    assert cel.evaluate("Object.keys(gabaritos)") == [ID] and cel.evaluate("id => turmas[id].length", ID) == 1
    assert ID in cel.inner_text("#lista-gab")
    # correção nova no celular aparece no notebook; a lista também
    cel.evaluate("([id, r]) => { turmas[id].push(r); salvarTurmas(); }", [ID, {**reg, "id": "novo", "nome": "Bia", "matricula": "2", "data": "2026-12-02T10:00:00.000Z"}])
    cel.click("[data-aba=turma]"); cel.click("text=Importar lista de alunos"); cel.fill("#lista-texto", "Ana;1\nCaio;3"); cel.click("#bt-lista")
    propagar(); note.click("[data-aba=turma]")
    assert "Bia" in note.inner_text("#turma-tab") and "faltam 1: Caio" in note.inner_text("#turma-resumo"), note.inner_text("#aba-turma")
    # reabrir não duplica nem perde
    note.reload(); entrar(note); propagar(); assert note.evaluate("id => turmas[id].length", ID) == 2
    # apagar turma e remover gabarito se propagam
    note.click("[data-aba=turma]"); note.click("#bt-limpar"); note.click("[data-aba=gabaritos]"); note.click("[data-rm]"); propagar()
    assert cel.evaluate("turmas") == {} and cel.evaluate("gabaritos") == {}
    cel.click("[data-aba=gabaritos]"); assert "Nenhum gabarito" in cel.inner_text("#lista-gab")
    # offline
    cel.context.set_offline(True); cel.wait_for_selector("#sync-estado:has-text('offline')"); cel.context.set_offline(False)
    # localStorage apagado por fora não vira exclusão na nuvem
    antes = [d["apagado"] for d in NUVEM.values()]
    cel.evaluate("localStorage.removeItem('pqr_listas'); PQR_SYNC.mudou()"); propagar()
    assert [d["apagado"] for d in NUVEM.values()] == antes
    note.click("#bt-sair"); assert note.is_visible("#bt-entrar")
    assert not note.erros and not cel.erros, (note.erros, cel.erros)
    # o SDK do Firebase incluído no app carrega (sem falar com a rede)
    fb = pagina("manifest.webmanifest"); fb.set_content("<p>") ; fb.goto(fb.url.replace("manifest.webmanifest", "exemplo/"))
    for p in ("app", "auth", "firestore"):
        fb.add_script_tag(url=f"../vendor/firebase/firebase-{p}-compat.js")
    assert fb.evaluate("firebase.initializeApp({apiKey:'x', projectId:'y', authDomain:'y.test'}) && !!firebase.firestore().runTransaction && !!firebase.auth().signInWithPopup")
    print("ok sync no app")
