import React, { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  ShieldCheck,
  TrendingUp,
  SlidersHorizontal,
  Trophy,
  Sparkles,
  RotateCcw,
  CalendarRange,
  CheckCircle2,
  Info,
  ExternalLink,
  Coins,
  Layers,
  Wallet,
  ArrowRight,
  Landmark,
  Edit3,
  AlertCircle,
} from 'lucide-react'
import { accounts as accountsApi, assets as assetsApi, reports } from '@/lib/api'
import { formatCurrency } from '@/lib/format'
import { useDisplayLocale } from '@/hooks/use-display-locale'
import { usePrivacyMode } from '@/hooks/use-privacy-mode'
import { useAuth } from '@/contexts/auth-context'
import {
  calcularFilaPrioridadeAtivos,
  calcularRecomendacaoAporteMensal,
  simularEvolucaoMensal,
  type BogleheadAssetTicker,
  type PortfolioBalances,
} from '@/lib/contribution-recommendation'

const STORAGE_KEY = 'securo.boglehead_plan_config.v2'

export type ContributionSourceMode =
  | 'auto'
  | 'custom'
  | 'ending_balance'
  | 'next_month_ending'
  | 'account_balance'
  | 'surplus'

export type ReservePhaseOverride = 'auto' | 'phase2' | 'phase3'

interface StoredPlanConfig {
  idadeUsuario: number
  custoEssencialMensal: number
  saldoReservaAtual: number
  saldosAtuaisCarteira: PortfolioBalances
  precosCota: {
    MUND11: number
    B5P211: number
  }
  margemFlexReserva: number
  ticketMinimoBTC: number
  sourceMode: ContributionSourceMode
  customSobraMes: number
  phaseOverride: ReservePhaseOverride
  selectedAccountId: string | null
}

const DEFAULT_CONFIG: StoredPlanConfig = {
  idadeUsuario: 29,
  custoEssencialMensal: 3000,
  saldoReservaAtual: 3000,
  saldosAtuaisCarteira: {
    MUND11: 0,
    B5P211: 0,
    BTC: 0,
  },
  precosCota: {
    MUND11: 95,
    B5P211: 116,
  },
  margemFlexReserva: 30,
  ticketMinimoBTC: 25,
  sourceMode: 'auto',
  customSobraMes: 500,
  phaseOverride: 'auto',
  selectedAccountId: null,
}

function loadStoredConfig(): StoredPlanConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_CONFIG
    const parsed = JSON.parse(raw) as Partial<StoredPlanConfig>
    const custoEssencial =
      typeof parsed.custoEssencialMensal === 'number' && parsed.custoEssencialMensal > 0
        ? parsed.custoEssencialMensal
        : DEFAULT_CONFIG.custoEssencialMensal
    const saldoReserva =
      typeof parsed.saldoReservaAtual === 'number' && parsed.saldoReservaAtual >= 0
        ? parsed.saldoReservaAtual
        : DEFAULT_CONFIG.saldoReservaAtual

    return {
      idadeUsuario:
        typeof parsed.idadeUsuario === 'number' && parsed.idadeUsuario >= 18
          ? parsed.idadeUsuario
          : DEFAULT_CONFIG.idadeUsuario,
      custoEssencialMensal: custoEssencial,
      saldoReservaAtual: saldoReserva,
      saldosAtuaisCarteira: {
        MUND11:
          typeof parsed.saldosAtuaisCarteira?.MUND11 === 'number'
            ? parsed.saldosAtuaisCarteira.MUND11
            : DEFAULT_CONFIG.saldosAtuaisCarteira.MUND11,
        B5P211:
          typeof parsed.saldosAtuaisCarteira?.B5P211 === 'number'
            ? parsed.saldosAtuaisCarteira.B5P211
            : DEFAULT_CONFIG.saldosAtuaisCarteira.B5P211,
        BTC:
          typeof parsed.saldosAtuaisCarteira?.BTC === 'number'
            ? parsed.saldosAtuaisCarteira.BTC
            : DEFAULT_CONFIG.saldosAtuaisCarteira.BTC,
      },
      precosCota: {
        MUND11:
          typeof parsed.precosCota?.MUND11 === 'number' && parsed.precosCota.MUND11 > 0
            ? parsed.precosCota.MUND11
            : DEFAULT_CONFIG.precosCota.MUND11,
        B5P211:
          typeof parsed.precosCota?.B5P211 === 'number' && parsed.precosCota.B5P211 > 0
            ? parsed.precosCota.B5P211
            : DEFAULT_CONFIG.precosCota.B5P211,
      },
      margemFlexReserva:
        typeof parsed.margemFlexReserva === 'number' && parsed.margemFlexReserva >= 0
          ? parsed.margemFlexReserva
          : DEFAULT_CONFIG.margemFlexReserva,
      ticketMinimoBTC:
        typeof parsed.ticketMinimoBTC === 'number' && parsed.ticketMinimoBTC > 0
          ? parsed.ticketMinimoBTC
          : DEFAULT_CONFIG.ticketMinimoBTC,
      sourceMode: parsed.sourceMode ?? DEFAULT_CONFIG.sourceMode,
      customSobraMes:
        typeof parsed.customSobraMes === 'number' && parsed.customSobraMes >= 0
          ? parsed.customSobraMes
          : DEFAULT_CONFIG.customSobraMes,
      phaseOverride: parsed.phaseOverride ?? DEFAULT_CONFIG.phaseOverride,
      selectedAccountId: parsed.selectedAccountId ?? null,
    }
  } catch {
    return DEFAULT_CONFIG
  }
}

export interface MonthlyContributionPlanCardProps {
  /** Sobra prevista do mês (Receitas - Despesas) vinda da Previsão de Caixa ou Dashboard */
  sobraPrevistaMes?: number
  /** Saldo final previsto em caixa no fim do mês (Saldo inicial + entradas - saídas) */
  saldoFinalPrevistoCaixa?: number
  /** Saldo atual disponível nas contas correntes/poupança */
  saldoAtualContas?: number
  /** Saldo final previsto no próximo mês (pós-pagamento das faturas do mês vigente) */
  saldoFinalProximoMes?: number
  /** Rótulo do próximo mês (ex: "Novembro 2026") */
  proximoMesLabel?: string
  /** Despesa mensal de referência */
  despesaMensalReferencia?: number
  /** Rótulo do mês selecionado (ex: "Outubro 2026") */
  monthLabel?: string
  /** Mês selecionado no formato YYYY-MM (para buscar previsão de caixa quando usado no Dashboard) */
  selectedMonth?: string
  /** Filtro opcional de IDs de contas da coleção ativa */
  accountIds?: string[]
}

const ASSET_DESCRIPTIONS: Record<
  BogleheadAssetTicker,
  { subtitle: string; badgeClass: string; negotiationType: string }
> = {
  MUND11: {
    subtitle: 'ETF Global (B3 · Cotas inteiras)',
    badgeClass:
      'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/50',
    negotiationType: 'Cota inteira',
  },
  B5P211: {
    subtitle: 'ETF Renda Fixa IPCA+ (B3 · Cotas inteiras)',
    badgeClass:
      'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200 dark:border-sky-800/50',
    negotiationType: 'Cota inteira',
  },
  BTC: {
    subtitle: 'Bitcoin (Cripto · Fracionado em R$)',
    badgeClass:
      'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800/50',
    negotiationType: 'Fração em R$',
  },
}

export function MonthlyContributionPlanCard({
  sobraPrevistaMes,
  saldoFinalPrevistoCaixa,
  saldoAtualContas,
  saldoFinalProximoMes,
  proximoMesLabel,
  monthLabel,
  selectedMonth,
  accountIds,
}: MonthlyContributionPlanCardProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const locale = useDisplayLocale()
  const { mask } = usePrivacyMode()
  const { user } = useAuth()
  const userCurrency = user?.preferences?.currency_display ?? 'BRL'

  const [config, setConfig] = useState<StoredPlanConfig>(loadStoredConfig)
  const [showSettings, setShowSettings] = useState(false)
  const [showSimulation, setShowSimulation] = useState(false)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config))
    } catch {
      // ignore storage errors
    }
  }, [config])

  // Fetch user's assets (MUND11, B5P211, BTC, CDBs)
  const { data: assetsList } = useQuery({
    queryKey: ['assets'],
    queryFn: () => (assetsApi?.list ? assetsApi.list(false) : Promise.resolve([])),
    staleTime: 60_000,
  })

  // Fetch user's checking/savings accounts so we always know the live balance in accounts
  const { data: accountsList } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => (accountsApi?.list ? accountsApi.list() : Promise.resolve([])),
    staleTime: 60_000,
  })

  // When rendered on Dashboard without cashForecast props, fetch cashForecast for selectedMonth
  const { data: fallbackForecast } = useQuery({
    queryKey: ['reports', 'cash_forecast', selectedMonth, accountIds],
    queryFn: () => reports.cashForecast(selectedMonth!, accountIds),
    enabled: Boolean(selectedMonth) && saldoFinalPrevistoCaixa === undefined,
    staleTime: 60_000,
  })

  // Checking / savings accounts available in the workspace
  const checkingAccounts = useMemo(() => {
    const all = accountsList ?? []
    const scoped = accountIds && accountIds.length > 0 ? all.filter((a) => accountIds.includes(a.id)) : all
    return scoped.filter((a) => a.type === 'checking' || a.type === 'savings')
  }, [accountsList, accountIds])

  const liveCheckingBalance = useMemo(() => {
    const sum = checkingAccounts.reduce(
      (acc, a) => acc + Number(a.balance_primary ?? a.current_balance ?? 0),
      0
    )
    return Math.round(sum * 100) / 100
  }, [checkingAccounts])

  const resolvedSobraMes =
    sobraPrevistaMes !== undefined
      ? sobraPrevistaMes
      : (fallbackForecast?.selected_month?.monthly_surplus ?? 0)

  const resolvedEndingCaixa =
    saldoFinalPrevistoCaixa !== undefined
      ? saldoFinalPrevistoCaixa
      : (fallbackForecast?.selected_month?.projected_ending_balance ?? liveCheckingBalance)

  const resolvedAccountBalance =
    saldoAtualContas !== undefined ? saldoAtualContas : liveCheckingBalance

  const nextMonthForecastItem = useMemo(() => {
    if (saldoFinalProximoMes !== undefined) {
      return {
        projected_ending_balance: saldoFinalProximoMes,
        label: proximoMesLabel || 'Próximo mês',
      }
    }
    const nextItem = fallbackForecast?.multi_month_projection?.find((m) => m.is_next_month)
    if (nextItem) {
      return {
        projected_ending_balance: nextItem.projected_ending_balance,
        label: nextItem.month_label || nextItem.month,
      }
    }
    return null
  }, [saldoFinalProximoMes, proximoMesLabel, fallbackForecast])

  // Detect matching holdings from user's registered Assets (MUND11, B5P211, BTC, and CDB/Reserva)
  const detectedHoldings = useMemo(() => {
    if (!assetsList || assetsList.length === 0) return null
    let mund11Val = 0
    let b5p211Val = 0
    let btcVal = 0
    let mund11Price: number | null = null
    let b5p211Price: number | null = null
    let reservaCdbVal = 0

    for (const a of assetsList) {
      const ticker = (a.ticker || '').toUpperCase()
      const name = (a.name || '').toUpperCase()
      const val = a.current_value_primary ?? a.current_value ?? a.purchase_price ?? 0

      if (ticker.startsWith('MUND11') || name.includes('MUND11')) {
        mund11Val += val
        if (a.last_price && a.last_price > 0) mund11Price = a.last_price
      } else if (ticker.startsWith('B5P211') || name.includes('B5P211')) {
        b5p211Val += val
        if (a.last_price && a.last_price > 0) b5p211Price = a.last_price
      } else if (ticker.startsWith('BTC') || name.includes('BITCOIN') || name === 'BTC') {
        btcVal += val
      } else if (
        name.includes('CDB') ||
        name.includes('RESERVA') ||
        name.includes('TESOURO SELIC') ||
        name.includes('CAIXINHA')
      ) {
        reservaCdbVal += val
      }
    }

    return {
      MUND11: Math.round(mund11Val * 100) / 100,
      B5P211: Math.round(b5p211Val * 100) / 100,
      BTC: Math.round(btcVal * 100) / 100,
      mund11Price,
      b5p211Price,
      reservaCdbVal: Math.round(reservaCdbVal * 100) / 100,
    }
  }, [assetsList])

  // Determine the effective source mode when in 'auto'
  const activeSourceMode: Exclude<ContributionSourceMode, 'auto'> = useMemo(() => {
    if (config.sourceMode !== 'auto') return config.sourceMode
    if (resolvedSobraMes > 0) return 'surplus'
    if (resolvedEndingCaixa > 0) return 'ending_balance'
    if (resolvedAccountBalance > 0) return 'account_balance'
    return 'custom'
  }, [config.sourceMode, resolvedSobraMes, resolvedEndingCaixa, resolvedAccountBalance])

  // Determine the R$ amount to allocate based on the active source mode
  const effectiveSobra = useMemo(() => {
    if (activeSourceMode === 'custom') {
      return Math.max(0, config.customSobraMes)
    }
    if (activeSourceMode === 'ending_balance') {
      return Math.max(0, Math.round(resolvedEndingCaixa * 100) / 100)
    }
    if (activeSourceMode === 'next_month_ending' && nextMonthForecastItem) {
      return Math.max(0, Math.round(nextMonthForecastItem.projected_ending_balance * 100) / 100)
    }
    if (activeSourceMode === 'account_balance') {
      if (config.selectedAccountId) {
        const found = checkingAccounts.find((a) => a.id === config.selectedAccountId)
        if (found) {
          const bal = Number(found.balance_primary ?? found.current_balance ?? 0)
          return Math.max(0, Math.round(bal * 100) / 100)
        }
      }
      return Math.max(0, Math.round(resolvedAccountBalance * 100) / 100)
    }
    if (activeSourceMode === 'surplus') {
      return Math.max(0, Math.round(resolvedSobraMes * 100) / 100)
    }
    return Math.max(0, config.customSobraMes)
  }, [
    activeSourceMode,
    config.customSobraMes,
    config.selectedAccountId,
    resolvedEndingCaixa,
    nextMonthForecastItem,
    checkingAccounts,
    resolvedAccountBalance,
    resolvedSobraMes,
  ])

  // Effective reserve balance passed to engine (respecting phaseOverride if selected by user)
  const effectiveSaldoReserva = useMemo(() => {
    const custo = Math.max(1, config.custoEssencialMensal)
    if (config.phaseOverride === 'phase2') {
      // Ensure saldoReserva is between 1x and 6x custoEssencial
      if (config.saldoReservaAtual < custo) return custo
      if (config.saldoReservaAtual >= 6 * custo) return custo * 3
      return config.saldoReservaAtual
    }
    if (config.phaseOverride === 'phase3') {
      // Ensure saldoReserva >= 6x custoEssencial so 100% goes to portfolio
      return Math.max(config.saldoReservaAtual, 6 * custo)
    }
    return config.saldoReservaAtual
  }, [config.phaseOverride, config.saldoReservaAtual, config.custoEssencialMensal])

  const recommendation = useMemo(
    () =>
      calcularRecomendacaoAporteMensal({
        sobraPrevistaMes: effectiveSobra,
        custoEssencialMensal: config.custoEssencialMensal,
        saldoReservaAtual: effectiveSaldoReserva,
        idadeUsuario: config.idadeUsuario,
        saldosAtuaisCarteira: config.saldosAtuaisCarteira,
        precosCota: config.precosCota,
        margemFlexReserva: config.margemFlexReserva,
        ticketMinimoBTC: config.ticketMinimoBTC,
      }),
    [effectiveSobra, effectiveSaldoReserva, config]
  )

  // Also calculate what happens if 100% of effectiveSobra is invested directly in the portfolio (Fase 3)
  // so if Fase 1 or Fase 2 (20% slice) is smaller than 1 ETF share, we can show the user the direct portfolio plan!
  const directPortfolioRecommendation = useMemo(
    () =>
      calcularRecomendacaoAporteMensal({
        sobraPrevistaMes: effectiveSobra,
        custoEssencialMensal: config.custoEssencialMensal,
        saldoReservaAtual: Math.max(config.saldoReservaAtual, 6 * Math.max(1, config.custoEssencialMensal)),
        idadeUsuario: config.idadeUsuario,
        saldosAtuaisCarteira: config.saldosAtuaisCarteira,
        precosCota: config.precosCota,
        margemFlexReserva: config.margemFlexReserva,
        ticketMinimoBTC: config.ticketMinimoBTC,
      }),
    [effectiveSobra, config]
  )

  // Always have a non-zero reference priority queue for visual transparency even if orcamentoCarteiraBase === 0
  const displayTransparency = useMemo(() => {
    if (recommendation.orcamentoCarteiraBase > 0) {
      return recommendation.transparencia
    }
    const refAmount = effectiveSobra > 0 ? effectiveSobra : 500
    return calcularFilaPrioridadeAtivos(
      config.saldosAtuaisCarteira,
      refAmount,
      recommendation.metasPercentuais
    ).filaOrdenada
  }, [recommendation, effectiveSobra, config.saldosAtuaisCarteira])

  const priorityWinnerTicker: BogleheadAssetTicker =
    recommendation.ativoVencedor ??
    displayTransparency.find((item) => item.isVencedor)?.ativo ??
    'MUND11'

  const priorityWinnerItem =
    displayTransparency.find((item) => item.ativo === priorityWinnerTicker) ?? displayTransparency[0]

  const fiveMonthEvolution = useMemo(() => {
    if (!showSimulation) return []
    return simularEvolucaoMensal(
      {
        sobraPrevistaMes: effectiveSobra > 0 ? effectiveSobra : 500,
        custoEssencialMensal: config.custoEssencialMensal,
        saldoReservaAtual: effectiveSaldoReserva,
        idadeUsuario: config.idadeUsuario,
        saldosAtuaisCarteira: config.saldosAtuaisCarteira,
        precosCota: config.precosCota,
        margemFlexReserva: config.margemFlexReserva,
        ticketMinimoBTC: config.ticketMinimoBTC,
      },
      5
    )
  }, [showSimulation, effectiveSobra, effectiveSaldoReserva, config])

  const fmt = (value: number) => mask(formatCurrency(value, userCurrency, locale))
  const fmtPct = (ratio: number) => `${(ratio * 100).toFixed(1)}%`

  const phaseBadge = (() => {
    if (recommendation.faseReserva === 1) {
      return {
        label: t('reports.bogleheadPhase1Badge', {
          defaultValue: 'Fase 1 · Colchão Inicial (100% Reserva)',
        }),
        className:
          'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800/50',
      }
    }
    if (recommendation.faseReserva === 2) {
      return {
        label: t('reports.bogleheadPhase2Badge', {
          defaultValue: 'Fase 2 · Construção Híbrida (80% Reserva / 20% Carteira)',
        }),
        className:
          'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200 dark:border-sky-800/50',
      }
    }
    return {
      label: t('reports.bogleheadPhase3Badge', {
        defaultValue: 'Fase 3 · Reserva Completa (100% Carteira)',
      }),
      className:
        'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/50',
    }
  })()

  const reserveProgressPct =
    recommendation.metaReservaCompleta > 0
      ? Math.min(100, (recommendation.saldoFinalReserva / recommendation.metaReservaCompleta) * 100)
      : 100

  const handleLoadBaseScenario = () => {
    setConfig({
      idadeUsuario: 29,
      custoEssencialMensal: 3000,
      saldoReservaAtual: 3000,
      saldosAtuaisCarteira: { MUND11: 0, B5P211: 0, BTC: 0 },
      precosCota: { MUND11: 95, B5P211: 116 },
      margemFlexReserva: 30,
      ticketMinimoBTC: 25,
      sourceMode: 'custom',
      customSobraMes: 500,
      phaseOverride: 'auto',
      selectedAccountId: null,
    })
  }

  const handleSyncWithWorkspace = () => {
    setConfig((prev) => ({
      ...prev,
      saldoReservaAtual:
        detectedHoldings && detectedHoldings.reservaCdbVal > 0
          ? detectedHoldings.reservaCdbVal
          : prev.saldoReservaAtual,
      saldosAtuaisCarteira: detectedHoldings
        ? {
            MUND11: detectedHoldings.MUND11,
            B5P211: detectedHoldings.B5P211,
            BTC: detectedHoldings.BTC,
          }
        : prev.saldosAtuaisCarteira,
      precosCota: {
        MUND11: detectedHoldings?.mund11Price ?? prev.precosCota.MUND11,
        B5P211: detectedHoldings?.b5p211Price ?? prev.precosCota.B5P211,
      },
    }))
  }

  // Helper to format purchase list into readable summary
  const formatPurchasesSummary = (rec: typeof recommendation) => {
    const parts: string[] = []
    if (rec.compras.MUND11.cotas > 0) {
      parts.push(
        `${rec.compras.MUND11.cotas} ${rec.compras.MUND11.cotas === 1 ? 'cota' : 'cotas'} de MUND11 (${fmt(rec.compras.MUND11.valorTotal)})`
      )
    }
    if (rec.compras.B5P211.cotas > 0) {
      parts.push(
        `${rec.compras.B5P211.cotas} ${rec.compras.B5P211.cotas === 1 ? 'cota' : 'cotas'} de B5P211 (${fmt(rec.compras.B5P211.valorTotal)})`
      )
    }
    if (rec.compras.BTC.valorTotal > 0) {
      parts.push(`${fmt(rec.compras.BTC.valorTotal)} em BTC`)
    }
    return parts
  }

  const activePurchasesList = formatPurchasesSummary(recommendation)
  const directPurchasesList = formatPurchasesSummary(directPortfolioRecommendation)

  const winnerSharePrice =
    priorityWinnerTicker === 'MUND11'
      ? config.precosCota.MUND11
      : priorityWinnerTicker === 'B5P211'
      ? config.precosCota.B5P211
      : config.ticketMinimoBTC

  const flexNeededForOneWinnerShare =
    recommendation.orcamentoCarteiraBase < winnerSharePrice
      ? Math.ceil((winnerSharePrice - recommendation.orcamentoCarteiraBase) * 100) / 100
      : 0

  return (
    <div className="bg-card rounded-xl border border-border shadow-sm overflow-hidden">
      {/* Header */}
      <div className="p-4 sm:p-5 border-b border-border flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <Sparkles size={15} className="text-primary" />
            </div>
            <h3 className="text-base font-bold text-foreground">
              {t('reports.contributionPlanTitle', {
                defaultValue: 'Plano de Aporte do Mês',
              })}
              {monthLabel ? ` · ${monthLabel}` : ''}
            </h3>
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${phaseBadge.className}`}
            >
              {phaseBadge.label}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {t('reports.contributionPlanSubtitle', {
              defaultValue:
                'Defina quanto sobrou ou puxe direto das suas contas para saber exatamente em qual ativo investir (MUND11, B5P211, BTC) e quanto transferir para a Reserva.',
            })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleLoadBaseScenario}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary/10 text-primary border border-primary/20 hover:bg-primary/15 transition-colors cursor-pointer"
          >
            <Sparkles size={13} />
            {t('reports.loadBaseScenarioShort', { defaultValue: 'Cenário Base (R$ 500)' })}
          </button>
          <button
            type="button"
            onClick={() => setShowSimulation((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              showSimulation
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-card text-foreground border-border hover:bg-muted/60'
            }`}
          >
            <CalendarRange size={14} />
            {t('reports.simulate5Months', { defaultValue: 'Evolução Mês 1 a 5' })}
          </button>
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              showSettings
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-card text-foreground border-border hover:bg-muted/60'
            }`}
          >
            <SlidersHorizontal size={14} />
            {t('reports.configureParameters', { defaultValue: 'Parâmetros' })}
          </button>
        </div>
      </div>

      {/* BARRA SEMPRE VISÍVEL: Definir Valor Manualmente OU Ler Diretamente da Conta / Previsão do Mês */}
      <div className="p-4 sm:p-5 bg-muted/20 border-b border-border space-y-3.5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          {/* Input Direto de Valor em R$ */}
          <div className="lg:col-span-5 space-y-1.5">
            <label className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
              <Edit3 size={13} className="text-primary" />
              Valor disponível para aportar no mês (R$)
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-muted-foreground">
                  R$
                </span>
                <input
                  type="number"
                  step="10"
                  min="0"
                  aria-label="Valor disponível para aportar no mês"
                  value={
                    activeSourceMode === 'custom'
                      ? config.customSobraMes
                      : effectiveSobra
                  }
                  onChange={(e) => {
                    const val = Number(e.target.value)
                    setConfig((prev) => ({
                      ...prev,
                      sourceMode: 'custom',
                      customSobraMes: Number.isNaN(val) ? 0 : Math.max(0, val),
                    }))
                  }}
                  className="w-full pl-9 pr-3 py-2 rounded-lg border-2 border-primary/40 focus:border-primary bg-card text-base font-extrabold tabular-nums text-foreground outline-none transition-colors"
                />
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {[350, 500, 1000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        sourceMode: 'custom',
                        customSobraMes: preset,
                      }))
                    }
                    className={`px-2.5 py-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                      activeSourceMode === 'custom' && config.customSobraMes === preset
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground hover:bg-muted'
                    }`}
                  >
                    R$ {preset}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Botões de Origem Automática: Ler da Conta / Previsão do Mês */}
          <div className="lg:col-span-7 space-y-1.5">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
              Ou puxar valor diretamente da conta / previsão:
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {/* 1. Saldo Final Previsto em Caixa (O que resta na conta no mês) */}
              <button
                type="button"
                onClick={() =>
                  setConfig((prev) => ({
                    ...prev,
                    sourceMode: 'ending_balance',
                    selectedAccountId: null,
                  }))
                }
                className={`text-left p-2.5 rounded-lg border transition-all cursor-pointer ${
                  activeSourceMode === 'ending_balance'
                    ? 'border-primary bg-primary/10 ring-1 ring-primary/30'
                    : 'border-border bg-card hover:bg-muted/50'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-semibold text-muted-foreground truncate">
                    Caixa Restante do Mês
                  </span>
                  <Wallet size={12} className="text-primary shrink-0" />
                </div>
                <p
                  className={`text-sm font-extrabold tabular-nums mt-0.5 ${
                    resolvedEndingCaixa > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground'
                  }`}
                >
                  {fmt(Math.max(0, resolvedEndingCaixa))}
                </p>
                <span className="text-[10px] text-muted-foreground block truncate">
                  Saldo final previsto em conta
                </span>
              </button>

              {/* 2. Saldo Atual nas Contas Correntes Hoje (ou Próximo Mês Pós-Faturas) */}
              <button
                type="button"
                onClick={() =>
                  setConfig((prev) => ({
                    ...prev,
                    sourceMode: 'account_balance',
                    selectedAccountId: null,
                  }))
                }
                className={`text-left p-2.5 rounded-lg border transition-all cursor-pointer ${
                  activeSourceMode === 'account_balance'
                    ? 'border-primary bg-primary/10 ring-1 ring-primary/30'
                    : 'border-border bg-card hover:bg-muted/50'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-semibold text-muted-foreground truncate">
                    Saldo Hoje nas Contas
                  </span>
                  <Landmark size={12} className="text-primary shrink-0" />
                </div>
                <p className="text-sm font-extrabold tabular-nums text-foreground mt-0.5">
                  {fmt(Math.max(0, resolvedAccountBalance))}
                </p>
                <span className="text-[10px] text-muted-foreground block truncate">
                  Disponível agora em conta corrente
                </span>
              </button>

              {/* 3. Sobra Líquida (Receitas - Despesas) ou Caixa Pós-Faturas */}
              {nextMonthForecastItem && resolvedSobraMes <= 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    setConfig((prev) => ({
                      ...prev,
                      sourceMode: 'next_month_ending',
                      selectedAccountId: null,
                    }))
                  }
                  className={`text-left p-2.5 rounded-lg border transition-all cursor-pointer ${
                    activeSourceMode === 'next_month_ending'
                      ? 'border-amber-500 bg-amber-500/10 ring-1 ring-amber-500/30'
                      : 'border-border bg-card hover:bg-muted/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 truncate">
                      Caixa Pós-Faturas
                    </span>
                    <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                  </div>
                  <p className="text-sm font-extrabold tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
                    {fmt(Math.max(0, nextMonthForecastItem.projected_ending_balance))}
                  </p>
                  <span className="text-[10px] text-muted-foreground block truncate">
                    Restante após pagar faturas ({nextMonthForecastItem.label})
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    setConfig((prev) => ({
                      ...prev,
                      sourceMode: 'surplus',
                      selectedAccountId: null,
                    }))
                  }
                  className={`text-left p-2.5 rounded-lg border transition-all cursor-pointer ${
                    activeSourceMode === 'surplus'
                      ? 'border-primary bg-primary/10 ring-1 ring-primary/30'
                      : 'border-border bg-card hover:bg-muted/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-muted-foreground truncate">
                      Sobra (Receitas − Despesas)
                    </span>
                    <TrendingUp size={12} className="text-primary shrink-0" />
                  </div>
                  <p
                    className={`text-sm font-extrabold tabular-nums mt-0.5 ${
                      resolvedSobraMes > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {resolvedSobraMes >= 0 ? '+' : ''}
                    {fmt(resolvedSobraMes)}
                  </p>
                  <span className="text-[10px] text-muted-foreground block truncate">
                    Balancete mensal previsto
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Seleção rápida de Conta Corrente Individual (quando houver contas com saldo) e Modo da Fase */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-muted-foreground">
              Contas correntes:
            </span>
            {checkingAccounts
              .filter((a) => Number(a.balance_primary ?? a.current_balance ?? 0) > 0)
              .map((acc) => {
                const bal = Number(acc.balance_primary ?? acc.current_balance ?? 0)
                const isSelected =
                  activeSourceMode === 'account_balance' && config.selectedAccountId === acc.id
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        sourceMode: 'account_balance',
                        selectedAccountId: acc.id,
                      }))
                    }
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-card text-foreground border-border hover:bg-muted'
                    }`}
                  >
                    <span>{acc.name}:</span>
                    <strong className="tabular-nums">{fmt(bal)}</strong>
                  </button>
                )
              })}
            {detectedHoldings && detectedHoldings.reservaCdbVal > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                <ShieldCheck size={11} />
                CDB/Reserva no Patrimônio: <strong>{fmt(detectedHoldings.reservaCdbVal)}</strong>
              </span>
            )}
          </div>

          {/* Seletor rápido de Regra da Reserva vs 100% Carteira */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-muted-foreground">
              Divisão Reserva/Carteira:
            </span>
            {(
              [
                { id: 'auto', label: 'Automático (Saldo Reserva)' },
                { id: 'phase2', label: 'Fase 2 (80% Reserva / 20% Carteira)' },
                { id: 'phase3', label: 'Fase 3 (100% Carteira de Ativos)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setConfig((prev) => ({ ...prev, phaseOverride: opt.id }))}
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                  config.phaseOverride === opt.id
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-card text-muted-foreground border-border hover:text-foreground hover:bg-muted'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Collapsible Parameter Configuration Drawer */}
      {showSettings && (
        <div className="p-4 sm:p-5 bg-muted/25 border-b border-border space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t('reports.planInputsHeading', {
                defaultValue: 'Dados de Entrada do Motor de Recomendação',
              })}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSyncWithWorkspace}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-card border border-border hover:bg-muted text-foreground transition-colors cursor-pointer"
              >
                <RotateCcw size={12} />
                {t('reports.syncWithWorkspace', {
                  defaultValue: 'Sincronizar Reserva e Ativos com Patrimônio',
                })}
              </button>
              <button
                type="button"
                onClick={handleLoadBaseScenario}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-primary/10 border border-primary/20 hover:bg-primary/15 text-primary transition-colors cursor-pointer"
              >
                <Sparkles size={12} />
                {t('reports.loadBaseScenario', {
                  defaultValue: 'Cenário Base (R$ 500 · 29 anos)',
                })}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {/* Custo Essencial Mensal */}
            <div className="space-y-1">
              <label className="font-medium text-muted-foreground block">
                Custo Essencial Mensal (R$)
              </label>
              <input
                type="number"
                step="100"
                min="0"
                value={config.custoEssencialMensal}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    custoEssencialMensal: Number(e.target.value) || 0,
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-card text-foreground"
              />
            </div>

            {/* Saldo Reserva Atual */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="font-medium text-muted-foreground">
                  Saldo Atual da Reserva (R$)
                </label>
                {detectedHoldings && detectedHoldings.reservaCdbVal > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        phaseOverride: 'auto',
                        saldoReservaAtual: detectedHoldings.reservaCdbVal,
                      }))
                    }
                    className="text-[10px] font-semibold text-primary hover:underline cursor-pointer"
                  >
                    Usar CDB ({fmt(detectedHoldings.reservaCdbVal)})
                  </button>
                )}
              </div>
              <input
                type="number"
                step="100"
                min="0"
                value={config.saldoReservaAtual}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    phaseOverride: 'auto',
                    saldoReservaAtual: Number(e.target.value) || 0,
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-card text-foreground"
              />
            </div>

            {/* Idade do Usuário */}
            <div className="space-y-1">
              <label className="font-medium text-muted-foreground block">
                Idade do Usuário (anos)
              </label>
              <input
                type="number"
                step="1"
                min="18"
                max="95"
                value={config.idadeUsuario}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    idadeUsuario: Number(e.target.value) || 29,
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-card text-foreground"
              />
            </div>

            {/* Margem Flex Reserva & Ticket Mínimo BTC */}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="font-medium text-muted-foreground block">
                  Margem Flex (R$)
                </label>
                <input
                  type="number"
                  step="5"
                  min="0"
                  value={config.margemFlexReserva}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      margemFlexReserva: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-full px-2 py-1.5 rounded-lg border border-border bg-card text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium text-muted-foreground block">
                  Mínimo BTC (R$)
                </label>
                <input
                  type="number"
                  step="5"
                  min="1"
                  value={config.ticketMinimoBTC}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      ticketMinimoBTC: Math.max(1, Number(e.target.value) || 25),
                    }))
                  }
                  className="w-full px-2 py-1.5 rounded-lg border border-border bg-card text-foreground"
                />
              </div>
            </div>

            {/* Saldo Atual MUND11 */}
            <div className="space-y-1">
              <label className="font-medium text-muted-foreground block">
                Saldo Atual MUND11 (R$)
              </label>
              <input
                type="number"
                step="10"
                min="0"
                value={config.saldosAtuaisCarteira.MUND11}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    saldosAtuaisCarteira: {
                      ...prev.saldosAtuaisCarteira,
                      MUND11: Number(e.target.value) || 0,
                    },
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-card text-foreground"
              />
            </div>

            {/* Saldo Atual B5P211 */}
            <div className="space-y-1">
              <label className="font-medium text-muted-foreground block">
                Saldo Atual B5P211 (R$)
              </label>
              <input
                type="number"
                step="10"
                min="0"
                value={config.saldosAtuaisCarteira.B5P211}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    saldosAtuaisCarteira: {
                      ...prev.saldosAtuaisCarteira,
                      B5P211: Number(e.target.value) || 0,
                    },
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-card text-foreground"
              />
            </div>

            {/* Saldo Atual BTC */}
            <div className="space-y-1">
              <label className="font-medium text-muted-foreground block">
                Saldo Atual BTC (R$)
              </label>
              <input
                type="number"
                step="10"
                min="0"
                value={config.saldosAtuaisCarteira.BTC}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    saldosAtuaisCarteira: {
                      ...prev.saldosAtuaisCarteira,
                      BTC: Number(e.target.value) || 0,
                    },
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-card text-foreground"
              />
            </div>

            {/* Preços de Cota */}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="font-medium text-muted-foreground block">
                  Cota MUND11 (R$)
                </label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  value={config.precosCota.MUND11}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      precosCota: {
                        ...prev.precosCota,
                        MUND11: Number(e.target.value) || 95,
                      },
                    }))
                  }
                  className="w-full px-2 py-1.5 rounded-lg border border-border bg-card text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium text-muted-foreground block">
                  Cota B5P211 (R$)
                </label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  value={config.precosCota.B5P211}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      precosCota: {
                        ...prev.precosCota,
                        B5P211: Number(e.target.value) || 116,
                      },
                    }))
                  }
                  className="w-full px-2 py-1.5 rounded-lg border border-border bg-card text-foreground"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="p-4 sm:p-5 space-y-5">
        {/* BANNER DE VEREDITO DIRETO: Onde e Quanto Investir */}
        <div className="rounded-xl border-2 border-primary/25 bg-primary/[0.04] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs font-bold">
                ✓
              </span>
              <h4 className="text-sm sm:text-base font-extrabold text-foreground">
                Recomendação Direta para {fmt(effectiveSobra)}: Onde e Quanto Investir
              </h4>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-600 text-white shadow-2xs">
              <Trophy size={12} />
              1º na Fila de Prioridade: {priorityWinnerTicker} (Meta{' '}
              {fmtPct(priorityWinnerItem?.metaPercentual ?? 0.66)})
            </span>
          </div>

          {activePurchasesList.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              {/* Passo A: Comprar na Carteira */}
              <div className="rounded-lg border border-indigo-300 dark:border-indigo-700 bg-card p-3 flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 font-extrabold text-xs">
                  1º
                </div>
                <div className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    Investir na Carteira Boglehead ({fmt(recommendation.totalInvestidoCarteira)})
                  </span>
                  <p className="text-sm sm:text-base font-extrabold text-foreground">
                    Comprar {activePurchasesList.join(' + ')}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Ativo mais atrasado: <strong>{priorityWinnerTicker}</strong> (faltavam{' '}
                    <strong>{fmt(priorityWinnerItem?.quantoFalta ?? 0)}</strong> para atingir a meta
                    de {fmtPct(priorityWinnerItem?.metaPercentual ?? 0)} aos{' '}
                    {recommendation.idadeConsiderada} anos).
                    {recommendation.flexUtilizado > 0 && (
                      <span className="text-amber-600 dark:text-amber-400 font-semibold">
                        {' '}
                        · Usou {fmt(recommendation.flexUtilizado)} da Regra do Flex para inteirar 1
                        cota!
                      </span>
                    )}
                  </p>
                </div>
              </div>

              {/* Passo B: Transferir para a Reserva */}
              <div className="rounded-lg border border-emerald-300 dark:border-emerald-700 bg-card p-3 flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 font-extrabold text-xs">
                  2º
                </div>
                <div className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    Transferir para a Reserva de Emergência
                  </span>
                  <p className="text-sm sm:text-base font-extrabold text-emerald-600 dark:text-emerald-400">
                    Guardar {fmt(recommendation.aporteReservaFinal)} na Reserva
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Base da fase: {fmt(recommendation.aporteReservaBase)}
                    {recommendation.trocoDevolvidoReserva > 0 &&
                      ` + ${fmt(recommendation.trocoDevolvidoReserva)} de troco devolvido (Sweep)`}
                    {recommendation.flexUtilizado > 0 &&
                      ` − ${fmt(recommendation.flexUtilizado)} emprestado pelo Flex`}
                    .
                  </p>
                </div>
              </div>
            </div>
          ) : effectiveSobra > 0 ? (
            <div className="rounded-lg border border-amber-300 dark:border-amber-700/70 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-2.5 text-xs">
              <div className="flex items-start gap-2.5">
                <AlertCircle
                  size={16}
                  className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
                />
                <div className="space-y-1 text-foreground">
                  <p className="font-bold text-sm">
                    Ativo prioritário da vez: <span className="text-primary">{priorityWinnerTicker}</span>{' '}
                    (Cota inteira: {fmt(winnerSharePrice)} · Meta {fmtPct(priorityWinnerItem?.metaPercentual ?? 0.66)})
                  </p>
                  {recommendation.faseReserva === 1 ? (
                    <p className="text-muted-foreground">
                      Como o saldo da Reserva ({fmt(effectiveSaldoReserva)}) está abaixo de 1 mês de
                      custo essencial ({fmt(config.custoEssencialMensal)} — <strong>Fase 1</strong>),
                      a regra direciona <strong>100% ({fmt(recommendation.aporteReservaFinal)})</strong>{' '}
                      para a Reserva de Emergência. Se sua Reserva já estiver formada ou você quiser
                      investir diretamente nos ativos, escolha uma das opções abaixo:
                    </p>
                  ) : (
                    <p className="text-muted-foreground">
                      Na <strong>Fase 2 (80% Reserva / 20% Carteira)</strong>, 20% de{' '}
                      <strong>{fmt(effectiveSobra)}</strong> gera{' '}
                      <strong>{fmt(recommendation.orcamentoCarteiraBase)}</strong> para a carteira
                      (com o Flex atual de {fmt(config.margemFlexReserva)}, chega a{' '}
                      <strong>{fmt(recommendation.orcamentoCarteiraBase + config.margemFlexReserva)}</strong>
                      ), o que ainda não alcança 1 cota inteira de{' '}
                      <strong>
                        {priorityWinnerTicker} ({fmt(winnerSharePrice)})
                      </strong>
                      . Por isso, pela regra estrita da Fase 2, os{' '}
                      <strong>{fmt(recommendation.aporteReservaFinal)}</strong> vão para a Reserva
                      (Varredura de Troco).
                    </p>
                  )}
                </div>
              </div>

              {/* Botões de Ação Imediata para investir em ativos com o valor atual */}
              <div className="flex flex-wrap items-center gap-2 pt-1 pl-6">
                {directPurchasesList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, phaseOverride: 'phase3' }))}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground font-bold text-xs hover:opacity-90 transition-opacity cursor-pointer shadow-2xs"
                  >
                    <ArrowRight size={13} />
                    Investir 100% na Carteira (Fase 3): Comprar {directPurchasesList.join(' + ')}
                  </button>
                )}
                {effectiveSobra >= winnerSharePrice &&
                  recommendation.faseReserva === 2 &&
                  flexNeededForOneWinnerShare > config.margemFlexReserva && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          margemFlexReserva: flexNeededForOneWinnerShare,
                        }))
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold text-xs hover:bg-amber-700 transition-colors cursor-pointer"
                    >
                      <Sparkles size={13} />
                      Comprar 1 cota de {priorityWinnerTicker} ({fmt(winnerSharePrice)}) +{' '}
                      {fmt(effectiveSobra - winnerSharePrice)} na Reserva (Ampliar Flex p/{' '}
                      {fmt(flexNeededForOneWinnerShare)})
                    </button>
                  )}
                {effectiveSobra < winnerSharePrice &&
                  effectiveSobra + config.margemFlexReserva >= winnerSharePrice && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          phaseOverride: 'phase3',
                          sourceMode: 'custom',
                          customSobraMes: winnerSharePrice,
                        }))
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold text-xs hover:bg-indigo-700 transition-colors cursor-pointer"
                    >
                      <Sparkles size={13} />
                      Inteirar +{fmt(winnerSharePrice - effectiveSobra)} para comprar 1 cota de{' '}
                      {priorityWinnerTicker} ({fmt(winnerSharePrice)})
                    </button>
                  )}
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 dark:border-amber-800/50 bg-amber-50/70 dark:bg-amber-950/20 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-2">
                <Info size={15} className="shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  Digite acima o valor que sobrou no mês ou clique em <strong>R$ 500</strong> para
                  calcular imediatamente quanto investir em <strong>{priorityWinnerTicker}</strong>,{' '}
                  <strong>B5P211</strong>, <strong>BTC</strong> e na <strong>Reserva</strong>.
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setConfig((prev) => ({ ...prev, sourceMode: 'custom', customSobraMes: 500 }))
                }
                className="shrink-0 px-2.5 py-1 rounded-md bg-amber-600 text-white font-semibold hover:bg-amber-700 transition-colors cursor-pointer"
              >
                Simular R$ 500
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* 1. Valor Final para Transferir para a Reserva de Emergência */}
          <div className="lg:col-span-5 rounded-xl border border-emerald-200 dark:border-emerald-800/50 bg-emerald-50/40 dark:bg-emerald-950/15 p-4 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  <ShieldCheck size={16} />
                  1. Reserva de Emergência
                </span>
                <button
                  type="button"
                  onClick={() => navigate('/goals')}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  Ver Metas
                  <ExternalLink size={11} />
                </button>
              </div>

              <div>
                <p className="text-[11px] text-muted-foreground">
                  Transferir para a Reserva neste mês (já ajustado):
                </p>
                <p className="text-2xl sm:text-3xl font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {fmt(recommendation.aporteReservaFinal)}
                </p>
              </div>

              {/* Detalhamento de Troco ou Flex */}
              <div className="space-y-1 pt-2 border-t border-emerald-200/60 dark:border-emerald-800/40 text-xs">
                <div className="flex justify-between text-muted-foreground">
                  <span>
                    Fatia base da Reserva (
                    {recommendation.faseReserva === 1
                      ? '100%'
                      : recommendation.faseReserva === 2
                      ? '80%'
                      : '0%'}
                    ):
                  </span>
                  <span className="tabular-nums font-medium text-foreground">
                    {fmt(recommendation.aporteReservaBase)}
                  </span>
                </div>
                {recommendation.trocoDevolvidoReserva > 0 && (
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-300 font-medium">
                    <span>+ Troco devolvido da carteira (Sweep):</span>
                    <span className="tabular-nums">+{fmt(recommendation.trocoDevolvidoReserva)}</span>
                  </div>
                )}
                {recommendation.flexUtilizado > 0 && (
                  <div className="flex justify-between text-amber-700 dark:text-amber-300 font-medium">
                    <span>− Empréstimo Regra do Flex (p/ 1 cota):</span>
                    <span className="tabular-nums">−{fmt(recommendation.flexUtilizado)}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Barra de progresso da Reserva */}
            <div className="mt-4 pt-3 border-t border-emerald-200/60 dark:border-emerald-800/40 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted-foreground">
                  Saldo pós-aporte:{' '}
                  <strong className="text-foreground">{fmt(recommendation.saldoFinalReserva)}</strong>
                </span>
                <span className="text-muted-foreground tabular-nums">
                  Meta 6m: {fmt(recommendation.metaReservaCompleta)}
                </span>
              </div>
              <div className="w-full h-2 bg-emerald-200/50 dark:bg-emerald-950 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all"
                  style={{ width: `${reserveProgressPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* 2. Lista de Compras do Mês (Carteira Boglehead) */}
          <div className="lg:col-span-7 rounded-xl border border-border bg-card p-4 flex flex-col justify-between space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <TrendingUp size={16} className="text-primary" />
                <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                  2. Lista de Compras do Mês (Carteira Boglehead)
                </span>
              </div>
              <button
                type="button"
                onClick={() => navigate('/assets')}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-pointer"
              >
                Abrir Patrimônio
                <ExternalLink size={11} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* MUND11 */}
              <div
                onClick={() => navigate('/assets')}
                title="Clique para ver em Patrimônio"
                className={`rounded-xl border p-3 transition-all cursor-pointer hover:shadow-xs ${
                  recommendation.compras.MUND11.cotas > 0
                    ? 'border-indigo-400 dark:border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/30 ring-1 ring-indigo-400/30'
                    : priorityWinnerTicker === 'MUND11'
                    ? 'border-indigo-300/70 dark:border-indigo-800 bg-indigo-50/20 dark:bg-indigo-950/10'
                    : 'border-border bg-muted/20 opacity-85 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-extrabold text-foreground">MUND11</span>
                  {priorityWinnerTicker === 'MUND11' && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-600 text-white">
                      <Trophy size={10} />
                      1º da Fila
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground mb-2">
                  ETF Global · Cota {fmt(recommendation.compras.MUND11.precoUnitario)}
                </p>
                <div className="pt-2 border-t border-border/60 flex items-baseline justify-between">
                  <span className="text-base font-extrabold text-indigo-600 dark:text-indigo-400 tabular-nums">
                    {recommendation.compras.MUND11.cotas > 0
                      ? `Comprar ${recommendation.compras.MUND11.cotas} ${
                          recommendation.compras.MUND11.cotas === 1 ? 'cota' : 'cotas'
                        }`
                      : '0 cotas'}
                  </span>
                  <span className="text-xs font-bold tabular-nums text-foreground">
                    {fmt(recommendation.compras.MUND11.valorTotal)}
                  </span>
                </div>
              </div>

              {/* B5P211 */}
              <div
                onClick={() => navigate('/assets')}
                title="Clique para ver em Patrimônio"
                className={`rounded-xl border p-3 transition-all cursor-pointer hover:shadow-xs ${
                  recommendation.compras.B5P211.cotas > 0
                    ? 'border-sky-400 dark:border-sky-600 bg-sky-50/50 dark:bg-sky-950/30 ring-1 ring-sky-400/30'
                    : priorityWinnerTicker === 'B5P211'
                    ? 'border-sky-300/70 dark:border-sky-800 bg-sky-50/20 dark:bg-sky-950/10'
                    : 'border-border bg-muted/20 opacity-85 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-extrabold text-foreground">B5P211</span>
                  {priorityWinnerTicker === 'B5P211' && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-600 text-white">
                      <Trophy size={10} />
                      1º da Fila
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground mb-2">
                  ETF IPCA+ · Cota {fmt(recommendation.compras.B5P211.precoUnitario)}
                </p>
                <div className="pt-2 border-t border-border/60 flex items-baseline justify-between">
                  <span className="text-base font-extrabold text-sky-600 dark:text-sky-400 tabular-nums">
                    {recommendation.compras.B5P211.cotas > 0
                      ? `Comprar ${recommendation.compras.B5P211.cotas} ${
                          recommendation.compras.B5P211.cotas === 1 ? 'cota' : 'cotas'
                        }`
                      : '0 cotas'}
                  </span>
                  <span className="text-xs font-bold tabular-nums text-foreground">
                    {fmt(recommendation.compras.B5P211.valorTotal)}
                  </span>
                </div>
              </div>

              {/* BTC */}
              <div
                onClick={() => navigate('/assets')}
                title="Clique para ver em Patrimônio"
                className={`rounded-xl border p-3 transition-all cursor-pointer hover:shadow-xs ${
                  recommendation.compras.BTC.valorTotal > 0
                    ? 'border-amber-400 dark:border-amber-600 bg-amber-50/50 dark:bg-amber-950/30 ring-1 ring-amber-400/30'
                    : priorityWinnerTicker === 'BTC'
                    ? 'border-amber-300/70 dark:border-amber-800 bg-amber-50/20 dark:bg-amber-950/10'
                    : 'border-border bg-muted/20 opacity-85 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-extrabold text-foreground">BTC</span>
                  {priorityWinnerTicker === 'BTC' && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-600 text-white">
                      <Trophy size={10} />
                      1º da Fila
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground mb-2">
                  Bitcoin · Mínimo {fmt(config.ticketMinimoBTC)}
                </p>
                <div className="pt-2 border-t border-border/60 flex items-baseline justify-between">
                  <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                    {recommendation.compras.BTC.valorTotal > 0 ? 'Comprar Fração' : 'Fracionado'}
                  </span>
                  <span className="text-base font-extrabold tabular-nums text-amber-600 dark:text-amber-400">
                    {fmt(recommendation.compras.BTC.valorTotal)}
                  </span>
                </div>
              </div>
            </div>

            {/* Rodapé do orçamento da carteira */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60 text-xs text-muted-foreground">
              <span>
                Orçamento base da carteira:{' '}
                <strong className="text-foreground">{fmt(recommendation.orcamentoCarteiraBase)}</strong>
                {config.margemFlexReserva > 0 && recommendation.faseReserva === 2 && (
                  <span> (até +{fmt(config.margemFlexReserva)} com Flex)</span>
                )}
              </span>
              <span>
                Total alocado em ativos:{' '}
                <strong className="text-foreground">{fmt(recommendation.totalInvestidoCarteira)}</strong>
              </span>
            </div>
          </div>
        </div>

        {/* 3. Resumo Visual de Transparência */}
        <div className="rounded-xl border border-border overflow-hidden">
          <div className="px-4 py-2.5 bg-muted/30 border-b border-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers size={14} className="text-primary" />
              <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                3. Resumo Visual de Transparência (Fila de Atraso · Idade {recommendation.idadeConsiderada} anos)
              </span>
            </div>
            <span className="text-[11px] text-muted-foreground">
              Bolo pós-aporte considerado:{' '}
              <strong className="text-foreground">
                {fmt(
                  recommendation.saldosIniciaisCarteira.MUND11 +
                    recommendation.saldosIniciaisCarteira.B5P211 +
                    recommendation.saldosIniciaisCarteira.BTC +
                    (recommendation.orcamentoCarteiraBase > 0
                      ? recommendation.orcamentoCarteiraBase
                      : effectiveSobra > 0
                      ? effectiveSobra
                      : 500)
                )}
              </strong>
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/15 border-b border-border text-muted-foreground font-semibold">
                <tr>
                  <th className="py-2.5 px-4">Ativo</th>
                  <th className="py-2.5 px-4 text-right">Saldo Atual</th>
                  <th className="py-2.5 px-4 text-right">% Atual</th>
                  <th className="py-2.5 px-4 text-right">% Meta (Idade)</th>
                  <th className="py-2.5 px-4 text-right">Meta no Bolo (R$)</th>
                  <th className="py-2.5 px-4 text-right">Quanto Faltava (R$)</th>
                  <th className="py-2.5 px-4 text-right">Saldo Pós-Aporte</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {displayTransparency.map((item, idx) => {
                  const metaInfo = ASSET_DESCRIPTIONS[item.ativo]
                  const isMissingPositive = item.quantoFalta > 0

                  return (
                    <tr
                      key={item.ativo}
                      onClick={() => navigate('/assets')}
                      title="Clique para abrir Patrimônio"
                      className={`hover:bg-muted/30 transition-colors cursor-pointer ${
                        item.isVencedor ? 'bg-primary/[0.03]' : ''
                      }`}
                    >
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold text-muted-foreground w-4">
                            #{idx + 1}
                          </span>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-foreground">{item.ativo}</span>
                              {item.isVencedor && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                  <CheckCircle2 size={10} />
                                  Mais atrasado
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-muted-foreground">
                              {metaInfo.subtitle}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums text-muted-foreground">
                        {fmt(item.saldoAtual)}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums font-medium text-foreground">
                        {fmtPct(item.percentualAtual)}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-primary">
                        {fmtPct(item.metaPercentual)}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums text-muted-foreground">
                        {fmt(item.metaEmReais)}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums font-bold">
                        <span
                          className={
                            item.isVencedor
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : isMissingPositive
                              ? 'text-foreground'
                              : 'text-muted-foreground'
                          }
                        >
                          {item.quantoFalta >= 0 ? '+' : ''}
                          {fmt(item.quantoFalta)}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums">
                        <span className="font-semibold text-foreground">
                          {fmt(item.saldoPosAporte)}
                        </span>{' '}
                        <span className="text-[10px] text-muted-foreground">
                          ({fmtPct(item.percentualPosAporte)})
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Simulador de Evolução Mês 1 ao Mês 5 */}
        {showSimulation && fiveMonthEvolution.length > 0 && (
          <div className="rounded-xl border border-primary/25 bg-primary/[0.02] overflow-hidden">
            <div className="px-4 py-2.5 bg-primary/10 border-b border-primary/20 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Coins size={14} className="text-primary" />
                <span className="text-xs font-bold uppercase tracking-wider text-primary">
                  Simulação de Evolução: Mês 1 ao Mês 5 (Sobra de {fmt(fiveMonthEvolution[0].sobraPrevistaMes)}/mês)
                </span>
              </div>
              <span className="text-[11px] text-muted-foreground">
                Cotas inteiras + Regra do Flex (até {fmt(config.margemFlexReserva)}) + Varredura de Troco
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/20 border-b border-border text-muted-foreground font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">Mês</th>
                    <th className="py-2.5 px-3">Ativo Vencedor (Quanto Faltava)</th>
                    <th className="py-2.5 px-3">Compras do Mês</th>
                    <th className="py-2.5 px-3 text-right">Ajuste Reserva</th>
                    <th className="py-2.5 px-3 text-right">Transferir p/ Reserva</th>
                    <th className="py-2.5 px-3 text-right">Carteira Acumulada</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {fiveMonthEvolution.map((m, i) => {
                    const vencedorInfo = m.transparencia.find((tItem) => tItem.isVencedor)
                    const comprasDesc: string[] = []
                    if (m.compras.MUND11.cotas > 0) {
                      comprasDesc.push(
                        `${m.compras.MUND11.cotas}x MUND11 (${fmt(m.compras.MUND11.valorTotal)})`
                      )
                    }
                    if (m.compras.B5P211.cotas > 0) {
                      comprasDesc.push(
                        `${m.compras.B5P211.cotas}x B5P211 (${fmt(m.compras.B5P211.valorTotal)})`
                      )
                    }
                    if (m.compras.BTC.valorTotal > 0) {
                      comprasDesc.push(`BTC (${fmt(m.compras.BTC.valorTotal)})`)
                    }

                    return (
                      <tr key={i} className="hover:bg-muted/20">
                        <td className="py-2.5 px-3 font-bold text-foreground whitespace-nowrap">
                          Mês {i + 1}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {vencedorInfo ? (
                            <span className="font-semibold text-foreground">
                              {vencedorInfo.ativo}{' '}
                              <span className="text-muted-foreground font-normal">
                                (faltava {fmt(vencedorInfo.quantoFalta)})
                              </span>
                            </span>
                          ) : (
                            '100% Reserva'
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-primary whitespace-nowrap">
                          {comprasDesc.length > 0 ? comprasDesc.join(' + ') : '100% Reserva'}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                          {m.trocoDevolvidoReserva > 0 ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                              +{fmt(m.trocoDevolvidoReserva)} (troco)
                            </span>
                          ) : m.flexUtilizado > 0 ? (
                            <span className="text-amber-600 dark:text-amber-400 font-medium">
                              −{fmt(m.flexUtilizado)} (flex)
                            </span>
                          ) : (
                            <span className="text-muted-foreground">R$ 0,00</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                          {fmt(m.aporteReservaFinal)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-muted-foreground whitespace-nowrap">
                          MUND11: {fmt(m.saldosFinaisCarteira.MUND11)} · B5P211:{' '}
                          {fmt(m.saldosFinaisCarteira.B5P211)} · BTC: {fmt(m.saldosFinaisCarteira.BTC)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
