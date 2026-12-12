#!/usr/bin/env node
// Checa embedabilidade (YouTube oEmbed HTTP 200) e identifica canais oficiais
// para todas as URLs em fontes.json. Custo zero, sem chave de API.
// Uso: node banco/oembed.mjs [--concorrencia 8]

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const FONTES_PATH = join(AQUI, 'fontes.json');

const CANAL_OFICIAL = /(crunchyroll|mappa|aniplex|toho|netflix|kadokawa|pony canyon|bandai|warner bros|king records|avex|sony music|tms|funimation|vap|marvelous|dmm|nbcuniversal|twin engine|lantis|shochiku|flyingdog|sacra music|mbs|tbs|nhk|trigger|wit studio|madhouse|bones|cloverworks|production i\.?g|science saru|shaft|kyoto animation|ufotable|doga kobo|official|公式|チャンネル|anime|muse asia|ani-one)/i;

async function checaUm(fonte) {
  if (!fonte.url) {
    fonte.embedavel = false;
    fonte.yt_canal = null;
    fonte.yt_oficial = false;
    return { id: fonte.id, status: 'sem_url' };
  }
  const u = `https://www.youtube.com/oembed?url=${encodeURIComponent(fonte.url)}&format=json`;
  try {
    const res = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (res.status === 200) {
      const data = await res.json();
      const canal = data.author_name || null;
      fonte.embedavel = true;
      fonte.yt_canal = canal;
      fonte.yt_oficial = Boolean(canal && CANAL_OFICIAL.test(canal));
      return { id: fonte.id, status: 'ok', canal, oficial: fonte.yt_oficial };
    }
    fonte.embedavel = false;
    fonte.yt_canal = null;
    fonte.yt_oficial = false;
    return { id: fonte.id, status: `http_${res.status}` };
  } catch (err) {
    return { id: fonte.id, status: `erro_${err.message}` };
  }
}

async function main() {
  const idxC = process.argv.indexOf('--concorrencia');
  const conc = idxC >= 0 ? Math.max(1, Number(process.argv[idxC + 1]) || 8) : 8;
  const fontes = JSON.parse(readFileSync(FONTES_PATH, 'utf8'));

  let i = 0;
  const resultados = [];
  async function worker() {
    while (i < fontes.length) {
      const f = fontes[i++];
      resultados.push(await checaUm(f));
    }
  }
  await Promise.all(Array.from({ length: conc }, () => worker()));

  writeFileSync(FONTES_PATH, JSON.stringify(fontes, null, 2) + '\n', 'utf8');

  const ok = fontes.filter((f) => f.embedavel).length;
  const oficiais = fontes.filter((f) => f.embedavel && f.yt_oficial).length;
  const bloqueados = resultados.filter((r) => r.status !== 'ok' && r.status !== 'sem_url');
  const semUrl = resultados.filter((r) => r.status === 'sem_url');

  console.log(`oEmbed checado em ${fontes.length} peças:`);
  console.log(`  Embed OK (HTTP 200): ${ok}/${fontes.length}`);
  console.log(`  Em canal oficial:    ${oficiais}/${ok}`);
  console.log(`  Bloqueados/fora:     ${bloqueados.length}`);
  console.log(`  Sem URL:             ${semUrl.length}`);
  if (bloqueados.length) {
    console.log('Bloqueados:', bloqueados.map((b) => `${b.id}(${b.status})`).join(', '));
  }
}

main();
