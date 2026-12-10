import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { BalanceApi, IncomesApi, ExpensesApi, CategoriesApi, CreditsApi, ExchangesApi, PaymentMethodsApi, assetUrl } from '../api/client'
import StatCard from '../components/StatCard'
import Modal from '../components/Modal'
import ConfirmDialog from '../components/ConfirmDialog'
import ReceiptInput from '../components/ReceiptInput'
import PayCardModal from '../components/PayCardModal'
import AccountOptionGroups from '../components/AccountOptionGroups'
import AmountInput from '../components/AmountInput'
import { useToast } from '../components/Toast'
import PageSpinner from '../components/PageSpinner'
import { Wallet, TrendingUp, TrendingDown, CreditCard, ArrowUpRight, ArrowLeftRight, AlertTriangle, Clock } from 'lucide-react'
import { formatMoney, formatDate, localDate } from '../utils/format'
import { cashBalanceAsOf, endOfMonth, endOfPreviousMonth } from '../utils/cashBalance'
import { iconFor, pmTypeIcon } from '../utils/icons'
import { CURRENCIES } from '../utils/currencies'
import { tintVars } from '../utils/color'
import { useI18n } from '../i18n/I18nContext'
import { useCurrency } from '../currency/CurrencyContext'

const pad = (n) => String(n).padStart(2, '0')
const now = new Date()

export default function Dashboard() {
  const { t, categoryLabel, accountLabel } = useI18n()
  const { currency: activeCurrency, setCurrency } = useCurrency()
  const toast = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const [pendingEdit, setPendingEdit] = useState(null)
  const [balance, setBalance] = useState(null)
  const [incomes, setIncomes] = useState([])
  const [expenses, setExpenses] = useState([])
  const [categories, setCategories] = useState([])
  const [monthly, setMonthly] = useState(null)
  const [creditAlerts, setCreditAlerts] = useState(null)
  const [exchanges, setExchanges] = useState([])
  const [paymentMethods, setPaymentMethods] = useState([])
  const [cardPayments, setCardPayments] = useState([])
  const [viewYear, setViewYear] = useState(now.getFullYear())
  const [viewMonth, setViewMonth] = useState(now.getMonth() + 1)
  const [showPay, setShowPay] = useState(false)
  const [loading, setLoading] = useState(true)
  const [modal, setModal] = useState(null) // 'income' | 'expense' | 'exchange' | null
  const [saving, setSaving] = useState(false)
  const [editingExpenseId, setEditingExpenseId] = useState(null)
  const [editingIncomeId, setEditingIncomeId] = useState(null)
  const [editingExchangeId, setEditingExchangeId] = useState(null)
  const [editingCardPaymentId, setEditingCardPaymentId] = useState(null)
  const [cardPaymentForm, setCardPaymentForm] = useState({ cardId: '', amount: '', date: '', note: '', sourcePaymentMethodId: '' })
  const [expenseError, setExpenseError] = useState('')
  const [confirm, setConfirm] = useState(null)
  // Recent activity: text search, date range + pagination.
  const [actSearch, setActSearch] = useState('')
  const [actFrom, setActFrom] = useState('')
  const [actTo, setActTo] = useState('')
  const [actPageSize, setActPageSize] = useState(5)
  const [actPage, setActPage] = useState(1)
  const [incomeForm, setIncomeForm] = useState({ amount: '', description: '', date: '', currency: '', paymentMethodId: '' })
  const [expenseForm, setExpenseForm] = useState({
    amount: '', description: '', categoryId: '', date: '', currency: '',
    paymentMethodId: '', receipt: null, existingReceiptUrl: null, removeReceipt: false,
  })
  const [exchangeForm, setExchangeForm] = useState({ fromCurrency: '', fromAmount: '', toCurrency: '', toAmount: '', rate: '', date: '', note: '', fromPaymentMethodId: '', toPaymentMethodId: '' })

  const years = useMemo(() => {
    const y = now.getFullYear()
    return [y - 2, y - 1, y, y + 1]
  }, [])

  const isViewingCurrentMonth = viewYear === now.getFullYear() && viewMonth === now.getMonth() + 1

  const load = async (silent = false) => {
    const scroller = document.querySelector('.content')
    const scrollTop = scroller?.scrollTop ?? 0
    if (!silent) setLoading(true)
    const [b, inc, exp, cats, mon, alerts, exch, pms] = await Promise.all([
      BalanceApi.get(),
      IncomesApi.list(),
      ExpensesApi.list(),
      CategoriesApi.list(),
      BalanceApi.monthly({ year: viewYear, month: viewMonth, currency: activeCurrency }),
      CreditsApi.alerts().catch(() => null),
      ExchangesApi.list().catch(() => []),
      PaymentMethodsApi.list().catch(() => []),
    ])
    setBalance(b)
    setIncomes(inc)
    setExpenses(exp)
    setCategories(cats)
    setMonthly(mon)
    setCreditAlerts(alerts)
    setExchanges(exch)
    setPaymentMethods(pms)

    // Card payments live in a side table; fetch them per credit card and flatten.
    const creditCards = pms.filter((p) => p.type === 'CreditCard')
    const payLists = await Promise.all(
      creditCards.map((c) => PaymentMethodsApi.payments(c.id).catch(() => [])),
    )
    setCardPayments(payLists.flat())
    setLoading(false)
    if (silent && scroller) requestAnimationFrame(() => { scroller.scrollTop = scrollTop })
  }

  // Full reload when currency changes (activity + live balance).
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCurrency])

  // Month lens only refreshes the monthly summary (budgets / income / expenses KPIs).
  // Recent activity stays on the full unfiltered history from `load`.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const mon = await BalanceApi.monthly({ year: viewYear, month: viewMonth, currency: activeCurrency })
        if (!cancelled) setMonthly(mon)
      } catch { /* keep previous */ }
    })()
    return () => { cancelled = true }
  }, [viewYear, viewMonth, activeCurrency])

  // Arriving from another page (e.g. Card details "Edit") with an item to edit here.
  useEffect(() => {
    const edit = location.state?.edit
    if (!edit) return
    if (edit.currency && edit.currency !== activeCurrency) setCurrency(edit.currency)
    setPendingEdit(edit)
    navigate(location.pathname, { replace: true, state: null }) // don't re-trigger on back/refresh
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!pendingEdit || loading) return
    if (pendingEdit.kind === 'cardpayment') {
      const p = cardPayments.find((x) => String(x.id) === String(pendingEdit.id))
      if (p) { openEditCardPayment(p); setPendingEdit(null) }
    } else if (pendingEdit.kind === 'income') {
      const i = incomes.find((x) => String(x.id) === String(pendingEdit.id))
      if (i) { openEditIncome(i); setPendingEdit(null) }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingEdit, loading, cardPayments, incomes])

  // Quick add from the mobile "+" button (Layout passes { quick } in the route state).
  useEffect(() => {
    const quick = location.state?.quick
    if (!quick || loading) return
    navigate(location.pathname, { replace: true, state: null })
    if (quick === 'expense') openExpense()
    else if (quick === 'income') openIncome()
    else if (quick === 'exchange') openExchange()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state, loading])

  // Reset to the first page whenever the search/filters change.
  useEffect(() => {
    setActPage(1)
  }, [actSearch, actFrom, actTo, actPageSize, activeCurrency])

  const openIncome = async () => {
    setEditingIncomeId(null)
    const pms = await ensureCashAccount(activeCurrency)
    setIncomeForm({
      amount: '', description: '', date: localDate(), currency: activeCurrency,
      // Income must land in debit/cash — never preselect a credit card (that used to
      // look like "None" in the dropdown while still posting a Card payment).
      paymentMethodId: bestPm(pms, activeCurrency, { excludeCredit: true }),
    })
    setModal('income')
  }

  const openEditIncome = (m) => {
    setEditingIncomeId(m.id)
    setIncomeForm({
      amount: String(m.amount ?? ''),
      description: m.description || '',
      date: m.date ? new Date(m.date).toISOString().slice(0, 10) : '',
      currency: m.currency || activeCurrency,
      paymentMethodId: m.paymentMethodId != null
        ? String(m.paymentMethodId)
        : bestPm(paymentMethods, m.currency || activeCurrency, { excludeCredit: true }),
    })
    setModal('income')
  }

  const openExpense = async () => {
    setEditingExpenseId(null)
    setExpenseError('')
    const pms = await ensureCashAccount(activeCurrency)
    setExpenseForm({
      amount: '', description: '', categoryId: categories.find((c) => !c.isSystem)?.id ?? '', date: localDate(),
      currency: activeCurrency, paymentMethodId: bestPm(pms, activeCurrency), receipt: null, existingReceiptUrl: null, removeReceipt: false,
    })
    setModal('expense')
  }

  const openEditExpense = (m) => {
    setEditingExpenseId(m.id)
    setExpenseError('')
    setExpenseForm({
      amount: String(m.amount ?? ''),
      description: m.description || '',
      categoryId: m.categoryId ?? '',
      date: m.date ? new Date(m.date).toISOString().slice(0, 10) : '',
      currency: m.currency || activeCurrency,
      paymentMethodId: m.paymentMethodId ?? defaultPmId(m.currency || activeCurrency),
      receipt: null,
      existingReceiptUrl: m.receiptUrl || null,
      removeReceipt: false,
    })
    setModal('expense')
  }

  const goCreateCategory = () => {
    setModal(null)
    navigate('/categories', { state: { openCreate: true } })
  }

  // Label a payment method with its type so debit/credit/cash are distinguishable.
  const pmLabel = (p) => {
    const type = p.type === 'CreditCard' ? t.cards.typeCreditCard
      : p.type === 'Cash' ? t.cards.typeCash : t.cards.typeDebit
    return `${accountLabel(p.name)} · ${type} · ${p.currency}`
  }

  // Best method to preselect within a currency: favorite first, else the first one.
  const bestPm = (pms, cur, { excludeCredit = false } = {}) => {
    const active = pms.filter((p) => !p.archived && p.currency === cur
      && (!excludeCredit || p.type !== 'CreditCard'))
    return String(active.find((p) => p.isFavorite)?.id ?? active[0]?.id ?? '')
  }

  const defaultPmId = (cur = activeCurrency) => bestPm(paymentMethods, cur)

  // A currency must always have somewhere for money to land. If it has no (non-archived)
  // account, create a default "Cash" one for it so income/expenses/transfers can be tracked.
  // Returns the up-to-date payment-methods list.
  const ensureCashAccount = async (cur) => {
    const c = cur || activeCurrency
    // A null-currency account "follows the base currency", so it counts for the base lens; without
    // this we'd keep creating duplicate "Cash" accounts for the base currency.
    const existsFor = (p) => !p.archived && (p.currency === c || (!p.currency && c === baseCurrency))
    if (!c || paymentMethods.some(existsFor)) return paymentMethods
    try {
      await PaymentMethodsApi.create({ name: t.cards.typeCash, type: 'Cash', currency: c })
      const pms = await PaymentMethodsApi.list()
      setPaymentMethods(pms)
      return pms
    } catch {
      return paymentMethods
    }
  }

  const openExchange = () => {
    setEditingExchangeId(null)
    const from = activeCurrency
    const to = CURRENCIES.find((c) => c !== from) || from
    setExchangeForm({
      fromCurrency: from, fromAmount: '', toCurrency: to, toAmount: '', rate: '', date: localDate(), note: '',
      fromPaymentMethodId: bestPm(paymentMethods, from, { excludeCredit: true }),
      toPaymentMethodId: bestPm(paymentMethods, to, { excludeCredit: true }),
    })
    setModal('exchange')
  }

  const openEditExchange = (x) => {
    setEditingExchangeId(x.id)
    const d = x.date ? new Date(x.date) : new Date()
    setExchangeForm({
      fromCurrency: x.fromCurrency,
      fromAmount: String(x.fromAmount ?? ''),
      toCurrency: x.toCurrency,
      toAmount: String(x.toAmount ?? ''),
      rate: String(x.rate ?? ''),
      date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      note: x.note || '',
      fromPaymentMethodId: String(x.fromPaymentMethodId ?? ''),
      toPaymentMethodId: String(x.toPaymentMethodId ?? ''),
    })
    setModal('exchange')
  }

  const moneyText = (n) => (Number.isFinite(n) ? String(Math.round(n * 100) / 100) : '')
  const rateText = (n) => (Number.isFinite(n) && n > 0 ? (Math.round(n * 100) / 100).toFixed(2) : '')

  // Two of the three numbers determine the third.
  // Send + receive → rate. Receive + rate → send. Send + rate → receive.
  const applyExchange = (field, value) => {
    setExchangeForm((f) => {
      const next = { ...f, [field]: value }
      const from = parseFloat(field === 'fromAmount' ? value : f.fromAmount)
      const to = parseFloat(field === 'toAmount' ? value : f.toAmount)
      const rate = parseFloat(field === 'rate' ? value : f.rate)
      if (field === 'fromAmount') {
        if (from > 0 && to > 0) next.rate = rateText(to / from)
        else if (from > 0 && rate > 0) next.toAmount = moneyText(from * rate)
      } else if (field === 'toAmount') {
        if (from > 0 && to > 0) next.rate = rateText(to / from)
        else if (to > 0 && rate > 0) next.fromAmount = moneyText(to / rate)
      } else if (field === 'rate') {
        if (from > 0 && rate > 0) next.toAmount = moneyText(from * rate)
        else if (to > 0 && rate > 0) next.fromAmount = moneyText(to / rate)
      }
      return next
    })
  }

  const exchangeReady = () => {
    const from = parseFloat(exchangeForm.fromAmount)
    const to = parseFloat(exchangeForm.toAmount)
    const rate = parseFloat(exchangeForm.rate)
    return from > 0 && to > 0 && rate > 0
  }

  const addExchange = async (e) => {
    e.preventDefault()
    const fromAmount = parseFloat(exchangeForm.fromAmount)
    const rate = parseFloat(exchangeForm.rate)
    const toAmount = parseFloat(exchangeForm.toAmount)
    if (!fromAmount || fromAmount <= 0 || !rate || rate <= 0 || !toAmount || toAmount <= 0) return
    if (exchangeForm.fromCurrency === exchangeForm.toCurrency) return
    setSaving(true)
    try {
      const payload = {
        fromCurrency: exchangeForm.fromCurrency,
        fromAmount,
        toCurrency: exchangeForm.toCurrency,
        toAmount,
        date: exchangeForm.date ? new Date(exchangeForm.date).toISOString() : undefined,
        note: exchangeForm.note.trim() || undefined,
        fromPaymentMethodId: exchangeForm.fromPaymentMethodId ? Number(exchangeForm.fromPaymentMethodId) : undefined,
        toPaymentMethodId: exchangeForm.toPaymentMethodId ? Number(exchangeForm.toPaymentMethodId) : undefined,
      }
      if (editingExchangeId) await ExchangesApi.update(editingExchangeId, payload)
      else await ExchangesApi.create(payload)
      setModal(null)
      await load(true)
      toast.success(t.common.savedOk)
    } catch (err) {
      toast.error(err?.response?.data?.message || t.expenses.saveError)
    } finally {
      setSaving(false)
    }
  }

  const deleteExchange = async (id) => {
    try {
      await ExchangesApi.remove(id)
      await load(true)
      toast.success(t.common.deletedOk)
    } catch (err) {
      toast.error(err?.response?.data?.message || t.expenses.deleteError)
    }
  }

  const addIncome = async (e) => {
    e.preventDefault()
    const amount = parseFloat(incomeForm.amount)
    if (!amount || amount <= 0 || !incomeForm.paymentMethodId) return
    const selectedMethod = paymentMethods.find(
      (p) => String(p.id) === String(incomeForm.paymentMethodId),
    )
    // Income always goes to debit/cash. Card payments use the dedicated "Pay card" flow.
    if (!selectedMethod || selectedMethod.type === 'CreditCard') return
    setSaving(true)
    try {
      const payload = {
        amount,
        description: incomeForm.description,
        date: incomeForm.date ? new Date(incomeForm.date).toISOString() : undefined,
        currency: incomeForm.currency || undefined,
        paymentMethodId: Number(incomeForm.paymentMethodId),
      }
      if (editingIncomeId) await IncomesApi.update(editingIncomeId, payload)
      else await IncomesApi.create(payload)
      setModal(null)
      await load(true)
      toast.success(t.common.savedOk)
    } catch (err) {
      toast.error(err?.response?.data?.message || t.expenses.saveError)
    } finally {
      setSaving(false)
    }
  }

  const deleteCardPayment = async (cardId, paymentId) => {
    try {
      await PaymentMethodsApi.removePayment(cardId, paymentId)
      await load(true)
      toast.success(t.common.deletedOk)
    } catch (err) {
      toast.error(err?.response?.data?.message || t.expenses.deleteError)
    }
  }

  const openEditCardPayment = (p) => {
    setEditingCardPaymentId(p.id)
    const d = p.date ? new Date(p.date) : new Date()
    setCardPaymentForm({
      cardId: String(p.creditCardId),
      amount: String(p.amount ?? ''),
      date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      note: p.note || '',
      sourcePaymentMethodId: String(p.sourcePaymentMethodId ?? ''),
    })
    setModal('cardpayment')
  }

  const submitCardPayment = async (e) => {
    e.preventDefault()
    const amount = parseFloat(cardPaymentForm.amount)
    if (!amount || amount <= 0) return
    setSaving(true)
    try {
      await PaymentMethodsApi.updatePayment(cardPaymentForm.cardId, editingCardPaymentId, {
        amount,
        date: cardPaymentForm.date ? new Date(cardPaymentForm.date).toISOString() : undefined,
        note: cardPaymentForm.note.trim() || undefined,
        sourcePaymentMethodId: cardPaymentForm.sourcePaymentMethodId ? Number(cardPaymentForm.sourcePaymentMethodId) : undefined,
      })
      setModal(null)
      await load(true)
      toast.success(t.common.savedOk)
    } catch (err) {
      toast.error(err?.response?.data?.message || t.expenses.saveError)
    } finally {
      setSaving(false)
    }
  }

  const addExpense = async (e) => {
    e.preventDefault()
    const amount = parseFloat(expenseForm.amount)
    if (!amount || amount <= 0 || !expenseForm.categoryId || !expenseForm.paymentMethodId) return
    setSaving(true)
    setExpenseError('')
    try {
      const payload = {
        amount,
        description: expenseForm.description,
        categoryId: Number(expenseForm.categoryId),
        date: expenseForm.date ? new Date(expenseForm.date).toISOString() : undefined,
        receipt: expenseForm.receipt,
        currency: expenseForm.currency || undefined,
        paymentMethodId: expenseForm.paymentMethodId ? Number(expenseForm.paymentMethodId) : undefined,
      }
      if (editingExpenseId) {
        await ExpensesApi.update(editingExpenseId, {
          ...payload,
          removeReceipt: expenseForm.removeReceipt && !expenseForm.receipt,
        })
      } else {
        await ExpensesApi.create(payload)
      }
      setModal(null)
      await load(true)
      toast.success(t.common.savedOk)
    } catch (err) {
      setExpenseError(err?.response?.data?.message || t.expenses.saveError)
    } finally {
      setSaving(false)
    }
  }

  const deleteIncome = async (id) => {
    try {
      await IncomesApi.remove(id)
      await load(true)
      toast.success(t.common.deletedOk)
    } catch (err) {
      toast.error(err?.response?.data?.message || t.expenses.deleteError)
    }
  }

  const deleteExpense = async (id) => {
    try {
      await ExpensesApi.remove(id)
      await load(true)
      toast.success(t.common.deletedOk)
    } catch (err) {
      toast.error(err?.response?.data?.message || t.expenses.deleteError)
    }
  }

  if (loading) return <PageSpinner />

  const baseCurrency = balance.baseCurrency
  const selCur = activeCurrency

  const selEntry = (balance.byCurrency ?? []).find((c) => c.currency === selCur)
    ?? { balance: 0, totalIncome: 0, totalExpense: 0 }

  const balanceInputs = {
    currency: selCur,
    baseCurrency,
    incomes,
    expenses,
    exchanges,
    cardPayments,
    paymentMethods,
  }
  const closingThisMonth = cashBalanceAsOf({
    ...balanceInputs,
    asOfEnd: endOfMonth(viewYear, viewMonth),
  })
  const closingPrevMonth = cashBalanceAsOf({
    ...balanceInputs,
    asOfEnd: endOfPreviousMonth(viewYear, viewMonth),
  })
  const prevMonthLabel = (() => {
    const d = endOfPreviousMonth(viewYear, viewMonth)
    return `${t.months[d.getMonth()]} ${d.getFullYear()}`
  })()
  const availableDisplay = isViewingCurrentMonth
    ? {
        value: selEntry.balance,
        hint: t.dashboard.balanceStartedMonth
          .replace('{amount}', formatMoney(closingPrevMonth, selCur))
          .replace('{month}', prevMonthLabel),
      }
    : {
        value: closingThisMonth,
        hint: t.dashboard.balanceAtEndOfMonth
          .replace('{month}', `${t.months[viewMonth - 1]} ${viewYear}`)
          .replace('{started}', formatMoney(closingPrevMonth, selCur)),
      }

  // Movements are strictly per-currency (no conversion). Exchanges show the leg that affects
  // the selected currency: money leaving it (out) or arriving into it (in).
  const movements = [
    ...incomes
      .filter((i) => (i.currency || baseCurrency) === selCur)
      .map((i) => ({ ...i, kind: 'income' })),
    ...expenses
      .filter((e) => (e.currency || baseCurrency) === selCur)
      .map((e) => ({ ...e, kind: 'expense' })),
    ...exchanges
      .filter((x) => x.fromCurrency === selCur || x.toCurrency === selCur)
      .map((x) => {
        const out = x.fromCurrency === selCur
        return {
          id: x.id,
          kind: 'exchange',
          dir: out ? 'out' : 'in',
          date: x.date,
          amount: out ? x.fromAmount : x.toAmount,
          currency: selCur,
          otherCurrency: out ? x.toCurrency : x.fromCurrency,
          otherAmount: out ? x.toAmount : x.fromAmount,
          accountName: out ? x.fromPaymentMethodName : x.toPaymentMethodName,
        }
      }),
    ...cardPayments
      .filter((p) => p.currency === selCur)
      .map((p) => ({
        id: p.id,
        kind: 'cardpayment',
        date: p.date,
        amount: p.amount,
        currency: selCur,
        creditCardId: p.creditCardId,
        cardName: p.creditCardName,
        sourceName: p.sourcePaymentMethodName,
        external: !p.sourcePaymentMethodId,
        note: p.note,
      })),
  ]
    .sort((a, b) => new Date(b.date) - new Date(a.date))

  // Text/date search over the current-currency movements.
  const actQuery = actSearch.trim().toLowerCase()
  const filteredMovements = movements.filter((m) => {
    if (actFrom || actTo) {
      const d = m.date ? new Date(m.date).toISOString().slice(0, 10) : ''
      if (actFrom && d < actFrom) return false
      if (actTo && d > actTo) return false
    }
    if (actQuery) {
      const label = m.kind === 'income' ? t.common.income
        : m.kind === 'exchange' ? t.dashboard.exchange
        : m.kind === 'cardpayment' ? t.cards.paymentTitle
        : (categoryLabel(m.categoryName) || t.common.expense)
      const haystack = [
        m.description,
        label,
        categoryLabel(m.categoryName),
        m.categoryName,
        m.paymentMethodName,
        m.otherCurrency,
        m.cardName,
        m.sourceName,
        m.note,
        m.date ? formatDate(m.date) : '',
      ].filter(Boolean).join(' ').toLowerCase()
      if (!haystack.includes(actQuery)) return false
    }
    return true
  })

  const actTotal = filteredMovements.length
  const actTotalPages = Math.max(1, Math.ceil(actTotal / actPageSize))
  const actCurrentPage = Math.min(actPage, actTotalPages)
  const pagedMovements = filteredMovements.slice(
    (actCurrentPage - 1) * actPageSize,
    actCurrentPage * actPageSize,
  )

  // Credit-card capacity for the active currency: total owed vs. total limit (used / limit).
  const creditCardsCur = paymentMethods.filter(
    (p) => p.type === 'CreditCard' && !p.archived && p.currency === selCur,
  )
  const ccUsed = creditCardsCur.reduce((s, p) => s + (p.balance || 0), 0)
  const ccLimit = creditCardsCur.reduce((s, p) => s + (p.creditLimit || 0), 0)
  const ccAvailable = ccLimit - ccUsed
  const ccPct = ccLimit > 0 ? Math.min(100, (ccUsed / ccLimit) * 100) : 0

  const pmColor = (id) => paymentMethods.find((p) => p.id === id)?.color

  const activityTint = (m) => {
    if (m.kind === 'exchange') return '#b8943e'
    if (m.kind === 'cardpayment') return pmColor(m.creditCardId) || '#0f5c4d'
    return pmColor(m.paymentMethodId) || m.categoryColor || (m.kind === 'income' ? '#1b7a5c' : '#0f5c4d')
  }

  const spentByCategory = new Map((monthly?.byCategory ?? []).map((c) => [c.categoryId, c.spent]))
  const budgetFor = (c) => c.budgets?.[selCur] ?? null
  const budgets = categories
    .filter((c) => budgetFor(c) != null && budgetFor(c) > 0)
    .map((c) => {
      const spent = spentByCategory.get(c.id) ?? 0
      const budget = budgetFor(c)
      const over = spent > budget
      return {
        ...c,
        spent,
        budget,
        over,
        remaining: budget - spent,
        pct: Math.min(100, (spent / budget) * 100),
      }
    })
    .sort((a, b) => b.pct - a.pct)

  return (
    <div>
      <div className="page-header row">
        <div>
          <h1>{t.dashboard.title}</h1>
          <p>{t.dashboard.subtitle}</p>
        </div>
        <div className="toolbar">
          <select value={viewMonth} onChange={(e) => setViewMonth(Number(e.target.value))} aria-label={t.dashboard.viewMonth}>
            {t.months.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
          </select>
          <select value={viewYear} onChange={(e) => setViewYear(Number(e.target.value))} aria-label={t.dashboard.viewYear}>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
      </div>

      {creditAlerts && (creditAlerts.overdueCount + creditAlerts.dueSoonCount) > 0 && (
        <div
          className={`alert-banner ${creditAlerts.overdueCount > 0 ? 'alert-overdue' : 'alert-duesoon'}`}
          style={{ cursor: 'pointer' }}
          onClick={() => navigate('/credits')}
        >
          <span className="alert-icon">{creditAlerts.overdueCount > 0 ? <AlertTriangle size={18} /> : <Clock size={18} />}</span>
          <div style={{ flex: 1 }}>
            <strong>{t.notifications.bannerTitle}.</strong>{' '}
            {creditAlerts.overdueCount > 0 &&
              t.notifications.overdue.replace('{count}', creditAlerts.overdueCount)}
            {creditAlerts.overdueCount > 0 && creditAlerts.dueSoonCount > 0 && ' · '}
            {creditAlerts.dueSoonCount > 0 &&
              t.notifications.dueSoon.replace('{count}', creditAlerts.dueSoonCount)}
          </div>
          <span className="link-btn">{t.notifications.viewCredits}</span>
        </div>
      )}

      <div className="toolbar action-bar summary-actions" data-tour="summary-actions" style={{ margin: '14px 0 16px', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 }}>
        {(() => {
          const canPayCard = paymentMethods.some((p) => p.type === 'CreditCard' && !p.archived && p.currency === selCur)
          return (
            <span className="tip-wrap">
              <button
                type="button"
                className="btn secondary"
                disabled={!canPayCard}
                onClick={() => canPayCard && setShowPay(true)}
              >
                {t.cards.payAction}
              </button>
              {!canPayCard && <span className="tip" role="tooltip">{t.cards.noCardsToPay}</span>}
            </span>
          )
        })()}
        <button className="btn secondary" onClick={openExchange}>{t.dashboard.exchange}</button>
        <button className="btn expense" onClick={openExpense}>{t.dashboard.addExpense}</button>
        <button className="btn income" onClick={openIncome}>{t.dashboard.addIncome}</button>
      </div>

      <div className="grid grid-3" data-tour="summary-kpis">
        <StatCard
          label={`${t.dashboard.availableBalance} (${selCur})`}
          value={availableDisplay.value}
          currency={selCur}
          icon={<Wallet size={20} />}
          variant="hero"
          color="#0f5c4d"
          tone={availableDisplay.value >= 0 ? 'pos' : 'neg'}
          hint={availableDisplay.hint}
        />
        <StatCard
          label={t.dashboard.totalIncome}
          value={monthly?.income ?? 0}
          currency={selCur}
          icon={<TrendingUp size={20} />}
          color="#10b981"
          hint={t.dashboard.monthLensHint.replace('{month}', t.months[viewMonth - 1]).replace('{year}', String(viewYear))}
        />
        <StatCard
          label={t.dashboard.totalExpenses}
          value={monthly?.expense ?? 0}
          currency={selCur}
          icon={<TrendingDown size={20} />}
          color="#ef4444"
          hint={t.dashboard.totalExpensesHint}
        />
      </div>

      {creditCardsCur.length > 0 && (
        <div className="card credit-capacity">
          <div className="row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="badge-icon" style={{ background: '#0f5c4d22', color: '#0f5c4d' }}><CreditCard size={22} /></span>
              <div>
                <div style={{ fontWeight: 600 }}>{t.cards.capacityTitle}</div>
                <div className="hint" style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                  {t.cards.capacityHint}
                </div>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="b-amount">
                {formatMoney(ccUsed, selCur)} <span style={{ color: 'var(--text-muted)' }}>/ {formatMoney(ccLimit, selCur)}</span>
              </div>
              <div className="hint" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {t.cards.available}: {formatMoney(ccAvailable, selCur)}
              </div>
            </div>
          </div>
          {ccLimit > 0 && (
            <div className="progress" style={{ marginTop: 12 }}>
              <span style={{ width: `${ccPct}%`, background: ccPct >= 100 ? 'var(--danger)' : '#0f5c4d' }} />
            </div>
          )}
        </div>
      )}

      <h2 className="section-title" data-tour="summary-budgets">
        {t.dashboard.monthlyBudgets}
        <span className="info-hint">
          <span className="dot" tabIndex={0}>i</span>
          <span className="bubble">{t.dashboard.budgetsHint}</span>
        </span>
        <button type="button" className="link-btn" onClick={() => navigate('/categories')}>
          {t.dashboard.manageCategories}
        </button>
      </h2>
      {budgets.length === 0 ? (
        <div className="empty">{t.dashboard.noBudgets}</div>
      ) : (
        <div className="grid grid-2">
          {budgets.map((c) => (
            <div className="card budget-card" key={c.id}>
              <div className="row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span className="badge-icon" style={{ background: `${c.color}22`, color: c.color }}>
                    {iconFor(c.icon)}
                  </span>
                  <div style={{ fontWeight: 600 }}>{categoryLabel(c.name)}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="b-amount">{formatMoney(c.spent, selCur)}</div>
                  <div className="hint" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {t.dashboard.spentOf} {formatMoney(c.budget, selCur)}
                  </div>
                </div>
              </div>
              <div className="progress">
                <span style={{ width: `${c.pct}%`, background: c.over ? 'var(--danger)' : 'var(--success)' }} />
              </div>
              <div className={`b-sub ${c.over ? 'neg' : 'pos'}`}>
                {c.over
                  ? `${t.dashboard.overBudget} ${formatMoney(c.spent - c.budget, selCur)}`
                  : `${formatMoney(c.remaining, selCur)} ${t.dashboard.remaining}`}
              </div>
            </div>
          ))}
        </div>
      )}

      <h2 className="section-title" data-tour="summary-activity">{t.dashboard.recentActivity}</h2>

      {movements.length > 0 && (
        <div className="activity-toolbar">
          <input
            type="search"
            className="activity-search"
            value={actSearch}
            onChange={(e) => setActSearch(e.target.value)}
            placeholder={t.dashboard.searchPlaceholder}
          />
          <label className="activity-range">
            <span>{t.dashboard.dateFrom}</span>
            <input
              type="date"
              className="activity-date"
              value={actFrom}
              max={actTo || undefined}
              onChange={(e) => setActFrom(e.target.value)}
            />
          </label>
          <label className="activity-range">
            <span>{t.dashboard.dateTo}</span>
            <input
              type="date"
              className="activity-date"
              value={actTo}
              min={actFrom || undefined}
              onChange={(e) => setActTo(e.target.value)}
            />
          </label>
          {(actSearch || actFrom || actTo) && (
            <button
              type="button"
              className="btn secondary"
              onClick={() => { setActSearch(''); setActFrom(''); setActTo('') }}
            >
              {t.dashboard.clearFilters}
            </button>
          )}
          <div className="activity-spacer" />
          <label className="activity-pagesize">
            {t.dashboard.perPage}
            <select value={actPageSize} onChange={(e) => setActPageSize(Number(e.target.value))}>
              {[5, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
      )}

      {movements.length === 0 ? (
        <div className="empty">{t.dashboard.emptyMovements}</div>
      ) : filteredMovements.length === 0 ? (
        <div className="empty">{t.dashboard.noResults}</div>
      ) : (
        <div className="list">
          {pagedMovements.map((m) => {
            if (m.kind === 'exchange') {
              const incoming = m.dir === 'in'
              return (
                <div className="list-item tinted" key={`exchange-${m.id}-${m.dir}`} style={tintVars('#b8943e')}>
                  <span className="badge-icon"><ArrowLeftRight size={20} /></span>
                  <div className="meta">
                    <div className="title">{t.dashboard.exchange}</div>
                    <div className="sub">
                      {incoming
                        ? `${t.dashboard.fromLabel} ${formatMoney(m.otherAmount, m.otherCurrency)}`
                        : `${t.dashboard.toLabel} ${formatMoney(m.otherAmount, m.otherCurrency)}`}
                      {m.accountName ? ` · ${accountLabel(m.accountName)}` : ''}
                      {' · '}{formatDate(m.date)}
                    </div>
                  </div>
                  <div className="list-item-end">
                    <span className={`amount ${incoming ? 'pos' : 'neg'}`}>
                      {incoming ? '+' : '−'}{formatMoney(m.amount, m.currency)}
                    </span>
                    <div className="list-item-actions">
                      <button
                        className="btn secondary"
                        onClick={() => { const x = exchanges.find((ex) => ex.id === m.id); if (x) openEditExchange(x) }}
                      >
                        {t.common.edit}
                      </button>
                      <button
                        className="btn danger"
                        onClick={() => setConfirm({ message: t.common.confirmDelete, run: () => deleteExchange(m.id) })}
                      >
                        {t.common.delete}
                      </button>
                    </div>
                  </div>
                </div>
              )
            }
            if (m.kind === 'cardpayment') {
              return (
                <div className="list-item tinted" key={`cardpay-${m.id}`} style={tintVars(activityTint(m))}>
                  <span className="badge-icon"><CreditCard size={20} /></span>
                  <div className="meta">
                    <div className="title">{t.cards.paymentTitle}</div>
                    <div className="sub">
                      {`${t.cards.toCard} ${m.cardName}`}
                      {m.external ? ` · ${t.cards.externalPayment}` : m.sourceName ? ` · ${m.sourceName}` : ''}
                      {' · '}{formatDate(m.date)}
                    </div>
                  </div>
                  <div className="list-item-end">
                    <span className={`amount ${m.external ? '' : 'neg'}`}>
                      {m.external ? '' : '−'}{formatMoney(m.amount, m.currency)}
                    </span>
                    <div className="list-item-actions">
                      <button
                        className="btn secondary"
                        onClick={() => { const p = cardPayments.find((cp) => cp.id === m.id); if (p) openEditCardPayment(p) }}
                      >
                        {t.common.edit}
                      </button>
                      <button
                        className="btn danger"
                        onClick={() => setConfirm({
                          message: t.common.confirmDelete,
                          run: () => deleteCardPayment(m.creditCardId, m.id),
                        })}
                      >
                        {t.common.delete}
                      </button>
                    </div>
                  </div>
                </div>
              )
            }
            const income = m.kind === 'income'
            const pmIcon = m.paymentMethodType ? pmTypeIcon(m.paymentMethodType, { size: 20 }) : null
            const tint = activityTint(m)
            return (
              <div className="list-item tinted" key={`${m.kind}-${m.id}`} style={tintVars(tint)}>
                <span className="badge-icon">
                  {pmIcon || (income ? <ArrowUpRight size={20} /> : iconFor(m.categoryIcon))}
                </span>
                <div className="meta">
                  <div className="title">
                    {income ? (m.description || t.common.income) : (m.description || categoryLabel(m.categoryName))}
                  </div>
                  <div className="sub">
                    {!income ? `${categoryLabel(m.categoryName)} · ` : ''}{formatDate(m.date)}
                    {m.paymentMethodName && (
                      <>
                        {' · '}
                        <span className="pm-inline">
                          {pmTypeIcon(m.paymentMethodType, { size: 13 })}
                          {accountLabel(m.paymentMethodName)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                {!income && m.receiptUrl && (
                  <a href={assetUrl(m.receiptUrl)} target="_blank" rel="noreferrer" title={t.common.viewReceipt}>
                    <img className="receipt-thumb" src={assetUrl(m.receiptUrl)} alt="receipt" />
                  </a>
                )}
                <div className="list-item-end">
                  <span className={`amount ${income ? 'pos' : 'neg'}`}>
                    {income ? '+' : '−'}{formatMoney(m.amount, m.currency)}
                  </span>
                  <div className="list-item-actions">
                    {!income && m.creditId ? (
                      <button
                        className="btn secondary"
                        title={t.expenses.creditLinkedHint}
                        onClick={() => navigate(`/credits/${m.creditId}`)}
                      >
                        {t.expenses.manageInCredits}
                      </button>
                    ) : (
                      <>
                        <button
                          className="btn secondary"
                          onClick={() => (income ? openEditIncome(m) : openEditExpense(m))}
                        >
                          {t.common.edit}
                        </button>
                        <button
                          className="btn danger"
                          onClick={() =>
                            setConfirm({
                              message: t.common.confirmDelete,
                              run: () => (income ? deleteIncome(m.id) : deleteExpense(m.id)),
                            })
                          }
                        >
                          {t.common.delete}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {filteredMovements.length > 0 && actTotalPages > 1 && (
        <div className="activity-pager">
          <button
            type="button"
            className="btn secondary"
            disabled={actCurrentPage <= 1}
            onClick={() => setActPage((p) => Math.max(1, p - 1))}
          >
            {t.dashboard.prev}
          </button>
          <span className="activity-pageinfo">
            {t.dashboard.pageOf.replace('{page}', actCurrentPage).replace('{total}', actTotalPages)}
          </span>
          <button
            type="button"
            className="btn secondary"
            disabled={actCurrentPage >= actTotalPages}
            onClick={() => setActPage((p) => Math.min(actTotalPages, p + 1))}
          >
            {t.dashboard.next}
          </button>
        </div>
      )}

      {modal === 'income' && (
        <Modal
          title={editingIncomeId ? t.dashboard.editIncomeTitle : t.dashboard.incomeModalTitle}
          onClose={() => setModal(null)}
        >
          <form onSubmit={addIncome}>
            <div className="field-row">
              <div className="field" style={{ flex: 2 }}>
                <label>{t.common.amount}</label>
                <AmountInput
                  currency={incomeForm.currency || activeCurrency}
                  autoFocus required
                  value={incomeForm.amount}
                  onChange={(v) => setIncomeForm({ ...incomeForm, amount: v })}
                  placeholder="0.00"
                />
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label>{t.common.currency}</label>
                <div className="static-field" title={t.dashboard.currencyLensHint}>
                  {incomeForm.currency || activeCurrency}
                </div>
              </div>
            </div>
            <div className="field">
              <label>{t.common.description}</label>
              <input
                type="text"
                value={incomeForm.description}
                onChange={(e) => setIncomeForm({ ...incomeForm, description: e.target.value })}
                placeholder={t.dashboard.incomePlaceholder}
              />
            </div>
            <div className="field">
              <label>{t.common.date}</label>
              <input
                type="date"
                value={incomeForm.date}
                onChange={(e) => setIncomeForm({ ...incomeForm, date: e.target.value })}
              />
            </div>
            <div className="field">
              <label>{t.common.paymentMethod}</label>
              <select
                required
                value={incomeForm.paymentMethodId}
                onChange={(e) => setIncomeForm({ ...incomeForm, paymentMethodId: e.target.value })}
              >
                <option value="" disabled>{t.common.select}</option>
                <AccountOptionGroups
                  methods={paymentMethods.filter((p) => !p.archived
                    && (p.currency === incomeForm.currency || String(p.id) === String(incomeForm.paymentMethodId)))}
                  accountLabel={accountLabel}
                  formatOption={pmLabel}
                  excludeTypes={['CreditCard']}
                  labels={{ Debit: t.cards.sectionDebit, CreditCard: t.cards.sectionCreditCard, Cash: t.cards.sectionCash }}
                />
              </select>
            </div>
            <div className="row">
              <button type="button" className="btn secondary" onClick={() => setModal(null)}>{t.common.cancel}</button>
              <button type="submit" className="btn income" disabled={saving || !incomeForm.paymentMethodId}>
                {saving ? t.common.saving : t.common.save}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'expense' && (
        <Modal
          title={editingExpenseId ? t.dashboard.editExpenseTitle : t.dashboard.expenseModalTitle}
          onClose={() => setModal(null)}
        >
          <form onSubmit={addExpense}>
            <div className="field-row">
              <div className="field" style={{ flex: 2 }}>
                <label>{t.common.amount}</label>
                <AmountInput
                  currency={expenseForm.currency || activeCurrency}
                  autoFocus required
                  value={expenseForm.amount}
                  onChange={(v) => setExpenseForm({ ...expenseForm, amount: v })}
                  placeholder="0.00"
                />
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label>{t.common.currency}</label>
                <div className="static-field" title={t.dashboard.currencyLensHint}>
                  {expenseForm.currency || activeCurrency}
                </div>
              </div>
            </div>
            <div className="field">
              <label>{t.common.category}</label>
              <select
                required
                value={expenseForm.categoryId}
                onChange={(e) => {
                  if (e.target.value === '__new__') {
                    goCreateCategory()
                    return
                  }
                  setExpenseForm({ ...expenseForm, categoryId: e.target.value })
                }}
              >
                <option value="" disabled>{t.common.select}</option>
                {categories.filter((c) => !c.isSystem).map((c) => <option key={c.id} value={c.id}>{categoryLabel(c.name)}</option>)}
                <option value="__new__">{t.common.addNewCategory}</option>
              </select>
              {categories.filter((c) => !c.isSystem).length === 0 && (
                <div className="field-hint" style={{ marginTop: 8, marginBottom: 0 }}>
                  {t.dashboard.noCategories}{' '}
                  <button type="button" className="link-btn" onClick={goCreateCategory}>
                    {t.dashboard.createCategoryLink}
                  </button>
                </div>
              )}
            </div>
            <div className="field">
              <label>{t.common.paymentMethod}</label>
              <select
                required
                value={expenseForm.paymentMethodId}
                onChange={(e) => setExpenseForm({ ...expenseForm, paymentMethodId: e.target.value })}
              >
                <option value="" disabled>{t.common.select}</option>
                <AccountOptionGroups
                  methods={paymentMethods.filter((p) => !p.archived
                    && (p.currency === expenseForm.currency || String(p.id) === String(expenseForm.paymentMethodId)))}
                  accountLabel={accountLabel}
                  formatOption={pmLabel}
                  labels={{ Debit: t.cards.sectionDebit, CreditCard: t.cards.sectionCreditCard, Cash: t.cards.sectionCash }}
                />
              </select>
            </div>
            <div className="field">
              <label>{t.common.description}</label>
              <input
                type="text"
                value={expenseForm.description}
                onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })}
                placeholder={t.common.optional}
              />
            </div>
            <div className="field">
              <label>{t.common.date}</label>
              <input
                type="date"
                value={expenseForm.date}
                onChange={(e) => setExpenseForm({ ...expenseForm, date: e.target.value })}
              />
            </div>
            <div className="field">
              <label>{t.common.receipt}</label>
              {expenseForm.existingReceiptUrl && !expenseForm.removeReceipt && !expenseForm.receipt ? (
                <div className="receipt-preview">
                  <img src={assetUrl(expenseForm.existingReceiptUrl)} alt="receipt" />
                  <button
                    type="button"
                    className="btn danger"
                    onClick={() => setExpenseForm({ ...expenseForm, removeReceipt: true })}
                  >
                    {t.common.remove}
                  </button>
                  <div className="field-hint" style={{ marginTop: 8, marginBottom: 0 }}>
                    {t.common.keepReceiptHint}
                  </div>
                </div>
              ) : (
                <ReceiptInput
                  file={expenseForm.receipt}
                  onChange={(f) => setExpenseForm({ ...expenseForm, receipt: f, removeReceipt: false })}
                />
              )}
            </div>
            {expenseError && (
              <div className="insight" style={{ borderColor: 'var(--danger)', marginBottom: 12 }}>{expenseError}</div>
            )}
            <div className="row">
              <button type="button" className="btn secondary" onClick={() => setModal(null)}>{t.common.cancel}</button>
              <button type="submit" className="btn expense" disabled={saving}>{saving ? t.common.saving : t.common.save}</button>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'exchange' && (
        <Modal title={editingExchangeId ? t.dashboard.editExchangeTitle : t.dashboard.exchangeModalTitle} onClose={() => setModal(null)}>
          <form onSubmit={addExchange}>
            <div className="insight" style={{ marginBottom: 12, fontSize: 13 }}>
              {t.dashboard.exchangeHint}
            </div>
            <div className="field-row">
              <div className="field" style={{ flex: 2 }}>
                <label>{t.dashboard.youSend}</label>
                <AmountInput
                  currency={exchangeForm.fromCurrency || activeCurrency}
                  autoFocus required
                  value={exchangeForm.fromAmount}
                  onChange={(v) => applyExchange('fromAmount', v)}
                  placeholder="0.00"
                />
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label>{t.common.currency}</label>
                <div className="static-field" title={t.dashboard.currencyLensHint}>
                  {exchangeForm.fromCurrency || activeCurrency}
                </div>
              </div>
            </div>
            <div className="field">
              <label>{t.dashboard.fromAccountLabel}</label>
              <select
                value={exchangeForm.fromPaymentMethodId}
                onChange={(e) => setExchangeForm({ ...exchangeForm, fromPaymentMethodId: e.target.value })}
              >
                <option value="">{t.common.none}</option>
                <AccountOptionGroups
                  methods={paymentMethods.filter((p) => !p.archived && p.currency === exchangeForm.fromCurrency)}
                  accountLabel={accountLabel}
                  formatOption={pmLabel}
                  excludeTypes={['CreditCard']}
                  labels={{ Debit: t.cards.sectionDebit, CreditCard: t.cards.sectionCreditCard, Cash: t.cards.sectionCash }}
                />
              </select>
            </div>
            <div className="field">
              <label>{t.dashboard.rateLabel}</label>
              <div className="rate-row">
                <span className="rate-eq">1 {exchangeForm.fromCurrency} =</span>
                <input
                type="number" 
                step="0.01" 
                min="0" 
                required
                value={exchangeForm.rate}
                onChange={(e) => applyExchange('rate', e.target.value)}
                onBlur={(e) => {
                  const val = parseFloat(e.target.value);
                  if (!isNaN(val)) {
                    applyExchange('rate', val.toFixed(2));
                  }
                }}
                placeholder="0.00"
                inputmode="decimal"
              />
                <span className="rate-cur">{exchangeForm.toCurrency}</span>
              </div>
              <div className="hint" style={{ marginTop: 6 }}>{t.dashboard.rateHint}</div>
            </div>
            <div className="field-row">
              <div className="field" style={{ flex: 2 }}>
                <label>{t.dashboard.youReceive}</label>
                <AmountInput
                  currency={exchangeForm.toCurrency}
                  value={exchangeForm.toAmount}
                  onChange={(v) => applyExchange('toAmount', v)}
                  placeholder="0.00"
                />
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label>{t.common.currency}</label>
                <select
                  value={exchangeForm.toCurrency}
                  onChange={(e) => {
                    const cur = e.target.value
                    setExchangeForm((f) => ({ ...f, toCurrency: cur, toPaymentMethodId: bestPm(paymentMethods, cur, { excludeCredit: true }) }))
                  }}
                >
                  {CURRENCIES.filter((c) => c !== exchangeForm.fromCurrency).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label>{t.dashboard.toAccountLabel}</label>
              <select
                value={exchangeForm.toPaymentMethodId}
                onChange={(e) => setExchangeForm({ ...exchangeForm, toPaymentMethodId: e.target.value })}
              >
                <option value="">{t.dashboard.toAccountAuto}</option>
                <AccountOptionGroups
                  methods={paymentMethods.filter((p) => !p.archived && p.currency === exchangeForm.toCurrency)}
                  accountLabel={accountLabel}
                  formatOption={pmLabel}
                  excludeTypes={['CreditCard']}
                  labels={{ Debit: t.cards.sectionDebit, CreditCard: t.cards.sectionCreditCard, Cash: t.cards.sectionCash }}
                />
              </select>
              <div className="hint" style={{ marginTop: 4 }}>{t.dashboard.toAccountHint}</div>
            </div>
            {exchangeForm.fromCurrency === exchangeForm.toCurrency && (
              <div className="field-hint" style={{ color: 'var(--danger)' }}>{t.dashboard.exchangeSameCurrency}</div>
            )}
            {exchangeReady() && exchangeForm.fromCurrency !== exchangeForm.toCurrency && (
              <div className="exchange-summary">
                <span className="xs-leg neg">
                  −{formatMoney(parseFloat(exchangeForm.fromAmount) || 0, exchangeForm.fromCurrency)}
                  <em>{exchangeForm.fromCurrency}</em>
                </span>
                <span className="xs-arrow">→</span>
                <span className="xs-leg pos">
                  +{formatMoney(parseFloat(exchangeForm.toAmount) || 0, exchangeForm.toCurrency)}
                  <em>{exchangeForm.toCurrency}</em>
                </span>
              </div>
            )}
            <div className="field">
              <label>{t.common.date}</label>
              <input
                type="date"
                value={exchangeForm.date}
                onChange={(e) => setExchangeForm({ ...exchangeForm, date: e.target.value })}
              />
            </div>
            <div className="field">
              <label>{t.common.description}</label>
              <input
                type="text"
                value={exchangeForm.note}
                onChange={(e) => setExchangeForm({ ...exchangeForm, note: e.target.value })}
                placeholder={t.common.optional}
              />
            </div>
            <div className="row">
              <button type="button" className="btn secondary" onClick={() => setModal(null)}>{t.common.cancel}</button>
              <button
                type="submit"
                className="btn"
                disabled={saving || exchangeForm.fromCurrency === exchangeForm.toCurrency || !exchangeReady()}
              >
                {saving ? t.common.saving : t.dashboard.exchange}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'cardpayment' && (() => {
        const card = paymentMethods.find((p) => String(p.id) === String(cardPaymentForm.cardId))
        const cardCurrency = card?.currency || baseCurrency
        return (
          <Modal title={t.cards.editPaymentTitle} onClose={() => setModal(null)}>
            <form onSubmit={submitCardPayment}>
              <div className="field-row">
                <div className="field" style={{ flex: 1 }}>
                  <label>{t.common.amount}</label>
                  <AmountInput
                    currency={cardCurrency}
                    required autoFocus
                    value={cardPaymentForm.amount}
                    onChange={(v) => setCardPaymentForm({ ...cardPaymentForm, amount: v })}
                    placeholder="0.00"
                  />
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label>{t.common.currency}</label>
                  <div className="static-field">{cardCurrency}</div>
                </div>
              </div>
              <div className="field">
                <label>{t.cards.toCard}</label>
                <div className="static-field">{accountLabel(card?.name || '')}</div>
              </div>
              <div className="field">
                <label>{t.common.paymentMethod}</label>
                <select
                  value={cardPaymentForm.sourcePaymentMethodId}
                  onChange={(e) => setCardPaymentForm({ ...cardPaymentForm, sourcePaymentMethodId: e.target.value })}
                >
                  {!paymentMethods.some((p) => !p.archived && p.type === 'Cash' && (p.currency || baseCurrency) === cardCurrency) && (
                    <option value="">{t.cards.externalPayment}</option>
                  )}
                  <AccountOptionGroups
                    methods={paymentMethods.filter((p) => !p.archived && (p.currency || baseCurrency) === cardCurrency)}
                    accountLabel={accountLabel}
                    excludeTypes={['CreditCard']}
                    labels={{ Debit: t.cards.sectionDebit, CreditCard: t.cards.sectionCreditCard, Cash: t.cards.sectionCash }}
                  />
                </select>
              </div>
              <div className="field">
                <label>{t.common.date}</label>
                <input
                  type="date"
                  value={cardPaymentForm.date}
                  onChange={(e) => setCardPaymentForm({ ...cardPaymentForm, date: e.target.value })}
                />
              </div>
              <div className="field">
                <label>{t.common.description}</label>
                <input
                  type="text"
                  value={cardPaymentForm.note}
                  onChange={(e) => setCardPaymentForm({ ...cardPaymentForm, note: e.target.value })}
                  placeholder={t.dashboard.incomePlaceholder}
                />
              </div>
              <div className="row">
                <button type="button" className="btn secondary" onClick={() => setModal(null)}>{t.common.cancel}</button>
                <button type="submit" className="btn" disabled={saving}>{saving ? t.common.saving : t.common.save}</button>
              </div>
            </form>
          </Modal>
        )
      })()}

      {showPay && (
        <PayCardModal
          methods={paymentMethods}
          currency={selCur}
          onClose={() => setShowPay(false)}
          onDone={async () => { setShowPay(false); await load(true); toast.success(t.common.savedOk) }}
        />
      )}

      <ConfirmDialog
        open={!!confirm}
        message={confirm?.message}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          await confirm.run()
          setConfirm(null)
        }}
      />
    </div>
  )
}
