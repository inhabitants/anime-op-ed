"""Varredura visual: uma passada pelo video alimenta planos, movimento e luz.

Decodificar e o custo dominante, entao tudo que e por frame sai daqui de uma vez.
Nada aqui interpreta: sao medidas. A leitura vem depois, fora do motor.
"""

from collections import deque

import cv2
import numpy as np

# largura de trabalho. 320 e o ponto onde Farneback fica rapido sem perder
# movimento de sujeito pequeno no quadro.
PROC_W = 320
# largura do mapa usado no matchTemplate (o teste que separa corte de whip pan)
NCC_W = 240

# abaixo disso o frame e duplicata do anterior (container 60fps segurando
# conteudo de 24fps, por exemplo)
DUP_THRESH = 0.05

# COERENCIA de movimento. Acima de AGITA_MIN o quadro se mexe de verdade;
# abaixo de EF_MIN o movimento nao leva a lugar nenhum. Os dois juntos = a
# imagem se debate parada, que e o defeito mais comum de video gerado e o
# que passou batido na primeira leva (a regua deu verde num take quebrado).
AGITA_MIN = 0.35
EF_MIN = 0.35

# divergencia do campo de fluxo acima da qual a camera esta mesmo avancando
# (ou recuando), e nao so tremendo. Mesmo limiar usado pra nomear o dolly.
DIV_MIN = 0.06


def _prep(frame, width):
    h = int(frame.shape[0] * width / frame.shape[1])
    return cv2.resize(frame, (width, h))


def varrer(path, progresso=None):
    """Le o video inteiro e devolve um dict de arrays, um valor por frame.

    Chaves por frame (indice 0 = primeiro par, entao len == n_frames - 1
    para as medidas de par, e n_frames para as medidas de frame unico).
    """
    # o RANSAC do estimateAffinePartial2D sorteia amostras. sem semente fixa
    # a mesma ficha sai diferente em duas rodadas, e ficha que muda sozinha
    # nao e medida, e chute.
    cv2.setRNGSeed(42)

    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        raise RuntimeError(f"nao consegui abrir o video: {path}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    W0 = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H0 = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 0

    # por frame
    lum, sat, temp, var_tex, sharp_c, sharp_e = [], [], [], [], [], []
    escuro, dolly, hue_conc, sat_alta = [], [], [], []
    # assinatura de LUGAR: onde a cena se passa, nao quanto ela se mexe.
    # E o que separa "oito lugares diferentes" de "um corredor repetido":
    # sem isso, os dois dao a mesma media de tudo e a regua chama de iguais.
    gist = []
    # por par de frames
    flow_mag, flow_p95, cam_x, cam_y, cam_mag, resid = [], [], [], [], [], []
    hcorr, ncc, rot, espalha = [], [], [], []
    # ponte: o ambiente de antes do evento e o mesmo de depois?
    # Compara por COR, nao por estrutura: numa cena de acao rapida o
    # casamento estrutural ja morreu em 0.1s, mas a paleta do lugar
    # sobrevive. Obstrucao e whip pan mantem a paleta. Corte troca ela.
    # duas larguras: a curta atravessa um whip pan, a longa atravessa um
    # pedestre passando colado na lente (que dura mais).
    # a XL atravessa uma obstrucao LONGA: o proprio figurino do sujeito
    # enchendo a lente pra mascarar uma troca de posicao de camera. Achado
    # num take contínuo de anime de acao, onde a capa toma o quadro inteiro
    # por meio segundo e as duas pontes curtas leram cinco cortes falsos.
    PONTE = max(2, int(round(fps * 0.12)))
    PONTE_L = max(3, int(round(fps * 0.34)))
    PONTE_XL = max(4, int(round(fps * 0.70)))
    buf = deque(maxlen=PONTE * 2 + 1)
    buf_l = deque(maxlen=PONTE_L * 2 + 1)
    buf_xl = deque(maxlen=PONTE_XL * 2 + 1)
    ponte, ponte_l, ponte_xl = {}, {}, {}

    prev_g = prev_n = prev_hist = prev_blocos = None
    _grade = None   # grade de coordenadas do dolly, criada no primeiro par
    i = 0
    while True:
        ok, fr = cap.read()
        if not ok:
            break

        sm = _prep(fr, PROC_W)
        g = cv2.cvtColor(sm, cv2.COLOR_BGR2GRAY)
        h, w = g.shape

        # --- luz e cor (frame unico) ---
        hsv = cv2.cvtColor(sm, cv2.COLOR_BGR2HSV)
        lum.append(float(g.mean()))
        sat.append(float(hsv[..., 1].mean()))
        # fracao do quadro com cor VIVA. A media esconde a peca que e cinza
        # com ilha de cor: claustro dessaturado com flores estourando da a
        # mesma media que um quadro morno inteiro, e as duas nao se parecem
        # em nada. O que descreve a primeira e "pouca area, muito saturada".
        sat_alta.append(float((hsv[..., 1] > 150).mean()))
        b, gr, r = sm[..., 0].mean(), sm[..., 1].mean(), sm[..., 2].mean()
        # >1 e quente (dominante vermelha), <1 e frio (dominante azul)
        temp.append(float(r / max(b, 1e-6)))
        var_tex.append(float(g.var()))
        # low-key nao e media baixa: e QUANTO do quadro esta no escuro. Uma
        # vela num quarto preto tem media parecida com um dia nublado.
        escuro.append(float((g < 60).mean()))
        # concentracao de matiz: a cena vive num tom so (dourado, azulado,
        # tratada em pos) ou espalha varias cores (pop, publicitaria)? sem
        # isso, um por-do-sol sepia e um comercial colorido saem iguais.
        hq = cv2.calcHist([hsv], [0], (hsv[..., 1] > 40).astype(np.uint8),
                          [36], [0, 180]).ravel()
        tot = hq.sum()
        if tot < g.size * 0.05:
            hue_conc.append(0.0)          # cena sem cor pra falar de matiz
        else:
            k_ = int(np.argmax(hq))
            viz = hq.take(range(k_ - 3, k_ + 4), mode="wrap").sum()
            hue_conc.append(float(viz / tot))

        # nitidez centro vs borda: proxy de desfoque de fundo e de paralaxe.
        # em plano fechado o fundo borra e essa razao sobe.
        lap = cv2.Laplacian(g, cv2.CV_64F)
        cy, cx, r_ = h // 2, w // 2, min(h, w) // 4
        sharp_c.append(float(lap[cy - r_:cy + r_, cx - r_:cx + r_].var()))
        mask = np.ones((h, w), bool)
        mask[cy - r_:cy + r_, cx - r_:cx + r_] = False
        sharp_e.append(float(lap[mask].var()))

        # ASSINATURA DE LUGAR: miniatura 8x8 (o esqueleto do enquadramento:
        # onde estao as massas claras e escuras) + a distribuicao de matiz.
        # Dois planos do mesmo corredor casam; a rua e o telhado nao.
        mini = cv2.resize(g, (8, 8)).astype(np.float64).ravel()
        mini = (mini - mini.mean()) / (mini.std() + 1e-6)
        gist.append(np.concatenate([mini, hq / max(tot, 1e-6) * 8.0]))

        # histograma HSV grosso, para a correlacao entre frames
        hs = cv2.cvtColor(cv2.resize(sm, (160, 90)), cv2.COLOR_BGR2HSV)
        hist = cv2.calcHist([hs], [0, 1], None, [32, 32], [0, 180, 0, 256])
        cv2.normalize(hist, hist)
        blocos = _blocos(hs)

        n = _prep(fr, NCC_W)
        n = cv2.cvtColor(n, cv2.COLOR_BGR2GRAY)

        if prev_g is not None:
            # --- movimento denso ---
            f = cv2.calcOpticalFlowFarneback(
                prev_g, g, None, 0.5, 3, 21, 3, 5, 1.2, 0)
            fx, fy = f[..., 0], f[..., 1]
            mag = np.hypot(fx, fy)
            gx, gy = float(np.median(fx)), float(np.median(fy))
            flow_mag.append(float(mag.mean()))
            flow_p95.append(float(np.percentile(mag, 95)))
            cam_x.append(gx)
            cam_y.append(gy)
            cam_mag.append(float(np.hypot(gx, gy)))
            # DOLLY: o campo de flow diverge do centro (dolly in / zoom in)
            # ou converge (dolly out)? A mediana global so pega translacao,
            # entao sem isso um dolly-in aparece como "o sujeito se mexeu".
            if _grade is None or _grade[0].shape != fx.shape:
                yy, xx = np.mgrid[0:fx.shape[0], 0:fx.shape[1]].astype(np.float64)
                yy = (yy - fx.shape[0] / 2) / (fx.shape[0] / 2)
                xx = (xx - fx.shape[1] / 2) / (fx.shape[1] / 2)
                r2 = xx * xx + yy * yy
                # fora do miolo: perto do centro o raio tende a zero e a
                # divisao explode, e e justamente ali que mora o sujeito
                _grade = (xx, yy, r2, r2 > 0.25)
            xx, yy, r2, fora = _grade
            # mediana, nao media: o sujeito grande no quadro nao pode votar
            dolly.append(float(np.median(
                ((fx - gx) * xx + (fy - gy) * yy)[fora] / r2[fora])))

            # o que sobra depois de tirar a camera E o dolly: o sujeito
            resid.append(float(np.hypot(fx - gx - dolly[-1] * xx,
                                        fy - gy - dolly[-1] * yy).mean()))

            hcorr.append(float(cv2.compareHist(prev_hist, hist, cv2.HISTCMP_CORREL)))

            # ESPALHAMENTO: a mudanca tomou o quadro inteiro ou so um lado?
            # Corte troca os 9 blocos de uma vez. Alguem passando colado na
            # lente troca 3 ou 4. E o que separa corte de obstrucao.
            trocou = sum(
                1 for a_, b_ in zip(prev_blocos, blocos)
                if cv2.compareHist(a_, b_, cv2.HISTCMP_CORREL) < 0.55)
            espalha.append(trocou / len(blocos))

            # --- o teste que separa CORTE de movimento violento ---
            # procura o miolo do frame anterior dentro do frame atual. se ele
            # esta la em algum lugar, a camera andou; se sumiu, cortou.
            # o blur leve iguala as condicoes: sem ele, um frame com motion
            # blur nunca casa com o vizinho nitido e todo pan vira "corte".
            ncc.append(_casa(prev_n, n))

            # rotacao (roll), so quando o rastreio por features fecha
            rot.append(_roll(prev_g, g))

        buf.append(hist)
        if len(buf) == buf.maxlen:
            ponte[i - PONTE] = float(
                cv2.compareHist(buf[0], buf[-1], cv2.HISTCMP_CORREL))
        buf_l.append(hist)
        if len(buf_l) == buf_l.maxlen:
            ponte_l[i - PONTE_L] = float(
                cv2.compareHist(buf_l[0], buf_l[-1], cv2.HISTCMP_CORREL))
        buf_xl.append(hist)
        if len(buf_xl) == buf_xl.maxlen:
            ponte_xl[i - PONTE_XL] = float(
                cv2.compareHist(buf_xl[0], buf_xl[-1], cv2.HISTCMP_CORREL))

        prev_g, prev_n, prev_hist, prev_blocos = g, n, hist, blocos
        i += 1
        if progresso and total and i % 200 == 0:
            progresso(i, total)

    cap.release()
    arr = lambda x: np.asarray(x, dtype=np.float64)
    faixa = range(max(1, i - 1))
    return dict(
        ponte=np.array([ponte.get(k, np.nan) for k in faixa]),
        ponte_l=np.array([ponte_l.get(k, np.nan) for k in faixa]),
        ponte_xl=np.array([ponte_xl.get(k, np.nan) for k in faixa]),
        fps=fps, w=W0, h=H0, n=i, dur=i / fps, proc_w=PROC_W,
        # px do original por passo de frame
        escala=W0 / PROC_W,
        lum=arr(lum), sat=arr(sat), temp=arr(temp), var_tex=arr(var_tex),
        sharp_c=arr(sharp_c), sharp_e=arr(sharp_e),
        flow_mag=arr(flow_mag), flow_p95=arr(flow_p95),
        cam_x=arr(cam_x), cam_y=arr(cam_y), cam_mag=arr(cam_mag),
        resid=arr(resid), hcorr=arr(hcorr), ncc=arr(ncc), rot=arr(rot),
        espalha=arr(espalha), escuro=arr(escuro), dolly=arr(dolly),
        hue_conc=arr(hue_conc), sat_alta=arr(sat_alta),
        gist=np.asarray(gist, dtype=np.float64),
    )


def _blocos(hsv, nx=3, ny=3):
    """Um histograma por bloco da grade 3x3. Diz ONDE o quadro mudou."""
    h, w = hsv.shape[:2]
    out = []
    for r in range(ny):
        for c in range(nx):
            sub = hsv[r * h // ny:(r + 1) * h // ny, c * w // nx:(c + 1) * w // nx]
            hh = cv2.calcHist([sub], [0, 1], None, [16, 16], [0, 180, 0, 256])
            cv2.normalize(hh, hh)
            out.append(hh)
    return out


def _casa(a, b):
    """O miolo de `a` ainda existe em `b`? 1.0 e casamento perfeito.

    O blur leve iguala as condicoes: sem ele um frame com motion blur nunca
    casa com o vizinho nitido, e todo pan viraria "corte".
    """
    a = cv2.GaussianBlur(a, (5, 5), 0)
    b = cv2.GaussianBlur(b, (5, 5), 0)
    hh, ww = a.shape
    tpl = a[int(hh * .2):int(hh * .8), int(ww * .2):int(ww * .8)]
    return float(cv2.matchTemplate(b, tpl, cv2.TM_CCOEFF_NORMED).max())


def _roll(a, b):
    """Rotacao em graus entre dois frames. 0.0 quando nao da pra estimar."""
    p0 = cv2.goodFeaturesToTrack(a, 300, 0.01, 8)
    if p0 is None or len(p0) < 25:
        return 0.0
    p1, st, _ = cv2.calcOpticalFlowPyrLK(a, b, p0, None, winSize=(21, 21), maxLevel=3)
    if p1 is None or st.sum() < 25:
        return 0.0
    src = p0[st.ravel() == 1].reshape(-1, 2)
    dst = p1[st.ravel() == 1].reshape(-1, 2)
    M, inl = cv2.estimateAffinePartial2D(src, dst, method=cv2.RANSAC,
                                         ransacReprojThreshold=2.0)
    if M is None or inl is None or inl.mean() < 0.5:
        return 0.0
    return float(np.degrees(np.arctan2(M[1, 0], M[0, 0])))


# --------------------------------------------------------------------------
# CADENCIA: quantos frames por segundo de conteudo NOVO existem dentro do
# container. Video de 60fps segurando animacao de 24 e o caso comum, e muda
# como voce le todo o resto.
# --------------------------------------------------------------------------

def cadencia(v):
    ativo = v["flow_mag"] > DUP_THRESH
    n_ativo = int(ativo.sum())
    if n_ativo == 0:
        return dict(cadencia_real=0.0, dup_pct=100.0, ativo=ativo, holds={})
    dur = len(v["flow_mag"]) / v["fps"]
    idx = np.flatnonzero(ativo)
    passos = np.diff(idx)
    vals, cnt = np.unique(passos, return_counts=True)
    holds = {int(k): int(c) for k, c in sorted(zip(vals, cnt), key=lambda x: -x[1])[:5]}
    return dict(
        cadencia_real=round(n_ativo / dur, 1),
        dup_pct=round((1 - n_ativo / len(ativo)) * 100, 1),
        container_fps=round(v["fps"], 1),
        holds=holds,
        regular=bool(len(vals) <= 2),
        ativo=ativo,
    )


# --------------------------------------------------------------------------
# PLANOS: onde corta de verdade, e onde so parece que cortou.
# --------------------------------------------------------------------------

# Limiar ABSOLUTO nao funciona: numa cena de acao com motion blur o
# casamento vive baixo, e todo pan vira "corte". O que denuncia corte e a
# QUEDA em relacao ao que aquele plano vinha entregando.
QUEDA_SUSPEITA = 0.30    # abaixo disso nem vira candidato
CONF_CORTE = 0.55        # acima disso entra na decupagem como corte
CONF_SUSPEITA = 0.42     # zona cinza: entra na ficha para o olho conferir
NCC_TETO = 0.72          # acima disso a cena claramente continua
PONTE_MESMO_LUGAR = 0.72  # a paleta atravessou o evento: nao trocou de cena
JANELA_BASE = 45         # ~1.5s a 30fps de historico para o baseline
OBSTRUIDO = 0.40         # quadro sem textura: obstruido ou estourado


def _em(x, k):
    """Valor de x em k, tolerando NaN e borda. Devolve 0.0 quando nao ha dado."""
    if k < 0 or k >= len(x) or np.isnan(x[k]):
        return 0.0
    return float(x[k])


def _baseline(x, k, janela=JANELA_BASE):
    """Nivel de casamento que este trecho vinha entregando, ignorando o evento."""
    ini = max(0, k - janela)
    antes = x[ini:max(ini + 1, k - 2)]
    depois = x[min(len(x) - 1, k + 3):min(len(x), k + janela)]
    viz = np.concatenate([antes, depois]) if len(depois) else antes
    if len(viz) < 5:
        return float(np.median(x))
    return float(np.percentile(viz, 60))


def planos(v, min_dur=0.35):
    """Classifica cada quebra em CORTE, WIPE (transicao mascarada) ou ROLL.

    Retorna (lista de eventos, lista de planos).
    """
    fps = v["fps"]
    ncc, hcorr = v["ncc"], v["hcorr"]
    var, rot = v["var_tex"], v["rot"]
    ponte, ponte_l, ponte_xl = v["ponte"], v["ponte_l"], v["ponte_xl"]
    var_med = float(np.median(var)) or 1.0
    hue = v["hue_conc"]
    hue_med = float(np.median(hue))

    # candidatos: minimos locais de casamento
    from scipy.signal import argrelmin
    cand = set(argrelmin(ncc, order=3)[0].tolist())
    cand |= {int(i) for i in np.flatnonzero(ncc < 0.35)}
    cand = sorted(i for i in cand if 1 <= i < len(ncc) - 1)

    eventos = []
    for k in cand:
        base = _baseline(ncc, k)
        queda = (base - ncc[k]) / max(base, 0.08)
        if queda < QUEDA_SUSPEITA or ncc[k] > NCC_TETO:
            continue

        # A PONTE: o frame de antes do evento ainda casa com o de depois?
        # Se casa, quem interrompeu foi um obstaculo ou um giro, e a cena
        # nunca trocou. Se nao casa, cortou.
        p = _em(ponte, k)
        pl = _em(ponte_l, k)
        pxl = _em(ponte_xl, k)
        atravessa = bool(p > PONTE_MESMO_LUGAR or pl > PONTE_MESMO_LUGAR)

        # Obstrucao e um VALE, nao um degrau: a textura cai e VOLTA quando o
        # obstaculo passa. Se ela cai e fica caida, o que veio foi um plano
        # liso de verdade (ceu, parede, close chapado), e isso e corte.
        # Sem essa distincao, todo corte para um plano sem textura some.
        meio = float(var[max(0, k - 2):k + 3].min())
        antes = float(np.median(var[max(0, k - 9):max(1, k - 2)]))
        depois = float(np.median(var[min(len(var) - 1, k + 3):k + 10])) \
            if k + 4 < len(var) else antes
        obstruido = (meio < OBSTRUIDO * var_med
                     and antes > 0.60 * var_med
                     and depois > 0.60 * var_med
                     and meio < 0.50 * min(antes, depois))
        # OBSTRUCAO LONGA: uma coisa so toma o quadro inteiro por meio
        # segundo (a capa do sujeito passando colada na lente) e a cena
        # volta depois, noutra posicao de camera. E wipe deliberado, nao
        # corte. So vale com as DUAS provas juntas: o quadro ficou chapado
        # (textura despenca e uma cor domina) E a paleta de antes reaparece
        # no fim da janela larga. So a ponte larga viraria campo/contracampo
        # da mesma cena em "wipe", que e o erro oposto.
        jan = max(3, int(round(fps * 0.5)))
        a, b = max(0, k - jan), min(len(var), k + jan + 1)
        chapado = bool(
            float(var[a:b].min()) < OBSTRUIDO * var_med
            and float(np.max(hue[a:min(b, len(hue))])) > max(0.80, hue_med * 1.25))
        obstrucao_longa = bool(chapado and pxl > PONTE_MESMO_LUGAR)

        # roll forte no mesmo instante explica a perda de casamento
        roll = float(np.abs(rot[max(0, k - 2):k + 3]).max())

        # o evento pode espalhar em 1 ou 2 frames, entao vale o maximo da janela
        esp = float(v["espalha"][max(0, k - 1):k + 2].max())
        pmax = max(p, pl)

        # Confianca de que ali trocou de cena. Quatro sinais independentes,
        # nenhum decisivo sozinho. Detector binario nao sobrevive a material
        # de acao: aqui o numero sai continuo e a zona cinza vai pro olho.
        conf = (0.40 * min(queda / 0.80, 1.0)
                + 0.25 * (1.0 - min(pmax, 1.0))
                + 0.20 * esp
                + 0.15 * (1.0 - min(ncc[k] / 0.70, 1.0)))
        conf = round(float(min(max(conf, 0.0), 1.0)), 3)

        if obstrucao_longa:
            tipo, nota = "wipe", ("uma coisa tomou o quadro e a cena voltou: "
                                  "troca de posicao de camera sem cortar")
        elif obstruido or (esp < 0.34 and pmax > 0.80):
            tipo, nota = "wipe", "transicao mascarada: entrou obstaculo no quadro"
        elif roll > 2.5 and pmax > PONTE_MESMO_LUGAR:
            tipo, nota = "roll", "a camera girou, a cena continua"
        elif conf >= CONF_CORTE:
            tipo, nota = "corte", "corte duro"
        elif conf >= CONF_SUSPEITA:
            tipo, nota = "suspeita", "quebra na fronteira, confira a folha de contato"
        else:
            tipo, nota = "movimento", "movimento violento, a cena volta a casar"

        eventos.append(dict(t=round(k / fps, 2), tipo=tipo, nota=nota,
                            confianca=conf,
                            ncc=round(float(ncc[k]), 3),
                            hcorr=round(float(hcorr[k]), 3),
                            ponte=round(p, 3), ponte_l=round(pl, 3),
                            ponte_xl=round(pxl, 3),
                            espalha=round(esp, 2),
                            queda=round(float(queda), 2),
                            roll=round(roll, 2), _k=k))

    eventos = _mais_forte_da_rajada(eventos, max(3, int(min_dur * fps * 0.5)))
    cortes = [(e["t"], e["confianca"]) for e in eventos if e["tipo"] == "corte"]
    bordas = _bordas(cortes, v["dur"], min_dur)
    lista = [dict(n=i + 1, ini=round(a, 2), fim=round(b, 2), dur=round(b - a, 2))
             for i, (a, b) in enumerate(zip(bordas[:-1], bordas[1:]))]
    return eventos, lista


def _mais_forte_da_rajada(eventos, janela):
    """Numa rajada de quebras coladas, fica a de maior confianca, nao a primeira.

    Antes valia a primeira, e ela calava as vizinhas pela janela inteira. Em
    material de acao a camera da um tranco fraco logo antes de cortar: o
    tranco entrava como "movimento" e o corte de verdade, oito quadros
    depois, nem chegava a ser avaliado. Achado num anime de um tom so, onde
    um corte com casamento 0.29 e 89% do quadro trocado sumiu atras de um
    tranco de casamento 0.66.
    """
    ficam = []
    for e in sorted(eventos, key=lambda e: (-e["confianca"], e["_k"])):
        if all(abs(e["_k"] - f["_k"]) >= janela for f in ficam):
            ficam.append(e)
    ficam.sort(key=lambda e: e["_k"])
    for e in ficam:
        e.pop("_k")
    return ficam


def _bordas(cortes, dur, min_dur):
    """Funde plano curto demais no vizinho, inclusive o primeiro e o ultimo.

    `cortes` e uma lista de (t, confianca). O plano mais curto se resolve
    primeiro, e dele sai a borda MAIS FRACA. Antes saia a da direita, por
    posicao: com tres cortes colados a cascata apagava o mais forte e
    deixava dois falsos (um clarao e um sabre subindo, num clipe medido).
    As pontas do video nunca saem.
    """
    b = [(0.0, float("inf"))] + sorted(cortes) + [(round(dur, 2), float("inf"))]
    while len(b) > 2:
        curto = min(range(len(b) - 1), key=lambda i: b[i + 1][0] - b[i][0])
        if b[curto + 1][0] - b[curto][0] >= min_dur:
            break
        # a borda mais fraca do plano curto; empate fica com a da direita
        sai = curto if b[curto][1] < b[curto + 1][1] else curto + 1
        if b[sai][1] == float("inf"):
            sai = curto if sai == curto + 1 else curto + 1
        if b[sai][1] == float("inf"):
            # plano unico mais curto que o minimo: nao ha corte pra tirar
            break
        b.pop(sai)
    return [t for t, _ in b]


# --------------------------------------------------------------------------
# Agregacao por plano: movimento, luz e cor viram uma linha por plano.
# --------------------------------------------------------------------------

def por_plano(v, lista, cad):
    """Preenche cada plano com as medidas de movimento, luz e cor."""
    fps, esc = v["fps"], v["escala"]
    # velocidade vira px/s usando a cadencia REAL, nao o fps do container
    passos_s = cad["cadencia_real"] or fps
    ativo = cad["ativo"]
    t_par = np.arange(len(v["flow_mag"])) / fps
    t_fr = np.arange(v["n"]) / fps
    W0 = v["w"]

    for p in lista:
        m = (t_par >= p["ini"]) & (t_par < p["fim"]) & ativo
        mf = (t_fr >= p["ini"]) & (t_fr < p["fim"])
        if m.sum() < 2:
            m = (t_par >= p["ini"]) & (t_par < p["fim"])
        if m.sum() == 0 or mf.sum() == 0:
            continue

        vel = lambda a: float(np.median(a[m]) * esc * passos_s)
        # dolly fica SEPARADO da translacao, nao somado. Paralaxe lateral com
        # profundidade produz a mesma divergencia que um dolly de verdade, e
        # somar os dois inventaria um numero que nao da pra defender.
        dolly_med = float(np.median(v["dolly"][m]))
        dolly_px = abs(dolly_med) * esc * passos_s
        camera_px = vel(v["cam_mag"])
        p["mov"] = dict(
            total_px_s=round(vel(v["flow_mag"])),
            camera_px_s=round(camera_px),
            sujeito_px_s=round(vel(v["resid"])),
            total_pct_s=round(vel(v["flow_mag"]) / W0 * 100, 1),
            camera_pct_s=round(camera_px / W0 * 100, 1),
            dolly_pct_s=round(dolly_px / W0 * 100, 1),
            sujeito_pct_s=round(vel(v["resid"]) / W0 * 100, 1),
            pico_pct_s=round(float(v["flow_mag"][m].max()) * esc * passos_s / W0 * 100, 1),
            roll_graus=round(float(np.abs(v["rot"][m]).sum()), 1),
            dolly=_dolly(dolly_med * passos_s),
            direcao=_direcao(v["cam_x"][m], v["cam_y"][m]),
        )
        cam = max(p["mov"]["camera_px_s"], 1)
        p["mov"]["razao_sujeito_camera"] = round(p["mov"]["sujeito_px_s"] / cam, 2)

        # COERENCIA: o quadro se mexe e CHEGA em algum lugar, ou se debate
        # parado? caminho e a soma dos passos, liquido e o deslocamento de
        # ponta a ponta. Quando um e alto e o outro e quase zero, a imagem
        # se agita sem progredir: e a assinatura do vídeo gerado em que a
        # pessoa "finge subir sem sair do lugar". Medido num take real: o
        # plano que o dono apontou como quebrado deu eficiencia 0.08.
        caminho = float(np.sum(np.hypot(v["cam_x"][m], v["cam_y"][m])))
        liquido = float(np.hypot(np.sum(v["cam_x"][m]), np.sum(v["cam_y"][m])))
        agita = float(np.mean(v["flow_mag"][m]))
        ef = liquido / caminho if caminho > 1e-6 else 1.0
        p["mov"]["agitacao"] = round(agita, 2)
        p["mov"]["eficiencia"] = round(ef, 2)
        p["mov"]["se_debate_parado"] = bool(agita > AGITA_MIN and ef < EF_MIN)

        # EVENTO: dentro do plano, alguma coisa ACONTECE ou o movimento e um
        # plato? Manobra (subir num muro, grind, salto) e um pico isolado;
        # deslocar em linha reta e constante. A media de velocidade e a
        # mesma nos dois casos, e era so ela que a ficha enxergava.
        fm = v["flow_mag"][m]
        base = float(np.median(fm))
        p["mov"]["pico_sobre_base"] = round(
            float(np.percentile(fm, 95)) / base, 2) if base > 1e-6 else 0.0
        p["mov"]["eventos"] = _eventos(fm, base, passos_s)

        # PERSPECTIVA: a camera ATRAVESSA o mundo ou foge dele? Quando ela
        # avanca, o campo diverge do ponto de fuga e o cenario se abre por
        # cima de quem ve: e o que faz o lugar existir em vez de ser papel
        # de parede deslizando. Medido num take proprio: a camera recuava
        # 93% do tempo, o sujeito encolhia e o mundo se fechava. A velocidade
        # media era a mesma da referencia, que avanca 63% do tempo.
        dv = v["dolly"][m]
        av = float((dv > DIV_MIN).mean()) * 100
        re = float((dv < -DIV_MIN).mean()) * 100
        p["mov"]["avanco_pct"] = round(av, 1)
        p["mov"]["recuo_pct"] = round(re, 1)
        p["mov"]["perspectiva"] = (
            "atravessa o mundo (o cenario se abre)" if av >= 45 else
            "recua do mundo (o cenario se fecha)" if re >= 45 else
            "passa de lado (o cenario desliza)")

        # DENSIDADE DE MUNDO nao mora aqui. Tentei contar ilhas de fluxo
        # residual e a medida MENTE: fluxo residual nao separa "coisa que se
        # move sozinha" de "coisa parada em profundidade diferente". Num
        # corredor vazio cada pilastra vira uma ilha, e a contagem deu MAIS
        # corpos no corredor vazio (3.0) que numa rua com pedestres, moto,
        # carros e um bicho (2.0). Sem camera parada nao ha como. A pergunta
        # e de quem olha em vez de medir.
        p["_gist"] = np.median(v["gist"][mf], axis=0)

        sc, se = float(np.median(v["sharp_c"][mf])), float(np.median(v["sharp_e"][mf]))
        p["luz"] = dict(
            lum=round(float(np.median(v["lum"][mf])), 1),
            escuro_pct=round(float(np.median(v["escuro"][mf])) * 100, 1),
            hue_conc=round(float(np.median(v["hue_conc"][mf])), 2),
            contraste=round(float(np.std(v["lum"][mf])), 1),
            sat=round(float(np.median(v["sat"][mf])), 1),
            cor_viva_pct=round(float(np.median(v["sat_alta"][mf])) * 100, 1),
            temp=round(float(np.median(v["temp"][mf])), 3),
            foco_centro_borda=round(sc / max(se, 1e-6), 2),
        )
        p["escala_plano"] = _escala(p["luz"]["foco_centro_borda"],
                                    p["mov"]["razao_sujeito_camera"])
    return lista


def _eventos(fm, base, passos_s):
    """Quantos picos ISOLADOS de movimento o plano tem.

    Pico e o que passa de 2x o chao do proprio plano e volta. Dois picos
    colados contam como um: o que interessa e quantas VEZES algo acontece,
    nao quantos frames o algo dura.
    """
    if base <= 1e-6 or len(fm) < 4:
        return 0
    alto = fm > base * 2.0
    # junta picos separados por menos de 1/4 de segundo
    folga = max(1, int(round(passos_s * 0.25)))
    n, vazio = 0, folga + 1
    for a in alto:
        if a:
            if vazio > folga:
                n += 1
            vazio = 0
        else:
            vazio += 1
    return n


# --------------------------------------------------------------------------
# DRAMATURGIA: o que a peca faz ao LONGO do tempo. Tudo acima e media dentro
# de um plano, e media apaga variedade: oito lugares com um evento cada e um
# corredor repetido quinze vezes produzem os mesmos numeros. Aqui se pergunta
# outra coisa: muda? chega em algum lugar? termina, ou so para?
# --------------------------------------------------------------------------

# distancia de gist acima da qual dois planos sao LUGARES diferentes.
# calibrada nos planos do skate de referencia (rua, muro, cano, telhado,
# estacionamento, portal) contra os planos de um take de corredor unico.
LUGAR_NOVO = 3.2


def dramaturgia(v, lista):
    """Progressao, variedade e finalizacao. Le a peca inteira, nao o plano."""
    d = dict(lugares=1, planos=len(lista), repete_lugar=False,
             eventos_total=0, eventos_por_min=0.0, planos_com_evento=0,
             finaliza=False, fim="")

    if not lista:
        return d

    # --- LUGARES: agrupa planos cuja assinatura casa. Plano que volta pro
    # mesmo lugar nao conta de novo (o campo/contracampo e um lugar so).
    gists = [p.get("_gist") for p in lista]
    centros = []
    for i, g in enumerate(gists):
        if g is None:
            continue
        achou = next((k for k, c in enumerate(centros)
                      if float(np.linalg.norm(g - c)) < LUGAR_NOVO), None)
        if achou is None:
            centros.append(g)
            lista[i]["lugar"] = len(centros)
        else:
            lista[i]["lugar"] = achou + 1
    d["lugares"] = max(1, len(centros))
    d["repete_lugar"] = d["lugares"] < len(lista)

    # --- EVENTOS: quantas vezes algo acontece na peca inteira
    evs = [p.get("mov", {}).get("eventos", 0) for p in lista]
    d["eventos_total"] = int(sum(evs))
    d["planos_com_evento"] = int(sum(1 for e in evs if e > 0))
    dur = max(sum(p["dur"] for p in lista), 1e-6)
    d["eventos_por_min"] = round(d["eventos_total"] / dur * 60, 1)

    # --- PERSPECTIVA da peca inteira: ela atravessa o mundo ou foge dele
    av = [p.get("mov", {}).get("avanco_pct", 0.0) for p in lista]
    re = [p.get("mov", {}).get("recuo_pct", 0.0) for p in lista]
    d["avanco_pct"] = round(float(np.mean(av)), 1) if av else 0.0
    d["recuo_pct"] = round(float(np.mean(re)), 1) if re else 0.0
    d["perspectiva"] = (
        "atravessa o mundo: o cenario se abre em perspectiva"
        if d["avanco_pct"] >= 45 else
        "recua do mundo: o cenario se fecha e o sujeito encolhe"
        if d["recuo_pct"] >= 45 else
        "passa de lado: o cenario desliza como painel de fundo")

    # --- FINALIZACAO: o ultimo plano quebra o padrao, ou o video so para?
    # Fim de verdade muda alguma coisa: segura mais tempo, troca a escala,
    # freia o movimento. Quando nada disso acontece, acabou o cronometro.
    if len(lista) >= 3:
        ult, resto = lista[-1], lista[:-1]
        med_dur = float(np.median([p["dur"] for p in resto]))
        med_mov = float(np.median([p.get("mov", {}).get("total_pct_s", 0)
                                   for p in resto]))
        mov_u = ult.get("mov", {}).get("total_pct_s", 0)
        marcas = []
        if ult["dur"] > med_dur * 1.4:
            marcas.append("segura mais tempo")
        if med_mov > 1 and mov_u < med_mov * 0.6:
            marcas.append("freia o movimento")
        if ult.get("escala_plano") != resto[-1].get("escala_plano"):
            marcas.append("troca a escala")
        if ult.get("lugar") and ult["lugar"] not in [p.get("lugar") for p in resto]:
            marcas.append("chega num lugar novo")
        d["finaliza"] = len(marcas) >= 2
        d["fim"] = ", ".join(marcas) if marcas else "so para quando acaba o tempo"
    else:
        d["fim"] = "plano unico: nao ha fim construido"

    for p in lista:
        p.pop("_gist", None)
    return d


def _dolly(v):
    """Divergencia do flow por segundo. Positivo abre, negativo fecha."""
    if abs(v) < 0.06:
        return "sem dolly"
    forca = "lento" if abs(v) < 0.25 else "rapido"
    return f"dolly in {forca}" if v > 0 else f"dolly out {forca}"


def _direcao(dx, dy):
    mag = np.hypot(dx, dy)
    m = mag > np.percentile(mag, 60)
    if m.sum() < 3:
        return "estatica"
    ang = (np.degrees(np.arctan2(dy[m].sum(), dx[m].sum())) + 360) % 360
    nomes = ["direita", "baixo-direita", "baixo", "baixo-esquerda",
             "esquerda", "cima-esquerda", "cima", "cima-direita"]
    return nomes[int(((ang + 22.5) % 360) // 45)]


def _escala(foco, razao):
    """Proxy de tamanho de plano. Fundo borrado e paralaxe alta = fechado."""
    if foco > 2.4 and razao > 1.8:
        return "fechado (fundo borra, paralaxe alta)"
    if foco < 1.2 and razao < 0.8:
        return "aberto (tudo em foco, camera manda)"
    return "medio"
