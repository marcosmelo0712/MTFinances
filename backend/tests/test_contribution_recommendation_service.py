import pytest

from app.services.contribution_recommendation_service import (
    EtfSharePrices,
    PortfolioBalances,
    calcular_metas_por_idade,
    calcular_recomendacao_aporte_mensal,
    dividir_reserva_e_carteira,
)


def test_passo1_fases_reserva():
    # Fase 1: Colchão Inicial (< 1x custo essencial)
    f1 = dividir_reserva_e_carteira(500.0, 3000.0, 1500.0)
    assert f1.fase == 1
    assert f1.aporte_reserva_base == 500.0
    assert f1.orcamento_carteira == 0.0

    # Fase 2: Construção Híbrida (>= 1x e < 6x custo essencial)
    f2 = dividir_reserva_e_carteira(500.0, 3000.0, 3000.0)
    assert f2.fase == 2
    assert f2.aporte_reserva_base == 400.0
    assert f2.orcamento_carteira == 100.0

    # Fase 3: Reserva Completa (>= 6x custo essencial)
    f3 = dividir_reserva_e_carteira(500.0, 3000.0, 18000.0)
    assert f3.fase == 3
    assert f3.aporte_reserva_base == 0.0
    assert f3.orcamento_carteira == 500.0


def test_passo2_metas_por_idade_29_anos():
    metas = calcular_metas_por_idade(29)
    assert metas["B5P211"] == pytest.approx(0.29)
    assert metas["BTC"] == pytest.approx(0.05)
    assert metas["MUND11"] == pytest.approx(0.66)
    assert sum(metas.values()) == pytest.approx(1.0)


def test_cenario_base_evolucao_mes_1_ao_mes_5():
    """Valida o cenário base: Idade 29 anos, Sobra R$ 500, MUND11 R$ 95, B5P211 R$ 116 do Mês 1 ao Mês 5."""
    saldos_carteira = PortfolioBalances(MUND11=0.0, B5P211=0.0, BTC=0.0)
    saldo_reserva = 3000.0  # Fase 2 (Construção Híbrida)
    precos = EtfSharePrices(MUND11=95.0, B5P211=116.0)

    historico = []
    for _ in range(5):
        res = calcular_recomendacao_aporte_mensal(
            sobra_prevista_mes=500.0,
            custo_essencial_mensal=3000.0,
            saldo_reserva_atual=saldo_reserva,
            idade_usuario=29,
            saldos_atuais_carteira=saldos_carteira,
            precos_cota=precos,
            margem_flex_reserva=30.0,
            ticket_minimo_btc=25.0,
        )
        historico.append(res)
        saldos_carteira = res.saldos_finais_carteira
        saldo_reserva = res.saldo_final_reserva

    # Mês 1: Compra 1 cota MUND11 (R$ 95), devolve R$ 5 de troco -> Reserva recebe R$ 405
    m1 = historico[0]
    assert m1.ativo_vencedor == "MUND11"
    assert m1.compras.MUND11.cotas == 1
    assert m1.compras.B5P211.cotas == 0
    assert m1.compras.BTC.valor_total == 0.0
    assert m1.aporte_reserva_final == pytest.approx(405.0)
    assert m1.saldos_finais_carteira.to_dict() == {"MUND11": 95.0, "B5P211": 0.0, "BTC": 0.0}

    # Mês 2: B5P211 mais atrasado (falta R$ 56,55 vs R$ 33,70 do MUND11).
    # Usa Regra do Flex (tira R$ 16 da Reserva) -> compra 1 cota B5P211 (R$ 116) e Reserva recebe R$ 384
    m2 = historico[1]
    assert m2.ativo_vencedor == "B5P211"
    assert m2.compras.B5P211.cotas == 1
    assert m2.compras.MUND11.cotas == 0
    assert m2.flex_utilizado == pytest.approx(16.0)
    assert m2.aporte_reserva_final == pytest.approx(384.0)
    assert m2.saldos_finais_carteira.to_dict() == {"MUND11": 95.0, "B5P211": 116.0, "BTC": 0.0}

    # Mês 3: MUND11 mais atrasado (falta R$ 110,26) -> compra 1 cota MUND11 (R$ 95), Reserva recebe R$ 405
    m3 = historico[2]
    assert m3.ativo_vencedor == "MUND11"
    assert m3.compras.MUND11.cotas == 1
    assert m3.aporte_reserva_final == pytest.approx(405.0)
    assert m3.saldos_finais_carteira.to_dict() == {"MUND11": 190.0, "B5P211": 116.0, "BTC": 0.0}

    # Mês 4: MUND11 mais atrasado (falta R$ 77,96) -> compra 1 cota MUND11 (R$ 95), Reserva recebe R$ 405
    m4 = historico[3]
    assert m4.ativo_vencedor == "MUND11"
    assert m4.compras.MUND11.cotas == 1
    assert m4.aporte_reserva_final == pytest.approx(405.0)
    assert m4.saldos_finais_carteira.to_dict() == {"MUND11": 285.0, "B5P211": 116.0, "BTC": 0.0}

    # Mês 5: MUND11 mais atrasado (falta R$ 45,66) -> compra 1 cota MUND11 (R$ 95), Reserva recebe R$ 405
    m5 = historico[4]
    assert m5.ativo_vencedor == "MUND11"
    assert m5.compras.MUND11.cotas == 1
    assert m5.aporte_reserva_final == pytest.approx(405.0)
    assert m5.saldos_finais_carteira.to_dict() == {"MUND11": 380.0, "B5P211": 116.0, "BTC": 0.0}
