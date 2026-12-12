#!/usr/bin/env node
// Banco de aberturas (OP) e encerramentos (ED) de anime.
//   node banco/anime.mjs constroi
//   node banco/anime.mjs eixos [--tipo op|ed]
//   node banco/anime.mjs busca [texto] [--tipo op|ed] [--escola sombria] [--custo so-still] [--medido] [--baixado]
//   node banco/anime.mjs ficha OP-001 ED-001
//   node banco/anime.mjs compara
//   node banco/anime.mjs lacunas [--tipo op|ed]
//   node banco/anime.mjs adiciona --tipo ed --obra "Frieren" --seq ED1 --ano 2023 --estudio "Madhouse" --url "https://..."

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EIXOS_COMUNS,
  EIXOS_ED,
  EIXOS_OP,
  calculaLacunas,
  comparaTipos,
  eixosPara,
  filtra,
  montaPeca,
  pastaTipo,
  proximoId,
  validaRotulo,
} from './nucleo.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const FONTES_PATH = join(AQUI, 'fontes.json');
const BANCO_PATH = join(AQUI, 'pecas.jsonl');
const CATALOGO_PATH = join(AQUI, 'CATALOGO.md');
const ACERVO_PRIVADO = process.env.BANCO_ANIME_ACERVO || join(AQUI, '..', 'acervo');

const [comando, ...resto] = process.argv.slice(2);

function args(lista) {
  const flags = {};
  const soltos = [];
  for (let i = 0; i < lista.length; i++) {
    const a = lista[i];
    if (!a.startsWith('--')) { soltos.push(a); continue; }
    const chave = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    const prox = lista[i + 1];
    if (prox === undefined || prox.startsWith('--')) flags[chave] = true;
    else { flags[chave] = prox; i++; }
  }
  return { flags, soltos };
}

function leJson(caminho) {
  if (!existsSync(caminho)) return null;
  return JSON.parse(readFileSync(caminho, 'utf8'));
}

function videoLocal(fonte) {
  const pasta = join(ACERVO_PRIVADO, pastaTipo(fonte.tipo));
  for (const ext of ['mp4', 'webm', 'mkv']) {
    const p = join(pasta, `${fonte.id}.${ext}`);
    if (existsSync(p)) return p;
  }
  return null;
}

function carregaBanco() {
  if (!existsSync(BANCO_PATH)) {
    console.error('sem pecas.jsonl: rode `node banco/anime.mjs constroi`');
    process.exit(1);
  }
  return readFileSync(BANCO_PATH, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

const fmt = (n, suf = '') => (n == null ? '-' : `${String(n).replace('.', ',')}${suf}`);

function statusTag(p) {
  const s = [];
  if (p.status.baixado) s.push('V');
  if (p.status.medido) s.push('M');
  if (p.status.lido) s.push('L');
  return s.length ? `[${s.join('')}]` : '[--]';
}

function linhaBusca(p) {
  const med = p.medida ? `${String(p.medida.planos ?? '-').padStart(3)}pl ${fmt(p.medida.dur_mediana_s, 's').padStart(6)}` : '   -      -';
  const extra = p.tipo === 'ed' ? (p.dispositivo_ed || '-') : (p.curva_pre_refrao || '-');
  return `${p.id.padEnd(7)} ${statusTag(p).padEnd(6)} ${(p.escola || '-').padEnd(16)} ${(p.tecnica_base || '-').padEnd(16)} ${(p.custo_producao_ia || '-').padEnd(17)} ${med}  ${extra.padEnd(19)} ${p.obra} ${p.seq}`.trimEnd();
}

function mostraFicha(p) {
  const imdbTxt = p.imdb_nota != null ? ` | IMDb ${fmt(p.imdb_nota)} (${p.imdb_votos ? p.imdb_votos.toLocaleString('pt-BR') + ' votos' : ''})` : '';
  console.log(`\n${p.id}  ${p.obra} ${p.seq}${p.ano ? ` (${p.ano})` : ''}${p.estudio ? ` | ${p.estudio}` : ''}${imdbTxt}  ${statusTag(p)}`);
  console.log(`  tipo: ${p.tipo.toUpperCase()} | escola: ${p.escola || '-'} | tecnica: ${p.tecnica_base || '-'} | paleta: ${p.paleta_regra || '-'}`);
  console.log(`  quebra: ${p.quebra_tecnica || '-'} | fio: ${p.fio_condutor || '-'} | movimento: ${p.motor_movimento || '-'} | custo IA: ${p.custo_producao_ia || '-'}`);
  if (p.tipo === 'op') {
    console.log(`  OP -> pre-refrao: ${p.curva_pre_refrao || '-'} | titulo: ${p.entrada_titulo || '-'} | elenco: ${p.papel_elenco || '-'}`);
  } else {
    console.log(`  ED -> dispositivo: ${p.dispositivo_ed || '-'} | creditos: ${p.integracao_creditos || '-'} | pos-ep: ${p.funcao_pos_ep || '-'}`);
  }
  if (p.medida) {
    const m = p.medida;
    console.log(`  medida: ${fmt(m.dur_s, 's')} | ${m.planos ?? '-'} planos (mediana ${fmt(m.dur_mediana_s, 's')}, min ${fmt(m.dur_min_s, 's')}, max ${fmt(m.dur_max_s, 's')}) | cadencia ${fmt(m.cadencia_real_fps, ' des/s')}`);
    console.log(`  mov/luz/som: cam ${fmt(m.camera_pct_s, '%/s')} vs suj ${fmt(m.sujeito_pct_s, '%/s')} | escuro ${fmt(m.escuro_pct, '%')} (${m.paleta_temp || '-'}) | BPM ${fmt(m.bpm)} | ${m.sincronia_veredito || '-'}`);
  } else {
    console.log('  medida: pendente (rode ingere.mjs para medir no decupa.py)');
  }
  if (p.tese) console.log(`  tese: ${p.tese}`);
  if (p.regras?.length) {
    console.log('  regras:');
    p.regras.forEach((r, i) => console.log(`    ${i + 1}. ${r}`));
  }
  if (p.notas) console.log(`  notas: ${p.notas}`);
  console.log(`  url: ${p.url || `(busca: ${p.busca_yt || 'nao definida'})`}`);
  const local = videoLocal(p);
  console.log(`  acervo privado: ${local || 'ainda nao baixado'}`);
}

export function constroi() {
  const fontes = leJson(FONTES_PATH);
  if (!Array.isArray(fontes)) {
    console.error('fontes.json ausente ou invalido');
    process.exit(1);
  }
  const erros = [];
  const banco = fontes.map((f) => {
    const medida = leJson(join(AQUI, 'medidas', `${f.id}.json`));
    const leitura = leJson(join(AQUI, 'leituras', `${f.id}.json`));
    if (leitura?.rotulo) {
      const v = validaRotulo(f.tipo, leitura.rotulo);
      if (!v.ok) erros.push(`${f.id}: ${v.erros.join('; ')}`);
    }
    return montaPeca(f, medida, leitura, Boolean(videoLocal(f)));
  });

  if (erros.length) {
    console.error('Erros de taxonomia encontrados:\n' + erros.map((e) => `  - ${e}`).join('\n'));
    process.exit(1);
  }

  writeFileSync(BANCO_PATH, banco.map((p) => JSON.stringify(p)).join('\n') + '\n', 'utf8');

  const comp = comparaTipos(banco);
  const md = [];
  md.push('# Catálogo do banco de anime (OP e ED)', '');
  md.push('Gerado por `node banco/anime.mjs constroi`. Não edite à mão: mude `fontes.json`, `medidas/*.json` ou `leituras/*.json`.', '');
  md.push('Legenda de status: `V` vídeo no acervo privado local (fora do git), `M` medido pelo `decupa.py`, `L` leitura técnica pronta.', '');
  md.push('## Resumo: OP vs ED', '');
  md.push('| Métrica | Aberturas (OP) | Encerramentos (ED) |', '|---|---|---|');
  md.push(`| Total na fila | ${comp.op.total} | ${comp.ed.total} |`);
  md.push(`| Medidos (` + '`decupa.py`' + `) | ${comp.op.medidos} | ${comp.ed.medidos} |`);
  md.push(`| Leituras técnicas | ${comp.op.lidos} | ${comp.ed.lidos} |`);
  md.push(`| Baixados no disco privado | ${comp.op.baixados} | ${comp.ed.baixados} |`);
  md.push(`| Planos (mediana) | ${fmt(comp.op.planos_mediana)} | ${fmt(comp.ed.planos_mediana)} |`);
  md.push(`| Duração do plano (mediana) | ${fmt(comp.op.dur_plano_mediana_s, ' s')} | ${fmt(comp.ed.dur_plano_mediana_s, ' s')} |`);
  md.push(`| Cadência real (mediana) | ${fmt(comp.op.cadencia_mediana_fps, ' des/s')} | ${fmt(comp.ed.cadencia_mediana_fps, ' des/s')} |`);
  md.push(`| Câmera vs sujeito (mediana) | ${fmt(comp.op.camera_mediana_pct_s, '%/s')} vs ${fmt(comp.op.sujeito_mediana_pct_s, '%/s')} | ${fmt(comp.ed.camera_mediana_pct_s, '%/s')} vs ${fmt(comp.ed.sujeito_mediana_pct_s, '%/s')} |`);
  md.push(`| Quadro escuro (mediana) | ${fmt(comp.op.escuro_mediana_pct, '%')} | ${fmt(comp.ed.escuro_mediana_pct, '%')} |`);
  md.push(`| BPM (mediana) | ${fmt(comp.op.bpm_mediana)} | ${fmt(comp.ed.bpm_mediana)} |`);
  md.push('');

  md.push('## Aberturas (OP)', '');
  md.push('| ID | Status | Obra | Seq | Ano | IMDb | Escola | Técnica | Pré-refrão | Custo IA | Planos / Mediana |', '|---|---|---|---|---|---|---|---|---|---|---|');
  for (const p of banco.filter((x) => x.tipo === 'op')) {
    const med = p.medida ? `${p.medida.planos} / ${fmt(p.medida.dur_mediana_s, 's')}` : '-';
    md.push(`| ${p.id} | ${statusTag(p)} | ${p.obra} | ${p.seq} | ${p.ano ?? ''} | ${fmt(p.imdb_nota)} | ${p.escola || '-'} | ${p.tecnica_base || '-'} | ${p.curva_pre_refrao || '-'} | ${p.custo_producao_ia || '-'} | ${med} |`);
  }
  md.push('');

  md.push('## Encerramentos (ED)', '');
  md.push('| ID | Status | Obra | Seq | Ano | IMDb | Escola | Técnica | Dispositivo ED | Créditos | Custo IA | Planos / Mediana |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const p of banco.filter((x) => x.tipo === 'ed')) {
    const med = p.medida ? `${p.medida.planos} / ${fmt(p.medida.dur_mediana_s, 's')}` : '-';
    md.push(`| ${p.id} | ${statusTag(p)} | ${p.obra} | ${p.seq} | ${p.ano ?? ''} | ${fmt(p.imdb_nota)} | ${p.escola || '-'} | ${p.tecnica_base || '-'} | ${p.dispositivo_ed || '-'} | ${p.integracao_creditos || '-'} | ${p.custo_producao_ia || '-'} | ${med} |`);
  }
  md.push('');

  writeFileSync(CATALOGO_PATH, md.join('\n'), 'utf8');
  console.log(`${banco.length} peças em pecas.jsonl e CATALOGO.md (OP: ${comp.op.total}, ED: ${comp.ed.total} | medidos: ${comp.op.medidos + comp.ed.medidos}, lidos: ${comp.op.lidos + comp.ed.lidos}, baixados: ${comp.op.baixados + comp.ed.baixados})`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (comando === 'constroi') {
    constroi();
  } else if (comando === 'eixos') {
    const { flags } = args(resto);
    const banco = carregaBanco();
    const lista = flags.tipo ? banco.filter((p) => p.tipo === flags.tipo) : banco;
    const mapa = eixosPara(flags.tipo);
    for (const [eixo, valores] of Object.entries(mapa)) {
      console.log(`\n--${eixo.replace(/_/g, '-')}`);
      for (const [k, desc] of Object.entries(valores)) {
        const n = lista.filter((p) => p[eixo] === k).length;
        console.log(`  ${k.padEnd(22)} ${String(n).padStart(3)}  ${desc}`);
      }
    }
    console.log('\nFiltros extras: --medido, --lido, --baixado, --pendente, --custo <valor>, --max N');
  } else if (comando === 'busca') {
    const { flags, soltos } = args(resto);
    const achados = filtra(carregaBanco(), { ...flags, texto: soltos.join(' ') || null });
    const max = Number(flags.max) || 40;
    console.log('ID      Status Escola           Técnica          Custo IA          Medida      OP/ED eixo          Obra');
    achados.slice(0, max).forEach((p) => console.log(linhaBusca(p)));
    console.log(`\n${achados.length} peças${achados.length > max ? `, mostrando ${max} (--max N)` : ''}. Ficha inteira: node banco/anime.mjs ficha <ID>`);
  } else if (comando === 'ficha') {
    const banco = carregaBanco();
    for (const id of resto) {
      const p = banco.find((x) => x.id.toLowerCase() === id.toLowerCase());
      if (p) mostraFicha(p);
      else console.log(`\n${id}: não existe no banco`);
    }
  } else if (comando === 'compara') {
    const c = comparaTipos(carregaBanco());
    console.log('\nComparativo OP vs ED (apenas peças já medidas entram nas medianas):');
    console.log(`  Total:      OP ${c.op.total} (medidos ${c.op.medidos}, lidos ${c.op.lidos}, baixados ${c.op.baixados}) | ED ${c.ed.total} (medidos ${c.ed.medidos}, lidos ${c.ed.lidos}, baixados ${c.ed.baixados})`);
    console.log(`  Planos:     OP ${fmt(c.op.planos_mediana)} | ED ${fmt(c.ed.planos_mediana)}`);
    console.log(`  Mediana pl: OP ${fmt(c.op.dur_plano_mediana_s, 's')} | ED ${fmt(c.ed.dur_plano_mediana_s, 's')}`);
    console.log(`  Cadência:   OP ${fmt(c.op.cadencia_mediana_fps, ' des/s')} | ED ${fmt(c.ed.cadencia_mediana_fps, ' des/s')}`);
    console.log(`  Cam / Suj:  OP ${fmt(c.op.camera_mediana_pct_s, '%/s')} / ${fmt(c.op.sujeito_mediana_pct_s, '%/s')} | ED ${fmt(c.ed.camera_mediana_pct_s, '%/s')} / ${fmt(c.ed.sujeito_mediana_pct_s, '%/s')}`);
    console.log(`  Escuro:     OP ${fmt(c.op.escuro_mediana_pct, '%')} | ED ${fmt(c.ed.escuro_mediana_pct, '%')}`);
    console.log(`  BPM:        OP ${fmt(c.op.bpm_mediana)} | ED ${fmt(c.ed.bpm_mediana)}`);
    console.log('  Top escolas OP:', c.op.top_escolas.map(([k, n]) => `${k}(${n})`).join(', ') || '-');
    console.log('  Top escolas ED:', c.ed.top_escolas.map(([k, n]) => `${k}(${n})`).join(', ') || '-');
    console.log('  Top custos  OP:', c.op.top_custos.map(([k, n]) => `${k}(${n})`).join(', ') || '-');
    console.log('  Top custos  ED:', c.ed.top_custos.map(([k, n]) => `${k}(${n})`).join(', ') || '-');
  } else if (comando === 'lacunas') {
    const { flags } = args(resto);
    const banco = carregaBanco();
    const tipos = flags.tipo ? [flags.tipo] : ['op', 'ed'];
    for (const t of tipos) {
      console.log(`\n=== Lacunas em ${t.toUpperCase()} (sobre peças já lidas) ===`);
      const lac = calculaLacunas(banco, t);
      for (const [eixo, info] of Object.entries(lac)) {
        console.log(`  ${eixo} (lidos=${info.total_lidos}):`);
        console.log(`    zerados: ${info.zerados.join(', ') || 'nenhum'}`);
        console.log(`    so 1:    ${info.raros.join(', ') || 'nenhum'}`);
      }
    }
  } else if (comando === 'adiciona') {
    const { flags } = args(resto);
    if (!flags.tipo || !['op', 'ed'].includes(flags.tipo) || !flags.obra) {
      console.error('uso: node banco/anime.mjs adiciona --tipo op|ed --obra "Nome" [--seq OP1] [--ano 2024] [--estudio "..."] [--escola sombria] [--url "https://..."] [--busca-yt "..."]');
      process.exit(1);
    }
    const fontes = leJson(FONTES_PATH) || [];
    const id = proximoId(fontes, flags.tipo);
    const novo = {
      id,
      tipo: flags.tipo,
      obra: flags.obra,
      seq: flags.seq || (flags.tipo === 'op' ? 'OP1' : 'ED1'),
      ano: flags.ano ? Number(flags.ano) : null,
      estudio: flags.estudio || null,
      diretor_seq: flags.diretorSeq || null,
      escola_alvo: flags.escola || null,
      url: flags.url || null,
      busca_yt: flags.buscaYt || `${flags.obra} ${flags.seq || (flags.tipo === 'op' ? 'opening' : 'ending')} creditless`,
      notas: flags.notas || null,
    };
    fontes.push(novo);
    writeFileSync(FONTES_PATH, JSON.stringify(fontes, null, 2) + '\n', 'utf8');
    console.log(`Adicionado ${id}: ${novo.obra} ${novo.seq}`);
    constroi();
  } else {
    console.log(`Uso: node banco/anime.mjs <comando>
  constroi           compila pecas.jsonl e CATALOGO.md
  eixos [--tipo]     mostra a taxonomia fechada com contagem
  busca [texto]      filtra por --tipo, --escola, --tecnica-base, --dispositivo-ed, --custo, --medido, --baixado, --pendente
  ficha <ID...>      abre a ficha completa de um ou mais IDs (ex.: OP-001 ED-001)
  compara            contrasta OP vs ED lado a lado
  lacunas [--tipo]   mostra escolas e técnicas sem cobertura
  adiciona           adiciona nova entrada em fontes.json com ID automático`);
  }
}
