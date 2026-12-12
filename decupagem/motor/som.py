"""Som: energia, silencio, impacto, andamento, e o corte caindo na batida.

A pergunta que interessa nao e "tem musica?", e "o corte obedece ao som?".
Clipe musical corta na batida. Luta corta no impacto. Cena triste deixa o
silencio durar. Isso da pra medir.
"""

import subprocess
import tempfile
import os
import numpy as np
from scipy.io import wavfile
from scipy import signal, ndimage

SR = 22050
HOP = 512  # ~23ms por quadro de analise


def extrair(path_video):
    """Puxa o audio pra wav mono. Devolve None quando o video e mudo."""
    wav = os.path.join(tempfile.mkdtemp(prefix="decupa_"), "a.wav")
    r = subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", path_video,
         "-vn", "-ac", "1", "-ar", str(SR), "-f", "wav", wav],
        capture_output=True)
    if r.returncode != 0 or not os.path.exists(wav) or os.path.getsize(wav) < 1000:
        return None
    return wav


def analisar(path_video, cortes=None, dur_video=None):
    wav = extrair(path_video)
    if not wav:
        return dict(tem_audio=False)

    sr, x = wavfile.read(wav)
    if x.ndim > 1:
        x = x.mean(axis=1)
    x = x.astype(np.float64)
    x /= (np.abs(x).max() or 1.0)
    dur = len(x) / sr

    # --- envelope de energia ---
    f, t, Z = signal.stft(x, sr, nperseg=2048, noverlap=2048 - HOP)
    S = np.abs(Z)
    rms = np.sqrt((S ** 2).sum(axis=0))
    rms /= (rms.max() or 1.0)

    # --- onsets: SuperFlux na banda percussiva ---
    t, flux = _superflux(f, t, S, banda=(30, 250))
    onsets, forca = _picos(t, flux)
    # Forca RELATIVA ao volume do trecho. Uma peca que abre com narracao
    # baixa e so depois entra a musica concentra TODO impacto na segunda
    # metade: medido num clipe, os primeiros 120s ficavam com zero impacto
    # forte e o teste de sincronia media so o fim do video. Normalizar pela
    # densidade de onset (o que eu tentei antes) inverte o sentido e faz
    # "forte" virar "isolado num trecho quieto"; pelo RMS local, nao.
    if len(onsets):
        vol = ndimage.uniform_filter1d(rms, size=_janela(t, 8.0)) + 1e-3
        forca = forca / np.interp(onsets, t, vol)

    # --- a grade da batida (periodo E fase) ---
    per, fase, nitidez = _beat_grid(t, flux)
    bpm = round(60.0 / per, 1) if per else None
    conf = round(min(max((nitidez - 1.0) / 0.8, 0.0), 1.0), 2)

    # --- silencio e dinamica ---
    lim = 0.06
    quieto = rms < lim
    trechos = _trechos(quieto, t, minimo=0.35)

    out = dict(
        tem_audio=True,
        dur=round(dur, 2),
        bpm=bpm, bpm_confianca=conf,
        onsets=len(onsets),
        onsets_por_s=round(len(onsets) / dur, 2),
        rms_medio=round(float(rms.mean()), 3),
        dinamica=round(float(np.percentile(rms, 95) - np.percentile(rms, 20)), 3),
        silencio_pct=round(float(quieto.mean()) * 100, 1),
        silencios=[dict(ini=round(a, 2), fim=round(b, 2)) for a, b in trechos][:12],
        impactos=sorted(round(float(x_), 2) for x_ in onsets[np.argsort(-forca)][:15]),
    )

    if cortes:
        out["sincronia"] = _sincronia(cortes, onsets, dur, bpm)
        # NA GRADE DA BATIDA. Um clipe cortado no tempo cai na grade, e nao
        # necessariamente em cima de um ataque detectavel: a batida pode ser
        # implicita. Sem este teste, montagem musical passa batida.
        # Gate baixo de proposito. Nitidez alta quer dizer "uma fase se
        # destaca"; four-on-the-floor tem kick em TODO tempo, entao nenhuma
        # fase ganha e a nitidez cai perto de 1 mesmo com batida obvia. Gate
        # em 1.15 barrava justamente dance-pop, que e o caso mais comum de
        # peca cortada no tempo. A nitidez vai reportada junto pra quem le
        # saber quanto confiar na fase.
        if per and nitidez > 1.04:
            # 100ms e a tolerancia de percepcao de sincronia audiovisual, e
            # tambem a precisao real de um montador: ninguem acerta o frame
            # exato. Apertar pra 80ms sobe o poder no caso sintetico (corte
            # colado na grade) e derruba o caso humano, que e o que importa.
            g = _sincronia(cortes, np.arange(fase, dur, per), dur, None,
                           janela=min(0.10, per * 0.22))
            g["bpm"] = bpm
            g["nitidez_da_grade"] = round(nitidez, 2)
            out["sincronia_grade"] = g
        # Trilha densa satura o teste: com 5 ataques por segundo, qualquer
        # corte cai "no som" e o ganho perde o poder de separar. Numa luta o
        # que conta nao e ataque qualquer, e IMPACTO. Refaz a conta so com os
        # ataques fortes, onde a densidade cai e o teste volta a discriminar.
        if len(onsets) >= 12:
            # 70, nao 85: aferido no benchmark, a banda grave ja filtra
            # bastante e cortar em 85 deixa impacto de menos pra medir
            corte_ = np.percentile(forca, 70)
            fortes = onsets[forca >= corte_]
            if len(fortes) >= 4:
                s = _sincronia(cortes, fortes, dur, bpm, janela=0.12)
                s["ataques_considerados"] = len(fortes)
                out["sincronia_impacto"] = s
    return out


def _janela(t, segundos):
    """Tamanho de janela em amostras, a partir de um alvo em segundos."""
    dt = float(np.median(np.diff(t))) if len(t) > 2 else HOP / SR
    return max(3, int(round(segundos / dt)) | 1)


def _superflux(f, t, S, banda=None):
    """Envelope de onset por SuperFlux, na banda percussiva.

    Tres coisas que o fluxo espectral cru nao tem, e por causa das quais ele
    disparava em voz sustentada em vez de disparar em batida:
      - log-compressao, pra um trecho alto nao dominar o arquivo inteiro
      - max-filter em FREQUENCIA no frame anterior, que absorve vibrato e
        deslize de afinacao
      - banda 30-250Hz, onde moram kick e snare

    Aferido contra benchmark de cortes construidos: ganho 2.5x onde o metodo
    anterior dava 1.0x, e controle aleatorio em 0.45x.
    """
    if banda:
        m = (f >= banda[0]) & (f < banda[1])
        S = S[m]
    S = np.log1p(100.0 * S)
    ant = ndimage.maximum_filter1d(S, size=3, axis=0)
    d = np.maximum(S[:, 2:] - ant[:, :-2], 0).sum(axis=0)
    fl = np.concatenate([[0.0, 0.0], d])
    return t, fl / (fl.max() or 1.0)


def _picos(t, fl, pct=0.30):
    dt = float(np.median(np.diff(t)))
    piso = ndimage.uniform_filter1d(fl, size=max(3, int(0.35 / dt) | 1))
    idx, _ = signal.find_peaks(fl - (piso + pct * np.std(fl)),
                               height=0, distance=max(2, int(0.05 / dt)))
    return t[idx], fl[idx]


def _beat_grid(t, fl):
    """Periodo, fase e nitidez da batida.

    Sem FASE nao da pra testar sincronia: saber que a musica tem 129 BPM nao
    diz onde caem as batidas. E a fase sai da ENERGIA do envelope numa
    vizinhanca de cada pulso, nao do valor no instante exato: o pico do
    SuperFlux e estreito e amostrar em cima erra por pouco e sempre pro
    mesmo lado.
    """
    dt = float(np.median(np.diff(t)))
    y = fl - fl.mean()
    ac = np.correlate(y, y, mode="full")[len(y) - 1:]
    ac /= (ac[0] or 1.0)
    lo, hi = int(60 / (200 * dt)), min(int(60 / (55 * dt)), len(ac) - 1)
    if hi <= lo:
        return None, None, 0.0
    # inclina contra periodo longo, senao trava num multiplo do beat
    seg = ac[lo:hi] * np.linspace(1.0, 0.75, hi - lo)
    per = (lo + int(np.argmax(seg))) * dt
    if per <= 0:
        return None, None, 0.0

    w = max(1, int(0.04 / dt))
    fases = np.arange(0, per, dt)
    energia = np.array([
        np.mean([fl[max(0, i - w):i + w + 1].max()
                 for i in np.clip((np.arange(ph, t[-1], per) / dt).astype(int),
                                  0, len(fl) - 1)])
        for ph in fases])
    fase = float(fases[int(np.argmax(energia))])
    nitidez = float(energia.max() / max(energia.mean(), 1e-9))
    return per, fase, nitidez


def _trechos(mask, t, minimo=0.3):
    out, ini = [], None
    for i, m in enumerate(mask):
        if m and ini is None:
            ini = t[i]
        elif not m and ini is not None:
            if t[i] - ini >= minimo:
                out.append((ini, t[i]))
            ini = None
    if ini is not None and t[-1] - ini >= minimo:
        out.append((ini, t[-1]))
    return out


def _dist(cortes, ons):
    """Distancia de cada corte ao onset mais proximo. searchsorted em vez de
    varredura: o bootstrap faz 400 rodadas e o jeito ingenuo nao fecha."""
    c = np.asarray(cortes, dtype=np.float64)
    i = np.searchsorted(ons, c).clip(1, len(ons) - 1) if len(ons) > 1 else None
    if i is None:
        return np.abs(c - ons[0])
    return np.minimum(np.abs(c - ons[i - 1]), np.abs(c - ons[i]))


def _sincronia(cortes, onsets, dur, bpm, janela=0.08):
    """O corte cai no som, ou cai em qualquer lugar?

    So contar "% de cortes na batida" engana: com onset denso, qualquer corte
    acerta. Por isso comparamos com a taxa esperada ao acaso e reportamos o
    ganho. Ganho perto de 1.0 significa que o corte ignora o som.
    """
    if len(cortes) == 0 or len(onsets) == 0:
        return dict(avaliavel=False)

    ons = np.sort(np.asarray(onsets, dtype=np.float64))
    d = _dist(cortes, ons)
    na_batida = int((d <= janela).sum())
    taxa = na_batida / len(cortes)

    # O acaso sai de SORTEIO, nao de formula. A formula analitica
    # (2*janela*n/dur) supoe onset espalhado por igual, e batida e agrupada:
    # onsets vizinhos cobrem a mesma vizinhanca duas vezes, entao a formula
    # infla o esperado e afunda o ganho de todo mundo. Medido num clipe: a
    # formula dava 77.9% onde o sorteio da 69.2%.
    # Nulo UNIFORME, nao circular. Testei o circular (rodar o trem de cortes
    # no tempo, preservando os intervalos) e ele mata o teste da grade: se os
    # cortes sao periodicos e a grade e periodica, boa parte das rotacoes
    # realinha por construcao. O circular preservaria justamente a estrutura
    # que se quer testar. Aferido: com uniforme o benchmark de cortes na
    # batida da p=0.000, com circular da p=0.205.
    rng = np.random.default_rng(7)
    sim = np.array([
        (_dist(rng.uniform(0, dur, len(cortes)), ons) <= janela).mean()
        for _ in range(400)])
    esperado = float(sim.mean())
    ganho = taxa / esperado if esperado > 1e-9 else 0.0
    # p de que o acaso produzisse ao menos essa taxa
    p = float((sim >= taxa).mean())

    r = dict(
        avaliavel=True,
        cortes=len(cortes),
        na_batida=na_batida,
        taxa=round(taxa * 100, 1),
        esperado_ao_acaso=round(esperado * 100, 1),
        ganho=round(ganho, 2),
        p=round(p, 3),
        desvio_medio_ms=round(float(d.mean()) * 1000),
    )
    # Veredito exige significancia, nao so ganho. Com poucos cortes um ganho
    # de 1.6 sai de sorte facil, e afirmar sincronia em cima disso e chute
    # com cara de medida.
    if p <= 0.05 and ganho >= 1.3:
        r["veredito"] = "corta no som"
    elif p <= 0.15 and ganho >= 1.15:
        r["veredito"] = "corta perto do som"
    elif p >= 0.85 and ganho <= 0.8:
        # Anomalia conhecida e NAO explicada: em varios videos a taxa fica
        # abaixo do acaso de forma robusta (aguenta bootstrap uniforme e
        # circular). Sem mecanismo que explique, isso nao vira leitura
        # editorial. Reporta o numero e admite que nao sabe.
        r["veredito"] = ("abaixo do acaso, sem explicacao: trate como "
                         "sem sincronia (ver README, secao das limitacoes)")
        r["anomalia"] = True
    elif esperado > 0.70:
        r["veredito"] = "teste saturado: som denso demais para concluir"
        r["saturado"] = True
    elif len(cortes) < 8:
        r["veredito"] = "cortes de menos para concluir"
    else:
        r["veredito"] = "sem relacao detectavel entre corte e som"
    if bpm:
        # o corte respeita a grade do compasso (1, 2, 4 tempos)?
        beat = 60.0 / bpm
        fase = np.array([(c % beat) / beat for c in cortes])
        fase = np.minimum(fase, 1 - fase)
        r["na_grade_do_compasso"] = round(float((fase < 0.12).mean()) * 100, 1)
    return r
