#!/usr/bin/env node
// Gera o JSON da página (site/data.json) a partir do pecas.jsonl. Só a radiografia:
// rótulos, medidas robustas, tese e regras. Fica de fora o que é bancada (notas,
// origem da leitura, status do acervo local, busca_yt) e o BPM, que o decupa.py
// mede com confiança baixa demais pra vitrine.
// Uso: node banco/publica.mjs

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EIXOS_COMUNS, EIXOS_ED, EIXOS_OP } from './nucleo.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const SAIDA = join(AQUI, '..', 'site', 'data.json');

const banco = readFileSync(join(AQUI, 'pecas.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l));

function ytId(url) {
  if (!url) return null;
  const m = url.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/);
  return m ? m[1] : null;
}

const semTravessao = (s) => (typeof s === 'string' ? s.replace(/\s*\u2014\s*/g, ', ') : s);

// Campo público -> eixo do nucleo.mjs, com o rótulo que a página mostra.
const EIXOS = {
  escola: ['escola', 'Escola'],
  tecnica: ['tecnica_base', 'Técnica'],
  paleta: ['paleta_regra', 'Paleta'],
  quebra: ['quebra_tecnica', 'Quebra de técnica'],
  fio: ['fio_condutor', 'Fio condutor'],
  movimento: ['motor_movimento', 'Motor do movimento'],
  custo: ['custo_producao_ia', 'Cabe em IA como'],
  preRefrao: ['curva_pre_refrao', 'Pré-refrão'],
  titulo: ['entrada_titulo', 'Entrada do título'],
  elenco: ['papel_elenco', 'Elenco'],
  dispositivo: ['dispositivo_ed', 'Dispositivo'],
  creditos: ['integracao_creditos', 'Créditos'],
  funcao: ['funcao_pos_ep', 'Função depois do episódio'],
};

const NOMES = {
  sombria: 'Sombria', 'shonen-acao': 'Shōnen de ação', 'slice-of-life': 'Slice of life',
  experimental: 'Experimental', 'pop-comedia': 'Pop e comédia', melancolica: 'Melancólica',
  psicologica: 'Psicológica', 'fantasia-epica': 'Fantasia épica', 'estilizado-retro': 'Estilizado retrô',
  'cel-padrao': 'Cel padrão', 'cel-flat-claro': 'Cel chapado claro', 'aquarela-nanquim': 'Aquarela e nanquim',
  'lapis-giz': 'Lápis e giz', 'colagem-mista': 'Colagem mista', 'silhueta-grafica': 'Silhueta gráfica',
  '3d-hibrido': '3D híbrido', rotoscopia: 'Rotoscopia', 'still-animado': 'Still animado',
  'pintura-vidro': 'Pintura em vidro', 'por-secao': 'Uma paleta por seção',
  'monocromia-acento': 'Monocromia com acento', '3-tons-travados': 'Três tons travados',
  'inversao-fundo': 'Inversão de fundo', 'pastel-continuo': 'Pastel contínuo', naturalista: 'Naturalista',
  'alto-contraste-neon': 'Alto contraste neon', nenhuma: 'Mesma técnica do início ao fim',
  'xerox-hachura': 'Xerox e hachura', colagem: 'Colagem', 'glitch-scanline': 'Glitch e scanline',
  'pixel-retro': 'Pixel retrô', 'esboco-cru': 'Esboço cru', '3d': '3D', 'live-action': 'Live-action',
  'silhueta-chapada': 'Silhueta chapada', 'objeto-viajante': 'Objeto viajante',
  'caminhada-loop': 'Caminhada em loop', 'espelho-dupla': 'Espelho e dupla',
  'comodo-contra-mundo': 'Cômodo contra o mundo', 'rima-de-forma': 'Rima de forma',
  'vinhetas-soltas': 'Vinhetas soltas', 'jornada-linear': 'Jornada linear',
  'reflexo-identidade': 'Reflexo e identidade', 'camera-ambiente-koda': 'Câmera e ambiente',
  'corpo-contido': 'Corpo contido', 'acao-grande-sakuga': 'Ação grande (sakuga)', 'still-e-pan': 'Still e pan',
  'so-still': 'Só imagem parada', 'still-camada': 'Imagem parada e camada', 'takes-calmos-koda': 'Takes calmos',
  'acao-pesada': 'Ação pesada', acelera: 'Acelera', freia: 'Freia', 'corte-seco': 'Corte seco',
  linear: 'Linear', 'parada-musical': 'Na parada musical', 'sobre-acao': 'Sobre a ação',
  'abertura-seca': 'Logo na abertura', final: 'No fim', solo: 'Solo', dupla: 'Dupla',
  'grupo-coral': 'Grupo coral', 'still-em-2s': 'Still em 2', 'panoramica-continua': 'Panorâmica contínua',
  'rotoscopia-danca': 'Rotoscopia de dança', 'livro-ilustrado': 'Livro ilustrado',
  'vinheta-cotidiano': 'Vinheta de cotidiano', 'abstrato-simbolico': 'Abstrato simbólico',
  'colagem-grafica': 'Colagem gráfica', 'faixa-inferior': 'Faixa inferior', 'lateral-fixa': 'Lateral fixa',
  'integrado-na-cena': 'Integrado na cena', 'rolagem-vertical': 'Rolagem vertical',
  'blocos-fade': 'Blocos em fade', respiro: 'Respiro', 'contraste-tonal': 'Contraste tonal',
  'micro-historia': 'Micro-história', 'foco-personagem': 'Foco no personagem',
};

const TODOS_EIXOS = { ...EIXOS_COMUNS, ...EIXOS_OP, ...EIXOS_ED };
const vocab = Object.fromEntries(
  Object.entries(EIXOS).map(([campo, [eixo, rotulo]]) => [
    campo,
    {
      rotulo,
      valores: Object.fromEntries(
        Object.entries(TODOS_EIXOS[eixo]).map(([slug, desc]) => [
          slug,
          { nome: NOMES[slug] || slug, desc },
        ]),
      ),
    },
  ]),
);

function num(v, casas = 2) {
  return typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(casas)) : null;
}

function mediana(nums) {
  const l = nums.filter((n) => typeof n === 'number' && Number.isFinite(n)).sort((a, b) => a - b);
  if (!l.length) return null;
  const meio = Math.floor(l.length / 2);
  return l.length % 2 ? l[meio] : (l[meio - 1] + l[meio]) / 2;
}

function conta(lista, campo) {
  const m = {};
  for (const p of lista) if (p[campo]) m[p[campo]] = (m[p[campo]] || 0) + 1;
  return m;
}

// Capa estática (upload com uma imagem parada no lugar do vídeo) mede cadência ~0
// com ~100% de quadro repetido e envenena as medianas; a peça continua na grade,
// só sai da conta. Plano único COM cadência é ED de plano longo e fica.
const capaEstatica = (m) => !m || (m.cadencia_real_fps ?? 0) < 1;

const pecas = banco.filter((p) => p.medida || p.tese).map((p) => {
  const m = p.medida && !capaEstatica(p.medida) ? p.medida : null;
  const base = {
    id: p.id,
    tipo: p.tipo,
    obra: p.obra,
    seq: p.seq || '',
    ano: p.ano ?? null,
    estudio: p.estudio || null,
    direcao: p.diretor_seq || null,
    imdb: p.imdb_id ? { id: p.imdb_id, nota: p.imdb_nota ?? null, votos: p.imdb_votos ?? null } : null,
    yt: ytId(p.url),
    embed: p.embedavel === true,
    oficial: Boolean(p.yt_oficial),
    escola: p.escola || null,
    tecnica: p.tecnica_base || null,
    paleta: p.paleta_regra || null,
    quebra: p.quebra_tecnica || null,
    fio: p.fio_condutor || null,
    movimento: p.motor_movimento || null,
    custo: p.custo_producao_ia || null,
    medida: m
      ? {
          dur: num(m.dur_s, 1),
          planos: m.planos ?? null,
          plano: num(m.dur_mediana_s),
          cadencia: num(m.cadencia_real_fps, 1),
          camera: num(m.camera_pct_s, 1),
          sujeito: num(m.sujeito_pct_s, 1),
          escuro: num(m.escuro_pct, 1),
          corViva: num(m.cor_viva_pct, 1),
        }
      : null,
    tese: semTravessao(p.tese) || null,
    regras: Array.isArray(p.regras) ? p.regras.map(semTravessao) : [],
  };
  if (p.tipo === 'op') {
    base.preRefrao = p.curva_pre_refrao || null;
    base.titulo = p.entrada_titulo || null;
    base.elenco = p.papel_elenco || null;
  } else {
    base.dispositivo = p.dispositivo_ed || null;
    base.creditos = p.integracao_creditos || null;
    base.funcao = p.funcao_pos_ep || null;
  }
  return base;
});

function resumo(tipo) {
  const lista = pecas.filter((p) => p.tipo === tipo);
  const med = lista.map((p) => p.medida).filter(Boolean);
  return {
    total: lista.length,
    medidas: med.length,
    planos: mediana(med.map((m) => m.planos)),
    plano: num(mediana(med.map((m) => m.plano))),
    camera: num(mediana(med.map((m) => m.camera)), 1),
    sujeito: num(mediana(med.map((m) => m.sujeito)), 1),
    escuro: num(mediana(med.map((m) => m.escuro)), 1),
    custo: conta(lista, 'custo'),
    escola: conta(lista, 'escola'),
    preRefrao: tipo === 'op' ? conta(lista, 'preRefrao') : undefined,
    dispositivo: tipo === 'ed' ? conta(lista, 'dispositivo') : undefined,
  };
}

const saida = {
  geradoEm: new Date().toISOString().slice(0, 10),
  resumo: { op: resumo('op'), ed: resumo('ed') },
  vocab,
  pecas,
};

mkdirSync(dirname(SAIDA), { recursive: true });
writeFileSync(SAIDA, JSON.stringify(saida));
const r = saida.resumo;
console.log(`data.json: ${pecas.length} peças (${r.op.total} OP, ${r.ed.total} ED), ${(JSON.stringify(saida).length / 1024).toFixed(0)} KB`);
console.log(`OP: ${r.op.planos} planos, plano ${r.op.plano}s, sujeito ${r.op.sujeito}%/s | ED: ${r.ed.planos} planos, plano ${r.ed.plano}s, sujeito ${r.ed.sujeito}%/s`);
console.log(`sem embed: ${pecas.filter((p) => !p.embed).map((p) => p.id).join(', ') || 'nenhuma'} · sem yt: ${pecas.filter((p) => !p.yt).map((p) => p.id).join(', ') || 'nenhuma'}`);
