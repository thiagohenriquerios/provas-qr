"""Apoio aos testes que rodam o app num navegador de verdade (Playwright).

pip install playwright ; usa o Edge/Chrome já instalado (PQR_CANAL=msedge|chrome) ou, com PQR_CANAL vazio, o Chromium do Playwright.
"""
import functools, http.server, os, threading
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).resolve().parent.parent


class _Mudo(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


@contextmanager
def app(**contexto):
    """Entrega (novo_contexto, url). Cada contexto é um 'aparelho' com localStorage próprio."""
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(_Mudo, directory=str(RAIZ / "app")))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        nav = p.chromium.launch(channel=os.environ.get("PQR_CANAL", "msedge") or None)
        def pagina(url_extra=""):
            pg = nav.new_context(accept_downloads=True).new_page()
            pg.erros = []
            pg.on("pageerror", lambda e: pg.erros.append(str(e)))
            pg.on("dialog", lambda d: d.accept())
            pg.goto(f"http://127.0.0.1:{srv.server_port}/{url_extra}")
            return pg
        try:
            yield pagina
        finally:
            nav.close(); srv.shutdown()


def gabarito(pg, id_):
    return pg.evaluate("id => JSON.parse(localStorage.pqr_gabaritos)[id]", id_)
