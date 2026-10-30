import React, { Component, type ErrorInfo, type ReactNode, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import {
  ChevronLeft,
  ChevronRight,
  Search,
  CheckCircle2,
  Clock,
  Repeat,
  CreditCard,
  FileText,
  AlertCircle,
  Calendar,
  Wallet,
  TrendingUp,
  TrendingDown,
  ArrowUpRight,
  ArrowDownRight,
  RefreshCw,
  Info,
} from 'lucide-react'
import { reports } from '@/lib/api'
import { extractApiError } from '@/lib/api-errors'
import { formatCurrency } from '@/lib/format'
import { useDisplayLocale } from '@/hooks/use-display-locale'
import { usePrivacyMode } from '@/hooks/use-privacy-mode'
import { useAuth } from '@/contexts/auth-context'
import { Skeleton } from '@/components/ui/skeleton'
import { CategoryIcon } from '@/components/category-icon'
import type {
  CashForecastOperation,
  CashForecastResponse,
} from '@/types'

interface CashForecastViewProps {
  accountIds?: string[]
}

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
  error: Error | null
}

class ForecastErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ForecastErrorBoundary caught an error:', error, errorInfo)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="bg-card rounded-xl border border-destructive/30 p-8 text-center my-6 space-y-4 shadow-sm">
          <AlertCircle size={36} className="text-destructive mx-auto" />
          <h3 className="text-base font-semibold text-foreground">
            Ocorreu um erro ao carregar a Previsão de Caixa
          </h3>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            {this.state.error?.message || 'Falha inesperada ao renderizar a previsão.'}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, error: null })}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 transition-opacity"
          >
            <RefreshCw size={14} />
            Tentar novamente
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

interface CalcRow {
  label: string
  value: string
  /** Colours the value: green for money in, red for money out. */
  tone?: 'positive' | 'negative'
  /** Total line, set off with a rule above it. */
  strong?: boolean
  /** Sub-item of the line above: indented and quieter. */
  nested?: boolean
}

/** The arithmetic behind a card's headline figure. */
function CalcLines({ title, rows }: { title: string; rows: CalcRow[] }) {
  return (
    <div className="mt-3 pt-2.5 border-t border-border/60">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 mb-1.5">
        {title}
      </p>
      <dl className="space-y-1">
        {rows.map((row, i) => (
          <div
            key={`${row.label}-${i}`}
            className={`flex items-baseline justify-between gap-3 text-[11px] ${
              row.strong
                ? 'pt-1.5 mt-1.5 border-t border-border/60 font-semibold text-foreground'
                : row.nested
                ? 'text-muted-foreground/80 italic'
                : 'text-muted-foreground'
            }`}
          >
            <dt className={row.nested ? 'pl-3' : ''}>{row.label}</dt>
            <dd
              className={`tabular-nums whitespace-nowrap ${
                row.tone === 'positive'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : row.tone === 'negative'
                  ? 'text-rose-600 dark:text-rose-400'
                  : ''
              }`}
            >
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function currentYearMonth(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

function CashForecastViewContent({ accountIds }: CashForecastViewProps) {
  const { t } = useTranslation()
  const locale = useDisplayLocale()
  const { mask } = usePrivacyMode()
  const { user } = useAuth()
  const userCurrency = user?.preferences?.currency_display ?? 'USD'

  const [selectedMonth, setSelectedMonth] = useState<string>(currentYearMonth)
  const [statusFilter, setStatusFilter] = useState<'all' | 'realized' | 'projected'>('all')
  const [typeFilter, setTypeFilter] = useState<'all' | 'credit' | 'debit'>('all')
  const [searchQuery, setSearchQuery] = useState('')

  const { data, isLoading, isError, error, refetch } = useQuery<CashForecastResponse>({
    queryKey: ['reports', 'cash_forecast', selectedMonth, accountIds],
    queryFn: () => reports.cashForecast(selectedMonth, accountIds),
  })

  const summary = data?.selected_month
  const multiMonth = data?.multi_month_projection ?? []
  const operations = data?.operations ?? []

  // Month navigation helpers
  const handlePrevMonth = () => {
    const parts = (selectedMonth || currentYearMonth()).split('-').map(Number)
    const y = parts[0] || new Date().getFullYear()
    const m = parts[1] || new Date().getMonth() + 1
    const prevDate = new Date(y, m - 2, 1)
    const nextY = prevDate.getFullYear()
    const nextM = String(prevDate.getMonth() + 1).padStart(2, '0')
    setSelectedMonth(`${nextY}-${nextM}`)
  }

  const handleNextMonth = () => {
    const parts = (selectedMonth || currentYearMonth()).split('-').map(Number)
    const y = parts[0] || new Date().getFullYear()
    const m = parts[1] || new Date().getMonth() + 1
    const nextDate = new Date(y, m, 1)
    const nextY = nextDate.getFullYear()
    const nextM = String(nextDate.getMonth() + 1).padStart(2, '0')
    setSelectedMonth(`${nextY}-${nextM}`)
  }

  const handleToday = () => {
    setSelectedMonth(currentYearMonth())
  }

  // Filter operations safely
  const filteredOperations = useMemo(() => {
    if (!operations || !Array.isArray(operations)) return []
    return operations.filter((op) => {
      if (!op) return false
      // Status filter
      if (statusFilter === 'realized' && op.is_projected) return false
      if (statusFilter === 'projected' && !op.is_projected) return false

      // Type filter
      if (typeFilter !== 'all' && op.type !== typeFilter) return false

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const desc = (op.description || '').toLowerCase()
        const cat = (op.category_name || '').toLowerCase()
        const acct = (op.account_name || '').toLowerCase()
        if (!desc.includes(q) && !cat.includes(q) && !acct.includes(q)) {
          return false
        }
      }

      return true
    })
  }, [operations, statusFilter, typeFilter, searchQuery])

  const counts = useMemo(() => {
    if (!operations || !Array.isArray(operations)) {
      return { all: 0, realized: 0, projected: 0 }
    }
    const realized = operations.filter((o) => !o.is_projected).length
    const projected = operations.filter((o) => o.is_projected).length
    return { all: operations.length, realized, projected }
  }, [operations])

  // Where the month's money comes from and goes to. Built from the unfiltered
  // operations so every card can show the sum that produced its figure, and
  // so those sums always match the totals the backend returned.
  const breakdown = useMemo(() => {
    const group = () => ({
      realized: 0, pending: 0, installment: 0, recurring: 0, card: 0, claim: 0, other: 0,
    })
    const income = group()
    const expense = group()
    let cardAmount = 0
    let cardCount = 0
    const cardByPurchaseMonth = new Map<string, { amount: number; count: number }>()

    for (const op of operations ?? []) {
      if (!op) continue
      const bucket = op.type === 'credit' ? income : expense
      const key = !op.is_projected
        ? 'realized'
        : op.source_type === 'pending' ||
            op.source_type === 'installment' ||
            op.source_type === 'recurring' ||
            op.source_type === 'card' ||
            op.source_type === 'claim'
        ? op.source_type
        : 'other'
      bucket[key] += op.amount_primary ?? 0

      if (op.is_credit_card && op.type === 'debit') {
        cardAmount += op.amount_primary ?? 0
        cardCount += 1
        const purchaseMonth = (op.purchase_date ?? op.date).slice(0, 7)
        const entry = cardByPurchaseMonth.get(purchaseMonth) ?? { amount: 0, count: 0 }
        entry.amount += op.amount_primary ?? 0
        entry.count += 1
        cardByPurchaseMonth.set(purchaseMonth, entry)
      }
    }

    const cardPurchaseMonths = [...cardByPurchaseMonth.entries()]
      .sort(([a], [b]) => (a < b ? 1 : -1))
      .map(([monthKey, v]) => ({ monthKey, ...v }))

    return { income, expense, cardAmount, cardCount, cardPurchaseMonths }
  }, [operations])

  const formatDay = (dateStr?: string | null) => {
    if (!dateStr) return '—'
    try {
      const [y, m, d] = dateStr.split('-').map(Number)
      if (isNaN(y) || isNaN(m) || isNaN(d)) return dateStr
      const dt = new Date(y, m - 1, d)
      return dt.toLocaleDateString(locale, { day: '2-digit', month: 'short' })
    } catch {
      return dateStr
    }
  }

  const formatMonthTitle = (monthStr?: string | null) => {
    if (!monthStr) return ''
    try {
      const [y, m] = monthStr.split('-').map(Number)
      if (isNaN(y) || isNaN(m)) return monthStr
      const dt = new Date(y, m - 1, 1)
      const monthName = dt.toLocaleDateString(locale, { month: 'long' })
      return `${monthName.charAt(0).toUpperCase() + monthName.slice(1)} ${y}`
    } catch {
      return monthStr
    }
  }

  const renderSourceBadge = (op: CashForecastOperation) => {
    if (!op.is_projected) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
          <CheckCircle2 size={12} className="shrink-0" />
          {t('reports.sourcePosted', { defaultValue: 'Realizado' })}
        </span>
      )
    }

    if (op.source_type === 'installment') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
          <CreditCard size={12} className="shrink-0" />
          {t('reports.sourceInstallment', { defaultValue: 'Parcela' })}
          {op.installment_info && <span className="opacity-75">({op.installment_info})</span>}
        </span>
      )
    }

    if (op.source_type === 'recurring') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
          <Repeat size={12} className="shrink-0" />
          {t('reports.sourceRecurring', { defaultValue: 'Recorrência' })}
        </span>
      )
    }

    if (op.source_type === 'card') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-cyan-100 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300">
          <CreditCard size={12} className="shrink-0" />
          {t('reports.sourceCard', { defaultValue: 'Fatura do cartão' })}
        </span>
      )
    }

    if (op.source_type === 'claim') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
          <FileText size={12} className="shrink-0" />
          {t('reports.sourceClaim', { defaultValue: 'Fatura' })}
        </span>
      )
    }

    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300">
        <Clock size={12} className="shrink-0" />
        {t('reports.sourcePending', { defaultValue: 'Pendente' })}
      </span>
    )
  }

  const fmt = (value: number) => mask(formatCurrency(value, userCurrency, locale))
  const calcTitle = t('reports.calcTitle', { defaultValue: 'Como chegamos nesse valor' })
  const entriesLabel = (n: number) =>
    `${n} ${
      n === 1
        ? t('reports.entry', { defaultValue: 'lançamento' })
        : t('reports.entries', { defaultValue: 'lançamentos' })
    }`

  const [selYear, selMonthNum] = (selectedMonth || currentYearMonth()).split('-').map(Number)
  const prevMonthKey = (() => {
    const d = new Date(selYear, selMonthNum - 2, 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  })()
  const prevMonthLastDay = (() => {
    const d = new Date(selYear, selMonthNum - 1, 0)
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    const dd = String(d.getDate()).padStart(2, '0')
    return `${d.getFullYear()}-${mm}-${dd}`
  })()

  const incomeRows: CalcRow[] = (() => {
    const g = breakdown.income
    const rows: CalcRow[] = [
      { label: t('reports.calcRealized', { defaultValue: 'Já realizadas' }), value: fmt(g.realized) },
    ]
    const optional: [string, number][] = [
      [t('reports.calcPending', { defaultValue: 'Pendentes' }), g.pending],
      [t('reports.calcInstallments', { defaultValue: 'Parcelas futuras' }), g.installment],
      [t('reports.calcRecurring', { defaultValue: 'Recorrências previstas' }), g.recurring],
      [t('reports.calcClaimsReceive', { defaultValue: 'Cobranças a receber' }), g.claim],
      [t('reports.calcOther', { defaultValue: 'Outras previstas' }), g.card + g.other],
    ]
    for (const [label, value] of optional) {
      if (value > 0) rows.push({ label: `+ ${label}`, value: fmt(value) })
    }
    rows.push({
      label: `= ${t('reports.income', { defaultValue: 'Receitas' })}`,
      value: fmt(summary?.total_income ?? 0),
      tone: 'positive',
      strong: true,
    })
    return rows
  })()

  const expenseRows: CalcRow[] = (() => {
    const g = breakdown.expense
    const rows: CalcRow[] = [
      { label: t('reports.calcRealized', { defaultValue: 'Já realizadas' }), value: fmt(g.realized) },
    ]
    const optional: [string, number][] = [
      [t('reports.calcPending', { defaultValue: 'Pendentes' }), g.pending],
      [t('reports.calcInstallments', { defaultValue: 'Parcelas futuras' }), g.installment],
      [t('reports.calcRecurring', { defaultValue: 'Recorrências previstas' }), g.recurring],
      [t('reports.calcCardInvoices', { defaultValue: 'Faturas de cartão a vencer' }), g.card],
      [t('reports.calcClaimsPay', { defaultValue: 'Cobranças / faturas a pagar' }), g.claim],
      [t('reports.calcOther', { defaultValue: 'Outras previstas' }), g.other],
    ]
    for (const [label, value] of optional) {
      if (value > 0) rows.push({ label: `+ ${label}`, value: fmt(value) })
    }
    rows.push({
      label: `= ${t('reports.expenses', { defaultValue: 'Despesas' })}`,
      value: fmt(summary?.total_expenses ?? 0),
      tone: 'negative',
      strong: true,
    })
    if (breakdown.cardCount > 0) {
      const ofWhichCard = t('reports.calcOfWhichCard', {
        defaultValue: 'dos quais no cartão (vencem neste mês)',
      })
      rows.push({
        label: `${ofWhichCard} · ${entriesLabel(breakdown.cardCount)}`,
        value: fmt(breakdown.cardAmount),
        nested: true,
      })
    }
    return rows
  })()

  const surplusValue = summary?.monthly_surplus ?? 0
  const surplusRows: CalcRow[] = [
    {
      label: t('reports.income', { defaultValue: 'Receitas' }),
      value: `+${fmt(summary?.total_income ?? 0)}`,
      tone: 'positive',
    },
    {
      label: `− ${t('reports.expenses', { defaultValue: 'Despesas' })}`,
      value: `−${fmt(summary?.total_expenses ?? 0)}`,
      tone: 'negative',
    },
    {
      label: `= ${t('reports.calcSurplusTotal', { defaultValue: 'Sobra do mês' })}`,
      value: `${surplusValue >= 0 ? '+' : '−'}${fmt(Math.abs(surplusValue))}`,
      tone: surplusValue >= 0 ? 'positive' : 'negative',
      strong: true,
    },
  ]

  const startRows: CalcRow[] = (() => {
    if (summary?.starting_from_projection) {
      return [
        {
          label: t('reports.calcPrevEnding', {
            month: formatMonthTitle(prevMonthKey),
            defaultValue: 'Saldo final previsto de {{month}}',
          }),
          value: fmt(summary?.starting_balance ?? 0),
          strong: true,
        },
      ]
    }
    const rows: CalcRow[] = [
      {
        label: t('reports.calcAccountsBalance', {
          date: formatDay(prevMonthLastDay),
          defaultValue: 'Saldo nas contas em {{date}}',
        }),
        value: fmt(summary?.starting_balance_accounts ?? summary?.starting_balance ?? 0),
      },
    ]
    if ((summary?.starting_card_adjustment ?? 0) !== 0) {
      const adjustmentLabel = t('reports.calcCardAdjustment', {
        defaultValue: 'Compras no cartão já feitas e ainda não pagas',
      })
      rows.push({
        label: `+ ${adjustmentLabel}`,
        value: fmt(summary?.starting_card_adjustment ?? 0),
      })
    }
    rows.push({
      label: `= ${t('reports.calcStartingTotal', { defaultValue: 'Saldo inicial do mês' })}`,
      value: fmt(summary?.starting_balance ?? 0),
      strong: true,
    })
    return rows
  })()

  return (
    <div className="space-y-5">
      {/* 1. Multi-Month Timeline Strip & Stepper */}
      <div className="bg-card rounded-xl border border-border shadow-sm p-3 sm:p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <Calendar size={18} className="text-primary" />
            <span className="text-base font-bold text-foreground">
              {formatMonthTitle(selectedMonth)}
            </span>
            {summary?.is_current_month && (
              <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-primary/10 text-primary border border-primary/20">
                {t('reports.thisMonth', { defaultValue: 'Mês atual' })}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToday}
              className="px-2.5 py-1 text-xs font-medium rounded-lg border border-border hover:bg-muted/50 text-foreground transition-colors"
            >
              {t('reports.today', { defaultValue: 'Hoje' })}
            </button>
            <div className="flex items-center border border-border rounded-lg overflow-hidden bg-card">
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label="Mês anterior"
                className="p-1.5 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={handleNextMonth}
                aria-label="Próximo mês"
                className="p-1.5 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors border-l border-border"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </div>

        {/* Horizontal month cards scroll strip */}
        <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1 pt-1 no-scrollbar">
          {isLoading ? (
            Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-18 w-32 shrink-0 rounded-lg" />
            ))
          ) : (
            multiMonth.map((m) => {
              const isSelected = m.month === selectedMonth
              const isSurplus = (m.monthly_surplus ?? 0) >= 0
              const inc = m.total_income ?? 0
              const exp = m.total_expenses ?? 0
              const total = inc + exp
              const incPct = total > 0 ? Math.round((inc / total) * 100) : 50
              const expPct = total > 0 ? 100 - incPct : 50

              return (
                <button
                  key={m.month}
                  type="button"
                  onClick={() => setSelectedMonth(m.month)}
                  className={`flex flex-col text-left p-2.5 rounded-xl border transition-all shrink-0 w-36 ${
                    isSelected
                      ? 'border-primary ring-2 ring-primary/20 bg-primary/5 shadow-sm'
                      : 'border-border bg-card/50 hover:bg-muted/40 hover:border-muted-foreground/30'
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-1">
                    <span className={`text-xs font-bold ${isSelected ? 'text-primary' : 'text-foreground'}`}>
                      {m.label}
                    </span>
                    {m.is_current_month && (
                      <span className="w-2 h-2 rounded-full bg-primary shrink-0" title="Mês atual" />
                    )}
                  </div>
                  <div className="flex items-baseline justify-between w-full text-[11px] text-muted-foreground mb-1">
                    <span>{t('reports.surplus', { defaultValue: 'Sobra' })}:</span>
                    <span
                      className={`font-semibold tabular-nums ${
                        isSurplus
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {mask(
                        `${isSurplus ? '+' : ''}${formatCurrency(m.monthly_surplus ?? 0, userCurrency, locale)}`
                      )}
                    </span>
                  </div>
                  <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden flex">
                    {total > 0 ? (
                      <>
                        <div
                          className="bg-emerald-500 h-full"
                          style={{ width: `${incPct}%` }}
                        />
                        <div
                          className="bg-rose-500 h-full"
                          style={{ width: `${expPct}%` }}
                        />
                      </>
                    ) : (
                      <div className="bg-muted-foreground/20 w-full h-full" />
                    )}
                  </div>
                </button>
              )
            })
          )}
        </div>
      </div>

      {isError && (
        <div className="flex items-center justify-between gap-3 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-lg px-4 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertCircle size={16} className="shrink-0 text-rose-600 dark:text-rose-400" />
            <span className="text-sm text-rose-900 dark:text-rose-200 truncate">
              {extractApiError(error, t('reports.loadError'))}
            </span>
          </div>
          <button
            type="button"
            onClick={() => refetch()}
            className="shrink-0 text-sm font-semibold text-rose-600 dark:text-rose-400 hover:underline"
          >
            {t('common.retry')}
          </button>
        </div>
      )}

      {/* Which month a value counts in, and the credit-card proof of it */}
      <div className="flex gap-3 rounded-xl border border-sky-200 dark:border-sky-800/50 bg-sky-50/60 dark:bg-sky-950/20 px-4 py-3">
        <Info size={16} className="mt-0.5 shrink-0 text-sky-600 dark:text-sky-400" />
        <div className="space-y-2 text-xs text-muted-foreground">
          <p>
            <span className="font-semibold text-foreground">
              {t('reports.dateRuleTitle', { defaultValue: 'Quando cada valor entra no mês:' })}
            </span>{' '}
            {t('reports.dateRuleBody', {
              defaultValue:
                'cada lançamento entra no mês em que o dinheiro realmente sai ou entra. Compras no cartão de crédito entram no mês do vencimento da fatura, não no mês da compra (ex.: compras de outubro, com fatura vencendo em novembro, aparecem em novembro).',
            })}
          </p>
          {!isLoading && breakdown.cardPurchaseMonths.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-foreground">
                {t('reports.cardDueIn', {
                  month: formatMonthTitle(selectedMonth),
                  defaultValue: 'Cartão de crédito com fatura vencendo em {{month}}:',
                })}
              </span>
              {breakdown.cardPurchaseMonths.map((entry) => (
                <span
                  key={entry.monthKey}
                  className="inline-flex items-center gap-1 rounded-md bg-card border border-border px-2 py-0.5 tabular-nums"
                >
                  <CreditCard size={11} className="shrink-0 text-sky-600 dark:text-sky-400" />
                  {t('reports.cardPurchasesOf', {
                    month: formatMonthTitle(entry.monthKey),
                    defaultValue: 'compras de {{month}}',
                  })}
                  : <span className="font-semibold text-foreground">{fmt(entry.amount)}</span>
                  <span className="opacity-70">({entriesLabel(entry.count)})</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 2. Hero KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
        {/* Sobra Prevista do Mês (Destaque Principal) */}
        <div
          className={`col-span-1 md:col-span-2 lg:col-span-1 rounded-xl border p-4.5 shadow-sm transition-all flex flex-col justify-between ${
            (summary?.monthly_surplus ?? 0) >= 0
              ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/40'
              : 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800/40'
          }`}
        >
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t('reports.monthlySurplus', { defaultValue: 'Sobra do Mês' })}
              </span>
              {(summary?.monthly_surplus ?? 0) >= 0 ? (
                <TrendingUp size={18} className="text-emerald-600 dark:text-emerald-400" />
              ) : (
                <TrendingDown size={18} className="text-rose-600 dark:text-rose-400" />
              )}
            </div>
            {isLoading ? (
              <Skeleton className="h-9 w-36 mb-1" />
            ) : (
              <p
                className={`text-2xl sm:text-3xl font-extrabold tabular-nums ${
                  (summary?.monthly_surplus ?? 0) >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {mask(
                  `${(summary?.monthly_surplus ?? 0) >= 0 ? '+' : ''}${formatCurrency(
                    summary?.monthly_surplus ?? 0,
                    userCurrency,
                    locale
                  )}`
                )}
              </p>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-2">
            {t(
              (summary?.monthly_surplus ?? 0) >= 0
                ? 'reports.willSurplus'
                : 'reports.willDeficit',
              { defaultValue: (summary?.monthly_surplus ?? 0) >= 0 ? 'Vai sobrar no mês' : 'Faltará no mês' }
            )}
          </p>
          {!isLoading && <CalcLines title={calcTitle} rows={surplusRows} />}
        </div>

        {/* Saldo Inicial e Atual */}
        <div className="bg-card rounded-xl border border-border p-4.5 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t('reports.startingBalance', { defaultValue: 'Saldo Inicial' })}
              </span>
              <Wallet size={16} className="text-muted-foreground" />
            </div>
            {isLoading ? (
              <Skeleton className="h-8 w-32" />
            ) : (
              <p className="text-2xl font-bold tabular-nums text-foreground">
                {mask(formatCurrency(summary?.starting_balance ?? 0, userCurrency, locale))}
              </p>
            )}
          </div>
          {!isLoading && <CalcLines title={calcTitle} rows={startRows} />}
        </div>

        {/* Receitas Totais (Realizadas + Previstas) */}
        <div className="bg-card rounded-xl border border-border p-4.5 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t('reports.income', { defaultValue: 'Receitas' })}
              </span>
              <ArrowUpRight size={16} className="text-emerald-500" />
            </div>
            {isLoading ? (
              <Skeleton className="h-8 w-32" />
            ) : (
              <p className="text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                +{mask(formatCurrency(summary?.total_income ?? 0, userCurrency, locale))}
              </p>
            )}
          </div>
          {!isLoading && <CalcLines title={calcTitle} rows={incomeRows} />}
        </div>

        {/* Despesas Totais (Realizadas + Previstas) */}
        <div className="bg-card rounded-xl border border-border p-4.5 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t('reports.expenses', { defaultValue: 'Despesas' })}
              </span>
              <ArrowDownRight size={16} className="text-rose-500" />
            </div>
            {isLoading ? (
              <Skeleton className="h-8 w-32" />
            ) : (
              <p className="text-2xl font-bold tabular-nums text-rose-600 dark:text-rose-400">
                -{mask(formatCurrency(summary?.total_expenses ?? 0, userCurrency, locale))}
              </p>
            )}
          </div>
          {!isLoading && <CalcLines title={calcTitle} rows={expenseRows} />}
        </div>
      </div>

      {/* Saldo Final Projetado (Banner Informativo) */}
      <div className="bg-card rounded-xl border border-border shadow-sm px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
            <Wallet size={20} className="text-primary" />
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              {t('reports.projectedEndingBalance', { defaultValue: 'Saldo Final Previsto em Caixa' })}
            </p>
            <p className="text-lg sm:text-xl font-bold tabular-nums text-foreground">
              {mask(formatCurrency(summary?.projected_ending_balance ?? 0, userCurrency, locale))}
            </p>
          </div>
        </div>
        <div className="text-xs text-muted-foreground tabular-nums">
          {t('reports.startingBalance', { defaultValue: 'Saldo Inicial' })} (
          {mask(formatCurrency(summary?.starting_balance ?? 0, userCurrency, locale))}){' '}
          + {t('reports.monthlySurplus', { defaultValue: 'Sobra' })} (
          {mask(
            `${(summary?.monthly_surplus ?? 0) >= 0 ? '+' : ''}${formatCurrency(
              summary?.monthly_surplus ?? 0,
              userCurrency,
              locale
            )}`
          )}
          )
        </div>
      </div>

      {/* 3. Tabela Detalhada de Operações */}
      <div className="bg-card rounded-xl border border-border shadow-sm overflow-hidden">
        {/* Controles de Filtro e Busca */}
        <div className="p-4 border-b border-border flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Status buttons */}
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                statusFilter === 'all'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              {t('reports.filterAll', { defaultValue: 'Todas' })} ({counts.all})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('projected')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                statusFilter === 'projected'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              {t('reports.filterProjected', { defaultValue: 'Previstas' })} ({counts.projected})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('realized')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                statusFilter === 'realized'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              {t('reports.filterRealized', { defaultValue: 'Realizadas' })} ({counts.realized})
            </button>

            <span className="text-border hidden sm:inline">|</span>

            {/* Type buttons */}
            <div className="flex items-center rounded-lg border border-border bg-muted/30 overflow-hidden">
              {(['all', 'credit', 'debit'] as const).map((tVal) => (
                <button
                  key={tVal}
                  type="button"
                  onClick={() => setTypeFilter(tVal)}
                  className={`px-2.5 py-1 text-xs font-semibold transition-colors ${
                    typeFilter === tVal
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {tVal === 'all'
                    ? t('reports.filterAllTypes', { defaultValue: 'Todas' })
                    : tVal === 'credit'
                    ? t('reports.income', { defaultValue: 'Receitas' })
                    : t('reports.expenses', { defaultValue: 'Despesas' })}
                </button>
              ))}
            </div>
          </div>

          {/* Search box */}
          <div className="relative w-full md:w-64">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              placeholder={t('reports.searchOperations', { defaultValue: 'Buscar descrição ou categoria...' })}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-muted/40 border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
        </div>

        {/* Tabela */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/30 border-b border-border text-muted-foreground font-semibold">
              <tr>
                <th className="py-3 px-4">Status</th>
                <th
                  className="py-3 px-4"
                  title={t('reports.dueDateColumnHint', {
                    defaultValue: 'Dia em que o dinheiro sai ou entra (vencimento da fatura, no caso do cartão)',
                  })}
                >
                  Data
                </th>
                <th className="py-3 px-4">Descrição</th>
                <th className="py-3 px-4">Categoria</th>
                <th className="py-3 px-4">Conta</th>
                <th className="py-3 px-4 text-right">Valor</th>
                <th className="py-3 px-4 text-right">
                  {t('reports.runningBalance', { defaultValue: 'Saldo Acumulado' })}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={7} className="py-3 px-4">
                      <Skeleton className="h-5 w-full" />
                    </td>
                  </tr>
                ))
              ) : filteredOperations.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 px-4 text-center text-muted-foreground">
                    {t('reports.noOperationsFound', {
                      defaultValue: 'Nenhuma operação encontrada para os filtros selecionados.',
                    })}
                  </td>
                </tr>
              ) : (
                filteredOperations.map((op) => {
                  const isCredit = op.type === 'credit'

                  return (
                    <tr
                      key={op.id}
                      className={`hover:bg-muted/30 transition-colors ${
                        op.is_projected ? 'bg-primary/[0.015]' : ''
                      }`}
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        {renderSourceBadge(op)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-muted-foreground font-medium">
                        {formatDay(op.date)}
                        {op.is_credit_card && op.purchase_date && op.purchase_date !== op.date && (
                          <span className="block text-[10px] font-normal text-muted-foreground/80">
                            {t('reports.purchasedOn', {
                              date: formatDay(op.purchase_date),
                              defaultValue: 'Compra em {{date}}',
                            })}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-medium text-foreground max-w-xs truncate">
                        <span>{op.description}</span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {op.category_name ? (
                          <div className="flex items-center gap-1.5">
                            <CategoryIcon icon={op.category_icon} color={op.category_color} size="xs" />
                            <span className="text-muted-foreground truncate max-w-[120px]">
                              {op.category_name}
                            </span>
                          </div>
                        ) : (
                          <span className="text-muted-foreground/60 italic">
                            {t('reports.uncategorized', { defaultValue: 'Sem categoria' })}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-muted-foreground">
                        {op.account_name || '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-right font-bold tabular-nums">
                        <span
                          className={
                            isCredit
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }
                        >
                          {isCredit ? '+' : '-'}
                          {mask(formatCurrency(op.amount_primary, userCurrency, locale))}
                        </span>
                        {op.currency !== userCurrency && (
                          <span className="block text-[10px] text-muted-foreground font-normal">
                            {formatCurrency(op.amount, op.currency, locale)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-right font-semibold tabular-nums text-muted-foreground">
                        {op.running_balance !== null && op.running_balance !== undefined
                          ? mask(formatCurrency(op.running_balance, userCurrency, locale))
                          : '—'}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

export function CashForecastView(props: CashForecastViewProps) {
  return (
    <ForecastErrorBoundary>
      <CashForecastViewContent {...props} />
    </ForecastErrorBoundary>
  )
}
