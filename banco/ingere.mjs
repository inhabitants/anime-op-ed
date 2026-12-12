#!/usr/bin/env node
// Pipeline de ingestão do banco de anime (OP e ED):
//   1. Resolve URL TV-size real (65 a 125s, filtrando covers, reactions, loops e full songs)
//   2. Baixa o vídeo pro acervo local (acervo/<opening|ending>/<ID>.mp4, fora do git)
//   3. Mede no motor local decupagem/decupa.py (zero custo, números reais) -> medidas/<ID>.json
//   4. Lê técnica e taxonomia pelo Gemini (leitor.mjs, GEMINI_API_KEY) -> leituras/<ID>.json
//   5. Reconstrói pecas.jsonl e CATALOGO.md
//
// Uso:
//   node banco/ingere.mjs --id OP-001
//   node banco/ingere.mjs --so-baixa --so-pendentes --todos --concorrencia 3
//   node banco/ingere.mjs --so-mede --so-pendentes --todos --concorrencia 3
//   node banco/ingere.mjs --sem-leitura --so-pendentes --todos --concorrencia 2
//   node banco/ingere.mjs --so-le --so-pendentes --todos --limite 20 --concorrencia 3

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { eixosPara, extraiMedidaCompacta, pastaTipo, validaRotulo } from './nucleo.mjs';
import { constroi } from './anime.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = resolve(AQUI, '..');
const FONTES_PATH = join(AQUI, 'fontes.json');
const ACERVO_PRIVADO = process.env.BANCO_ANIME_ACERVO || join(RAIZ, 'acervo');

const BLOQUEIA_TITULO = /\b(cover|piano|guitar|violin|drum|bass|cello|flute|react|reaction|nightcore|8-?bit|remix|acoustic|metal|orchestral|english|spanish|portuguese|dub|live|concert|karaoke|instrumental|amv|mad|1\s*hour|10\s*hours|loop|explained|analysis|ranking|tier|shorts|gameplay|osu|synthesia|tutorial|chord|tabs|vocaloid|ai cover|trailer|teaser|pv|parade scene|fan\s*made|helluvaboss|ost|lyric|lyrics|audio|mashup|lofi|lo-fi|sub esp)\b/i;

function args(lista) {
  const flags = {};
  for (let i = 0; i < lista.length; i++) {
    const a = lista[i];
    if (!a.startsWith('--')) continue;
    const chave = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    const prox = lista[i + 1];
    if (prox === undefined || prox.startsWith('--')) flags[chave] = true;
    else { flags[chave] = prox; i++; }
  }
  return flags;
}

function rodaAsync(cmd, argv, cwd = RAIZ) {
  return new Promise((resolvePromise) => {
    const child = spawn(cmd, argv, {
      cwd,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
    child.on('error', (err) => resolvePromise({ status: 1, stdout, stderr: err.message }));
    child.on('close', (code) => resolvePromise({ status: code ?? 1, stdout, stderr }));
  });
}

function tokensBusca(fonte) {
  const stop = new Set(['the', 'and', 'for', 'with', 'from', 'anime', 'opening', 'ending', 'creditless', 'official', 'theme', 'movie', 'season', 'ver', 'clean']);
  const base = `${fonte.obra || ''} ${fonte.busca_yt || ''}`
    .toLowerCase()
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !stop.has(t) && !/^(op|ed)\d*$/i.test(t));
  return [...new Set(base)];
}

function pontuaCandidato(item, fonte, urlsUsadas) {
  const titulo = item.title || '';
  const dur = Number(item.duration || 0);
  if (!item.id || !dur) return -999;
  const urlCand = `https://www.youtube.com/watch?v=${item.id}`;
  if (urlsUsadas.has(urlCand)) return -999; // evita duplicar o mesmo video em dois IDs
  if (dur < 45 || dur > 175) return -999;
  if (BLOQUEIA_TITULO.test(titulo)) return -999;

  const tituloLow = titulo.toLowerCase();
  const toks = tokensBusca(fonte);
  const casou = toks.filter((t) => tituloLow.includes(t)).length;
  if (toks.length > 0 && casou === 0) return -999; // tem que citar algo da obra ou musica

  let pts = casou * 35;
  if (dur >= 75 && dur <= 110) pts += 120;
  else if (dur >= 65 && dur <= 125) pts += 80;
  else pts += 20;

  if (/creditless|ncop|nced|ノンクレジット|non-?credit|clean/i.test(titulo)) pts += 40;
  if (/official|crunchyroll|aniplex|mappa|toho|kadokawa|netflix|bandai|pony canyon/i.test(`${titulo} ${item.channel || ''}`)) pts += 30;
  if (fonte.tipo === 'op' && /\b(op\d*|opening)\b|オープニング/i.test(titulo)) pts += 25;
  if (fonte.tipo === 'ed' && /\b(ed\d*|ending)\b|エンディング/i.test(titulo)) pts += 25;
  if (fonte.tipo === 'op' && /\b(ed\d*|ending)\b|エンディング/i.test(titulo)) pts -= 140;
  if (fonte.tipo === 'ed' && /\b(op\d*|opening)\b|オープニング/i.test(titulo)) pts -= 140;
  if (/\bfull\b/i.test(titulo) && dur > 130) pts -= 60;
  if (item.view_count) pts += Math.min(15, Math.log10(Math.max(10, item.view_count)) * 2);
  return pts;
}

function salvaFontes(fontes) {
  writeFileSync(FONTES_PATH, JSON.stringify(fontes, null, 2) + '\n', 'utf8');
}

async function buscaCandidatosYt(query, fonte, urlsUsadas) {
  const r = await rodaAsync('yt-dlp', ['--dump-json', '--flat-playlist', '--no-warnings', `ytsearch10:${query}`]);
  if (r.status !== 0 || !r.stdout.trim()) return [];
  return r.stdout
    .trim()
    .split('\n')
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean)
    .map((item) => ({ item, pts: pontuaCandidato(item, fonte, urlsUsadas) }))
    .filter((x) => x.pts > 0)
    .sort((a, b) => b.pts - a.pts);
}

async function resolveCandidatos(fonte, fontes) {
  if (fonte.url) return [{ id: null, url: fonte.url, title: fonte.obra, duration: null }];
  if (!fonte.busca_yt) throw new Error(`${fonte.id}: sem url e sem busca_yt`);
  const urlsUsadas = new Set(fontes.filter((f) => f.id !== fonte.id && f.url).map((f) => f.url));
  console.log(`[${fonte.id}] buscando TV-size limpo: ${fonte.busca_yt}`);
  let candidatos = await buscaCandidatosYt(fonte.busca_yt, fonte, urlsUsadas);
  if (!candidatos.length && /\bcreditless\b/i.test(fonte.busca_yt)) {
    const semCreditless = fonte.busca_yt.replace(/\bcreditless\b/gi, '').replace(/\s+/g, ' ').trim();
    console.log(`[${fonte.id}] fallback sem creditless: ${semCreditless}`);
    candidatos = await buscaCandidatosYt(semCreditless, fonte, urlsUsadas);
  }
  if (!candidatos.length) {
    throw new Error(`${fonte.id}: nenhum candidato TV-size limpo encontrado para "${fonte.busca_yt}"`);
  }
  return candidatos.slice(0, 3).map(({ item }) => ({
    id: item.id,
    url: `https://www.youtube.com/watch?v=${item.id}`,
    title: item.title,
    duration: item.duration,
  }));
}

async function resolveUrl(fonte, fontes) {
  const cands = await resolveCandidatos(fonte, fontes);
  const escolhido = cands[0];
  if (!fonte.url) {
    fonte.url = escolhido.url;
    salvaFontes(fontes);
    console.log(`[${fonte.id}] escolhido (${escolhido.duration}s): ${escolhido.title}`);
  }
  return escolhido.url;
}

function caminhoVideo(fonte) {
  const pasta = join(ACERVO_PRIVADO, pastaTipo(fonte.tipo));
  mkdirSync(pasta, { recursive: true });
  return join(pasta, `${fonte.id}.mp4`);
}

async function baixar(fonte, fontes, altura, forca) {
  const destino = caminhoVideo(fonte);
  if (existsSync(destino) && !forca) {
    console.log(`[${fonte.id}] vídeo já está no acervo privado`);
    return destino;
  }
  const cands = await resolveCandidatos(fonte, fontes);
  const fmt = `bestvideo[height<=${altura}][ext=mp4]+bestaudio[ext=m4a]/best[height<=${altura}]/best`;
  let ultimoErro = '';
  for (const cand of cands) {
    console.log(`[${fonte.id}] baixando (${cand.duration ?? '?'}s) ${cand.title} -> ${destino}`);
    const r = await rodaAsync('yt-dlp', [
      '-f', fmt,
      '--merge-output-format', 'mp4',
      '--force-overwrites',
      '-o', destino,
      '--no-playlist',
      '--no-warnings',
      cand.url,
    ]);
    if (r.status === 0 && existsSync(destino)) {
      fonte.url = cand.url;
      salvaFontes(fontes);
      return destino;
    }
    ultimoErro = (r.stderr || r.stdout || '').slice(-300);
    console.log(`[${fonte.id}] falhou neste candidato, tentando próximo se houver...`);
  }
  throw new Error(`${fonte.id}: download falhou: ${ultimoErro}`);
}

async function medir(fonte, caminhoLocal, forca) {
  const saidaJson = join(AQUI, 'medidas', `${fonte.id}.json`);
  mkdirSync(join(AQUI, 'medidas'), { recursive: true });
  if (existsSync(saidaJson) && !forca) {
    console.log(`[${fonte.id}] medida já existe`);
    return;
  }
  const pastaTemp = join(ACERVO_PRIVADO, 'fichas-temp', fonte.id);
  mkdirSync(pastaTemp, { recursive: true });
  console.log(`[${fonte.id}] medindo no decupa.py...`);
  const r = await rodaAsync('python', [
    join(RAIZ, 'decupagem', 'decupa.py'),
    caminhoLocal,
    '--sem-contato',
    '-o',
    pastaTemp,
  ]);
  if (r.status !== 0) {
    throw new Error(`${fonte.id}: decupa.py falhou: ${(r.stderr || r.stdout || '').slice(-400)}`);
  }
  const fichaCompleta = JSON.parse(readFileSync(join(pastaTemp, 'ficha.json'), 'utf8'));
  const compacta = extraiMedidaCompacta(fichaCompleta);
  writeFileSync(saidaJson, JSON.stringify(compacta, null, 2) + '\n', 'utf8');
  console.log(`[${fonte.id}] medida salva: ${compacta.planos} planos, mediana ${compacta.dur_mediana_s}s, cadência ${compacta.cadencia_real_fps} des/s, escuro ${compacta.escuro_pct}%`);
}

function extraiJsonResposta(texto) {
  const limpo = texto.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const ini = limpo.indexOf('{');
  const fim = limpo.lastIndexOf('}');
  if (ini < 0 || fim < 0) throw new Error('resposta sem objeto JSON');
  return JSON.parse(limpo.slice(ini, fim + 1));
}

function dist(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[a.length][b.length];
}

function normalizaRotulo(tipo, rotulo = {}) {
  const mapa = eixosPara(tipo);
  const out = { ...rotulo };
  const aliases = {
    tecnica_base: { 'live-action': 'colagem-mista', 'lapiss-giz': 'lapis-giz', 'lapis-e-giz': 'lapis-giz' },
    motor_movimento: { 'body-contido': 'corpo-contido' },
    paleta_regra: { 'pastell-continuo': 'pastel-continuo' },
    fio_condutor: { 'rimas-de-forma': 'rima-de-forma' },
    funcao_pos_ep: {
      'focagem-total-no-personagem': 'foco-personagem',
      'fio-personagem': 'foco-personagem',
      'fio-condutor': 'foco-personagem',
    },
  };
  for (const [eixo, validos] of Object.entries(mapa)) {
    if (eixo === 'tipo' || !out[eixo]) continue;
    const raw = String(out[eixo]).trim().toLowerCase().replace(/_/g, '-');
    if (raw in validos) { out[eixo] = raw; continue; }
    if (aliases[eixo]?.[raw]) { out[eixo] = aliases[eixo][raw]; continue; }
    const melhor = Object.keys(validos)
      .map((k) => ({ k, d: dist(raw, k) }))
      .sort((a, b) => a.d - b.d)[0];
    if (melhor && melhor.d <= 3) out[eixo] = melhor.k;
  }
  return out;
}

async function lerTecnica(fonte, fontes, forca) {
  const saidaJson = join(AQUI, 'leituras', `${fonte.id}.json`);
  mkdirSync(join(AQUI, 'leituras'), { recursive: true });
  if (existsSync(saidaJson) && !forca) {
    console.log(`[${fonte.id}] leitura técnica já existe`);
    return;
  }
  const url = await resolveUrl(fonte, fontes);
  const prompt = readFileSync(join(AQUI, 'prompts', `${fonte.tipo}.txt`), 'utf8');
  console.log(`[${fonte.id}] leitura técnica via Gemini...`);
  const r = await rodaAsync('node', [join(AQUI, 'leitor.mjs'), url, prompt]);
  if (r.status !== 0 || !r.stdout.trim()) {
    throw new Error(`${fonte.id}: leitor.mjs falhou: ${(r.stderr || r.stdout || '').slice(-400)}`);
  }
  const parsed = extraiJsonResposta(r.stdout);
  parsed.rotulo = normalizaRotulo(fonte.tipo, parsed.rotulo);
  const val = validaRotulo(fonte.tipo, parsed.rotulo);
  if (!val.ok) {
    throw new Error(`${fonte.id}: rótulo fora do vocabulário: ${val.erros.join('; ')}`);
  }
  const finalObj = {
    atualizado_em: new Date().toISOString().slice(0, 10),
    ...parsed,
  };
  writeFileSync(saidaJson, JSON.stringify(finalObj, null, 2) + '\n', 'utf8');
  console.log(`[${fonte.id}] leitura salva: ${parsed.rotulo.escola} / ${parsed.rotulo.tecnica_base}`);
}

async function main() {
  const flags = args(process.argv.slice(2));
  const fontes = JSON.parse(readFileSync(FONTES_PATH, 'utf8'));
  const altura = Number(flags.altura) || 720;
  const forca = Boolean(flags.forca);
  const concorrencia = Math.max(1, Number(flags.concorrencia) || 1);

  const fazBaixa = flags.soBaixa || flags.semLeitura || (!flags.soMede && !flags.soLe);
  const fazMede = flags.soMede || flags.semLeitura || (!flags.soBaixa && !flags.soLe);
  const fazLe = flags.soLe || (!flags.soBaixa && !flags.soMede && !flags.semLeitura);

  let alvos = fontes;
  if (flags.id) {
    const ids = String(flags.id).split(',').map((s) => s.trim().toLowerCase());
    alvos = fontes.filter((f) => ids.includes(f.id.toLowerCase()));
  } else if (flags.tipo) {
    alvos = fontes.filter((f) => f.tipo === flags.tipo);
  } else if (!flags.todos) {
    console.log('Informe --id <ID>, --tipo <op|ed> ou --todos. Opções: --sem-leitura, --so-baixa, --so-mede, --so-le, --so-pendentes, --concorrencia N, --limite N, --altura 720, --forca');
    process.exit(0);
  }

  if (flags.soPendentes) {
    alvos = alvos.filter((f) => {
      const temVid = existsSync(caminhoVideo(f));
      if (flags.soMede && !fazBaixa && !temVid) return false;
      if (flags.soLe && !fazBaixa && !f.url) return false;
      const faltaVideo = fazBaixa && !temVid;
      const faltaMedida = fazMede && !existsSync(join(AQUI, 'medidas', `${f.id}.json`));
      const faltaLeitura = fazLe && !existsSync(join(AQUI, 'leituras', `${f.id}.json`));
      return faltaVideo || faltaMedida || faltaLeitura;
    });
  }

  if (flags.limite) alvos = alvos.slice(0, Number(flags.limite));
  console.log(`Iniciando ${alvos.length} peças (concorrência=${concorrencia}, baixa=${fazBaixa}, mede=${fazMede}, le=${fazLe})`);

  let idx = 0;
  let ok = 0;
  let falhas = 0;
  const errosLista = [];

  async function worker() {
    while (idx < alvos.length) {
      const fonte = alvos[idx++];
      try {
        let local = caminhoVideo(fonte);
        if (fazBaixa) local = await baixar(fonte, fontes, altura, forca);
        if (fazMede) {
          if (!existsSync(local)) local = await baixar(fonte, fontes, altura, false);
          await medir(fonte, local, forca);
        }
        if (fazLe) await lerTecnica(fonte, fontes, forca);
        ok++;
        if (ok % 10 === 0) constroi();
      } catch (err) {
        console.error(`[ERRO] ${err.message}`);
        errosLista.push(err.message);
        falhas++;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concorrencia, Math.max(1, alvos.length)) }, () => worker()));

  salvaFontes(fontes);
  constroi();
  console.log(`\nConcluído: ${ok} ok, ${falhas} falhas. Acervo privado em: ${ACERVO_PRIVADO}`);
  if (errosLista.length) {
    console.log('Falhas:\n' + errosLista.map((e) => `  - ${e}`).join('\n'));
  }
  if (falhas > 0) process.exit(1);
}

main();
