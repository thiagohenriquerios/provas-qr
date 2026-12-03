"""python testes/criar_docx_teste.py && python testes/testar_pesos.py"""
import io, zipfile
from pathlib import Path
from navegador import app, gabarito

AQUI = Path(__file__).parent
PESOS = [1, .5, 1.5, 1.5, .75, 1, 2, None, .75]

with app() as pagina:
    for nome in ("prova-mae-pesos", "prova-mae-pesos-lista"):
        pg = pagina()
        unit = {"(1,0)": 1, " (0,5) x": .5, "(1.5)": 1.5, "(2)": 2, "[1,0]": 1, "(1,0 ponto)": 1, "(0,75 pts)": .75, "Valor: 1,0": 1,
                "Valor: 2. Explique": 2, "(Valor: 2,5 pontos) x": 2.5, "( 1 , 5 )": 1.5, "(2020)": None, "(a)": None, "1,0": None,
                "Em (1,0)": None, "(0)": None, "Valor: 100": None, "(1,0": None, "(2 países)": None, "(3 p.)": 3}
        for t, v in unit.items():
            r = pg.evaluate("t => PQRCriador.lerPeso(t)", t)
            assert r == v, (t, r, v)
        pg.click("[data-aba=criar]")
        pg.set_input_files("#in-docx", AQUI / f"{nome}.docx")
        pg.wait_for_selector("#lista-q .q")
        lidos = [float(x.input_value()) for x in pg.locator("[data-peso]").all()]
        assert lidos == [p or 1 for p in PESOS], lidos
        assert "questão 8" in pg.inner_text("[data-aviso-peso]")
        assert pg.locator("[data-aviso-total]").count() == 0, "total é 10"
        # valor digitado prevalece, inclusive ao recarregar o mesmo arquivo
        pg.locator("[data-peso]").nth(0).fill("3"); pg.locator("[data-peso]").nth(0).blur()
        assert pg.locator("[data-aviso-total]").count() == 1
        pg.set_input_files("#in-docx", AQUI / f"{nome}.docx"); pg.wait_for_timeout(500)
        assert pg.locator("[data-peso]").nth(0).input_value() == "3"
        pg.locator("[data-peso]").nth(0).fill("1"); pg.locator("[data-peso]").nth(0).blur()
        pg.fill("#c-gabtxt", "1 A;2 B;3 VF;5 A;6 C;8 A;9 B"); pg.click("#bt-gabtxt")
        pg.fill("#c-id", "PESOS"); pg.fill("#c-nv", "4"); pg.click("#bt-gerar")
        pg.wait_for_selector("#bt-zip", timeout=60000)
        g = gabarito(pg, "PESOS")
        assert g["formato"] == "provas-qr/1" and len(g["versoes"]) == 4
        for v in g["versoes"].values():
            vistos = {}
            for x in v["linhas"] + v["abertas"]:
                vistos[int(x["id"][1:])] = x["peso"]
            assert vistos == {i + 1: p or 1 for i, p in enumerate(PESOS)}, vistos
        with pg.expect_download() as d:
            pg.click("#bt-zip")
        z = zipfile.ZipFile(d.value.path())
        doc = zipfile.ZipFile(io.BytesIO(z.read("prova-PESOS-versao-1.docx"))).read("word/document.xml").decode()
        assert "(1,5)" in doc and "[0,5]" in doc, "o peso continua impresso"
        # rascunho antigo (sem pesoManual): peso 1 vira o lido; outro valor é mantido
        pg.evaluate("""() => { for (const k in localStorage) if (k.startsWith('pqr_rascunho_')) { const r = JSON.parse(localStorage[k]);
            r.mae.forEach((q, i) => { delete q.pesoManual; q.peso = i === 1 ? 4 : 1; }); localStorage[k] = JSON.stringify(r); } }""")
        pg.set_input_files("#in-docx", AQUI / f"{nome}.docx"); pg.wait_for_timeout(500)
        v = [float(x.input_value()) for x in pg.locator("[data-peso]").all()]
        assert v[1] == 4 and v[2] == 1.5, v
        assert not pg.erros, pg.erros
        print("ok", nome)
