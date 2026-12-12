#!/usr/bin/env python
"""Decupagem: mede o cinema dos outros pra voce fazer o seu.

    python decupa.py <arquivo|link do YouTube> [opcoes]

Sai uma ficha (json + markdown) e as folhas de contato. O que a ficha mede
nao se alucina: corte, ritmo, velocidade, luz, som. O que ela nao mede
(intencao, emocao, escola) e trabalho da leitura, que no banco e o leitor.mjs.
"""

import argparse
import hashlib
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# console do Windows fala cp1252 e engasga em titulo chines, japones ou
# qualquer coisa fora do latim. o arquivo sai certo, o terminal que nao le.
for _fl in (sys.stdout, sys.stderr):
    try:
        _fl.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

from motor import (fonte, video, som as msom, ficha as mficha,  # noqa: E402
                   contato)


def slug(s):
    """Nome de pasta ASCII. Titulo chines ou japones vira hash legivel,
    porque pasta com caractere fora do latim quebra ferramenta no meio do
    caminho (e o titulo de verdade fica na ficha, nao no caminho)."""
    limpo = re.sub(r"[^a-zA-Z0-9\s-]", "", s).strip().lower()
    limpo = re.sub(r"[\s_-]+", "-", limpo).strip("-")[:60]
    if len(limpo.replace("-", "")) < 4:
        return "video-" + hashlib.sha1(s.encode("utf-8")).hexdigest()[:10]
    return limpo


def main():
    ap = argparse.ArgumentParser(
        prog="decupa",
        description="Decupa um video: planos, ritmo, movimento, luz e som.")
    ap.add_argument("entrada", help="caminho do arquivo ou link do YouTube")
    ap.add_argument("-o", "--saida", default=None,
                    help="pasta de saida (padrao: fichas/<slug>)")
    ap.add_argument("--sem-som", action="store_true", help="pula a analise de audio")
    ap.add_argument("--sem-contato", action="store_true",
                    help="pula as folhas de contato")
    ap.add_argument("--min-plano", type=float, default=0.35,
                    help="duracao minima de plano em segundos (padrao 0.35)")
    ap.add_argument("--altura", type=int, default=720,
                    help="altura maxima ao baixar do YouTube (padrao 720)")
    ap.add_argument("--json", action="store_true",
                    help="imprime a ficha em json na saida padrao")
    args = ap.parse_args()

    t0 = time.time()
    caminho, titulo, origem = fonte.resolver(args.entrada, altura=args.altura)
    meta_probe = fonte.probe(caminho)
    print(f"[decupa] {titulo}", file=sys.stderr)
    print(f"[decupa] {meta_probe.get('w')}x{meta_probe.get('h')} "
          f"{meta_probe.get('container_fps')}fps {meta_probe.get('dur')}s "
          f"({origem})", file=sys.stderr)

    def prog(i, n):
        print(f"\r[decupa] varrendo {i}/{n} frames", end="", file=sys.stderr)

    v = video.varrer(caminho, progresso=prog)
    print(f"\r[decupa] varreu {v['n']} frames em {time.time() - t0:.0f}s",
          file=sys.stderr)

    cad = video.cadencia(v)
    eventos, lista = video.planos(v, min_dur=args.min_plano)
    lista = video.por_plano(v, lista, cad)
    dram = video.dramaturgia(v, lista)
    cortes = [p["ini"] for p in lista[1:]]

    som = {}
    if not args.sem_som and meta_probe.get("tem_audio"):
        try:
            som = msom.analisar(caminho, cortes=cortes, dur_video=v["dur"])
        except Exception as e:  # audio quebrado nao pode derrubar a ficha
            som = dict(tem_audio=False, erro=str(e))
    elif not meta_probe.get("tem_audio"):
        som = dict(tem_audio=False, erro="video sem faixa de audio")

    saida = args.saida or os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "fichas", slug(titulo))
    os.makedirs(saida, exist_ok=True)

    meta = dict(titulo=titulo, entrada=args.entrada, arquivo=os.path.basename(caminho),
                origem=origem, **{k: val for k, val in meta_probe.items()
                                  if k in ("codec", "bitrate_kbps", "tamanho_mb")})
    f = mficha.montar(meta, v, cad, eventos, lista, som, dram)

    with open(os.path.join(saida, "ficha.json"), "w", encoding="utf-8") as fh:
        json.dump(f, fh, ensure_ascii=False, indent=2)
    md = mficha.markdown(f)
    with open(os.path.join(saida, "ficha.md"), "w", encoding="utf-8") as fh:
        fh.write(md)

    if not args.sem_contato:
        n = contato.gerar(caminho, lista, eventos, os.path.join(saida, "contato"))
        print(f"[decupa] {len(n)} folhas de contato", file=sys.stderr)

    print(f"[decupa] pronto em {time.time() - t0:.0f}s -> {saida}", file=sys.stderr)
    if args.json:
        print(json.dumps(f, ensure_ascii=False))
    else:
        print(md)


if __name__ == "__main__":
    main()
