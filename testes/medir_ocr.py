"""Mede o OCR local do app em nomes escritos com fontes que imitam letra de mão (Windows).
Não substitui um piloto com letra real. python testes/medir_ocr.py"""
import random
from PIL import Image, ImageDraw, ImageFilter, ImageFont
import base64, io
import numpy as np
from navegador import app

rng = random.Random(1)
P = "Ana Bruno Carla Diego Eduarda Felipe Gabriela Henrique Isabela João Karina Lucas Mariana Natália Otávio Paula Rafael Sofia Tiago Vitória".split()
M = "Souza Lima Santos Oliveira Menezes Barreto Andrade Cardoso Nascimento Ferreira".split()
L = []
while len(L) < 40:
    n = f"{rng.choice(P)} {rng.choice(M)} {rng.choice(M)}"
    if n not in L:
        L.append(n)
with app() as pagina:
    pg = pagina()
    pg.evaluate("PQROcr.salvar({modo: 'local'})")
    print("fonte      n  top1 top3 alta alta_errada")
    for f in ["segoesc", "Inkfree", "segoepr", "LHANDW", "BRADHITC", "FREESCPT", "MISTRAL"]:
        r = [0] * 4
        for i, n in enumerate(L[:12]):
            im = Image.new("L", (448, 42), 225); d = ImageDraw.Draw(im)
            d.text((2, 18), "Nome:", font=ImageFont.truetype("arial.ttf", 14), fill=40); d.line((44, 36, 448, 36), fill=60)
            d.text((52, 6), n, font=ImageFont.truetype(f"C:/Windows/Fonts/{f}.ttf", 22), fill=50)
            im = im.rotate(rng.uniform(-1, 1), fillcolor=225).filter(ImageFilter.GaussianBlur(.6))
            a = np.clip(np.asarray(im) + np.random.default_rng(i).normal(0, 6, (42, 448)), 0, 255).astype("uint8")
            b = io.BytesIO(); Image.fromarray(a).convert("RGB").save(b, "JPEG", quality=60)
            s = pg.evaluate("async ([u, l]) => PQRAlunos.sugerir(l.map(nome => ({nome})), await PQROcr.ler(u))", ["data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode(), L])
            nomes = [x["aluno"]["nome"] for x in s["sugestoes"]]
            ok = nomes[:1] == [n]
            r[0] += ok; r[1] += n in nomes; r[2] += s["alta"]; r[3] += s["alta"] and not ok
        print(f"{f:10} 12  {r[0]:4} {r[1]:4} {r[2]:4} {r[3]:4}")
