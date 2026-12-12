"""A ficha: o que sai da decupagem.

Dois arquivos. O .json e pra maquina (o banco le dele as medidas compactas).
O .md e pra gente, e le como caderno de anotacao de
montador, nao como relatorio de ferramenta.
"""

import json
import numpy as np


def montar(meta, v, cad, eventos, lista, som, dram=None):
    dur = v["dur"]
    cortes = [p["ini"] for p in lista[1:]]
    durs = np.array([p["dur"] for p in lista])
    mov = [p.get("mov", {}) for p in lista if p.get("mov")]

    ritmo = dict(
        planos=len(lista),
        cortes=len(cortes),
        cortes_por_min=round(len(cortes) / (dur / 60), 1) if dur else 0,
        dur_media=round(float(durs.mean()), 2),
        dur_mediana=round(float(np.median(durs)), 2),
        dur_min=round(float(durs.min()), 2),
        dur_max=round(float(durs.max()), 2),
        variacao=round(float(durs.std() / max(durs.mean(), 1e-6)), 2),
        acelera_no_fim=_acelera(lista),
        escola=_escola(float(np.median(durs))),
    )

    if mov:
        pct = lambda k: float(np.median([m[k] for m in mov]))
        movimento = dict(
            total_pct_s=round(pct("total_pct_s"), 1),
            camera_pct_s=round(pct("camera_pct_s"), 1),
            dolly_pct_s=round(pct("dolly_pct_s"), 1),
            sujeito_pct_s=round(pct("sujeito_pct_s"), 1),
            pico_pct_s=round(max(m["pico_pct_s"] for m in mov), 1),
            razao_sujeito_camera=round(pct("razao_sujeito_camera"), 2),
            roll_total_graus=round(sum(m["roll_graus"] for m in mov), 1),
            quem_manda=("o sujeito e a paralaxe" if pct("razao_sujeito_camera") > 1.4
                        else "a camera" if pct("razao_sujeito_camera") < 0.7
                        else "empate entre camera e sujeito"),
        )
    else:
        movimento = {}

    luzes = [p.get("luz", {}) for p in lista if p.get("luz")]
    if luzes:
        med = lambda k: round(float(np.median([l.get(k, 0) for l in luzes])), 2)
        luz = dict(
            lum=med("lum"), escuro_pct=med("escuro_pct"),
            hue_conc=med("hue_conc"), cor_viva_pct=med("cor_viva_pct"),
            contraste=med("contraste"), sat=med("sat"), temp=med("temp"),
            paleta=("quente" if med("temp") > 1.12 else
                    "fria" if med("temp") < 0.92 else "neutra"),
            registro=_registro(med("escuro_pct"), med("sat"),
                               med("contraste"), med("temp"), med("hue_conc")),
            arco=_arco(lista),
        )
    else:
        luz = {}

    ficha = dict(
        fonte=meta,
        container=dict(
            w=v["w"], h=v["h"], dur=round(dur, 2),
            fps_container=round(v["fps"], 2),
        ),
        cadencia={k: val for k, val in cad.items() if k != "ativo"},
        ritmo=ritmo,
        movimento=movimento,
        luz=luz,
        som=som,
        dramaturgia=dram or {},
        planos=lista,
        eventos=eventos,
        receita=_receita(ritmo, movimento, luz, som, cad, dram),
    )
    return ficha


# --------------------------------------------------------------------------

def _escola(mediana):
    if mediana < 1.2:
        return "corte picotado (videoclipe, trailer, acao moderna)"
    if mediana < 2.5:
        return "corte rapido (acao classica, propaganda)"
    if mediana < 5:
        return "corte de conversa (narrativa padrao)"
    if mediana < 12:
        return "plano longo (contemplativo, drama)"
    return "plano-sequencia (o corte quase nao existe)"


def _registro(escuro_pct, sat, contraste, temp, hue_conc=0.0):
    """Low-key nao e media de luz baixa: e quanto do quadro esta no escuro.

    Uma vela num quarto preto tem a mesma media que um dia nublado, e as
    duas cenas nao se parecem em nada.
    """
    low_key = escuro_pct > 38
    lavado = sat < 60
    quente = temp > 1.12
    monocromatica = hue_conc > 0.62

    if low_key and lavado:
        return "low-key dessaturado: registro sombrio, frio, de tensao"
    if low_key and quente:
        return "low-key quente: ambar no escuro, registro intimo ou nostalgico"
    if low_key:
        return "low-key: o escuro domina o quadro, registro dramatico"
    if lavado and contraste < 35:
        return "claro, lavado e chapado: registro melancolico ou documental"
    if lavado:
        return "claro e dessaturado: registro seco, realista"
    # cena que vive num tom so foi TRATADA. nao e pop, e direcao de arte.
    if monocromatica and quente:
        return "dourado ou sepia dominante: registro epico, nostalgico, de fim"
    if monocromatica and temp < 0.92:
        return "azulado dominante: registro frio, noturno ou clinico"
    if monocromatica:
        return "tratada num tom so: registro estilizado"
    if contraste > 45:
        return "alto contraste com cor viva: registro dramatico"
    return "claro e saturado: registro vivo, publicitario ou pop"


def _acelera(lista):
    if len(lista) < 6:
        return None
    metade = len(lista) // 2
    a = np.mean([p["dur"] for p in lista[:metade]])
    b = np.mean([p["dur"] for p in lista[metade:]])
    if b < a * 0.75:
        return "sim, o corte aperta na segunda metade"
    if b > a * 1.33:
        return "ao contrario, o corte respira no fim"
    return "nao, o ritmo se mantem"


def _arco(lista):
    ls = [p["luz"]["lum"] for p in lista if p.get("luz")]
    if len(ls) < 4:
        return None
    a, b = np.mean(ls[:len(ls) // 2]), np.mean(ls[len(ls) // 2:])
    if b > a * 1.15:
        return "a luz sobe do comeco pro fim"
    if b < a * 0.85:
        return "a luz cai do comeco pro fim"
    return "a luz se mantem"


def _receita(ritmo, mov, luz, som, cad, dram=None):
    """Os parametros que voce transplanta pra uma peca sua."""
    r = dict(
        dur_plano_alvo=ritmo.get("dur_mediana"),
        cortes_por_min=ritmo.get("cortes_por_min"),
        variar_duracao=("sim, o montador alterna plano curto e longo"
                        if ritmo.get("variacao", 0) > 0.6
                        else "nao, a duracao e regular"),
        cadencia_animacao=cad.get("cadencia_real"),
        camera_pct_s=mov.get("camera_pct_s"),
        sujeito_pct_s=mov.get("sujeito_pct_s"),
        quem_carrega_a_velocidade=mov.get("quem_manda"),
        paleta=luz.get("paleta"),
        registro=luz.get("registro"),
    )
    # o que a peca FAZ ao longo do tempo. Vem antes do som na receita de
    # proposito: e o que mais separa duas pecas que a media chamou de iguais.
    if dram:
        r["lugares"] = dram.get("lugares")
        r["eventos"] = dram.get("eventos_total")
        r["eventos_por_min"] = dram.get("eventos_por_min")
        r["fim"] = dram.get("fim")
    s = (som or {}).get("sincronia") or {}
    if s.get("avaliavel"):
        r["corte_no_som"] = s.get("veredito")
        r["ganho_sobre_o_acaso"] = s.get("ganho")
    if (som or {}).get("bpm"):
        r["bpm"] = som["bpm"]
    return r


# --------------------------------------------------------------------------

def markdown(f):
    m, c, ri, mo, lz, so = (f["fonte"], f["container"], f["ritmo"],
                            f["movimento"], f["luz"], f["som"] or {})
    cad = f["cadencia"]
    L = []
    A = L.append

    A(f"# Decupagem: {m.get('titulo') or m.get('arquivo')}")
    A("")
    A(f"`{m.get('origem')}` | {c['dur']}s | {c['w']}x{c['h']} | "
      f"container {c['fps_container']}fps")
    A("")

    A("## A regua")
    A("")
    A("| medida | valor | leitura |")
    A("|---|---|---|")
    A(f"| cadencia real | **{cad['cadencia_real']} fps** de conteudo unico | "
      f"{cad['dup_pct']}% dos frames sao duplicata |")
    A(f"| planos | {ri['planos']} | {ri['cortes']} cortes duros |")
    A(f"| duracao de plano | mediana **{ri['dur_mediana']}s** "
      f"(de {ri['dur_min']}s a {ri['dur_max']}s) | {ri['escola']} |")
    A(f"| cortes por minuto | {ri['cortes_por_min']} | {ri['acelera_no_fim'] or ''} |")
    if mo:
        A(f"| velocidade total | {mo['total_pct_s']}% do quadro por segundo | "
          f"pico de {mo['pico_pct_s']}% |")
        A(f"| camera vs sujeito | {mo['camera_pct_s']}% contra "
          f"{mo['sujeito_pct_s']}% | quem manda: {mo['quem_manda']} |")
        A(f"| dolly (aproximacao) | {mo['dolly_pct_s']}%/s | "
          f"medido a parte: paralaxe lateral produz o mesmo sinal |")
    if lz:
        A(f"| luz e cor | {lz['escuro_pct']}% no escuro, saturacao "
          f"{lz['sat']}, {int(lz['hue_conc'] * 100)}% num tom so | "
          f"{lz['registro']} |")
        _ilha = (lz['cor_viva_pct'] < 20 and lz['sat'] < 90)
        A(f"| cor viva | {lz['cor_viva_pct']}% do quadro | "
          + ("ilha de cor num fundo apagado" if _ilha
             else "cor espalhada pelo quadro") + " |")
    if so.get("tem_audio"):
        bpm = f"{so['bpm']} BPM" if so.get("bpm") else "sem andamento claro"
        A(f"| som | {bpm}, {so['silencio_pct']}% de silencio | "
          f"{(so.get('sincronia') or {}).get('veredito', '')} |")
    A("")

    A("## Planos")
    A("")
    tem_sem = any(p.get("quadro") for p in f["planos"])
    if tem_sem:
        A("| # | entra | sai | dur | o que esta no quadro | escala | "
          "mov | camera | direcao |")
        A("|---|---|---|---|---|---|---|---|---|")
        for p in f["planos"]:
            mv = p.get("mov", {})
            A(f"| {p['n']} | {p['ini']}s | {p['fim']}s | {p['dur']}s | "
              f"{p.get('quadro', '')} | {p.get('escala_lida', '')} | "
              f"{mv.get('total_pct_s', '')}% | {mv.get('camera_pct_s', '')}% | "
              f"{mv.get('direcao', '')} |")
        if any(q.get("evolucao") for q in f["planos"]):
            A("")
            A("**O que muda dentro de cada plano:**")
            A("")
            for q in f["planos"]:
                if q.get("evolucao"):
                    A(f"- **{q['n']}** ({q['ini']}s a {q['fim']}s): {q['evolucao']}")
    else:
        A("| # | entra | sai | dur | escala | total | camera | sujeito | direcao | luz |")
        A("|---|---|---|---|---|---|---|---|---|---|")
        for p in f["planos"]:
            mv, lu = p.get("mov", {}), p.get("luz", {})
            A(f"| {p['n']} | {p['ini']}s | {p['fim']}s | {p['dur']}s | "
              f"{(p.get('escala_plano') or '').split(' (')[0]} | "
              f"{mv.get('total_pct_s', '')}% | {mv.get('camera_pct_s', '')}% | "
              f"{mv.get('sujeito_pct_s', '')}% | {mv.get('direcao', '')} | "
              f"{lu.get('lum', '')} |")
    A("")
    A("Velocidade em % da largura do quadro por segundo. "
      "`camera` e o movimento global, `sujeito` e o que sobra depois de "
      "descontar a camera (o ator, a paralaxe, o fundo passando).")
    A("")

    dr = f.get("dramaturgia") or {}
    if dr:
        A("## O que a peca faz ao longo do tempo")
        A("")
        A("Tudo acima e media dentro de um plano, e media apaga variedade: "
          "oito lugares com uma manobra em cada e um corredor repetido "
          "quinze vezes dao os mesmos numeros. Esta secao pergunta outra "
          "coisa: muda? acontece? termina, ou so para?")
        A("")
        A("| medida | valor | leitura |")
        A("|---|---|---|")
        _lug = dr.get("lugares", 1)
        A(f"| lugares distintos | **{_lug}** em {dr.get('planos', 1)} planos | "
          + ("a peca viaja" if _lug >= 3 else
             "volta sempre pro mesmo lugar" if dr.get("repete_lugar")
             else "um cenario so") + " |")
        _ev, _epm = dr.get("eventos_total", 0), dr.get("eventos_por_min", 0.0)
        A(f"| eventos | **{_ev}** ({_epm}/min), em "
          f"{dr.get('planos_com_evento', 0)} planos | "
          + ("algo acontece, nao e so deslocamento" if _epm >= 12 else
             "movimento constante, sem picos: nada ACONTECE") + " |")
        if "figurantes_medio" in dr:
            _c, _pk = dr["figurantes_medio"], dr.get("figurantes_pico", 0)
            A(f"| densidade de mundo | **{_c}** por plano (pico {_pk}) | "
              + ("rua viva: o mundo existe alem do sujeito" if dr.get("povoado")
                 else "mundo vazio: so o sujeito em cena") + " |")
        if dr.get("planos_com_manobra"):
            A(f"| manobras | **{dr['planos_com_manobra']}** planos | "
              "o sujeito FAZ algo, nao so atravessa o quadro |")
        if "planos_com_interacao" in dr:
            A(f"| o sujeito usa o lugar | **{dr['planos_com_interacao']}** de "
              f"{dr.get('planos', 1)} planos | "
              + ("cenario tangivel: da pra tocar" if dr.get("mundo_tangivel")
                 else "papel de parede: o sujeito nao encosta em nada") + " |")
        if dr.get("perspectiva"):
            A(f"| perspectiva | avanca em **{dr.get('avanco_pct', 0)}%**, "
              f"recua em {dr.get('recuo_pct', 0)}% | {dr['perspectiva']} |")
        A(f"| finalizacao | " + ("**construida**" if dr.get("finaliza")
                                 else "**nao ha**")
          + f" | {dr.get('fim', '')} |")
        A("")
        A("Evento e pico isolado de movimento dentro do plano (manobra, "
          "salto, impacto). Deslocar em linha reta produz plato, nao pico. "
          "Corpo em movimento proprio e ilha de fluxo que sobra depois de "
          "descontar a camera: pedestre, carro, bicho.")
        A("")

    quebrados = [p for p in f["planos"] if p.get("mov", {}).get("se_debate_parado")]
    if quebrados:
        A("## Planos que se debatem parados")
        A("")
        A("O quadro se mexe e nao chega a lugar nenhum: caminho percorrido "
          "alto, deslocamento liquido perto de zero. Em video gerado por IA "
          "e a assinatura do sujeito que finge andar sem sair do lugar. "
          "CONFIRME assistindo, isto e suspeita e nao veredito.")
        A("")
        A("| plano | entra | dur | agitacao | eficiencia |")
        A("|---|---|---|---|---|")
        for p in quebrados:
            mv = p["mov"]
            A(f"| {p['n']} | {p['ini']}s | {p['dur']}s | {mv['agitacao']} "
              f"| **{mv['eficiencia']}** |")
        A("")

    susp = [e for e in f["eventos"] if e["tipo"] == "suspeita"]
    if susp:
        A("## Confira estas (zona cinza)")
        A("")
        A("O motor nao afirma corte aqui, mas tambem nao descarta. "
          "Abra `contato/quebra-*.jpg` e decida com o olho.")
        A("")
        A("| t | confianca | ponte de cor | espalhamento |")
        A("|---|---|---|---|")
        for e in sorted(susp, key=lambda x: -x["confianca"])[:12]:
            A(f"| {e['t']}s | {e['confianca']} | {max(e['ponte'], e['ponte_l'])} "
              f"| {e['espalha']} |")
        A("")

    mascaradas = [e for e in f["eventos"] if e["tipo"] in ("wipe", "roll", "movimento")]
    if mascaradas:
        A("## Onde parece corte e nao e")
        A("")
        for e in mascaradas[:12]:
            A(f"- **{e['t']}s** {e['nota']} (casamento {e['ncc']}, "
              f"ponte {max(e['ponte'], e['ponte_l'])})")
        A("")
        A("A ponte de cor e o teste: o ambiente de antes do evento e o mesmo "
          "de depois. Se e, ninguem cortou, so passou alguem na frente da "
          "lente ou a camera girou. Detector ingenuo marca corte em todos "
          "esses.")
        A("")

    if so.get("tem_audio"):
        A("## Som")
        A("")
        s = so.get("sincronia") or {}
        if so.get("bpm"):
            A(f"- andamento: **{so['bpm']} BPM** (confianca {so['bpm_confianca']})")
        A(f"- {so['onsets']} ataques, {so['onsets_por_s']} por segundo")
        A(f"- silencio: {so['silencio_pct']}% do tempo, "
          f"dinamica {so['dinamica']}")
        if s.get("avaliavel"):
            A(f"- **{s['taxa']}% dos cortes caem no som** "
              f"(ao acaso daria {s['esperado_ao_acaso']}%), "
              f"ganho de **{s['ganho']}x** (p={s.get('p')}): {s['veredito']}")
            if s.get("na_grade_do_compasso") is not None:
                A(f"- {s['na_grade_do_compasso']}% dos cortes caem na grade do compasso")
        sg_ = so.get("sincronia_grade") or {}
        if sg_.get("avaliavel"):
            A(f"- contra a **grade da batida** ({sg_.get('bpm')} BPM, nitidez "
              f"{sg_.get('nitidez_da_grade')}): {sg_['taxa']}% "
              f"(acaso {sg_['esperado_ao_acaso']}%), ganho **{sg_['ganho']}x** "
              f"(p={sg_.get('p')}): {sg_['veredito']}")
        si = so.get("sincronia_impacto") or {}
        if si.get("avaliavel"):
            A(f"- so contra os **{si['ataques_considerados']} impactos fortes**: "
              f"{si['taxa']}% (acaso {si['esperado_ao_acaso']}%), "
              f"ganho **{si['ganho']}x** (p={si.get('p')}), "
              f"desvio {si['desvio_medio_ms']}ms: "
              f"{si['veredito']}")
        if so.get("impactos"):
            A(f"- picos de impacto: {', '.join(str(i) + 's' for i in so['impactos'][:8])}")
        A("")

    A("## A receita")
    A("")
    A("O que voce transplanta pra uma peca sua:")
    A("")
    A("```json")
    A(json.dumps(f["receita"], ensure_ascii=False, indent=2))
    A("```")
    A("")
    return "\n".join(L)
