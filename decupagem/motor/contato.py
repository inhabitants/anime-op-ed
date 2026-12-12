"""Folhas de contato: o que a maquina mediu, o olho confere.

Tres saidas. `planos.jpg` mostra um frame por plano (a decupagem inteira numa
imagem). `plano-NN.jpg` abre um plano em 6 frames (o movimento por dentro).
`quebra-XX.jpg` mostra os frames colados na quebra, que e como se prova se
cortou de verdade ou se alguem passou na frente da lente.
"""

import os
import cv2
import numpy as np


def _pegar(cap, t, fps, largura):
    cap.set(cv2.CAP_PROP_POS_FRAMES, max(0, int(round(t * fps))))
    ok, fr = cap.read()
    if not ok:
        return None
    h = int(fr.shape[0] * largura / fr.shape[1])
    return cv2.resize(fr, (largura, h))


def _mosaico(frames, cols, pad=4, cor=(255, 255, 255)):
    frames = [f for f in frames if f is not None]
    if not frames:
        return None
    h, w = frames[0].shape[:2]
    linhas = (len(frames) + cols - 1) // cols
    tela = np.full((linhas * (h + pad) - pad, cols * (w + pad) - pad, 3),
                   cor, np.uint8)
    for i, f in enumerate(frames):
        r, c = divmod(i, cols)
        tela[r * (h + pad):r * (h + pad) + h, c * (w + pad):c * (w + pad) + w] = f
    return tela


def _selo(img, texto):
    cv2.rectangle(img, (0, 0), (len(texto) * 11 + 14, 30), (0, 0, 0), -1)
    cv2.putText(img, texto, (7, 21), cv2.FONT_HERSHEY_SIMPLEX, 0.62,
                (0, 235, 255), 2, cv2.LINE_AA)
    return img


def gerar(path, lista, eventos, saida, largura=440, por_plano=6, max_planos=24):
    """Escreve as folhas de contato. Devolve a lista de arquivos criados."""
    os.makedirs(saida, exist_ok=True)
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    feitos = []

    # 1. a decupagem inteira: um frame por plano
    capas = []
    for p in lista:
        f = _pegar(cap, p["ini"] + p["dur"] * 0.4, fps, largura)
        if f is not None:
            capas.append(_selo(f, f"{p['n']}  {p['ini']}s a {p['fim']}s  ({p['dur']}s)"))
    mos = _mosaico(capas, cols=4)
    if mos is not None:
        alvo = os.path.join(saida, "planos.jpg")
        cv2.imwrite(alvo, mos, [cv2.IMWRITE_JPEG_QUALITY, 88])
        feitos.append(alvo)

    # 2. por dentro de cada plano
    for p in lista[:max_planos]:
        ts = np.linspace(p["ini"], max(p["ini"], p["fim"] - 0.03), por_plano)
        fr = [_pegar(cap, t, fps, largura) for t in ts]
        fr = [_selo(f, f"{round(t, 2)}s") for f, t in zip(fr, ts) if f is not None]
        mos = _mosaico(fr, cols=3)
        if mos is not None:
            alvo = os.path.join(saida, f"plano-{p['n']:02d}.jpg")
            cv2.imwrite(alvo, mos, [cv2.IMWRITE_JPEG_QUALITY, 85])
            feitos.append(alvo)

    # 3. a prova de cada quebra: 6 frames colados em volta
    for e in eventos[:20]:
        t = e["t"]
        ts = [t + k / fps for k in (-3, -2, -1, 0, 1, 2)]
        fr = [_pegar(cap, max(0, x), fps, 300) for x in ts]
        fr = [f for f in fr if f is not None]
        mos = _mosaico(fr, cols=6, cor=(0, 0, 220))
        if mos is not None:
            mos = _selo(mos, f"{t}s  {e['tipo']}  ncc {e['ncc']}")
            alvo = os.path.join(saida, f"quebra-{str(t).replace('.', '_')}-{e['tipo']}.jpg")
            cv2.imwrite(alvo, mos, [cv2.IMWRITE_JPEG_QUALITY, 85])
            feitos.append(alvo)

    cap.release()
    return feitos
