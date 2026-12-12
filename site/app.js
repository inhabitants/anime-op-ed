(function () {
  'use strict';

  var D = null;
  var LISTA = [];
  var atual = -1;
  var filtro = { tipo: '', escola: '', custo: '', ordem: '', busca: '' };
  var ORDEM_CUSTO = ['so-still', 'still-camada', 'takes-calmos-koda', 'acao-pesada'];
  var TIPO = { op: 'Abertura', ed: 'Encerramento' };

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var br = function (n, casas) {
    if (n == null) return '-';
    return Number(n).toLocaleString('pt-BR', { maximumFractionDigits: casas == null ? 1 : casas });
  };
  var nome = function (campo, slug) {
    var v = D.vocab[campo] && D.vocab[campo].valores[slug];
    return v ? v.nome : slug;
  };
  var desc = function (campo, slug) {
    var v = D.vocab[campo] && D.vocab[campo].valores[slug];
    return v ? v.desc : '';
  };
  var vezes = function (a, b) { return Math.round(a / b); };
  var soma = function (obj, chaves) {
    return chaves.reduce(function (t, k) { return t + (obj[k] || 0); }, 0);
  };

  function cabecalho() {
    var op = D.resumo.op;
    var ed = D.resumo.ed;
    $('lead').innerHTML =
      'A abertura corta <strong>' + vezes(op.planos, ed.planos) + ' vezes mais</strong> que o encerramento, ' +
      'e o encerramento segura cada plano <strong>' + vezes(ed.plano, op.plano) + ' vezes mais</strong>. ' +
      'São ' + D.pecas.length + ' peças medidas quadro a quadro, cada uma com a tese e cinco regras pra levar pra sua.';

    var linhas = [
      ['Planos por peça', op.planos, ed.planos, ''],
      ['Duração do plano', op.plano, ed.plano, 's'],
      ['Movimento do personagem', op.sujeito, ed.sujeito, '%/s'],
      ['Quadro escuro', op.escuro, ed.escuro, '%'],
    ];
    $('compara').innerHTML = linhas.map(function (l) {
      var max = Math.max(l[1], l[2]) || 1;
      return '<div class="metrica"><div class="rot">' + l[0] + '</div><div class="par">' +
        lado('op', l[1], l[3], max) + lado('ed', l[2], l[3], max) + '</div></div>';
    }).join('');
    $('notaCompara').textContent =
      'Luz e câmera ficam parecidas nos dois. O que separa abertura de encerramento é o ritmo de corte e o quanto o personagem se mexe.';

    var parado = ['so-still', 'still-camada'];
    var pctEd = Math.round((soma(ed.custo, parado) / ed.total) * 100);
    var pctOp = Math.round(((op.custo['acao-pesada'] || 0) / op.total) * 100);
    $('subCusto').textContent =
      pctEd + '% dos encerramentos saem de imagem parada. ' + pctOp + '% das aberturas pedem ação pesada.';

    $('custo').innerHTML = ['op', 'ed'].map(function (t) {
      var r = D.resumo[t];
      var total = soma(r.custo, ORDEM_CUSTO) || 1;
      return '<div class="custo-linha"><div class="nome cor-' + t + '">' + TIPO[t] + 's</div><div class="trilho">' +
        ORDEM_CUSTO.map(function (k, i) {
          var n = r.custo[k] || 0;
          if (!n) return '';
          var pct = (n / total) * 100;
          return '<span class="c' + i + '" style="width:' + pct.toFixed(2) + '%" title="' + esc(nome('custo', k)) + ': ' + n + '">' +
            (pct >= 7 ? Math.round(pct) + '%' : '') + '</span>';
        }).join('') + '</div></div>';
    }).join('');
    $('legendaCusto').innerHTML = ORDEM_CUSTO.map(function (k, i) {
      return '<li><i class="c' + i + '"></i><span><b>' + esc(nome('custo', k)) + '</b>' + esc(cap(desc('custo', k))) + '</span></li>';
    }).join('');
  }

  function lado(t, v, un, max) {
    return '<div><div class="v cor-' + t + '">' + br(v) + (un ? '<small>' + un + '</small>' : '') + '</div>' +
      '<div class="q cor-' + t + '">' + TIPO[t] + '</div>' +
      '<div class="barra"><i class="fundo-' + t + '" style="width:' + ((v / max) * 100).toFixed(1) + '%"></i></div></div>';
  }

  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) + '.' : ''; }

  function opcoes() {
    var conta = function (campo) {
      var m = {};
      D.pecas.forEach(function (p) { if (p[campo]) m[p[campo]] = (m[p[campo]] || 0) + 1; });
      return m;
    };
    var esc1 = conta('escola');
    Object.keys(esc1).sort(function (a, b) { return esc1[b] - esc1[a]; }).forEach(function (k) {
      $('fEscola').insertAdjacentHTML('beforeend', '<option value="' + esc(k) + '">' + esc(nome('escola', k)) + ' (' + esc1[k] + ')</option>');
    });
    var cus = conta('custo');
    ORDEM_CUSTO.forEach(function (k) {
      if (cus[k]) $('fCusto').insertAdjacentHTML('beforeend', '<option value="' + k + '">' + esc(nome('custo', k)) + ' (' + cus[k] + ')</option>');
    });
  }

  function texto(p) {
    return [p.id, p.obra, p.seq, p.estudio, p.direcao, nome('escola', p.escola), p.tese].join(' ').toLowerCase();
  }

  function render() {
    var q = filtro.busca.trim().toLowerCase();
    LISTA = D.pecas.filter(function (p) {
      if (filtro.tipo && p.tipo !== filtro.tipo) return false;
      if (filtro.escola && p.escola !== filtro.escola) return false;
      if (filtro.custo && p.custo !== filtro.custo) return false;
      if (q && texto(p).indexOf(q) < 0) return false;
      return true;
    });
    var nota = function (p) { return p.imdb && p.imdb.nota != null ? p.imdb.nota : -1; };
    var planos = function (p) { return p.medida ? p.medida.planos : -1; };
    if (filtro.ordem === 'imdb') LISTA.sort(function (a, b) { return nota(b) - nota(a); });
    if (filtro.ordem === 'cortes') LISTA.sort(function (a, b) { return planos(b) - planos(a); });
    if (filtro.ordem === 'novo') LISTA.sort(function (a, b) { return (b.ano || 0) - (a.ano || 0); });
    if (filtro.ordem === 'antigo') LISTA.sort(function (a, b) { return (a.ano || 9999) - (b.ano || 9999); });

    $('conta').textContent = LISTA.length + ' de ' + D.pecas.length;
    $('grade').innerHTML = LISTA.length ? LISTA.map(card).join('') : '<div class="vazio">Nenhuma peça com esse filtro.</div>';
  }

  function card(p, i) {
    var meta = [p.seq, p.ano, p.estudio].filter(Boolean).join(' · ');
    return '<button class="card" data-i="' + i + '">' +
      '<div class="capa"><img loading="lazy" src="https://i.ytimg.com/vi/' + esc(p.yt) + '/mqdefault.jpg" alt="" />' +
      '<span class="selo cor-' + p.tipo + '">' + TIPO[p.tipo] + '</span>' +
      (p.imdb && p.imdb.nota != null ? '<span class="nota-imdb">IMDb ' + br(p.imdb.nota) + '</span>' : '') +
      '</div><div class="card-corpo"><div class="card-titulo">' + esc(p.obra) + '</div>' +
      '<div class="card-meta">' + esc(meta) + '</div>' +
      '<div class="chips">' + (p.escola ? '<span class="chip">' + esc(nome('escola', p.escola)) + '</span>' : '') +
      (p.custo ? '<span class="chip">' + esc(nome('custo', p.custo)) + '</span>' : '') + '</div></div></button>';
  }

  function abre(i) {
    if (i < 0 || i >= LISTA.length) return;
    atual = i;
    var p = LISTA[i];
    var m = p.medida;
    var yt = 'https://www.youtube.com/watch?v=' + encodeURIComponent(p.yt);

    $('palco').innerHTML =
      '<div class="video">' +
      (p.embed
        ? '<iframe src="https://www.youtube-nocookie.com/embed/' + esc(p.yt) + '?autoplay=1&rel=0&modestbranding=1" title="' + esc(p.obra) + '" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>'
        : '<img src="https://i.ytimg.com/vi/' + esc(p.yt) + '/hqdefault.jpg" alt="" /><div class="fora"><a class="btn btn-acento" href="' + yt + '" target="_blank" rel="noopener">Assistir no YouTube</a></div>') +
      '</div><div class="navega"><button class="btn" id="ant">← Anterior</button><button class="btn" id="prox">Próxima →</button></div>';

    var linha = [p.estudio, p.direcao ? 'direção de ' + p.direcao : null].filter(Boolean).map(esc).join(' · ');
    if (p.imdb) {
      linha += (linha ? ' · ' : '') + '<a href="https://www.imdb.com/title/' + esc(p.imdb.id) + '/" target="_blank" rel="noopener">IMDb ' +
        (p.imdb.nota != null ? br(p.imdb.nota) : '') + '</a>';
    }

    var medidas = m ? [
      ['Planos', br(m.planos, 0), ''],
      ['Plano', br(m.plano, 2), 's'],
      ['Duração', br(m.dur, 0), 's'],
      ['Desenhos', br(m.cadencia), '/s'],
      ['Personagem', br(m.sujeito), '%/s'],
      ['Câmera', br(m.camera), '%/s'],
      ['Escuro', br(m.escuro), '%'],
      ['Cor viva', br(m.corViva), '%'],
    ].map(function (x) {
      return '<div><div class="k">' + x[0] + '</div><div class="n">' + x[1] + (x[2] ? '<small>' + x[2] + '</small>' : '') + '</div></div>';
    }).join('') : '';

    var campos = p.tipo === 'op'
      ? ['escola', 'tecnica', 'paleta', 'quebra', 'fio', 'movimento', 'preRefrao', 'titulo', 'elenco', 'custo']
      : ['escola', 'tecnica', 'paleta', 'quebra', 'fio', 'movimento', 'dispositivo', 'creditos', 'funcao', 'custo'];
    var rotulos = campos.filter(function (c) { return p[c]; }).map(function (c) {
      return '<div><span>' + esc(D.vocab[c].rotulo) + '</span><span title="' + esc(cap(desc(c, p[c]))) + '">' + esc(nome(c, p[c])) + '</span></div>';
    }).join('');

    $('ficha').innerHTML =
      '<div class="ficha-topo"><div><div class="kicker cor-' + p.tipo + '">' + TIPO[p.tipo] + (p.ano ? ' · ' + p.ano : '') + '</div>' +
      '<h2 id="mTitulo">' + esc(p.obra) + (p.seq ? ' <span class="cor-' + p.tipo + '">' + esc(p.seq) + '</span>' : '') + '</h2>' +
      '<div class="linha">' + linha + '</div></div><button class="btn fecha" id="fecha" aria-label="Fechar">✕</button></div>' +
      (medidas ? '<div class="medidas">' + medidas + '</div>' : '') +
      (p.tese ? '<div class="sec"><p class="kicker">Tese</p><p>' + esc(p.tese) + '</p></div>' : '') +
      (p.regras.length ? '<div class="sec"><p class="kicker">Regras pra levar</p><ol>' + p.regras.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ol></div>' : '') +
      (rotulos ? '<div class="sec"><p class="kicker">Anatomia</p><div class="rotulos">' + rotulos + '</div></div>' : '');

    $('fecha').onclick = fecha;
    $('ant').onclick = function () { abre((atual - 1 + LISTA.length) % LISTA.length); };
    $('prox').onclick = function () { abre((atual + 1) % LISTA.length); };
    $('modal').classList.add('aberta');
    document.body.style.overflow = 'hidden';
    history.replaceState(null, '', '?p=' + p.id);
  }

  function fecha() {
    $('palco').innerHTML = '';
    $('modal').classList.remove('aberta');
    document.body.style.overflow = '';
    history.replaceState(null, '', location.pathname);
  }

  function liga() {
    document.querySelectorAll('.abas button').forEach(function (b) {
      b.addEventListener('click', function () {
        filtro.tipo = b.dataset.tipo;
        document.querySelectorAll('.abas button').forEach(function (x) { x.classList.toggle('ativa', x === b); });
        render();
      });
    });
    $('fEscola').addEventListener('change', function (e) { filtro.escola = e.target.value; render(); });
    $('fCusto').addEventListener('change', function (e) { filtro.custo = e.target.value; render(); });
    $('fOrdem').addEventListener('change', function (e) { filtro.ordem = e.target.value; render(); });
    $('fBusca').addEventListener('input', function (e) { filtro.busca = e.target.value; render(); });
    $('grade').addEventListener('click', function (e) {
      var c = e.target.closest('.card');
      if (c) abre(Number(c.dataset.i));
    });
    $('modal').addEventListener('click', function (e) { if (e.target.id === 'modal') fecha(); });
    document.addEventListener('keydown', function (e) {
      if (!$('modal').classList.contains('aberta')) return;
      if (e.key === 'Escape') fecha();
      if (e.key === 'ArrowRight') abre((atual + 1) % LISTA.length);
      if (e.key === 'ArrowLeft') abre((atual - 1 + LISTA.length) % LISTA.length);
    });
  }

  fetch('data.json?v=1')
    .then(function (r) { return r.json(); })
    .then(function (data) {
      D = data;
      cabecalho();
      opcoes();
      liga();
      render();
      var alvo = new URLSearchParams(location.search).get('p');
      if (alvo) {
        var i = LISTA.findIndex(function (p) { return p.id === alvo; });
        if (i >= 0) abre(i);
      }
    });
})();
