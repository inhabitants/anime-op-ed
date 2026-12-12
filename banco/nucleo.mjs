// Núcleo do banco de anime (OP e ED): taxonomia fechada, validação, extração de
// medidas do decupa.py, filtros, comparativo OP vs ED e mapa de lacunas.
// Funções puras (sem rede nem disco), pra caber tudo em teste unitário.

export const EIXOS_COMUNS = {
  tipo: {
    op: 'abertura de anime (opening): apresenta mundo, elenco e conflito em marchas',
    ed: 'encerramento de anime (ending): respiro pós-episódio, dispositivo único e créditos integrados',
  },
  escola: {
    sombria: 'tensão, horror, drama pesado, alto contraste ou paleta fechada',
    'shonen-acao': 'energia cinética, combate, câmera agressiva e clímax físico',
    'slice-of-life': 'cotidiano, luz aberta, gestos pequenos e ritmo confortável',
    experimental: 'colagem, quebra formal radical, tipografia gráfica, mixed-media',
    'pop-comedia': 'cores vivas, gag visual, coreografia leve, ritmo saltitante',
    melancolica: 'contemplativa, peso emocional, câmera calma e tempo dilatado',
    psicologica: 'fragmentação mental, reflexo, simetria fria, estranhamento',
    'fantasia-epica': 'escala monumental, jornada, paisagem ampla e coral',
    'estilizado-retro': 'jazz, noir, hip-hop, design gráfico de cartaz ou década marcada',
  },
  tecnica_base: {
    'cel-padrao': 'animação 2D tradicional limpa de TV',
    'cel-flat-claro': 'cor chapada, linha leve, fundo limpo ou luz aberta',
    'aquarela-nanquim': 'aguada, tinta, papel texturizado, contorno orgânico',
    'lapis-giz': 'traço de lápis, giz pastel, caderno ou livro ilustrado',
    'colagem-mista': 'recorte fotográfico, papel, textura de revista ou mixed-media',
    'silhueta-grafica': 'silhuetas chapadas, formas geométricas e blocos de cor',
    '3d-hibrido': '3D integrado ao 2D ou câmera tridimensional contínua',
    rotoscopia: 'movimento traçado sobre filmagem real (dança, caminhada naturalista)',
    'still-animado': 'ilustrações paradas com pan, zoom lento ou troca em 2s/3s',
    'pintura-vidro': 'pintura em vidro, tinta a óleo quadro a quadro ou stop-motion',
  },
  paleta_regra: {
    'por-secao': 'cada seção musical troca de paleta sem misturar',
    'monocromia-acento': 'preto, branco e cinza com uma cor só de acento',
    '3-tons-travados': 'paleta fechada de 2 ou 3 cores do começo ao fim',
    'inversao-fundo': 'fundo escuro que vira branco estourado (ou vice-versa) no clímax',
    'pastel-continuo': 'tons suaves e contínuos sem choque brusco',
    naturalista: 'cor de cenário/horário realista sem filtro gráfico travado',
    'alto-contraste-neon': 'cores ácidas ou neon contra preto ou sombra dura',
  },
  quebra_tecnica: {
    nenhuma: 'mantém a mesma técnica visual do início ao fim',
    'xerox-hachura': 'alto contraste P&B, xilogravura ou hachura pesada na crise',
    colagem: 'inserção de foto, textura ou recorte gráfico',
    'glitch-scanline': 'scanline, datamosh, aberração cromática ou ruído de monitor',
    'pixel-retro': 'pixel art, interface de jogo ou tela antiga',
    'esboco-cru': 'traço de genga/esboço sem cor por cima do acabamento',
    '3d': 'passagem curta em 3D ou câmera orbital sintética',
    'live-action': 'recorte ou textura filmada real no meio do 2D',
    'silhueta-chapada': 'corte brusco pra silhueta pura em duas cores',
  },
  fio_condutor: {
    'objeto-viajante': 'um objeto cruza planos e costura a peça (maçã, ofuda, bola)',
    'caminhada-loop': 'personagem caminhando, correndo ou dançando em ciclo contínuo',
    'espelho-dupla': 'espelhamento entre dois personagens ou duas versões do mesmo',
    'comodo-contra-mundo': 'espaço cotidiano/íntimo que abre e fecha contra o caos externo',
    'rima-de-forma': 'match cut geométrico (círculo pra círculo, vetor pra vetor)',
    'vinhetas-soltas': 'cenas independentes ligadas por atmosfera ou paleta',
    'jornada-linear': 'deslocamento contínuo de um ponto A a um ponto B',
    'reflexo-identidade': 'espelhos, vitrines, sombras ou desdobramento de identidade',
  },
  motor_movimento: {
    'camera-ambiente-koda': 'personagem faz pouco; energia vem de câmera, corte, vento, luz e efeito',
    'corpo-contido': 'gestos pequenos, olhar, cabelo, roupa e caminhada simples',
    'acao-grande-sakuga': 'corrida intensa, luta, salto complexo ou acrobacia de corpo inteiro',
    'still-e-pan': 'imagem parada ou animação mínima com zoom/pan de câmera',
  },
  custo_producao_ia: {
    'so-still': 'imagens paradas, com o movimento de câmera feito em código',
    'still-camada': 'imagens paradas trocando em 2, com um elemento recortado em camada',
    'takes-calmos-koda': 'takes curtos com rosto e ambiente estáveis, montados em código',
    'acao-pesada': 'exige sakuga, luta ou corpo inteiro veloz (pede LoRA de movimento ou pose)',
  },
};

export const EIXOS_OP = {
  curva_pre_refrao: {
    acelera: 'encurta os planos progressivamente até explodir no refrão',
    freia: 'derruba os cortes quase até parar antes do refrão pra gerar contraste',
    'corte-seco': 'quebra súbita por silêncio, flash ou pausa curta',
    linear: 'mantém o ritmo sem degrau marcado antes do refrão',
  },
  entrada_titulo: {
    'parada-musical': 'título entra quando a música recolhe ou sustenta, sem corte em volta',
    'sobre-acao': 'título aparece em cima de cena em movimento sem parar o ritmo',
    'abertura-seca': 'título abre a peça nos primeiros segundos antes do verso',
    final: 'título só fecha ou assina no fim da sequência',
  },
  papel_elenco: {
    solo: 'foco quase total em um único protagonista',
    dupla: 'eixo em dois personagens (parceria, espelho ou rivalidade)',
    'grupo-coral': 'desfile de elenco, time ou facções em sequência',
  },
};

export const EIXOS_ED = {
  dispositivo_ed: {
    'caminhada-loop': 'personagem andando, correndo ou dançando num loop contínuo',
    'still-em-2s': 'quadros parados ou pares de pose trocando em cadência limitada',
    'panoramica-continua': 'um único pan lateral/vertical longo atravessando cenários',
    'rotoscopia-danca': 'coreografia ou dança completa em destaque',
    'livro-ilustrado': 'ilustrações de conto/fábula com textura de papel, aquarela ou giz',
    'vinheta-cotidiano': 'momentos calmos de rotina após o peso do episódio',
    'abstrato-simbolico': 'metáforas visuais, silhuetas, objetos e símbolos sem narrativa literal',
    'colagem-grafica': 'design gráfico, recortes, fotos ou tipografia como tela principal',
  },
  integracao_creditos: {
    'faixa-inferior': 'créditos ancorados embaixo ou no topo deixando o centro livre',
    'lateral-fixa': 'quadro partido: cena de um lado, créditos fixos do outro',
    'integrado-na-cena': 'créditos colados em paredes, céu, objetos ou movendo com a arte',
    'rolagem-vertical': 'créditos subindo continuamente em coluna',
    'blocos-fade': 'blocos curtos que entram e saem em fade sincronizado aos planos',
  },
  funcao_pos_ep: {
    respiro: 'baixa a adrenalina e limpa o paladar depois do episódio',
    'contraste-tonal': 'quebra proposital de clima (episódio pesado -> ED pop ou vice-versa)',
    'micro-historia': 'conta uma pequena história fechada ou arco paralelo',
    'foco-personagem': 'mergulha na intimidade de um personagem específico',
  },
};

export function pastaTipo(tipo) {
  return tipo === 'op' ? 'opening' : 'ending';
}

export function eixosPara(tipo) {
  if (tipo === 'op') return { ...EIXOS_COMUNS, ...EIXOS_OP };
  if (tipo === 'ed') return { ...EIXOS_COMUNS, ...EIXOS_ED };
  return { ...EIXOS_COMUNS, ...EIXOS_OP, ...EIXOS_ED };
}

export function validaRotulo(tipo, rotulo = {}) {
  const erros = [];
  if (tipo !== 'op' && tipo !== 'ed') {
    erros.push(`tipo invalido: ${tipo} (esperado op ou ed)`);
    return { ok: false, erros };
  }
  const eixos = eixosPara(tipo);
  for (const [chave, tabela] of Object.entries(eixos)) {
    if (chave === 'tipo') continue;
    const val = rotulo[chave];
    if (val === undefined || val === null || val === '') continue;
    if (!(val in tabela)) {
      erros.push(`${chave}: valor "${val}" fora do vocabulario (${Object.keys(tabela).join(', ')})`);
    }
  }
  return { ok: erros.length === 0, erros };
}

/**
 * Extrai apenas a radiografia numerica de um ficha.json do decupagem/decupa.py.
 * Sem caminhos locais, sem frames, sem dados de terceiros alem das metricas puras.
 */
export function extraiMedidaCompacta(ficha) {
  if (!ficha || typeof ficha !== 'object') return null;
  const r = ficha.ritmo || {};
  const c = ficha.cadencia || {};
  const m = ficha.movimento || {};
  const l = ficha.luz || {};
  const s = ficha.som || {};
  const cont = ficha.container || {};
  return {
    dur_s: cont.dur ?? s.dur ?? null,
    fps_container: cont.fps_container ?? c.container_fps ?? null,
    planos: r.planos ?? null,
    cortes: r.cortes ?? null,
    cortes_por_min: r.cortes_por_min ?? null,
    dur_media_s: r.dur_media ?? null,
    dur_mediana_s: r.dur_mediana ?? null,
    dur_min_s: r.dur_min ?? null,
    dur_max_s: r.dur_max ?? null,
    cadencia_real_fps: c.cadencia_real ?? null,
    dup_pct: c.dup_pct ?? null,
    mov_total_pct_s: m.total_pct_s ?? null,
    camera_pct_s: m.camera_pct_s ?? null,
    dolly_pct_s: m.dolly_pct_s ?? null,
    sujeito_pct_s: m.sujeito_pct_s ?? null,
    pico_mov_pct_s: m.pico_pct_s ?? null,
    quem_manda: m.quem_manda ?? null,
    lum_media: l.lum ?? null,
    escuro_pct: l.escuro_pct ?? null,
    hue_conc: l.hue_conc ?? null,
    cor_viva_pct: l.cor_viva_pct ?? null,
    paleta_temp: l.paleta ?? null,
    registro_luz: l.registro ?? null,
    bpm: s.bpm ?? null,
    bpm_confianca: s.bpm_confianca ?? null,
    sincronia_veredito: s.sincronia_grade?.veredito ?? s.sincronia?.veredito ?? null,
    sincronia_grade_ganho: s.sincronia_grade?.ganho ?? null,
    sincronia_grade_p: s.sincronia_grade?.p ?? null,
    na_grade_pct: s.sincronia?.na_grade_do_compasso ?? null,
  };
}

export function proximoId(fontes, tipo) {
  const prefixo = tipo.toUpperCase() + '-';
  let max = 0;
  for (const f of fontes) {
    if (f.id?.startsWith(prefixo)) {
      const n = Number(f.id.slice(prefixo.length));
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return `${prefixo}${String(max + 1).padStart(3, '0')}`;
}

export function montaPeca(fonte, medida = null, leitura = null, temVideoLocal = false) {
  const rot = leitura?.rotulo || {};
  const peca = {
    id: fonte.id,
    tipo: fonte.tipo,
    obra: fonte.obra,
    seq: fonte.seq || '',
    ano: fonte.ano ?? null,
    estudio: fonte.estudio || null,
    diretor_seq: fonte.diretor_seq || null,
    imdb_id: fonte.imdb_id || null,
    imdb_nota: fonte.imdb_nota ?? null,
    imdb_votos: fonte.imdb_votos ?? null,
    embedavel: fonte.embedavel ?? null,
    yt_canal: fonte.yt_canal || null,
    yt_oficial: Boolean(fonte.yt_oficial),
    url: fonte.url || null,
    busca_yt: fonte.busca_yt || null,
    status: {
      baixado: Boolean(temVideoLocal),
      medido: Boolean(medida),
      lido: Boolean(leitura),
    },
    escola: rot.escola || fonte.escola_alvo || null,
    tecnica_base: rot.tecnica_base || null,
    paleta_regra: rot.paleta_regra || null,
    quebra_tecnica: rot.quebra_tecnica || null,
    fio_condutor: rot.fio_condutor || null,
    motor_movimento: rot.motor_movimento || null,
    custo_producao_ia: rot.custo_producao_ia || null,
    ...(fonte.tipo === 'op'
      ? {
          curva_pre_refrao: rot.curva_pre_refrao || null,
          entrada_titulo: rot.entrada_titulo || null,
          papel_elenco: rot.papel_elenco || null,
        }
      : {
          dispositivo_ed: rot.dispositivo_ed || null,
          integracao_creditos: rot.integracao_creditos || null,
          funcao_pos_ep: rot.funcao_pos_ep || null,
        }),
    medida: medida || null,
    tese: leitura?.tese || null,
    regras: leitura?.regras || [],
    notas: leitura?.notas || fonte.notas || null,
    origem_leitura: leitura?.origem || null,
  };
  return peca;
}

export function filtra(banco, c = {}) {
  return banco.filter((p) => {
    if (c.tipo && p.tipo !== c.tipo) return false;
    if (c.escola && p.escola !== c.escola) return false;
    if (c.tecnicaBase && p.tecnica_base !== c.tecnicaBase) return false;
    if (c.paletaRegra && p.paleta_regra !== c.paletaRegra) return false;
    if (c.quebraTecnica && p.quebra_tecnica !== c.quebraTecnica) return false;
    if (c.fioCondutor && p.fio_condutor !== c.fioCondutor) return false;
    if (c.motorMovimento && p.motor_movimento !== c.motorMovimento) return false;
    if (c.custo && p.custo_producao_ia !== c.custo) return false;
    if (c.curvaPreRefrao && p.curva_pre_refrao !== c.curvaPreRefrao) return false;
    if (c.entradaTitulo && p.entrada_titulo !== c.entradaTitulo) return false;
    if (c.papelElenco && p.papel_elenco !== c.papelElenco) return false;
    if (c.dispositivoEd && p.dispositivo_ed !== c.dispositivoEd) return false;
    if (c.integracaoCreditos && p.integracao_creditos !== c.integracaoCreditos) return false;
    if (c.funcaoPosEp && p.funcao_pos_ep !== c.funcaoPosEp) return false;
    if (c.medido && !p.status?.medido) return false;
    if (c.lido && !p.status?.lido) return false;
    if (c.baixado && !p.status?.baixado) return false;
    if (c.pendente && (p.status?.medido && p.status?.lido)) return false;
    if (c.texto) {
      const q = c.texto.toLowerCase();
      const alvo = [
        p.id, p.obra, p.seq, p.estudio, p.diretor_seq, p.escola,
        p.tecnica_base, p.dispositivo_ed, p.tese, p.notas, ...(p.regras || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!alvo.includes(q)) return false;
    }
    return true;
  });
}

function mediana(nums) {
  const limpos = nums.filter((n) => typeof n === 'number' && Number.isFinite(n)).sort((a, b) => a - b);
  if (!limpos.length) return null;
  const meio = Math.floor(limpos.length / 2);
  return limpos.length % 2 ? limpos[meio] : Number(((limpos[meio - 1] + limpos[meio]) / 2).toFixed(2));
}

function contagem(lista, campo) {
  const m = {};
  for (const item of lista) {
    const v = item[campo];
    if (!v) continue;
    m[v] = (m[v] || 0) + 1;
  }
  return Object.entries(m).sort((a, b) => b[1] - a[1]);
}

export function comparaTipos(banco) {
  const resume = (tipo) => {
    const lista = banco.filter((p) => p.tipo === tipo);
    const medidas = lista.map((p) => p.medida).filter(Boolean);
    return {
      total: lista.length,
      medidos: medidas.length,
      lidos: lista.filter((p) => p.status?.lido).length,
      baixados: lista.filter((p) => p.status?.baixado).length,
      planos_mediana: mediana(medidas.map((m) => m.planos)),
      dur_plano_mediana_s: mediana(medidas.map((m) => m.dur_mediana_s)),
      cadencia_mediana_fps: mediana(medidas.map((m) => m.cadencia_real_fps)),
      camera_mediana_pct_s: mediana(medidas.map((m) => m.camera_pct_s)),
      sujeito_mediana_pct_s: mediana(medidas.map((m) => m.sujeito_pct_s)),
      escuro_mediana_pct: mediana(medidas.map((m) => m.escuro_pct)),
      bpm_mediana: mediana(medidas.map((m) => m.bpm)),
      top_escolas: contagem(lista, 'escola').slice(0, 4),
      top_tecnicas: contagem(lista, 'tecnica_base').slice(0, 4),
      top_custos: contagem(lista, 'custo_producao_ia').slice(0, 4),
    };
  };
  return { op: resume('op'), ed: resume('ed') };
}

export function calculaLacunas(banco, tipo) {
  const lista = banco.filter((p) => p.tipo === tipo && p.status?.lido);
  const eixos = tipo === 'op'
    ? ['escola', 'tecnica_base', 'paleta_regra', 'motor_movimento', 'curva_pre_refrao']
    : ['escola', 'tecnica_base', 'dispositivo_ed', 'integracao_creditos', 'custo_producao_ia'];
  const mapaEixos = eixosPara(tipo);
  const saida = {};
  for (const eixo of eixos) {
    const valores = Object.keys(mapaEixos[eixo]);
    const zerados = [];
    const raros = [];
    for (const v of valores) {
      const n = lista.filter((p) => p[eixo] === v).length;
      if (n === 0) zerados.push(v);
      else if (n === 1) raros.push(v);
    }
    saida[eixo] = { zerados, raros, total_lidos: lista.length };
  }
  return saida;
}
