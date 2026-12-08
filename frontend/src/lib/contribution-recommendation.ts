export type BogleheadAssetTicker = 'MUND11' | 'B5P211' | 'BTC'

export interface PortfolioBalances {
  MUND11: number
  B5P211: number
  BTC: number
}

export interface EtfSharePrices {
  MUND11: number
  B5P211: number
}

export interface ContributionRecommendationInput {
  /** Valor total em R$ previsto para sobrar no orçamento do mês (Ex: R$ 500,00) */
  sobraPrevistaMes: number
  /** Custo mensal básico de sobrevivência da casa em R$ */
  custoEssencialMensal: number
  /** Saldo atual acumulado na Reserva de Emergência em R$ */
  saldoReservaAtual: number
  /** Idade atual do usuário em anos (ex: 29). Pode ser omitida se dataNascimento for informada. */
  idadeUsuario?: number
  /** Data de nascimento (YYYY-MM-DD) opcional para cálculo dinâmico da idade */
  dataNascimento?: string | null
  /** Valor atual em R$ que o usuário já possui em cada um dos 3 ativos (MUND11, B5P211 e BTC) */
  saldosAtuaisCarteira: PortfolioBalances
  /** Preço unitário atual em R$ de 1 cota inteira de MUND11 e B5P211 */
  precosCota: EtfSharePrices
  /** Valor máximo que pode ser emprestado da fatia da Reserva para inteirar 1 cota (padrão = R$ 30,00) */
  margemFlexReserva?: number
  /** Valor mínimo em R$ para recomendar uma compra de Bitcoin (padrão = R$ 25,00) */
  ticketMinimoBTC?: number
}

export type EmergencyReservePhase = 1 | 2 | 3
export type EmergencyReservePhaseName =
  | 'colchao_inicial'
  | 'construcao_hibrida'
  | 'reserva_completa'

export interface Step1ReserveSplitResult {
  fase: EmergencyReservePhase
  nomeFase: EmergencyReservePhaseName
  percentualReserva: number
  percentualCarteira: number
  aporteReservaBase: number
  orcamentoCarteira: number
  metaColchaoInicial: number
  metaReservaCompleta: number
}

export interface AssetTransparencyItem {
  ativo: BogleheadAssetTicker
  saldoAtual: number
  /** Proporção atual na carteira antes do aporte (0 a 1, ex: 0.4502 = 45,02%) */
  percentualAtual: number
  /** Proporção-alvo pela idade (0 a 1, ex: 0.66 = 66%) */
  metaPercentual: number
  /** Valor ideal em R$ sobre o bolo total pós-aporte */
  metaEmReais: number
  /** Quanto falta em R$ para atingir a meta (metaEmReais - saldoAtual) */
  quantoFalta: number
  /** Indica se este ativo foi o mais atrasado na fila do mês */
  isVencedor: boolean
  /** Saldo em R$ do ativo após as compras recomendadas no mês */
  saldoPosAporte: number
  /** Proporção na carteira após as compras recomendadas no mês (0 a 1) */
  percentualPosAporte: number
}

export interface Step3PriorityQueueResult {
  saldoCarteiraAtual: number
  boloTotal: number
  filaOrdenada: AssetTransparencyItem[]
  ativoPrioritario: BogleheadAssetTicker | null
}

export interface MonthlyPurchasesPlan {
  MUND11: {
    cotas: number
    precoUnitario: number
    valorTotal: number
  }
  B5P211: {
    cotas: number
    precoUnitario: number
    valorTotal: number
  }
  BTC: {
    valorTotal: number
  }
}

export interface ContributionRecommendationResult {
  sobraPrevistaMes: number
  idadeConsiderada: number
  faseReserva: EmergencyReservePhase
  nomeFaseReserva: EmergencyReservePhaseName
  metaColchaoInicial: number
  metaReservaCompleta: number
  aporteReservaBase: number
  orcamentoCarteiraBase: number
  /** 1. Valor final em R$ para transferir para a Reserva de Emergência (ajustado com troco ou flex) */
  aporteReservaFinal: number
  /** Diferença líquida aplicada à Reserva (+troco devolvido ou -flex emprestado) */
  ajusteReserva: number
  flexUtilizado: number
  trocoDevolvidoReserva: number
  totalInvestidoCarteira: number
  /** 2. Lista de compras do mês (cotas inteiras de MUND11 e B5P211, e valor em R$ de BTC) */
  compras: MonthlyPurchasesPlan
  /** 3. Resumo visual de transparência (% Atual, % Meta pela idade e Quanto Faltava em R$) */
  transparencia: AssetTransparencyItem[]
  ativoVencedor: BogleheadAssetTicker | null
  metasPercentuais: PortfolioBalances
  saldosIniciaisCarteira: PortfolioBalances
  saldosFinaisCarteira: PortfolioBalances
  saldoInicialReserva: number
  saldoFinalReserva: number
}

const DEFAULT_MARGEM_FLEX_RESERVA = 30
const DEFAULT_TICKET_MINIMO_BTC = 25
const DEFAULT_IDADE_USUARIO = 29
const BTC_FIXED_TARGET = 0.05

function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100
}

function round6(val: number): number {
  return Math.round((val + Number.EPSILON) * 1_000_000) / 1_000_000
}

/**
 * Calcula a idade em anos completos a partir de uma data de nascimento (YYYY-MM-DD).
 */
export function calcularIdadeDinamica(
  dataNascimento: string,
  dataReferencia: Date = new Date()
): number {
  const [y, m, d] = dataNascimento.split('-').map(Number)
  if (!y || !m || !d) return DEFAULT_IDADE_USUARIO
  let idade = dataReferencia.getFullYear() - y
  const mesAtual = dataReferencia.getMonth() + 1
  const diaAtual = dataReferencia.getDate()
  if (mesAtual < m || (mesAtual === m && diaAtual < d)) {
    idade -= 1
  }
  return Math.max(0, idade)
}

/**
 * Passo 1: Divisão entre Reserva de Emergência e Carteira
 */
export function dividirReservaECarteira(
  sobraPrevistaMes: number,
  custoEssencialMensal: number,
  saldoReservaAtual: number
): Step1ReserveSplitResult {
  const sobraUtil = Math.max(0, round2(sobraPrevistaMes))
  const custoEssencial = Math.max(0, round2(custoEssencialMensal))
  const saldoReserva = Math.max(0, round2(saldoReservaAtual))

  const metaColchaoInicial = round2(1 * custoEssencial)
  const metaReservaCompleta = round2(6 * custoEssencial)

  // Fase 1 (Colchão Inicial): saldoReservaAtual < (1 * custoEssencialMensal)
  if (custoEssencial > 0 && saldoReserva < metaColchaoInicial) {
    return {
      fase: 1,
      nomeFase: 'colchao_inicial',
      percentualReserva: 1.0,
      percentualCarteira: 0.0,
      aporteReservaBase: sobraUtil,
      orcamentoCarteira: 0,
      metaColchaoInicial,
      metaReservaCompleta,
    }
  }

  // Fase 2 (Construção Híbrida): saldoReservaAtual >= 1x e < 6x custoEssencialMensal
  if (custoEssencial > 0 && saldoReserva < metaReservaCompleta) {
    const aporteReservaBase = round2(sobraUtil * 0.8)
    const orcamentoCarteira = round2(sobraUtil - aporteReservaBase)
    return {
      fase: 2,
      nomeFase: 'construcao_hibrida',
      percentualReserva: 0.8,
      percentualCarteira: 0.2,
      aporteReservaBase,
      orcamentoCarteira,
      metaColchaoInicial,
      metaReservaCompleta,
    }
  }

  // Fase 3 (Reserva Completa): saldoReservaAtual >= (6 * custoEssencialMensal)
  return {
    fase: 3,
    nomeFase: 'reserva_completa',
    percentualReserva: 0.0,
    percentualCarteira: 1.0,
    aporteReservaBase: 0,
    orcamentoCarteira: sobraUtil,
    metaColchaoInicial,
    metaReservaCompleta,
  }
}

/**
 * Passo 2: Definir as Porcentagens-Alvo da Carteira pela Idade
 * - Meta B5P211 = idadeUsuario / 100
 * - Meta BTC = 0.05 (5% fixo)
 * - Meta MUND11 = 1.0 - Meta_B5P211 - Meta_BTC
 */
export function calcularMetasPorIdade(idadeUsuario: number): PortfolioBalances {
  const idadeClamped = Math.max(0, Math.min(95, Math.floor(idadeUsuario)))
  const metaB5P211 = round6(idadeClamped / 100)
  const metaBTC = BTC_FIXED_TARGET
  const metaMUND11 = round6(1.0 - metaB5P211 - metaBTC)

  return {
    MUND11: metaMUND11,
    B5P211: metaB5P211,
    BTC: metaBTC,
  }
}

/**
 * Passo 3: Descobrir Qual Ativo Está Mais Atrasado na Fila
 */
export function calcularFilaPrioridadeAtivos(
  saldosAtuaisCarteira: PortfolioBalances,
  orcamentoCarteira: number,
  metasPercentuais: PortfolioBalances
): Step3PriorityQueueResult {
  const sMUND11 = Math.max(0, round2(saldosAtuaisCarteira.MUND11 ?? 0))
  const sB5P211 = Math.max(0, round2(saldosAtuaisCarteira.B5P211 ?? 0))
  const sBTC = Math.max(0, round2(saldosAtuaisCarteira.BTC ?? 0))

  const saldoCarteiraAtual = round2(sMUND11 + sB5P211 + sBTC)
  const boloTotal = round2(saldoCarteiraAtual + Math.max(0, orcamentoCarteira))

  const tickers: BogleheadAssetTicker[] = ['MUND11', 'B5P211', 'BTC']
  const saldosMap: PortfolioBalances = { MUND11: sMUND11, B5P211: sB5P211, BTC: sBTC }

  const itens: AssetTransparencyItem[] = tickers.map((ativo) => {
    const saldoAtual = saldosMap[ativo]
    const percentualAtual = saldoCarteiraAtual > 0 ? round6(saldoAtual / saldoCarteiraAtual) : 0
    const metaPercentual = metasPercentuais[ativo]
    const metaEmReais = round2(boloTotal * metaPercentual)
    const quantoFalta = round2(metaEmReais - saldoAtual)

    return {
      ativo,
      saldoAtual,
      percentualAtual,
      metaPercentual,
      metaEmReais,
      quantoFalta,
      isVencedor: false,
      saldoPosAporte: saldoAtual,
      percentualPosAporte: percentualAtual,
    }
  })

  // Ordenar do maior quantoFalta para o menor (desempate pela maior metaPercentual)
  itens.sort((a, b) => b.quantoFalta - a.quantoFalta || b.metaPercentual - a.metaPercentual)

  let ativoPrioritario: BogleheadAssetTicker | null = null
  if (itens.length > 0 && itens[0].quantoFalta > 0) {
    itens[0].isVencedor = true
    ativoPrioritario = itens[0].ativo
  }

  return {
    saldoCarteiraAtual,
    boloTotal,
    filaOrdenada: itens,
    ativoPrioritario,
  }
}

/**
 * Motor completo (Passos 1 a 4): Calcula a recomendação de aporte mensal entre
 * Reserva de Emergência e Carteira Boglehead (MUND11, B5P211, BTC).
 */
export function calcularRecomendacaoAporteMensal(
  input: ContributionRecommendationInput
): ContributionRecommendationResult {
  const idadeConsiderada =
    typeof input.idadeUsuario === 'number' && !Number.isNaN(input.idadeUsuario)
      ? Math.max(0, Math.floor(input.idadeUsuario))
      : input.dataNascimento
      ? calcularIdadeDinamica(input.dataNascimento)
      : DEFAULT_IDADE_USUARIO

  const margemFlexReserva =
    input.margemFlexReserva !== undefined ? Math.max(0, input.margemFlexReserva) : DEFAULT_MARGEM_FLEX_RESERVA
  const ticketMinimoBTC =
    input.ticketMinimoBTC !== undefined ? Math.max(0, input.ticketMinimoBTC) : DEFAULT_TICKET_MINIMO_BTC

  const saldosIniciaisCarteira: PortfolioBalances = {
    MUND11: Math.max(0, round2(input.saldosAtuaisCarteira?.MUND11 ?? 0)),
    B5P211: Math.max(0, round2(input.saldosAtuaisCarteira?.B5P211 ?? 0)),
    BTC: Math.max(0, round2(input.saldosAtuaisCarteira?.BTC ?? 0)),
  }

  const precoMUND11 = Math.max(0, round2(input.precosCota?.MUND11 ?? 0))
  const precoB5P211 = Math.max(0, round2(input.precosCota?.B5P211 ?? 0))

  // Passo 1: Divisão entre Reserva de Emergência e Carteira
  const passo1 = dividirReservaECarteira(
    input.sobraPrevistaMes,
    input.custoEssencialMensal,
    input.saldoReservaAtual
  )

  // Passo 2: Definir as Porcentagens-Alvo da Carteira pela Idade
  const metasPercentuais = calcularMetasPorIdade(idadeConsiderada)

  // Passo 3: Descobrir Qual Ativo Está Mais Atrasado na Fila (estado inicial do mês)
  const passo3Inicial = calcularFilaPrioridadeAtivos(
    saldosIniciaisCarteira,
    passo1.orcamentoCarteira,
    metasPercentuais
  )

  // Passo 4: Comprar Cotas Inteiras e Ajustar o Troco com a Reserva
  let caixaDisponivel = passo1.orcamentoCarteira
  let aporteReservaFinal = passo1.aporteReservaBase
  let flexUtilizado = 0
  let trocoDevolvidoReserva = 0

  const saldosSimulados: PortfolioBalances = { ...saldosIniciaisCarteira }
  const compras: MonthlyPurchasesPlan = {
    MUND11: { cotas: 0, precoUnitario: precoMUND11, valorTotal: 0 },
    B5P211: { cotas: 0, precoUnitario: precoB5P211, valorTotal: 0 },
    BTC: { valorTotal: 0 },
  }

  let comprouAlgumAtivoNoMes = false

  if (passo1.fase !== 1 && caixaDisponivel > 0) {
    let safetyCounter = 0
    while (caixaDisponivel > 0 && safetyCounter < 10_000) {
      safetyCounter += 1

      const filaRodada = calcularFilaPrioridadeAtivos(
        saldosSimulados,
        caixaDisponivel,
        metasPercentuais
      )

      let comprouNestaRodada = false

      for (const item of filaRodada.filaOrdenada) {
        if (item.quantoFalta <= 0) continue

        if (item.ativo === 'MUND11' || item.ativo === 'B5P211') {
          const precoCota = item.ativo === 'MUND11' ? precoMUND11 : precoB5P211
          if (precoCota <= 0) continue

          if (precoCota <= caixaDisponivel + 1e-9) {
            // Compra 1 cota inteira com o caixa disponível da carteira
            compras[item.ativo].cotas += 1
            compras[item.ativo].valorTotal = round2(compras[item.ativo].valorTotal + precoCota)
            caixaDisponivel = round2(Math.max(0, caixaDisponivel - precoCota))
            saldosSimulados[item.ativo] = round2(saldosSimulados[item.ativo] + precoCota)
            comprouAlgumAtivoNoMes = true
            comprouNestaRodada = true
            break
          }

          // Regra do Flex (Apenas se ainda não comprou nenhuma cota no mês)
          const flexMaximoDisponivel = Math.min(margemFlexReserva, aporteReservaFinal)
          if (
            !comprouAlgumAtivoNoMes &&
            flexMaximoDisponivel > 0 &&
            precoCota <= caixaDisponivel + flexMaximoDisponivel + 1e-9
          ) {
            const diferencaFlex = round2(precoCota - caixaDisponivel)
            compras[item.ativo].cotas += 1
            compras[item.ativo].valorTotal = round2(compras[item.ativo].valorTotal + precoCota)
            aporteReservaFinal = round2(aporteReservaFinal - diferencaFlex)
            flexUtilizado = diferencaFlex
            caixaDisponivel = 0
            saldosSimulados[item.ativo] = round2(saldosSimulados[item.ativo] + precoCota)
            comprouAlgumAtivoNoMes = true
            comprouNestaRodada = true
            break
          }
        } else if (item.ativo === 'BTC') {
          // BTC aceita valores fracionados, desde que atinja o ticketMinimoBTC
          // e que o quantoFalta do BTC justifique a compra (>= ticketMinimoBTC)
          if (
            caixaDisponivel >= ticketMinimoBTC - 1e-9 &&
            item.quantoFalta >= ticketMinimoBTC - 1e-9
          ) {
            const valorCompraBTC = round2(Math.min(caixaDisponivel, item.quantoFalta))
            if (valorCompraBTC >= ticketMinimoBTC - 1e-9) {
              compras.BTC.valorTotal = round2(compras.BTC.valorTotal + valorCompraBTC)
              caixaDisponivel = round2(Math.max(0, caixaDisponivel - valorCompraBTC))
              saldosSimulados.BTC = round2(saldosSimulados.BTC + valorCompraBTC)
              comprouAlgumAtivoNoMes = true
              comprouNestaRodada = true
              break
            }
          }
        }
      }

      if (!comprouNestaRodada) {
        break
      }
    }

    // Varredura de Troco (Sweep): devolve para a Reserva de Emergência todo caixaDisponivel que sobrou
    if (caixaDisponivel > 0) {
      trocoDevolvidoReserva = round2(caixaDisponivel)
      aporteReservaFinal = round2(aporteReservaFinal + trocoDevolvidoReserva)
      caixaDisponivel = 0
    }
  }

  const totalInvestidoCarteira = round2(
    compras.MUND11.valorTotal + compras.B5P211.valorTotal + compras.BTC.valorTotal
  )
  const saldoCarteiraPosAporte = round2(
    saldosSimulados.MUND11 + saldosSimulados.B5P211 + saldosSimulados.BTC
  )

  const transparencia: AssetTransparencyItem[] = passo3Inicial.filaOrdenada.map((item) => {
    const saldoPosAporte = saldosSimulados[item.ativo]
    const percentualPosAporte =
      saldoCarteiraPosAporte > 0 ? round6(saldoPosAporte / saldoCarteiraPosAporte) : 0
    return {
      ...item,
      saldoPosAporte,
      percentualPosAporte,
    }
  })

  const saldoInicialReserva = Math.max(0, round2(input.saldoReservaAtual))
  const saldoFinalReserva = round2(saldoInicialReserva + aporteReservaFinal)
  const ajusteReserva = round2(aporteReservaFinal - passo1.aporteReservaBase)

  return {
    sobraPrevistaMes: Math.max(0, round2(input.sobraPrevistaMes)),
    idadeConsiderada,
    faseReserva: passo1.fase,
    nomeFaseReserva: passo1.nomeFase,
    metaColchaoInicial: passo1.metaColchaoInicial,
    metaReservaCompleta: passo1.metaReservaCompleta,
    aporteReservaBase: passo1.aporteReservaBase,
    orcamentoCarteiraBase: passo1.orcamentoCarteira,
    aporteReservaFinal,
    ajusteReserva,
    flexUtilizado,
    trocoDevolvidoReserva,
    totalInvestidoCarteira,
    compras,
    transparencia,
    ativoVencedor: passo3Inicial.ativoPrioritario,
    metasPercentuais,
    saldosIniciaisCarteira,
    saldosFinaisCarteira: saldosSimulados,
    saldoInicialReserva,
    saldoFinalReserva,
  }
}

/**
 * Simula a evolução mês a mês da carteira e da Reserva de Emergência por N meses.
 */
export function simularEvolucaoMensal(
  inputInicial: ContributionRecommendationInput,
  numeroMeses: number
): ContributionRecommendationResult[] {
  const resultados: ContributionRecommendationResult[] = []
  let saldosCarteira: PortfolioBalances = { ...inputInicial.saldosAtuaisCarteira }
  let saldoReserva = inputInicial.saldoReservaAtual

  for (let mes = 1; mes <= numeroMeses; mes += 1) {
    const res = calcularRecomendacaoAporteMensal({
      ...inputInicial,
      saldoReservaAtual: saldoReserva,
      saldosAtuaisCarteira: saldosCarteira,
    })
    resultados.push(res)
    saldosCarteira = { ...res.saldosFinaisCarteira }
    saldoReserva = res.saldoFinalReserva
  }

  return resultados
}
