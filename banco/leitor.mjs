#!/usr/bin/env node
// Assiste um vídeo do YouTube no Gemini e devolve o JSON da leitura técnica no stdout.
// O Google busca o vídeo sozinho pelo link: nada é baixado nem subido daqui.
// Uso: GEMINI_API_KEY=... node banco/leitor.mjs <url-do-youtube> "<prompt>"
// Modelo: GEMINI_MODEL (padrão gemini-3.5-flash-lite, o mais barato que lê vídeo).

const [url, prompt] = process.argv.slice(2);
const chave = process.env.GEMINI_API_KEY;
const modelo = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

if (!url || !prompt) {
  console.error('uso: node banco/leitor.mjs <url-do-youtube> "<prompt>"');
  process.exit(1);
}
if (!chave) {
  console.error('falta GEMINI_API_KEY (crie uma em https://aistudio.google.com/apikey)');
  process.exit(1);
}

// A linha 2.5 só entende orçamento em tokens; da 3 em diante é por nível.
const pensamento = modelo.startsWith('gemini-2.5') ? { thinkingBudget: 0 } : { thinkingLevel: 'minimal' };

const corpo = (comPensamento) => ({
  contents: [{ parts: [{ fileData: { fileUri: url } }, { text: prompt }] }],
  generationConfig: {
    temperature: 0,
    responseMimeType: 'application/json',
    ...(comPensamento ? { thinkingConfig: pensamento } : {}),
  },
});

async function chama(comPensamento) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${chave}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo(comPensamento)) },
  );
  return { res, dado: await res.json() };
}

let { res, dado } = await chama(true);
// Modelo que não aceita o nível de pensamento pedido: roda de novo sem o teto.
if (res.status === 400 && /thinking/i.test(dado?.error?.message || '')) ({ res, dado } = await chama(false));
if (!res.ok) {
  console.error(`HTTP ${res.status}: ${dado?.error?.message || JSON.stringify(dado).slice(0, 400)}`);
  process.exit(1);
}

const u = dado.usageMetadata;
if (u) console.error(`tokens ${modelo}: entrada ${u.promptTokenCount ?? 0}, saída ${(u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0)}`);
const texto = dado.candidates?.[0]?.content?.parts?.map((p) => p.text).filter(Boolean).join('\n') || '';
if (!texto.trim()) {
  console.error(`resposta vazia (${dado.candidates?.[0]?.finishReason || 'sem candidato'})`);
  process.exit(1);
}
process.stdout.write(texto);
