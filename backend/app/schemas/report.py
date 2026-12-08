from pydantic import BaseModel


class ReportBreakdown(BaseModel):
    key: str
    label: str
    value: float
    color: str


class ReportSummary(BaseModel):
    primary_value: float
    change_amount: float
    change_percent: float | None
    breakdowns: list[ReportBreakdown]


class ReportCompositionItem(BaseModel):
    key: str
    label: str
    value: float
    color: str
    group: str


class ReportDataPoint(BaseModel):
    date: str
    value: float
    breakdowns: dict[str, float]
    change: float | None = None
    composition: list[ReportCompositionItem] = []


class ReportMeta(BaseModel):
    type: str
    series_keys: list[str]
    currency: str
    interval: str
    forecast_start_date: str | None = None
    baseline_active: bool = False
    baseline_lookback_days: int | None = None
    # Cash flow only. ``runway_date`` is the first day (YYYY-MM-DD) the
    # projected balance goes below zero, or None when it stays at or above
    # zero through the horizon. ``lowest_balance`` is the minimum projected
    # balance from today to the end of the horizon, on ``lowest_balance_date``.
    runway_date: str | None = None
    lowest_balance: float | None = None
    lowest_balance_date: str | None = None


class CategoryTrendItem(BaseModel):
    key: str
    label: str
    color: str
    total: float
    group: str
    series: list[ReportDataPoint]


class ReportResponse(BaseModel):
    summary: ReportSummary
    trend: list[ReportDataPoint]
    meta: ReportMeta
    composition: list[ReportCompositionItem] = []
    category_trend: list[CategoryTrendItem] = []


class CashForecastOperation(BaseModel):
    id: str
    date: str  # YYYY-MM-DD
    description: str
    amount: float
    amount_primary: float
    currency: str
    type: str  # debit, credit
    is_projected: bool
    source_type: str  # posted, pending, recurring, installment, claim, card
    installment_info: str | None = None  # e.g. '3/12'
    category_id: str | None = None
    category_name: str | None = None
    category_icon: str | None = None
    category_color: str | None = None
    account_id: str | None = None
    account_name: str | None = None
    running_balance: float | None = None
    # Credit-card rows: the day the purchase was made. `date` is the invoice
    # due date, the day the money actually leaves the account.
    purchase_date: str | None = None
    is_credit_card: bool = False
    transaction_id: str | None = None
    recurring_id: str | None = None
    invoice_id: str | None = None


class CashForecastMonthSummary(BaseModel):
    month: str  # YYYY-MM
    starting_balance: float
    # How the opening balance is made up: real account balance at the end of
    # the previous month plus card purchases not yet paid out. None when the
    # month is chained from the previous month's projected ending balance.
    starting_balance_accounts: float | None = None
    starting_card_adjustment: float = 0.0
    starting_from_projection: bool = False
    current_balance: float | None = None
    realized_income: float
    projected_income: float
    total_income: float
    realized_expenses: float
    projected_expenses: float
    total_expenses: float
    monthly_surplus: float
    projected_ending_balance: float
    is_current_month: bool
    is_next_month: bool = False


class CashForecastMultiMonthItem(BaseModel):
    month: str  # YYYY-MM
    label: str
    starting_balance: float
    total_income: float
    total_expenses: float
    monthly_surplus: float
    projected_ending_balance: float
    is_current_month: bool
    is_next_month: bool = False
    is_past: bool


class CashForecastResponse(BaseModel):
    selected_month: CashForecastMonthSummary
    multi_month_projection: list[CashForecastMultiMonthItem]
    operations: list[CashForecastOperation]
    currency: str
