#!/usr/bin/env node
// Busca ID, nota e votos reais do IMDb para todas as obras em fontes.json.
// Usa o endpoint público de sugestão do IMDb + o dataset diário oficial
// (https://datasets.imdbws.com/title.ratings.tsv.gz), sem scraping e sem chave.
// Uso: node banco/imdb.mjs [--forca]

import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';

const AQUI = dirname(fileURLToPath(import.meta.url));
const FONTES_PATH = join(AQUI, 'fontes.json');
const ACERVO_PRIVADO = process.env.BANCO_ANIME_ACERVO || join(AQUI, '..', 'acervo');
const CACHE_DIR = join(ACERVO_PRIVADO, 'cache');
const RATINGS_GZ = join(CACHE_DIR, 'title.ratings.tsv.gz');

// Overrides explícitos onde o título tem homônimos fortes ou várias temporadas
const ID_FIXO = {
  'Monster': 'tt0434706',
  'Attack on Titan': 'tt2560140',
  'Jujutsu Kaisen': 'tt12343534',
};

const BUSCA_OVERRIDE = {
  'Berserk (1997)': { q: 'Berserk 1997', tipo: 'tvSeries' },
  'Hunter x Hunter (2011)': { q: 'Hunter x Hunter 2011', tipo: 'tvSeries' },
  'Monster': { q: 'Monster Naoki Urasawa 2004', tipo: 'tvSeries' },
  'Paprika': { q: 'Paprika 2006', tipo: 'movie' },
  'Mononoke': { q: 'Mononoke 2007', tipo: 'tvSeries' },
  'Yomi no Tsugai': { q: 'Yomi no Tsugai', tipo: 'tvSeries' },
  'Anohana': { q: 'Anohana: The Flower We Saw That Day', tipo: 'tvSeries' },
  'Parasyte -the maxim-': { q: 'Parasyte: The Maxim', tipo: 'tvSeries' },
  'The Apothecary Diaries': { q: 'Kusuriya no Hitorigoto', tipo: 'tvSeries' },
  'Delicious in Dungeon': { q: 'Delicious in Dungeon', tipo: 'tvSeries' },
  'Demon Slayer': { q: 'Demon Slayer: Kimetsu no Yaiba', tipo: 'tvSeries' },
  'FLCL': { q: 'FLCL 2000', tipo: 'tvMiniSeries' },
  'Odd Taxi': { q: 'Odd Taxi 2021', tipo: 'tvSeries' },
  'Oshi no Ko': { q: 'Oshi no Ko 2023', tipo: 'tvSeries' },
};

async function baixaRatings(forca) {
  mkdirSync(CACHE_DIR, { recursive: true });
  if (existsSync(RATINGS_GZ) && !forca) return RATINGS_GZ;
  console.log('Baixando dataset oficial de notas do IMDb (title.ratings.tsv.gz)...');
  const res = await fetch('https://datasets.imdbws.com/title.ratings.tsv.gz');
  if (!res.ok) throw new Error(`HTTP ${res.status} ao baixar title.ratings.tsv.gz`);
  await pipeline(res.body, createWriteStream(RATINGS_GZ));
  console.log('Dataset de notas salvo em cache.');
  return RATINGS_GZ;
}

function normaliza(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\(\d{4}\)/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function resolveImdbId(obra, ano) {
  const ov = BUSCA_OVERRIDE[obra];
  const query = ov ? ov.q : obra;
  const slug = encodeURIComponent(query.toLowerCase().trim());
  const url = `https://v3.sg.media-imdb.com/suggestion/x/${slug}.json`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) return null;
  const data = await res.json();
  const itens = (data.d || []).filter((x) => x.id?.startsWith('tt'));
  if (!itens.length) return null;

  const alvoNorm = normaliza(obra);
  const scored = itens.map((it) => {
    let pts = 0;
    const lblNorm = normaliza(it.l);
    const qid = it.qid || '';
    if (lblNorm === alvoNorm) pts += 80;
    else if (lblNorm.includes(alvoNorm) || alvoNorm.includes(lblNorm)) pts += 45;

    if (ano && it.y) {
      const diff = Math.abs(Number(it.y) - Number(ano));
      if (diff === 0) pts += 90;
      else if (diff === 1) pts += 50;
      else if (diff <= 2) pts += 15;
      else pts -= Math.min(80, diff * 10);
    }

    if (ov?.tipo) {
      if (qid === ov.tipo) pts += 40;
    } else {
      if (qid === 'tvSeries' || qid === 'tvMiniSeries') pts += 35;
      else if (qid === 'movie' && obra !== 'Paprika') pts -= 25;
      else if (qid === 'videoGame' || qid === 'tvEpisode') pts -= 60;
    }

    return { it, pts };
  });

  scored.sort((a, b) => b.pts - a.pts);
  const top = scored[0];
  if (!top || top.pts < 20) return null;
  return { id: top.it.id, titulo: top.it.l, ano: top.it.y || null, qid: top.it.qid || null };
}

async function carregaNotas(idsSet) {
  const mapa = new Map();
  const rl = createInterface({
    input: createReadStream(RATINGS_GZ).pipe(createGunzip()),
    crlfDelay: Infinity,
  });
  let primeira = true;
  for await (const linha of rl) {
    if (primeira) { primeira = false; continue; }
    const tab1 = linha.indexOf('\t');
    if (tab1 < 0) continue;
    const tconst = linha.slice(0, tab1);
    if (!idsSet.has(tconst)) continue;
    const resto = linha.slice(tab1 + 1).split('\t');
    mapa.set(tconst, {
      nota: Number(resto[0]),
      votos: Number(resto[1]),
    });
    if (mapa.size === idsSet.size) break;
  }
  return mapa;
}

async function main() {
  const forca = process.argv.includes('--forca');
  await baixaRatings(forca);
  const fontes = JSON.parse(readFileSync(FONTES_PATH, 'utf8'));

  // Agrupa por obra+ano únicos
  const unicos = new Map();
  for (const f of fontes) {
    const chave = `${f.obra}||${f.ano ?? ''}`;
    if (!unicos.has(chave)) unicos.set(chave, { obra: f.obra, ano: f.ano, imdb_id: f.imdb_id || null });
  }

  const resolvidos = new Map();
  for (const [chave, info] of unicos.entries()) {
    if (ID_FIXO[info.obra]) {
      resolvidos.set(chave, { id: ID_FIXO[info.obra], titulo: info.obra, ano: info.ano, qid: 'tvSeries' });
      console.log(`  FIX ${info.obra} (${info.ano}) -> ${ID_FIXO[info.obra]}`);
      continue;
    }
    if (info.imdb_id && !forca) {
      resolvidos.set(chave, { id: info.imdb_id, titulo: info.obra, ano: info.ano });
      continue;
    }
    const r = await resolveImdbId(info.obra, info.ano);
    if (r) {
      resolvidos.set(chave, r);
      console.log(`  OK  ${info.obra} (${info.ano}) -> ${r.id} "${r.titulo}" (${r.ano}, ${r.qid})`);
    } else {
      console.log(`  --  ${info.obra} (${info.ano}) -> não encontrado`);
    }
  }

  const idsSet = new Set([...resolvidos.values()].map((r) => r.id));
  const notas = await carregaNotas(idsSet);

  let comNota = 0;
  for (const f of fontes) {
    const chave = `${f.obra}||${f.ano ?? ''}`;
    const res = resolvidos.get(chave);
    if (res) {
      f.imdb_id = res.id;
      const n = notas.get(res.id);
      if (n) {
        f.imdb_nota = n.nota;
        f.imdb_votos = n.votos;
        comNota++;
      } else {
        f.imdb_nota = null;
        f.imdb_votos = null;
      }
    }
  }

  writeFileSync(FONTES_PATH, JSON.stringify(fontes, null, 2) + '\n', 'utf8');
  console.log(`\nConcluído: ${comNota}/${fontes.length} peças com nota do IMDb gravada em fontes.json.`);
}

main();
