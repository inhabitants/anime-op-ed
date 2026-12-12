# Banco de OP/ED de anime

[English](README.md) · **Português** · [Ao vivo](https://www.sapiensinteticos.com/anime)

158 aberturas e encerramentos de anime, medidos quadro a quadro e lidos como gramática.
Cada peça carrega os números (quantos planos, quanto dura cada um, quanto a câmera se
move contra o sujeito, quanto do quadro é escuro), uma tese numa frase, cinco regras
pra dirigir e rótulos de uma taxonomia fechada: escola, técnica base, regra de paleta,
quebra técnica, fio condutor, motor de movimento e quanto custaria fazer com IA.

[![A abertura corta, o encerramento respira: a capa do banco](media/card.jpg)](https://www.sapiensinteticos.com/anime)

É biblioteca de referência, não dataset de frame. Nenhum vídeo mora ou sai daqui: a
página toca o upload oficial pelo embed do YouTube, e o banco guarda só o que foi
medido e o que foi lido.

## O que o banco achou

| | Aberturas (80) | Encerramentos (78) |
|---|---|---|
| Planos por peça (mediana) | 32 | 8 |
| Duração mediana do plano | 1,6 s | 6,6 s |
| Movimento do personagem | 5,8 % do quadro/s | 2,4 % do quadro/s |
| Fração escura do quadro | 39,5 % | 37,9 % |
| Escola mais comum | psicológica (17), shōnen de ação (16) | melancólica (24) |
| O que cabe em IA hoje | 60 % pedem ação pesada | 46 % saem de imagem parada, 47 % de take calmo |

Abertura é marcha: mundo, elenco e conflito, cortados no tempo da música. Encerramento
é um dispositivo só, segurado por um minuto e meio. Mesmo escuro, mesma duração, um
quarto dos cortes.

## Use no seu trabalho

A ideia é aprender a gramática e fazer uma coisa sua.

- **Dirigir um clipe ou um curta.** Filtre por escola ou custo, abra três peças e
  copie as regras, não o desenho: "três marchas de corte, verso contemplativo acima de
  3 s, micro-cortes no pré-refrão, planos de 1 a 1,5 s no refrão" funciona com
  qualquer personagem.
- **LoRA de vídeo e de música.** Use a medida como brief e como régua, nunca como dado
  de treino. Ritmo, densidade de corte e escuro de uma escola viram números contra os
  quais a sua saída se confere, enquanto os pesos aprendem só com material que você
  fez ou de que tem os direitos.
- **Medir o seu corte.** O `decupagem/decupa.py` roda em qualquer arquivo ou link e
  devolve a mesma ficha, então dá pra pôr a sua edição do lado do banco e ver onde
  ela diverge.

## Rodar

A página é estática. Qualquer coisa que sirva arquivo serve:

```bash
git clone https://github.com/inhabitants/anime-op-ed
cd anime-op-ed
npx serve site
```

O banco é Node 20+ sem dependência:

```bash
node banco/anime.mjs eixos              # a taxonomia fechada com contagem
node banco/anime.mjs busca --escola melancolica --tipo ed
node banco/anime.mjs ficha OP-001       # uma ficha completa
node banco/anime.mjs compara            # aberturas vs encerramentos
node banco/anime.mjs lacunas            # escolas e técnicas que ninguém cobriu ainda
node --test banco/nucleo.test.mjs
```

## Somar uma peça

```bash
node banco/anime.mjs adiciona --tipo op --obra "Título" --seq OP1 --ano 2024 --estudio "Estúdio" --url https://www.youtube.com/watch?v=...
node banco/ingere.mjs --id OP-081       # mede + lê + reconstrói
node banco/publica.mjs                  # regenera site/data.json
```

O `ingere.mjs` baixa o vídeo pra uma pasta local `acervo/` (fora do git; aponte pra
outro lugar com `BANCO_ANIME_ACERVO`), mede no motor local e pede a leitura ao Gemini
pelo `banco/leitor.mjs`.

- **Medir** é local e de graça: Python 3.10+, `pip install -r requirements.txt`, mais
  `ffmpeg` e `yt-dlp` no path. Não tem modelo no meio, então o número não alucina.
- **Ler** pede `GEMINI_API_KEY` ([crie uma](https://aistudio.google.com/apikey)). O
  padrão é `gemini-3.5-flash-lite`, o mais barato que assiste vídeo; troque com
  `GEMINI_MODEL`. Os prompts estão em `banco/prompts/`, e todo rótulo é validado
  contra a taxonomia do `banco/nucleo.mjs`.

## Arquivos

- `site/`: a página (`index.html`, `app.js`, `styles.css`) e o `data.json` que ela lê.
- `banco/fontes.json`: as 160 fontes: título, sequência, ano, estúdio, nota no IMDb, link.
- `banco/medidas/`: o que o motor mediu, um JSON por peça.
- `banco/leituras/`: tese, cinco regras e rótulos, um JSON por peça.
- `banco/pecas.jsonl` e `banco/CATALOGO.md`: o banco compilado, refeito pelo `anime.mjs constroi`.
- `banco/nucleo.mjs`: a taxonomia e a validação. O vocabulário mora aqui.
- `decupagem/`: o motor de medida. Corte, duração de plano, fluxo óptico global vs
  residual, escuro, nitidez, onset e batida do áudio, folha de contato.

## Contribuir

Pull request é bem-vindo, principalmente peça nova (o comando `lacunas` lista as
escolas e técnicas sem cobertura), leitura melhor de uma peça que já está lá e medida
nova no motor. Faça fork e monte o seu banco de videoclipe, comercial ou trailer: o
motor não liga pro que mede.

## Licença

Código em MIT. Medidas, leituras, taxonomia e texto em CC BY 4.0. Os animes são dos
estúdios e detentores de direitos; este repositório aponta pro upload oficial e não
guarda nenhum trecho deles. Veja [LICENSE](LICENSE).

Feito na [Sapiens Sintéticos](https://www.sapiensinteticos.com/anime).
