from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Literal

BogleheadAssetTicker = Literal["MUND11", "B5P211", "BTC"]
EmergencyReservePhase = Literal[1, 2, 3]
EmergencyReservePhaseName = Literal[
    "colchao_inicial",
    "construcao_hibrida",
    "reserva_completa",
]

DEFAULT_MARGEM_FLEX_RESERVA = 30.0
DEFAULT_TICKET_MINIMO_BTC = 25.0
DEFAULT_IDADE_USUARIO = 29
BTC_FIXED_TARGET = 0.05


def _round2(val: float) -> float:
    return round(float(val) + 1e-12, 2)


def _round6(val: float) -> float:
    return round(float(val) + 1e-12, 6)


@dataclass(frozen=True)
class PortfolioBalances:
    MUND11: float = 0.0
    B5P211: float = 0.0
    BTC: float = 0.0

    def to_dict(self) -> dict[BogleheadAssetTicker, float]:
        return {
            "MUND11": _round2(self.MUND11),
            "B5P211": _round2(self.B5P211),
            "BTC": _round2(self.BTC),
        }


@dataclass(frozen=True)
class EtfSharePrices:
    MUND11: float
    B5P211: float


@dataclass(frozen=True)
class Step1ReserveSplitResult:
    fase: EmergencyReservePhase
    nome_fase: EmergencyReservePhaseName
    percentual_reserva: float
    percentual_carteira: float
    aporte_reserva_base: float
    orcamento_carteira: float
    meta_colchao_inicial: float
    meta_reserva_completa: float


@dataclass
class AssetTransparencyItem:
    ativo: BogleheadAssetTicker
    saldo_atual: float
    percentual_atual: float
    meta_percentual: float
    meta_em_reais: float
    quanto_falta: float
    is_vencedor: bool = False
    saldo_pos_aporte: float = 0.0
    percentual_pos_aporte: float = 0.0


@dataclass(frozen=True)
class Step3PriorityQueueResult:
    saldo_carteira_atual: float
    bolo_total: float
    fila_ordenada: list[AssetTransparencyItem]
    ativo_prioritario: BogleheadAssetTicker | None


@dataclass
class EtfPurchaseItem:
    cotas: int
    preco_unitario: float
    valor_total: float


@dataclass
class BtcPurchaseItem:
    valor_total: float


@dataclass
class MonthlyPurchasesPlan:
    MUND11: EtfPurchaseItem
    B5P211: EtfPurchaseItem
    BTC: BtcPurchaseItem


@dataclass
class ContributionRecommendationResult:
    sobra_prevista_mes: float
    idade_considerada: int
    fase_reserva: EmergencyReservePhase
    nome_fase_reserva: EmergencyReservePhaseName
    meta_colchao_inicial: float
    meta_reserva_completa: float
    aporte_reserva_base: float
    orcamento_carteira_base: float
    aporte_reserva_final: float
    ajuste_reserva: float
    flex_utilizado: float
    troco_devolvido_reserva: float
    total_investido_carteira: float
    compras: MonthlyPurchasesPlan
    transparencia: list[AssetTransparencyItem]
    ativo_vencedor: BogleheadAssetTicker | None
    metas_percentuais: dict[BogleheadAssetTicker, float]
    saldos_iniciais_carteira: PortfolioBalances
    saldos_finais_carteira: PortfolioBalances
    saldo_inicial_reserva: float
    saldo_final_reserva: float


def calcular_idade_dinamica(
    data_nascimento: date,
    data_referencia: date | None = None,
) -> int:
    ref = data_referencia or date.today()
    idade = ref.year - data_nascimento.year
    if (ref.month, ref.day) < (data_nascimento.month, data_nascimento.day):
        idade -= 1
    return max(0, idade)


def dividir_reserva_e_carteira(
    sobra_prevista_mes: float,
    custo_essencial_mensal: float,
    saldo_reserva_atual: float,
) -> Step1ReserveSplitResult:
    """Passo 1: Divisão entre Reserva de Emergência e Carteira."""
    sobra_util = max(0.0, _round2(sobra_prevista_mes))
    custo_essencial = max(0.0, _round2(custo_essencial_mensal))
    saldo_reserva = max(0.0, _round2(saldo_reserva_atual))

    meta_colchao_inicial = _round2(1.0 * custo_essencial)
    meta_reserva_completa = _round2(6.0 * custo_essencial)

    if custo_essencial > 0 and saldo_reserva < meta_colchao_inicial:
        return Step1ReserveSplitResult(
            fase=1,
            nome_fase="colchao_inicial",
            percentual_reserva=1.0,
            percentual_carteira=0.0,
            aporte_reserva_base=sobra_util,
            orcamento_carteira=0.0,
            meta_colchao_inicial=meta_colchao_inicial,
            meta_reserva_completa=meta_reserva_completa,
        )

    if custo_essencial > 0 and saldo_reserva < meta_reserva_completa:
        aporte_reserva_base = _round2(sobra_util * 0.80)
        orcamento_carteira = _round2(sobra_util - aporte_reserva_base)
        return Step1ReserveSplitResult(
            fase=2,
            nome_fase="construcao_hibrida",
            percentual_reserva=0.80,
            percentual_carteira=0.20,
            aporte_reserva_base=aporte_reserva_base,
            orcamento_carteira=orcamento_carteira,
            meta_colchao_inicial=meta_colchao_inicial,
            meta_reserva_completa=meta_reserva_completa,
        )

    return Step1ReserveSplitResult(
        fase=3,
        nome_fase="reserva_completa",
        percentual_reserva=0.0,
        percentual_carteira=1.0,
        aporte_reserva_base=0.0,
        orcamento_carteira=sobra_util,
        meta_colchao_inicial=meta_colchao_inicial,
        meta_reserva_completa=meta_reserva_completa,
    )


def calcular_metas_por_idade(idade_usuario: int) -> dict[BogleheadAssetTicker, float]:
    """Passo 2: Definir as Porcentagens-Alvo da Carteira pela Idade."""
    idade_clamped = max(0, min(95, int(idade_usuario)))
    meta_b5p211 = _round6(idade_clamped / 100.0)
    meta_btc = BTC_FIXED_TARGET
    meta_mund11 = _round6(1.0 - meta_b5p211 - meta_btc)
    return {
        "MUND11": meta_mund11,
        "B5P211": meta_b5p211,
        "BTC": meta_btc,
    }


def calcular_fila_prioridade_ativos(
    saldos_atuais_carteira: PortfolioBalances,
    orcamento_carteira: float,
    metas_percentuais: dict[BogleheadAssetTicker, float],
) -> Step3PriorityQueueResult:
    """Passo 3: Descobrir Qual Ativo Está Mais Atrasado na Fila."""
    s_mund11 = max(0.0, _round2(saldos_atuais_carteira.MUND11))
    s_b5p211 = max(0.0, _round2(saldos_atuais_carteira.B5P211))
    s_btc = max(0.0, _round2(saldos_atuais_carteira.BTC))

    saldo_carteira_atual = _round2(s_mund11 + s_b5p211 + s_btc)
    bolo_total = _round2(saldo_carteira_atual + max(0.0, orcamento_carteira))

    saldos_map: dict[BogleheadAssetTicker, float] = {
        "MUND11": s_mund11,
        "B5P211": s_b5p211,
        "BTC": s_btc,
    }

    itens: list[AssetTransparencyItem] = []
    for ativo in ("MUND11", "B5P211", "BTC"):
        saldo_atual = saldos_map[ativo]
        pct_atual = (
            _round6(saldo_atual / saldo_carteira_atual)
            if saldo_carteira_atual > 0
            else 0.0
        )
        meta_pct = metas_percentuais[ativo]
        meta_reais = _round2(bolo_total * meta_pct)
        quanto_falta = _round2(meta_reais - saldo_atual)
        itens.append(
            AssetTransparencyItem(
                ativo=ativo,
                saldo_atual=saldo_atual,
                percentual_atual=pct_atual,
                meta_percentual=meta_pct,
                meta_em_reais=meta_reais,
                quanto_falta=quanto_falta,
                is_vencedor=False,
                saldo_pos_aporte=saldo_atual,
                percentual_pos_aporte=pct_atual,
            )
        )

    itens.sort(key=lambda x: x.quanto_falta, reverse=True)

    ativo_prioritario: BogleheadAssetTicker | None = None
    if itens and itens[0].quanto_falta > 0:
        itens[0].is_vencedor = True
        ativo_prioritario = itens[0].ativo

    return Step3PriorityQueueResult(
        saldo_carteira_atual=saldo_carteira_atual,
        bolo_total=bolo_total,
        fila_ordenada=itens,
        ativo_prioritario=ativo_prioritario,
    )


def calcular_recomendacao_aporte_mensal(
    *,
    sobra_prevista_mes: float,
    custo_essencial_mensal: float,
    saldo_reserva_atual: float,
    idade_usuario: int = DEFAULT_IDADE_USUARIO,
    saldos_atuais_carteira: PortfolioBalances | dict[str, float] | None = None,
    precos_cota: EtfSharePrices | dict[str, float],
    margem_flex_reserva: float = DEFAULT_MARGEM_FLEX_RESERVA,
    ticket_minimo_btc: float = DEFAULT_TICKET_MINIMO_BTC,
) -> ContributionRecommendationResult:
    """Executa os 4 passos do Motor de Recomendação de Aporte Mensal."""
    if isinstance(saldos_atuais_carteira, dict):
        saldos_iniciais = PortfolioBalances(
            MUND11=max(0.0, _round2(saldos_atuais_carteira.get("MUND11", 0.0))),
            B5P211=max(0.0, _round2(saldos_atuais_carteira.get("B5P211", 0.0))),
            BTC=max(0.0, _round2(saldos_atuais_carteira.get("BTC", 0.0))),
        )
    elif isinstance(saldos_atuais_carteira, PortfolioBalances):
        saldos_iniciais = PortfolioBalances(
            MUND11=max(0.0, _round2(saldos_atuais_carteira.MUND11)),
            B5P211=max(0.0, _round2(saldos_atuais_carteira.B5P211)),
            BTC=max(0.0, _round2(saldos_atuais_carteira.BTC)),
        )
    else:
        saldos_iniciais = PortfolioBalances()

    if isinstance(precos_cota, dict):
        preco_mund11 = max(0.0, _round2(precos_cota.get("MUND11", 0.0)))
        preco_b5p211 = max(0.0, _round2(precos_cota.get("B5P211", 0.0)))
    else:
        preco_mund11 = max(0.0, _round2(precos_cota.MUND11))
        preco_b5p211 = max(0.0, _round2(precos_cota.B5P211))

    passo1 = dividir_reserva_e_carteira(
        sobra_prevista_mes=sobra_prevista_mes,
        custo_essencial_mensal=custo_essencial_mensal,
        saldo_reserva_atual=saldo_reserva_atual,
    )
    metas_pct = calcular_metas_por_idade(idade_usuario)
    passo3_inicial = calcular_fila_prioridade_ativos(
        saldos_iniciais,
        passo1.orcamento_carteira,
        metas_pct,
    )

    caixa_disponivel = passo1.orcamento_carteira
    aporte_reserva_final = passo1.aporte_reserva_base
    flex_utilizado = 0.0
    troco_devolvido = 0.0

    sim_mund11 = saldos_iniciais.MUND11
    sim_b5p211 = saldos_iniciais.B5P211
    sim_btc = saldos_iniciais.BTC

    compras = MonthlyPurchasesPlan(
        MUND11=EtfPurchaseItem(cotas=0, preco_unitario=preco_mund11, valor_total=0.0),
        B5P211=EtfPurchaseItem(cotas=0, preco_unitario=preco_b5p211, valor_total=0.0),
        BTC=BtcPurchaseItem(valor_total=0.0),
    )

    comprou_algum_ativo = False

    if passo1.fase != 1 and caixa_disponivel > 0:
        for _ in range(10_000):
            if caixa_disponivel <= 0:
                break

            fila_rodada = calcular_fila_prioridade_ativos(
                PortfolioBalances(MUND11=sim_mund11, B5P211=sim_b5p211, BTC=sim_btc),
                caixa_disponivel,
                metas_pct,
            )

            comprou_nesta_rodada = False
            for item in fila_rodada.fila_ordenada:
                if item.quanto_falta <= 0:
                    continue

                if item.ativo in ("MUND11", "B5P211"):
                    preco_cota = preco_mund11 if item.ativo == "MUND11" else preco_b5p211
                    if preco_cota <= 0:
                        continue

                    etf_item = compras.MUND11 if item.ativo == "MUND11" else compras.B5P211

                    if preco_cota <= caixa_disponivel + 1e-9:
                        etf_item.cotas += 1
                        etf_item.valor_total = _round2(etf_item.valor_total + preco_cota)
                        caixa_disponivel = _round2(max(0.0, caixa_disponivel - preco_cota))
                        if item.ativo == "MUND11":
                            sim_mund11 = _round2(sim_mund11 + preco_cota)
                        else:
                            sim_b5p211 = _round2(sim_b5p211 + preco_cota)
                        comprou_algum_ativo = True
                        comprou_nesta_rodada = True
                        break

                    flex_max = min(max(0.0, margem_flex_reserva), aporte_reserva_final)
                    if (
                        not comprou_algum_ativo
                        and flex_max > 0
                        and preco_cota <= caixa_disponivel + flex_max + 1e-9
                    ):
                        dif_flex = _round2(preco_cota - caixa_disponivel)
                        etf_item.cotas += 1
                        etf_item.valor_total = _round2(etf_item.valor_total + preco_cota)
                        aporte_reserva_final = _round2(aporte_reserva_final - dif_flex)
                        flex_utilizado = dif_flex
                        caixa_disponivel = 0.0
                        if item.ativo == "MUND11":
                            sim_mund11 = _round2(sim_mund11 + preco_cota)
                        else:
                            sim_b5p211 = _round2(sim_b5p211 + preco_cota)
                        comprou_algum_ativo = True
                        comprou_nesta_rodada = True
                        break

                elif item.ativo == "BTC":
                    if (
                        caixa_disponivel >= ticket_minimo_btc - 1e-9
                        and item.quanto_falta >= ticket_minimo_btc - 1e-9
                    ):
                        valor_btc = _round2(min(caixa_disponivel, item.quanto_falta))
                        if valor_btc >= ticket_minimo_btc - 1e-9:
                            compras.BTC.valor_total = _round2(compras.BTC.valor_total + valor_btc)
                            caixa_disponivel = _round2(max(0.0, caixa_disponivel - valor_btc))
                            sim_btc = _round2(sim_btc + valor_btc)
                            comprou_algum_ativo = True
                            comprou_nesta_rodada = True
                            break

            if not comprou_nesta_rodada:
                break

        if caixa_disponivel > 0:
            troco_devolvido = _round2(caixa_disponivel)
            aporte_reserva_final = _round2(aporte_reserva_final + troco_devolvido)
            caixa_disponivel = 0.0

    saldos_finais = PortfolioBalances(MUND11=sim_mund11, B5P211=sim_b5p211, BTC=sim_btc)
    saldo_pos_total = _round2(sim_mund11 + sim_b5p211 + sim_btc)

    transparencia: list[AssetTransparencyItem] = []
    for item in passo3_inicial.fila_ordenada:
        saldo_pos = saldos_finais.to_dict()[item.ativo]
        pct_pos = _round6(saldo_pos / saldo_pos_total) if saldo_pos_total > 0 else 0.0
        transparencia.append(
            AssetTransparencyItem(
                ativo=item.ativo,
                saldo_atual=item.saldo_atual,
                percentual_atual=item.percentual_atual,
                meta_percentual=item.meta_percentual,
                meta_em_reais=item.meta_em_reais,
                quanto_falta=item.quanto_falta,
                is_vencedor=item.is_vencedor,
                saldo_pos_aporte=saldo_pos,
                percentual_pos_aporte=pct_pos,
            )
        )

    total_investido = _round2(
        compras.MUND11.valor_total + compras.B5P211.valor_total + compras.BTC.valor_total
    )
    saldo_inicial_reserva = max(0.0, _round2(saldo_reserva_atual))
    saldo_final_reserva = _round2(saldo_inicial_reserva + aporte_reserva_final)

    return ContributionRecommendationResult(
        sobra_prevista_mes=max(0.0, _round2(sobra_prevista_mes)),
        idade_considerada=max(0, min(95, int(idade_usuario))),
        fase_reserva=passo1.fase,
        nome_fase_reserva=passo1.nome_fase,
        meta_colchao_inicial=passo1.meta_colchao_inicial,
        meta_reserva_completa=passo1.meta_reserva_completa,
        aporte_reserva_base=passo1.aporte_reserva_base,
        orcamento_carteira_base=passo1.orcamento_carteira,
        aporte_reserva_final=aporte_reserva_final,
        ajuste_reserva=_round2(aporte_reserva_final - passo1.aporte_reserva_base),
        flex_utilizado=flex_utilizado,
        troco_devolvido_reserva=troco_devolvido,
        total_investido_carteira=total_investido,
        compras=compras,
        transparencia=transparencia,
        ativo_vencedor=passo3_inicial.ativo_prioritario,
        metas_percentuais=metas_pct,
        saldos_iniciais_carteira=saldos_iniciais,
        saldos_finais_carteira=saldos_finais,
        saldo_inicial_reserva=saldo_inicial_reserva,
        saldo_final_reserva=saldo_final_reserva,
    )
