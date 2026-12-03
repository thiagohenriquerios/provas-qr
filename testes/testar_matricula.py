"""Gera a folha com grade de matrícula pelo app, simula fotos e confere leitura, nome e CSV.
python testes/criar_docx_teste.py && python testes/testar_matricula.py"""
import io, random, tempfile, zipfile
from pathlib import Path
import cv2, numpy as np
from docx import Document
from navegador import app, gabarito

AQUI = Path(__file__).parent
TMP = Path(tempfile.mkdtemp())
rng = random.Random(5)
PX, BORDA = 12, 6.5


def grande(destino):
    d = Document()
    for n in range(1, 55):
        d.add_paragraph(f"{n}. Pergunta")
        for a in "abcde":
            d.add_paragraph(f"{a}) op {a}")
        d.add_paragraph("")
    d.save(destino)


def foto(png, gab, ver, mat, cen, extra=None):
    img = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_GRAYSCALE)
    tom = 110 if cen == "fraco" else 40
    def marca(x, y):
        cv2.circle(img, (int((x + BORDA) * PX + rng.uniform(-4, 4)), int((y + BORDA) * PX + rng.uniform(-4, 4))), int(1.9 * PX), tom, -1)
    esperado = []
    for ln in ver["linhas"]:
        k = rng.randrange(len(ln["opcoes"])); esperado.append([k]); marca(*ln["bolhas"][k])
    for d, ch in enumerate(mat):
        if ch != " ":
            marca(*gab["layout"]["matricula"]["colunas"][d][int(ch)])
    if extra:
        marca(*gab["layout"]["matricula"]["colunas"][extra[0]][extra[1]])
    h, w = img.shape
    fundo = np.full((h + 500, w + 500), 225, np.uint8); fundo[250:250 + h, 250:250 + w] = img; h, w = fundo.shape
    j = {"reto": 0, "persp": .06, "torto": .03, "fraco": .02, "sombra": .03}[cen]
    src = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    dst = src + np.float32([[rng.uniform(-j, j) * w, rng.uniform(-j, j) * h] for _ in range(4)])
    if cen == "torto":
        a = np.deg2rad(8); c = np.float32([w / 2, h / 2]); dst = (dst - c) @ np.float32([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]]).T + c
    o = cv2.warpPerspective(fundo, cv2.getPerspectiveTransform(src, np.float32(dst)), (w, h), borderValue=120).astype(np.float32)
    o = cv2.resize(o, None, fx=1800 / max(h, w), fy=1800 / max(h, w), interpolation=cv2.INTER_AREA)
    if cen == "sombra":
        o *= np.linspace(.5, 1.05, o.shape[1])[None, :]
    o = cv2.GaussianBlur(o * .82 + 25, (5, 5), 1) + np.random.default_rng(1).normal(0, 5, o.shape)
    f = TMP / "foto.jpg"; cv2.imwrite(str(f), np.clip(o, 0, 255).astype(np.uint8)); return f, esperado


def gerar(pg, docx, id_, gabtxt, dig):
    pg.click("[data-aba=criar]"); pg.set_input_files("#in-docx", docx); pg.wait_for_selector("#lista-q .q")
    pg.fill("#c-gabtxt", gabtxt); pg.click("#bt-gabtxt"); pg.fill("#c-id", id_); pg.fill("#c-nv", "2")
    if dig:
        pg.check("#c-mat"); pg.select_option("#c-matn", str(dig))
    pg.click("#bt-gerar"); pg.wait_for_selector("#bt-zip", timeout=60000)
    with pg.expect_download() as d:
        pg.click("#bt-zip")
    z = zipfile.ZipFile(d.value.path()); out = {}
    for v in "12":
        x = zipfile.ZipFile(io.BytesIO(z.read(f"prova-{id_}-versao-{v}.docx"))); out[v] = x.read("word/media/pqr_folha.png")
    (AQUI / "saida-web").mkdir(exist_ok=True)
    (AQUI / "saida-web" / f"{id_}.png").write_bytes(out["1"]); (AQUI / "saida-web" / f"{id_}.docx").write_bytes(z.read(f"prova-{id_}-versao-1.docx"))
    return gabarito(pg, id_), out


def ler(pg, f):
    pg.click("[data-aba=corrigir]"); pg.set_input_files("#in-foto", f)
    pg.wait_for_function("!document.querySelector('#tela-revisao').classList.contains('hide') || document.querySelector('#msg-inicio .err')")
    assert pg.is_visible("#tela-revisao"), pg.inner_text("#msg-inicio")
    return pg.evaluate("atual.estado.map(l => l.map((e, k) => e === 'x' ? k : -1).filter(k => k >= 0))")


with app() as pagina:
    pg = pagina(); grande(TMP / "g.docx")
    lidas = total = 0
    for docx, id_, txt, dig in [(AQUI / "prova-mae-teste.docx", "MAT", "1 B;2 AC;3 VFV;5 C", 11), (TMP / "g.docx", "GRANDE", ";".join(f"{i} A" for i in range(1, 55)), 12)]:
        gab, png = gerar(pg, docx, id_, txt, dig)
        assert gab["layout"]["matricula"]["digitos"] == dig
        for v in "12":
            for cen in ("reto", "persp", "torto", "fraco", "sombra"):
                mat = "".join(str(rng.randrange(10)) for _ in range(dig))
                f, esp = foto(png[v], gab, gab["versoes"][v], mat, cen)
                got = ler(pg, f); total += 1
                assert got == esp, (id_, v, cen, got, esp)
                assert pg.input_value("#rev-mat") == mat, (id_, v, cen, mat, pg.input_value("#rev-mat"))
                lidas += 1
                pg.click("#bt-descartar")
    print(f"matrículas lidas: {lidas}/{total}")

    # lista da turma -> nome
    gab = gabarito(pg, "MAT"); _, png = gerar(pg, AQUI / "prova-mae-teste.docx", "MAT", "1 B", 11); gab = gabarito(pg, "MAT")
    pg.click("[data-aba=turma]"); pg.select_option("#sel-prova-turma", "MAT")
    pg.click("text=Importar lista de alunos"); pg.fill("#lista-nome", "Macro")
    pg.fill("#lista-texto", "nome;matrícula\nAna Souza;20230001001\nBruno Lima;202300020\nCarla Reis;20230003003"); pg.click("#bt-lista")
    f, _ = foto(png["1"], gab, gab["versoes"]["1"], "20230001001", "reto"); ler(pg, f)
    assert pg.input_value("#rev-nome") == "Ana Souza" and "matrícula" in pg.inner_text("#rev-origem"); pg.click("#bt-salvar")
    f, _ = foto(png["2"], gab, gab["versoes"]["2"], "202300020  ", "torto"); ler(pg, f)   # mais curta que a grade
    assert pg.input_value("#rev-nome") == "Bruno Lima"; pg.click("#bt-salvar")
    f, _ = foto(png["1"], gab, gab["versoes"]["1"], "20230003003", "reto", extra=(5, 9)); ler(pg, f)   # dígito rasurado: só sugere
    assert pg.input_value("#rev-nome") == "" and pg.locator("[data-sug]").all_inner_texts() == ["Carla Reis"]
    pg.click("[data-sug]"); assert pg.input_value("#rev-mat") == "20230003003"; pg.click("#bt-descartar")
    f, _ = foto(png["1"], gab, gab["versoes"]["1"], "99999999999", "reto"); ler(pg, f); pg.click("#bt-salvar")
    pg.click("[data-aba=turma]")
    assert "faltam 1: Carla Reis" in pg.inner_text("#turma-resumo") and "1 folha(s) sem nome" in pg.inner_text("#turma-semnome")
    csv = pg.evaluate("csvTurma()").split("\r\n")
    assert csv[0].lstrip("\ufeff").startswith('"Nome";"Matrícula";"Versão";"Q1"') and csv[0].endswith('"Objetivas";"Discursivas";"Total"')
    assert csv[1].startswith('"Ana Souza";"20230001001"') and csv[2].startswith('"Bruno Lima";"202300020"'), csv

    # OCR local com fotos sem matrícula: só vale como sugestão
    pg.click("text=Sugerir o nome manuscrito"); pg.select_option("#sel-ocr", "local")
    t = pg.evaluate("""async () => { const c = document.createElement('canvas'); c.width = 448; c.height = 42; const x = c.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, 448, 42); x.fillStyle = '#222'; x.font = '24px Arial'; x.fillText('CARLA REIS', 60, 28);
        return PQROcr.ler(c.toDataURL('image/jpeg', .8)); }""")
    assert "CARLA" in t.upper(), t
    # sem a opção, o layout é o de sempre
    g2, _ = gerar(pagina(), AQUI / "prova-mae-teste.docx", "SEM", "1 B;2 AC;3 VFV;5 C", 0)
    assert "matricula" not in g2["layout"] and all(abs(v["altura"] - 95) < 25 for v in g2["versoes"].values())
    assert not pg.erros, pg.erros
    print("ok matrícula, lista, CSV e OCR local")
