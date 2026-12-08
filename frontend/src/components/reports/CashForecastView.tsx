import React, { Component, type ErrorInfo, type ReactNode, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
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
  ExternalLink,
  X,
} from 'lucide-react'
import {
  reports,
  transactions,
  categories as categoriesApi,
  categoryGroups as categoryGroupsApi,
  accounts as accountsApi,
  payees as payeesApi,
  rules as rulesApi,
} from '@/lib/api'
import { extractApiError } from '@/lib/api-errors'
import { invalidateFinancialQueries } from '@/lib/invalidate-queries'
import { formatCurrency } from '@/lib/format'
import { getAccountName } from '@/lib/account-utils'
import { useDisplayLocale } from '@/hooks/use-display-locale'
import { usePrivacyMode } from '@/hooks/use-privacy-mode'
import { useAuth } from '@/contexts/auth-context'
import { Skeleton } from '@/components/ui/skeleton'
import { CategoryIcon } from '@/components/category-icon'
import { AccountIcon } from '@/components/account-icon'
import { TransactionDialog, type TransactionSavePayload } from '@/components/transaction-dialog'
import { RuleDialog, type RuleDialogInitialData } from '@/components/rule-dialog'
import { MonthlyContributionPlanCard } from '@/components/reports/MonthlyContributionPlanCard'
import type {
  CashForecastOperation,
  CashForecastResponse,
  Rule,
  Transaction,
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
  /** Optional click handler to drill down or navigate to details. */
  onClick?: () => void
  /** Optional tooltip hint when hovering a clickable row. */
  title?: string
}

/** The arithmetic behind a card's headline figure. */
function CalcLines({ title, rows }: { title: string; rows: CalcRow[] }) {
  return (
    <div className="mt-3 pt-2.5 border-t border-border/60">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 mb-1.5">
        {title}
      </p>
      <dl className="space-y-1">
        {rows.map((row, i) => {
          const baseClasses = `flex items-baseline justify-between gap-3 text-[11px] w-full text-left ${
            row.strong
              ? 'pt-1.5 mt-1.5 border-t border-border/60 font-semibold text-foreground'
              : row.nested
              ? 'text-muted-foreground/80 italic'
              : 'text-muted-foreground'
          }`
          const valueClasses = `tabular-nums whitespace-nowrap ${
            row.tone === 'positive'
              ? 'text-emerald-600 dark:text-emerald-400'
              : row.tone === 'negative'
              ? 'text-rose-600 dark:text-rose-400'
              : ''
          }`

          if (row.onClick) {
            return (
              <div key={`${row.label}-${i}`}>
                <button
                  type="button"
                  onClick={row.onClick}
                  title={row.title}
                  className={`${baseClasses} rounded px-1 -mx-1 py-0.5 hover:bg-muted/60 hover:text-foreground transition-colors group cursor-pointer`}
                >
                  <dt className={`${row.nested ? 'pl-3' : ''} group-hover:underline decoration-dotted underline-offset-2`}>
                    {row.label}
                  </dt>
                  <dd className={valueClasses}>{row.value}</dd>
                </button>
              </div>
            )
          }

          return (
            <div key={`${row.label}-${i}`} className={baseClasses}>
              <dt className={row.nested ? 'pl-3' : ''}>{row.label}</dt>
              <dd className={valueClasses}>{row.value}</dd>
            </div>
          )
        })}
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

function nextYearMonth(): string {
  const now = new Date()
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  const year = next.getFullYear()
  const month = String(next.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

function parseHashtags(notes: string | null): string[] {
  if (!notes) return []
  const matches = notes.match(/#[\w\u00C0-\u017E-]+/g)
  return matches ?? []
}

type SourceFilterType =
  | 'all'
  | 'pending'
  | 'installment'
  | 'recurring'
  | 'card'
  | 'claim'
  | 'other'
  | 'all_card'

function CashForecastViewContent({ accountIds }: CashForecastViewProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const locale = useDisplayLocale()
  const { mask } = usePrivacyMode()
  const { user } = useAuth()
  const userCurrency = user?.preferences?.currency_display ?? 'USD'
  const tableRef = useRef<HTMLDivElement>(null)

  const [selectedMonth, setSelectedMonth] = useState<string>(currentYearMonth)
  const [statusFilter, setStatusFilter] = useState<'all' | 'realized' | 'projected'>('all')
  const [typeFilter, setTypeFilter] = useState<'all' | 'credit' | 'debit'>('all')
  const [sourceFilter, setSourceFilter] = useState<SourceFilterType>('all')
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null)
  const [cardPurchaseMonthFilter, setCardPurchaseMonthFilter] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')

  // Transaction details & rule creation modal state (aligned with Dashboard & Transactions pages)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingTx, setEditingTx] = useState<Transaction | null>(null)
  const [loadingTxId, setLoadingTxId] = useState<string | null>(null)
  const [createRuleOpen, setCreateRuleOpen] = useState(false)
  const [createRuleInitialData, setCreateRuleInitialData] = useState<RuleDialogInitialData | undefined>(undefined)

  const { data, isLoading, isError, error, refetch } = useQuery<CashForecastResponse>({
    queryKey: ['reports', 'cash_forecast', selectedMonth, accountIds],
    queryFn: () => reports.cashForecast(selectedMonth, accountIds),
  })

  const { data: categoriesList } = useQuery({
    queryKey: ['categories'],
    queryFn: () => (categoriesApi?.list ? categoriesApi.list() : Promise.resolve([])),
  })

  const { data: categoryGroupsList } = useQuery({
    queryKey: ['categoryGroups'],
    queryFn: () => (categoryGroupsApi?.list ? categoryGroupsApi.list() : Promise.resolve([])),
  })

  const { data: accountsList } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => (accountsApi?.list ? accountsApi.list() : Promise.resolve([])),
  })

  const { data: payeesList } = useQuery({
    queryKey: ['payees'],
    queryFn: () => (payeesApi?.list ? payeesApi.list() : Promise.resolve([])),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, ...payload }: TransactionSavePayload & { id: string }) =>
      transactions.update(id, payload),
    onSuccess: () => {
      invalidateFinancialQueries(queryClient)
      setDialogOpen(false)
      setEditingTx(null)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => transactions.delete(id),
    onSuccess: () => {
      invalidateFinancialQueries(queryClient)
      setDialogOpen(false)
      setEditingTx(null)
    },
  })

  const unlinkTransferMutation = useMutation({
    mutationFn: (pairId: string) => transactions.unlinkTransfer(pairId),
    onSuccess: () => {
      invalidateFinancialQueries(queryClient)
      setDialogOpen(false)
      setEditingTx(null)
    },
  })

  const createRuleMutation = useMutation({
    mutationFn: (ruleData: Omit<Rule, 'id' | 'user_id'>) => rulesApi.create(ruleData),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['rules'] })
      setCreateRuleOpen(false)
      setCreateRuleInitialData(undefined)
      const applied = result.applied_count ?? 0
      if (applied > 0) {
        invalidateFinancialQueries(queryClient)
        queryClient.invalidateQueries({ queryKey: ['payees'] })
        toast.success(t('rules.createdAndApplied', { count: applied }))
      } else {
        toast.success(t('rules.created'))
      }
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { status?: number } }
      if (apiErr?.response?.status === 409) {
        toast.error(t('rules.duplicateName'))
      } else {
        toast.error(t('common.error'))
      }
    },
  })

  const handleCreateRuleFromTransaction = (tx: Transaction) => {
    const conditions = [{ field: 'description', op: 'contains', value: tx.description }]
    if (tx.payee_id) {
      conditions.push({ field: 'payee_id', op: 'equals', value: tx.payee_id })
    }
    const actions = tx.category_id
      ? [{ op: 'set_category', value: tx.category_id }]
      : [{ op: 'set_category', value: '' }]
    const tags = parseHashtags(tx.notes)
    if (tags.length > 0) {
      actions.push({ op: 'append_notes', value: tags.join(' ') })
    }
    setCreateRuleInitialData({ conditions, actions })
    setCreateRuleOpen(true)
  }

  const summary = data?.selected_month
  const multiMonth = data?.multi_month_projection ?? []
  const operations = data?.operations ?? []

  const scrollToTable = () => {
    tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const clearExtraFilters = () => {
    setSourceFilter('all')
    setCategoryFilter(null)
    setCardPurchaseMonthFilter(null)
  }

  const applyDrillFilter = (opts: {
    status?: 'all' | 'realized' | 'projected'
    type?: 'all' | 'credit' | 'debit'
    source?: SourceFilterType
    category?: string | null
    cardPurchaseMonth?: string | null
  }) => {
    setStatusFilter(opts.status ?? 'all')
    setTypeFilter(opts.type ?? 'all')
    setSourceFilter(opts.source ?? 'all')
    setCategoryFilter(opts.category ?? null)
    setCardPurchaseMonthFilter(opts.cardPurchaseMonth ?? null)
    scrollToTable()
  }

  const handleOperationClick = async (op: CashForecastOperation) => {
    // 1. Recurring rule projection -> open recurring page with edit dialog for this rule
    if (op.source_type === 'recurring') {
      const recId = op.recurring_id || op.id.replace(/^rec-/, '').slice(0, 36)
      navigate(`/recurring?edit=${encodeURIComponent(recId)}`)
      return
    }

    // 2. Invoice claim -> open invoice detail page
    if (op.source_type === 'claim') {
      if (op.invoice_id) {
        navigate(`/invoices/${op.invoice_id}`)
      } else {
        navigate('/invoices')
      }
      return
    }

    // 3. Real transaction (posted, pending, installment, or card transaction) -> open TransactionDialog
    const txId = op.transaction_id || (!op.id.startsWith('rec-') && !op.id.startsWith('claim-') ? op.id : null)
    if (!txId) return

    try {
      setLoadingTxId(op.id)
      const tx = await transactions.get(txId)
      if (tx.is_shared && tx.group_id) {
        navigate(`/groups/${tx.group_id}`)
        return
      }
      setEditingTx(tx)
      setDialogOpen(true)
    } catch {
      toast.error(t('common.error'))
    } finally {
      setLoadingTxId(null)
    }
  }

  // Month navigation helpers
  const handlePrevMonth = () => {
    const parts = (selectedMonth || currentYearMonth()).split('-').map(Number)
    const y = parts[0] || new Date().getFullYear()
    const m = parts[1] || new Date().getMonth() + 1
    const prevDate = new Date(y, m - 2, 1)
    const nextY = prevDate.getFullYear()
    const nextM = String(prevDate.getMonth() + 1).padStart(2, '0')
    setSelectedMonth(`${nextY}-${nextM}`)
    clearExtraFilters()
  }

  const handleNextMonth = () => {
    const parts = (selectedMonth || currentYearMonth()).split('-').map(Number)
    const y = parts[0] || new Date().getFullYear()
    const m = parts[1] || new Date().getMonth() + 1
    const nextDate = new Date(y, m, 1)
    const nextY = nextDate.getFullYear()
    const nextM = String(nextDate.getMonth() + 1).padStart(2, '0')
    setSelectedMonth(`${nextY}-${nextM}`)
    clearExtraFilters()
  }

  const handleToday = () => {
    setSelectedMonth(currentYearMonth())
    clearExtraFilters()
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

      // Source filter (from clicking calculation breakdown lines)
      if (sourceFilter !== 'all') {
        if (sourceFilter === 'all_card') {
          if (!(op.is_credit_card && op.type === 'debit')) return false
        } else if (sourceFilter === 'other') {
          const isKnown =
            op.source_type === 'pending' ||
            op.source_type === 'installment' ||
            op.source_type === 'recurring' ||
            op.source_type === 'card' ||
            op.source_type === 'claim'
          if (!op.is_projected || isKnown) return false
        } else {
          if (op.source_type !== sourceFilter) return false
        }
      }

      // Category filter (from clicking a category in the table)
      if (categoryFilter !== null) {
        if (categoryFilter === '__uncategorized__') {
          if (op.category_name) return false
        } else if (op.category_name !== categoryFilter) {
          return false
        }
      }

      // Credit card purchase month filter (from clicking purchase month badge)
      if (cardPurchaseMonthFilter !== null) {
        if (!(op.is_credit_card && op.type === 'debit')) return false
        const pMonth = (op.purchase_date ?? op.date).slice(0, 7)
        if (pMonth !== cardPurchaseMonthFilter) return false
      }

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
  }, [operations, statusFilter, typeFilter, sourceFilter, categoryFilter, cardPurchaseMonthFilter, searchQuery])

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
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            const recId = op.recurring_id || op.id.replace(/^rec-/, '').slice(0, 36)
            navigate(`/recurring?edit=${encodeURIComponent(recId)}`)
          }}
          title={t('reports.viewRecurringDetails', { defaultValue: 'Clique para editar a regra de recorrência' })}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 hover:ring-1 hover:ring-indigo-400 transition-all cursor-pointer"
        >
          <Repeat size={12} className="shrink-0" />
          {t('reports.sourceRecurring', { defaultValue: 'Recorrência' })}
        </button>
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
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            navigate(op.invoice_id ? `/invoices/${op.invoice_id}` : '/invoices')
          }}
          title={t('reports.viewInvoiceDetails', { defaultValue: 'Clique para abrir a fatura' })}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 hover:ring-1 hover:ring-sky-400 transition-all cursor-pointer"
        >
          <FileText size={12} className="shrink-0" />
          {t('reports.sourceClaim', { defaultValue: 'Fatura' })}
        </button>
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

  const isNextPaymentMonth = summary?.is_next_month ?? (selectedMonth === nextYearMonth())
  const currentMonthKey = currentYearMonth()
  const nextMonthKey = nextYearMonth()

  const incomeRows: CalcRow[] = (() => {
    const g = breakdown.income
    const rows: CalcRow[] = [
      {
        label: t('reports.calcRealized', { defaultValue: 'Já realizadas' }),
        value: fmt(g.realized),
        onClick: () => applyDrillFilter({ status: 'realized', type: 'credit' }),
      },
    ]
    const optional: [string, number, SourceFilterType][] = [
      [t('reports.calcPending', { defaultValue: 'Pendentes' }), g.pending, 'pending'],
      [t('reports.calcInstallments', { defaultValue: 'Parcelas futuras' }), g.installment, 'installment'],
      [t('reports.calcRecurring', { defaultValue: 'Recorrências previstas' }), g.recurring, 'recurring'],
      [t('reports.calcClaimsReceive', { defaultValue: 'Cobranças a receber' }), g.claim, 'claim'],
      [t('reports.calcOther', { defaultValue: 'Outras previstas' }), g.card + g.other, 'other'],
    ]
    for (const [label, value, src] of optional) {
      if (value > 0) {
        rows.push({
          label: `+ ${label}`,
          value: fmt(value),
          onClick: () => applyDrillFilter({ status: 'projected', type: 'credit', source: src }),
        })
      }
    }
    rows.push({
      label: `= ${t('reports.income', { defaultValue: 'Receitas' })}`,
      value: fmt(summary?.total_income ?? 0),
      tone: 'positive',
      strong: true,
      onClick: () => applyDrillFilter({ status: 'all', type: 'credit' }),
    })
    return rows
  })()

  const expenseRows: CalcRow[] = (() => {
    const g = breakdown.expense
    const rows: CalcRow[] = [
      {
        label: t('reports.calcRealized', { defaultValue: 'Já realizadas' }),
        value: fmt(g.realized),
        onClick: () => applyDrillFilter({ status: 'realized', type: 'debit' }),
      },
    ]
    const optional: [string, number, SourceFilterType][] = [
      [t('reports.calcPending', { defaultValue: 'Pendentes' }), g.pending, 'pending'],
      [t('reports.calcInstallments', { defaultValue: 'Parcelas futuras' }), g.installment, 'installment'],
      [t('reports.calcRecurring', { defaultValue: 'Recorrências previstas' }), g.recurring, 'recurring'],
      [t('reports.calcCardInvoices', { defaultValue: 'Faturas de cartão a vencer' }), g.card, 'card'],
      [t('reports.calcClaimsPay', { defaultValue: 'Cobranças / faturas a pagar' }), g.claim, 'claim'],
      [t('reports.calcOther', { defaultValue: 'Outras previstas' }), g.other, 'other'],
    ]
    for (const [label, value, src] of optional) {
      if (value > 0) {
        rows.push({
          label: `+ ${label}`,
          value: fmt(value),
          onClick: () => applyDrillFilter({ status: 'projected', type: 'debit', source: src }),
        })
      }
    }
    rows.push({
      label: `= ${t('reports.expenses', { defaultValue: 'Despesas' })}`,
      value: fmt(summary?.total_expenses ?? 0),
      tone: 'negative',
      strong: true,
      onClick: () => applyDrillFilter({ status: 'all', type: 'debit' }),
    })
    if (breakdown.cardCount > 0) {
      const ofWhichCard = t('reports.calcOfWhichCard', {
        defaultValue: 'dos quais no cartão (vencem neste mês)',
      })
      rows.push({
        label: `${ofWhichCard} · ${entriesLabel(breakdown.cardCount)}`,
        value: fmt(breakdown.cardAmount),
        nested: true,
        onClick: () => applyDrillFilter({ status: 'all', type: 'debit', source: 'all_card' }),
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
      onClick: () => applyDrillFilter({ status: 'all', type: 'credit' }),
    },
    {
      label: `− ${t('reports.expenses', { defaultValue: 'Despesas' })}`,
      value: `−${fmt(summary?.total_expenses ?? 0)}`,
      tone: 'negative',
      onClick: () => applyDrillFilter({ status: 'all', type: 'debit' }),
    },
    {
      label: `= ${t('reports.calcSurplusTotal', { defaultValue: 'Sobra do mês' })}`,
      value: `${surplusValue >= 0 ? '+' : '−'}${fmt(Math.abs(surplusValue))}`,
      tone: surplusValue >= 0 ? 'positive' : 'negative',
      strong: true,
      onClick: () => applyDrillFilter({ status: 'all', type: 'all' }),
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
          onClick: () => {
            setSelectedMonth(prevMonthKey)
            clearExtraFilters()
          },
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
        onClick: () => navigate('/accounts'),
        title: t('reports.viewAccounts', { defaultValue: 'Ver contas' }),
      },
    ]
    if ((summary?.starting_card_adjustment ?? 0) !== 0) {
      const adjustmentLabel = t('reports.calcCardAdjustment', {
        defaultValue: 'Compras no cartão já feitas e ainda não pagas',
      })
      rows.push({
        label: `+ ${adjustmentLabel}`,
        value: fmt(summary?.starting_card_adjustment ?? 0),
        onClick: () => navigate('/accounts'),
        title: t('reports.viewAccounts', { defaultValue: 'Ver contas' }),
      })
    }
    rows.push({
      label: `= ${t('reports.calcStartingTotal', { defaultValue: 'Saldo inicial do mês' })}`,
      value: fmt(summary?.starting_balance ?? 0),
      strong: true,
      onClick: () => navigate('/accounts'),
      title: t('reports.viewAccounts', { defaultValue: 'Ver contas' }),
    })
    return rows
  })()

  const hasExtraFilters =
    sourceFilter !== 'all' || categoryFilter !== null || cardPurchaseMonthFilter !== null

  const matchedCategoryObj = useMemo(() => {
    if (!categoryFilter || categoryFilter === '__uncategorized__') return null
    return (categoriesList ?? []).find((c) => c.name === categoryFilter) ?? null
  }, [categoriesList, categoryFilter])

  return (
    <div className="space-y-5">
      {/* 1. Multi-Month Timeline Strip & Stepper */}
      <div className="bg-card rounded-xl border border-border shadow-sm p-3 sm:p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
          <div className="flex flex-wrap items-center gap-2">
            <Calendar size={18} className="text-primary" />
            <span className="text-base font-bold text-foreground">
              {formatMonthTitle(selectedMonth)}
            </span>
            {summary?.is_current_month && (
              <span
                title={t('reports.currentSpendingMonthHint', {
                  defaultValue: 'Mês vigente: mês atual em que os gastos estão sendo realizados.',
                })}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-primary/10 text-primary border border-primary/20"
              >
                <span className="w-2 h-2 rounded-full bg-primary shrink-0" />
                {t('reports.currentSpendingMonthBadge', { defaultValue: 'Mês vigente (gastos)' })}
              </span>
            )}
            {isNextPaymentMonth && (
              <span
                title={t('reports.nextPaymentMonthHint', {
                  defaultValue:
                    'Próximo mês: mês em que vencem as contas e a fatura do cartão referentes aos gastos do mês vigente — é onde aparece o que efetivamente vai sobrar.',
                })}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-orange-500/10 text-orange-600 dark:text-orange-400 border border-orange-500/25"
              >
                <span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" />
                {t('reports.nextPaymentMonthBadge', {
                  month: formatMonthTitle(currentMonthKey),
                  defaultValue: 'Pagamento dos gastos de {{month}}',
                })}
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
              const isNextMonth = m.is_next_month ?? (m.month === nextMonthKey)

              return (
                <button
                  key={m.month}
                  type="button"
                  onClick={() => {
                    setSelectedMonth(m.month)
                    clearExtraFilters()
                  }}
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
                    <div className="flex items-center gap-1">
                      {m.is_current_month && (
                        <span
                          className="w-2.5 h-2.5 rounded-full bg-primary shrink-0"
                          title={t('reports.currentSpendingMonthHint', {
                            defaultValue: 'Mês vigente: mês atual em que os gastos estão sendo realizados.',
                          })}
                        />
                      )}
                      {isNextMonth && (
                        <span
                          className="w-2.5 h-2.5 rounded-full bg-orange-500 shrink-0"
                          title={t('reports.nextPaymentMonthHint', {
                            defaultValue:
                              'Próximo mês: mês em que vencem as contas e a fatura do cartão referentes aos gastos do mês vigente — é onde aparece o que efetivamente vai sobrar.',
                          })}
                        />
                      )}
                    </div>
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

        {/* Interactive Legend for Current Spending Month (Blue) vs. Next Payment Month (Orange) */}
        <div className="mt-2.5 pt-2 border-t border-border/50 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-muted-foreground">
          <button
            type="button"
            onClick={() => {
              setSelectedMonth(currentMonthKey)
              clearExtraFilters()
            }}
            className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors cursor-pointer text-left"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-primary shrink-0" />
            <span>
              <strong className="font-semibold text-foreground">{formatMonthTitle(currentMonthKey)}:</strong>{' '}
              {t('reports.currentSpendingMonthShort', {
                defaultValue: 'Mês vigente — onde você está gastando',
              })}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedMonth(nextMonthKey)
              clearExtraFilters()
            }}
            className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors cursor-pointer text-left"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-orange-500 shrink-0" />
            <span>
              <strong className="font-semibold text-foreground">{formatMonthTitle(nextMonthKey)}:</strong>{' '}
              {t('reports.nextPaymentMonthShort', {
                defaultValue: 'Próximo mês — pagamento das faturas e contas do mês vigente (o que vai sobrar)',
              })}
            </span>
          </button>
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
              {breakdown.cardPurchaseMonths.map((entry) => {
                const isPurchaseMonthSelected = cardPurchaseMonthFilter === entry.monthKey
                return (
                  <button
                    key={entry.monthKey}
                    type="button"
                    onClick={() => {
                      if (isPurchaseMonthSelected) {
                        setCardPurchaseMonthFilter(null)
                      } else {
                        applyDrillFilter({
                          status: 'all',
                          type: 'debit',
                          cardPurchaseMonth: entry.monthKey,
                        })
                      }
                    }}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 tabular-nums transition-colors cursor-pointer ${
                      isPurchaseMonthSelected
                        ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                        : 'bg-card border-border hover:bg-muted/60 hover:border-primary/40'
                    }`}
                  >
                    <CreditCard
                      size={11}
                      className={`shrink-0 ${
                        isPurchaseMonthSelected ? 'text-primary-foreground' : 'text-sky-600 dark:text-sky-400'
                      }`}
                    />
                    {t('reports.cardPurchasesOf', {
                      month: formatMonthTitle(entry.monthKey),
                      defaultValue: 'compras de {{month}}',
                    })}
                    :{' '}
                    <span className={`font-semibold ${isPurchaseMonthSelected ? 'text-primary-foreground' : 'text-foreground'}`}>
                      {fmt(entry.amount)}
                    </span>
                    <span className="opacity-70">({entriesLabel(entry.count)})</span>
                  </button>
                )
              })}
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
              <button
                type="button"
                onClick={() => applyDrillFilter({ status: 'all', type: 'all' })}
                className={`text-left text-2xl sm:text-3xl font-extrabold tabular-nums hover:opacity-80 transition-opacity cursor-pointer ${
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
              </button>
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
              <button
                type="button"
                onClick={() => {
                  if (summary?.starting_from_projection) {
                    setSelectedMonth(prevMonthKey)
                    clearExtraFilters()
                  } else {
                    navigate('/accounts')
                  }
                }}
                className="text-left text-2xl font-bold tabular-nums text-foreground hover:text-primary transition-colors cursor-pointer"
              >
                {mask(formatCurrency(summary?.starting_balance ?? 0, userCurrency, locale))}
              </button>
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
              <button
                type="button"
                onClick={() => applyDrillFilter({ status: 'all', type: 'credit' })}
                className="text-left text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400 hover:opacity-80 transition-opacity cursor-pointer"
              >
                +{mask(formatCurrency(summary?.total_income ?? 0, userCurrency, locale))}
              </button>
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
              <button
                type="button"
                onClick={() => applyDrillFilter({ status: 'all', type: 'debit' })}
                className="text-left text-2xl font-bold tabular-nums text-rose-600 dark:text-rose-400 hover:opacity-80 transition-opacity cursor-pointer"
              >
                -{mask(formatCurrency(summary?.total_expenses ?? 0, userCurrency, locale))}
              </button>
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

      {/* 2.5. Plano de Aporte do Mês (Reserva de Emergência + Carteira Boglehead) */}
      <MonthlyContributionPlanCard
        sobraPrevistaMes={summary?.monthly_surplus ?? 0}
        saldoFinalPrevistoCaixa={summary?.projected_ending_balance ?? undefined}
        saldoAtualContas={summary?.current_balance ?? undefined}
        saldoFinalProximoMes={
          multiMonth.find((m) => m.is_next_month)?.projected_ending_balance ?? undefined
        }
        proximoMesLabel={
          multiMonth.find((m) => m.is_next_month)
            ? formatMonthTitle(multiMonth.find((m) => m.is_next_month)!.month)
            : undefined
        }
        despesaMensalReferencia={summary?.total_expenses ?? undefined}
        monthLabel={formatMonthTitle(selectedMonth)}
        selectedMonth={selectedMonth}
        accountIds={accountIds}
      />

      {/* 3. Tabela Detalhada de Operações */}
      <div ref={tableRef} className="bg-card rounded-xl border border-border shadow-sm overflow-hidden">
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

        {/* Active extra filters chip bar (category, source breakdown, or credit card purchase month) */}
        {hasExtraFilters && (
          <div className="px-4 py-2.5 bg-muted/30 border-b border-border flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {sourceFilter !== 'all' && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/10 text-primary font-medium border border-primary/20">
                  <span>
                    {sourceFilter === 'recurring'
                      ? t('reports.calcRecurring', { defaultValue: 'Recorrências previstas' })
                      : sourceFilter === 'installment'
                      ? t('reports.calcInstallments', { defaultValue: 'Parcelas futuras' })
                      : sourceFilter === 'pending'
                      ? t('reports.calcPending', { defaultValue: 'Pendentes' })
                      : sourceFilter === 'card'
                      ? t('reports.calcCardInvoices', { defaultValue: 'Faturas de cartão a vencer' })
                      : sourceFilter === 'claim'
                      ? t('reports.sourceClaim', { defaultValue: 'Fatura / Cobrança' })
                      : sourceFilter === 'all_card'
                      ? t('reports.sourceCard', { defaultValue: 'Fatura do cartão' })
                      : t('reports.calcOther', { defaultValue: 'Outras previstas' })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSourceFilter('all')}
                    className="hover:opacity-75"
                  >
                    <X size={12} />
                  </button>
                </span>
              )}

              {categoryFilter !== null && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/10 text-primary font-medium border border-primary/20">
                  <span>
                    {t('reports.category', { defaultValue: 'Categoria' })}:{' '}
                    {categoryFilter === '__uncategorized__'
                      ? t('reports.uncategorized', { defaultValue: 'Sem categoria' })
                      : categoryFilter}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCategoryFilter(null)}
                    className="hover:opacity-75"
                  >
                    <X size={12} />
                  </button>
                </span>
              )}

              {cardPurchaseMonthFilter !== null && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/10 text-primary font-medium border border-primary/20">
                  <CreditCard size={12} />
                  <span>
                    {t('reports.cardPurchasesOf', {
                      month: formatMonthTitle(cardPurchaseMonthFilter),
                      defaultValue: 'compras de {{month}}',
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCardPurchaseMonthFilter(null)}
                    className="hover:opacity-75"
                  >
                    <X size={12} />
                  </button>
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              {sourceFilter === 'recurring' && (
                <button
                  type="button"
                  onClick={() => navigate('/recurring')}
                  className="inline-flex items-center gap-1 text-primary font-semibold hover:underline"
                >
                  {t('reports.manageRecurring', { defaultValue: 'Gerenciar recorrências' })}
                  <ExternalLink size={12} />
                </button>
              )}
              {sourceFilter === 'claim' && (
                <button
                  type="button"
                  onClick={() => navigate('/invoices')}
                  className="inline-flex items-center gap-1 text-primary font-semibold hover:underline"
                >
                  {t('reports.viewInvoices', { defaultValue: 'Ver faturas' })}
                  <ExternalLink size={12} />
                </button>
              )}
              {(sourceFilter === 'card' || sourceFilter === 'all_card') && (
                <button
                  type="button"
                  onClick={() => navigate('/accounts')}
                  className="inline-flex items-center gap-1 text-primary font-semibold hover:underline"
                >
                  {t('reports.viewAccounts', { defaultValue: 'Ver contas' })}
                  <ExternalLink size={12} />
                </button>
              )}
              {matchedCategoryObj && (
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      `/transactions?category_id=${encodeURIComponent(matchedCategoryObj.id)}&month=${encodeURIComponent(selectedMonth)}`
                    )
                  }
                  className="inline-flex items-center gap-1 text-primary font-semibold hover:underline"
                >
                  {t('reports.viewInTransactions', { defaultValue: 'Ver em Transações' })}
                  <ExternalLink size={12} />
                </button>
              )}
              <button
                type="button"
                onClick={clearExtraFilters}
                className="text-muted-foreground hover:text-foreground font-medium"
              >
                {t('reports.clearFilters', { defaultValue: 'Limpar filtros' })}
              </button>
            </div>
          </div>
        )}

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
                  const isRowLoading = loadingTxId === op.id
                  const acc = op.account_id
                    ? (accountsList ?? []).find((a) => a.id === op.account_id)
                    : undefined

                  const rowTitle =
                    op.source_type === 'recurring'
                      ? t('reports.viewRecurringDetails', { defaultValue: 'Clique para editar a regra de recorrência' })
                      : op.source_type === 'claim'
                      ? t('reports.viewInvoiceDetails', { defaultValue: 'Clique para abrir a fatura' })
                      : t('reports.viewTransactionDetails', { defaultValue: 'Clique para ver detalhes da transação' })

                  return (
                    <tr
                      key={op.id}
                      onClick={() => handleOperationClick(op)}
                      title={rowTitle}
                      className={`hover:bg-muted/40 transition-colors cursor-pointer ${
                        op.is_projected ? 'bg-primary/[0.015]' : ''
                      } ${isRowLoading ? 'opacity-60 pointer-events-none' : ''}`}
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        {renderSourceBadge(op)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-muted-foreground font-medium">
                        {formatDay(op.date)}
                        {op.is_credit_card && op.purchase_date && op.purchase_date !== op.date && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              if (op.account_id) {
                                navigate(`/accounts/${op.account_id}`)
                              }
                            }}
                            title={t('reports.viewAccountDetails', { defaultValue: 'Ver detalhes da conta' })}
                            className="block text-[10px] font-normal text-muted-foreground/80 hover:text-primary hover:underline cursor-pointer text-left"
                          >
                            {t('reports.purchasedOn', {
                              date: formatDay(op.purchase_date),
                              defaultValue: 'Compra em {{date}}',
                            })}
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-4 font-medium text-foreground max-w-xs truncate">
                        <span className="hover:underline decoration-dotted underline-offset-2">
                          {op.description}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {op.category_name ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setCategoryFilter((prev) =>
                                prev === op.category_name ? null : op.category_name
                              )
                            }}
                            title={t('reports.filterByCategory', { defaultValue: 'Filtrar por esta categoria' })}
                            className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 -mx-1.5 hover:bg-muted transition-colors cursor-pointer"
                          >
                            <CategoryIcon icon={op.category_icon} color={op.category_color} size="xs" />
                            <span className="text-muted-foreground hover:text-foreground truncate max-w-[120px]">
                              {op.category_name}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setCategoryFilter((prev) =>
                                prev === '__uncategorized__' ? null : '__uncategorized__'
                              )
                            }}
                            title={t('reports.filterByCategory', { defaultValue: 'Filtrar por esta categoria' })}
                            className="text-muted-foreground/60 italic hover:text-foreground transition-colors cursor-pointer"
                          >
                            {t('reports.uncategorized', { defaultValue: 'Sem categoria' })}
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-muted-foreground">
                        {op.account_id ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              navigate(`/accounts/${op.account_id}`)
                            }}
                            title={t('reports.viewAccountDetails', { defaultValue: 'Ver detalhes da conta' })}
                            className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 -mx-1.5 hover:bg-muted hover:text-foreground transition-colors cursor-pointer max-w-[160px]"
                          >
                            {acc && <AccountIcon account={acc} size="xs" />}
                            <span className="truncate">
                              {acc ? getAccountName(acc) : op.account_name || '—'}
                            </span>
                          </button>
                        ) : (
                          <span>{op.account_name || '—'}</span>
                        )}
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

      {/* Transaction Details Modal (aligned with Dashboard & Transactions pages) */}
      <TransactionDialog
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false)
          setEditingTx(null)
        }}
        transaction={editingTx}
        categories={categoriesList ?? []}
        categoryGroups={categoryGroupsList ?? []}
        accounts={(accountsList ?? []).map((a) => ({ id: a.id, name: getAccountName(a) }))}
        onSave={(formData) => {
          if (editingTx) updateMutation.mutate({ id: editingTx.id, ...formData })
        }}
        onDelete={() => {
          if (editingTx) deleteMutation.mutate(editingTx.id)
        }}
        onUnlinkTransfer={(pairId) => unlinkTransferMutation.mutate(pairId)}
        onCreateRule={(tx) => {
          setDialogOpen(false)
          setEditingTx(null)
          handleCreateRuleFromTransaction(tx)
        }}
        loading={
          updateMutation.isPending ||
          deleteMutation.isPending ||
          unlinkTransferMutation.isPending
        }
        error={
          updateMutation.error
            ? extractApiError(updateMutation.error)
            : deleteMutation.error
            ? extractApiError(deleteMutation.error)
            : null
        }
        isSynced={editingTx?.source === 'sync'}
      />

      <RuleDialog
        key={createRuleOpen ? 'rule-open' : 'rule-closed'}
        open={createRuleOpen}
        onClose={() => {
          setCreateRuleOpen(false)
          setCreateRuleInitialData(undefined)
        }}
        rule={null}
        categories={categoriesList ?? []}
        categoryGroups={categoryGroupsList ?? []}
        accounts={(accountsList ?? []).map((a) => ({ id: a.id, name: getAccountName(a) }))}
        payees={payeesList ?? []}
        onSave={(ruleData) => createRuleMutation.mutate(ruleData as Omit<Rule, 'id' | 'user_id'>)}
        loading={createRuleMutation.isPending}
        initialData={createRuleInitialData}
      />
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

