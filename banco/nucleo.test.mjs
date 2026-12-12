import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculaLacunas,
  comparaTipos,
  extraiMedidaCompacta,
  filtra,
  montaPeca,
  proximoId,
  validaRotulo,
} from './nucleo.mjs';

describe('banco-anime nucleo', () => {
  it('valida rotulos de OP e ED contra o vocabulario fechado', () => {
    const opOk = validaRotulo('op', {
      escola: 'sombria',
      tecnica_base: 'cel-padrao',
      curva_pre_refrao: 'acelera',
      entrada_titulo: 'parada-musical',
    });
    assert.equal(opOk.ok, true);

    const edOk = validaRotulo('ed', {
      escola: 'melancolica',
      tecnica_base: 'still-animado',
      dispositivo_ed: 'still-em-2s',
      integracao_creditos: 'blocos-fade',
    });
    assert.equal(edOk.ok, true);

    const invalido = validaRotulo('ed', { dispositivo_ed: 'inventado' });
    assert.equal(invalido.ok, false);
    assert.match(invalido.erros[0], /dispositivo_ed/);
  });

  it('extrai medida compacta de ficha do decupa.py sem caminhos locais', () => {
    const compacta = extraiMedidaCompacta({
      fonte: { arquivo: 'C:/segredo/video.mp4' },
      container: { dur: 90.01, fps_container: 23.98 },
      cadencia: { cadencia_real: 9.9, dup_pct: 58.6 },
      ritmo: { planos: 36, cortes: 35, dur_mediana: 1.81, dur_min: 0.37, dur_max: 13.76 },
      movimento: { camera_pct_s: 0.0, sujeito_pct_s: 1.4, total_pct_s: 1.4 },
      luz: { escuro_pct: 58.45, paleta: 'quente' },
      som: { bpm: 129.2, sincronia: { na_grade_do_compasso: 20.0, veredito: 'sem relacao' } },
    });
    assert.equal(compacta.planos, 36);
    assert.equal(compacta.dur_mediana_s, 1.81);
    assert.equal(compacta.cadencia_real_fps, 9.9);
    assert.equal(compacta.arquivo, undefined);
  });

  it('gera proximo ID estavel por tipo', () => {
    const fontes = [{ id: 'OP-001' }, { id: 'OP-009' }, { id: 'ED-001' }];
    assert.equal(proximoId(fontes, 'op'), 'OP-010');
    assert.equal(proximoId(fontes, 'ed'), 'ED-002');
  });

  it('filtra, compara OP vs ED e aponta lacunas', () => {
    const op = montaPeca(
      { id: 'OP-001', tipo: 'op', obra: 'Teste OP', seq: 'OP1' },
      { planos: 40, dur_mediana_s: 1.2, cadencia_real_fps: 18, camera_pct_s: 4, sujeito_pct_s: 9, escuro_pct: 65, bpm: 170 },
      { rotulo: { escola: 'sombria', tecnica_base: 'cel-padrao', custo_producao_ia: 'acao-pesada', curva_pre_refrao: 'acelera' } },
      true,
    );
    const ed = montaPeca(
      { id: 'ED-001', tipo: 'ed', obra: 'Teste ED', seq: 'ED1' },
      { planos: 36, dur_mediana_s: 1.81, cadencia_real_fps: 9.9, camera_pct_s: 0, sujeito_pct_s: 1.4, escuro_pct: 58, bpm: 129 },
      { rotulo: { escola: 'melancolica', tecnica_base: 'still-animado', custo_producao_ia: 'still-camada', dispositivo_ed: 'still-em-2s' } },
      false,
    );
    const banco = [op, ed];
    assert.equal(filtra(banco, { tipo: 'ed', dispositivoEd: 'still-em-2s' }).length, 1);
    assert.equal(filtra(banco, { baixado: true }).length, 1);

    const comp = comparaTipos(banco);
    assert.equal(comp.op.cadencia_mediana_fps, 18);
    assert.equal(comp.ed.cadencia_mediana_fps, 9.9);

    const lac = calculaLacunas(banco, 'ed');
    assert.ok(lac.dispositivo_ed.zerados.includes('caminhada-loop'));
    assert.ok(lac.dispositivo_ed.raros.includes('still-em-2s'));
  });
});
