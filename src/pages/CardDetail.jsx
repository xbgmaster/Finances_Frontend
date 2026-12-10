import { useEffect, useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { PaymentMethodsApi, ExpensesApi, IncomesApi, ExchangesApi } from '../api/client'
import StatCard from '../components/StatCard'
import ConfirmDialog from '../components/ConfirmDialog'
import PayCardModal from '../components/PayCardModal'
import PageSpinner from '../components/PageSpinner'
import { CreditCard, Wallet, TrendingDown, ArrowUpRight, Receipt, CheckCircle2, Banknote, TrendingUp, ArrowLeftRight } from 'lucide-react'
import { formatMoney, formatDate } from '../utils/format'
import { iconFor, pmTypeIcon } from '../utils/icons'
import { useI18n } from '../i18n/I18nContext'
import { tintVars } from '../utils/color'

const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const lastDay = (y, m) => new Date(y, m + 1, 0).getDate()
// A closing date in the month that contains (y, m), clamped to the month's length.
const closeIn = (y, m, day) => {
  const first = new Date(y, m, 1)
  const cy = first.getFullYear()
  const cm = first.getMonth()
  return new Date(cy, cm, Math.min(day, lastDay(cy, cm)))
}
// [from, to] for a credit card's statement cycle (back = 0 current, 1 previous).
// Without a statement day it falls back to calendar months (current month ends today).
const periodRange = (statementDay, back = 0) => {
  const now = new Date()
  if (!statementDay) {
    const start = new Date(now.getFullYear(), now.getMonth() - back, 1)
    const end = back === 0 ? now : new Date(now.getFullYear(), now.getMonth() - back + 1, 0)
    return [ymd(start), ymd(end)]
  }
  let m = now.getMonth()
  if (now.getDate() > closeIn(now.getFullYear(), m, statementDay).getDate()) m += 1
  m -= back
  const close = closeIn(now.getFullYear(), m, statementDay)
  const prevClose = closeIn(now.getFullYear(), m - 1, statementDay)
  const start = new Date(prevClose.getFullYear(), prevClose.getMonth(), prevClose.getDate() + 1)
  return [ymd(start), ymd(close)]
}
const lastMonths = (n) => {
  const now = new Date()
  return [ymd(new Date(now.getFullYear(), now.getMonth() - n, now.getDate())), ymd(now)]
}

export default function CardDetail() {
  const { t, categoryLabel, accountLabel } = useI18n()
  const { id } = useParams()
  const navigate = useNavigate()
  const [method, setMethod] = useState(null)
  const [charges, setCharges] = useState([])
  const [incomes, setIncomes] = useState([])
  const [exchanges, setExchanges] = useState([])
  const [payments, setPayments] = useState([])
  const [fundedPayments, setFundedPayments] = useState([])
  const [methods, setMethods] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showPay, setShowPay] = useState(false)
  const [confirm, setConfirm] = useState(null)
  // Movement filters: direction (all / out / in), date range, text and pages.
  const [dir, setDir] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [query, setQuery] = useState('')
  const [pageSize, setPageSize] = useState(10)
  const [page, setPage] = useState(1)
  const listRef = useRef(null)

  const load = async (silent = false) => {
    const scroller = document.querySelector('.content')
    const scrollTop = scroller?.scrollTop ?? 0
    if (!silent) setLoading(true)
    setError('')
    try {
      const [m, ch, inc, exch, pays, all] = await Promise.all([
        PaymentMethodsApi.get(id),
        ExpensesApi.list({ paymentMethodId: id }),
        IncomesApi.list().catch(() => []),
        ExchangesApi.list().catch(() => []),
        PaymentMethodsApi.payments(id).catch(() => []),
        PaymentMethodsApi.list({ includeArchived: true }).catch(() => []),
      ])
      setMethod(m)
      // Credit cards open on the current statement cycle: what the next payment covers.
      if (!silent && m.type === 'CreditCard') {
        const [f, tt] = periodRange(m.statementDay, 0)
        setFrom(f); setTo(tt)
      }
      setCharges(ch)
      setIncomes(inc)
      setExchanges(exch)
      setPayments(pays)
      setMethods(all)

      // Card payments funded FROM this account (money that left it to pay a credit card). Derived
      // from each credit card's payments so it works without a dedicated endpoint. Cards don't fund.
      if (m.type !== 'CreditCard') {
        const creditCards = all.filter((p) => p.type === 'CreditCard')
        const lists = await Promise.all(creditCards.map((c) => PaymentMethodsApi.payments(c.id).catch(() => [])))
        setFundedPayments(lists.flat().filter((p) => String(p.sourcePaymentMethodId) === String(id)))
      } else {
        setFundedPayments([])
      }
    } catch {
      setError(t.cards.loadError)
    }
    setLoading(false)
    if (silent && scroller) requestAnimationFrame(() => { scroller.scrollTop = scrollTop })
  }

  const removePayment = async (paymentId) => {
    await PaymentMethodsApi.removePayment(id, paymentId)
    await load(true)
  }

  useEffect(() => {
    load()
    setDir('all'); setFrom(''); setTo(''); setQuery(''); setPage(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  // Back to the first page whenever the filters change.
  useEffect(() => { setPage(1) }, [dir, from, to, query, pageSize])

  const typeLabel = (type) =>
    type === 'CreditCard' ? t.cards.typeCreditCard : type === 'Cash' ? t.cards.typeCash : t.cards.typeDebit

  if (loading) return <PageSpinner />
  if (error || !method) {
    return (
      <div>
        <button className="btn secondary" onClick={() => navigate('/cards')}>← {t.cards.backToCards}</button>
        <div className="insight" style={{ borderColor: 'var(--danger)', marginTop: 16 }}>{error || t.cards.loadError}</div>
      </div>
    )
  }

  const isCard = method.type === 'CreditCard'
  const cur = method.currency
  const limit = method.creditLimit ?? 0
  const usedPct = isCard && limit > 0 ? Math.min(100, (method.balance / limit) * 100) : 0

  // All movements on this account, in its own currency (matches how the balance is computed):
  // expenses (out), plus — for cash/debit — incomes (in) and currency exchanges (in/out).
  const sameCur = (c) => (c || cur) === cur
  const movements = [
    ...charges.filter((e) => sameCur(e.currency)).map((e) => ({
      key: `e${e.id}`, kind: 'expense', id: e.id, date: e.date, amount: e.amount, sign: -1,
      title: e.description || categoryLabel(e.categoryName),
      sub: `${categoryLabel(e.categoryName)} · ${formatDate(e.date)}`,
      icon: iconFor(e.categoryIcon), color: e.categoryColor || method.color, currency: e.currency || cur,
      editable: !e.creditId, creditId: e.creditId,
    })),
  ]
  if (isCard) {
    // Payments lower the card's debt: shown as money in, in the same list as the charges.
    movements.push(...payments.map((p) => ({
      key: `p${p.id}`, kind: 'payment', id: p.id, date: p.date, amount: p.amount, sign: 1,
      title: p.note || t.cards.paymentTitle,
      sub: `${p.sourcePaymentMethodName ? `${t.cards.payFrom}: ${accountLabel(p.sourcePaymentMethodName)}` : t.cards.externalPayment} · ${formatDate(p.date)}`,
      icon: <Banknote size={20} />, color: '#10b981', currency: p.currency || cur, editable: false, deletable: true,
    })))
  }
  if (!isCard) {
    movements.push(...incomes
      .filter((i) => String(i.paymentMethodId) === String(method.id) && sameCur(i.currency))
      .map((i) => ({
        key: `i${i.id}`, kind: 'income', id: i.id, date: i.date, amount: i.amount, sign: 1,
        title: i.description || t.calendar.incomeLabel, sub: formatDate(i.date),
        icon: <TrendingUp size={20} />, color: '#10b981', currency: i.currency || cur, editable: true,
      })))
    movements.push(...exchanges
      .filter((x) => (x.fromPaymentMethodId === method.id && x.fromCurrency === cur)
        || (x.toPaymentMethodId === method.id && x.toCurrency === cur))
      .map((x) => {
        const out = x.fromPaymentMethodId === method.id && x.fromCurrency === cur
        return {
          key: `x${x.id}`, kind: 'exchange', id: x.id, date: x.date,
          amount: out ? x.fromAmount : x.toAmount, sign: out ? -1 : 1,
          title: t.dashboard.exchange, sub: formatDate(x.date),
          icon: <ArrowLeftRight size={20} />, color: '#b8943e', currency: cur, editable: false,
        }
      }))
    // Credit-card payments funded from this account: money leaving it to pay a card (out).
    movements.push(...fundedPayments.map((p) => ({
      key: `f${p.id}`, kind: 'cardpayment', id: p.id, date: p.date, amount: p.amount, sign: -1,
      title: t.cards.paymentTitle,
      sub: `${t.cards.toCard} ${accountLabel(p.creditCardName)} · ${formatDate(p.date)}`,
      icon: <CreditCard size={20} />, color: '#8b5cf6', currency: p.currency || cur, editable: true,
    })))
  }
  movements.sort((a, b) => new Date(b.date) - new Date(a.date))

  // Periods: statement cycles for credit cards, calendar months for the rest.
  const cycleDay = isCard ? method.statementDay : null
  const periods = {
    current: periodRange(cycleDay, 0),
    previous: periodRange(cycleDay, 1),
    last3: lastMonths(3),
    all: ['', ''],
  }
  const periodKey = Object.keys(periods).find((k) => periods[k][0] === from && periods[k][1] === to) || 'custom'
  const setPeriod = (k) => { setFrom(periods[k][0]); setTo(periods[k][1]) }
  const [curFrom, curTo] = periods.current
  const isThisMonth = periodKey === 'current'
  const pickTile = (next) => {
    // Tapping the active tile again clears it.
    if (next === 'all' || (dir === next && isThisMonth)) { setDir('all'); setFrom(''); setTo('') }
    else { setDir(next); setFrom(curFrom); setTo(curTo) }
    // On phones the list sits below the tiles: bring it into view.
    if (window.innerWidth <= 1000) {
      requestAnimationFrame(() => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    }
  }
  const tileOn = (key) => (key === 'all' ? dir === 'all' && !from && !to : dir === key && isThisMonth)

  const q = query.trim().toLowerCase()
  const dayOf = (d) => (d ? String(d).slice(0, 10) : '')
  const filtered = movements.filter((mv) => {
    if (dir === 'out' && mv.sign >= 0) return false
    if (dir === 'in' && mv.sign <= 0) return false
    const d = dayOf(mv.date)
    if (from && d < from) return false
    if (to && d > to) return false
    if (q && !`${mv.title} ${mv.sub}`.toLowerCase().includes(q)) return false
    return true
  })
  const totalIn = filtered.filter((m) => m.sign > 0).reduce((a, m) => a + Number(m.amount || 0), 0)
  const totalOut = filtered.filter((m) => m.sign < 0).reduce((a, m) => a + Number(m.amount || 0), 0)
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const pageItems = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const hasFilters = dir !== 'all' || from || to || q
  const paidThisCycle = payments
    .filter((p) => { const d = dayOf(p.date); return d >= curFrom && d <= curTo })
    .reduce((a, p) => a + Number(p.amount || 0), 0)
  const periodText = from && to ? `${formatDate(`${from}T00:00:00`)} – ${formatDate(`${to}T00:00:00`)}` : ''
  const clearFilters = () => { setDir('all'); setFrom(''); setTo(''); setQuery('') }

  // Editing opens the item in Expenses (its home module) with the right month + currency lens.
  const editMovement = (mv) => {
    if (mv.kind === 'expense' && mv.creditId) { navigate(`/credits/${mv.creditId}`); return }
    // Card payments live in Summary's activity (that's where they're edited); the rest in Expenses.
    if (mv.kind === 'cardpayment') { navigate('/', { state: { edit: { kind: 'cardpayment', id: mv.id } } }); return }
    // Incomes are edited in Summary's recent activity. Expenses stay on the expenses page.
    if (mv.kind === 'income') {
      navigate('/', { state: { edit: { kind: 'income', id: mv.id, currency: mv.currency } } })
      return
    }
    navigate('/expenses', { state: { edit: { kind: mv.kind, id: mv.id, date: mv.date, currency: mv.currency } } })
  }

  return (
    <div>
      <button className="btn secondary" onClick={() => navigate('/cards')}>← {t.cards.backToCards}</button>

      <div className="card method-card" style={{ ...tintVars(method.color), marginTop: 16, marginBottom: 8 }}>
        <div className="page-header row" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <span className="badge-icon">
              {pmTypeIcon(method.type, { size: 22 })}
            </span>
          <div>
            <h1 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {method.isFavorite && <span title={t.cards.favorite}>⭐</span>}
              {accountLabel(method.name)}
            </h1>
            <p>{typeLabel(method.type)} · {cur}</p>
          </div>
        </div>
        {isCard && <button className="btn" onClick={() => setShowPay(true)}>{t.cards.payAction}</button>}
        </div>
      </div>

      <div className={`grid ${isCard ? 'grid-4 card-tiles' : 'grid-3 account-tiles'}`}>
        {isCard ? (
          <>
            <StatCard label={t.cards.limit} value={limit} currency={cur} icon={<CreditCard size={20} />} color={method.color} />
            <button type="button" className={`stat-as-btn ${tileOn('out') ? 'on' : ''}`} onClick={() => pickTile('out')} aria-pressed={tileOn('out')} title={t.cards.tileChargesHint}>
              <StatCard label={t.cards.used} value={method.balance} currency={cur} icon={<Receipt size={20} />} color="#f59e0b" tone="neg" hint={t.cards.tileChargesHint} />
            </button>
            <StatCard
              label={t.cards.available}
              value={method.availableCredit ?? 0}
              currency={cur}
              icon={<CheckCircle2 size={20} />}
              color="#10b981"
              tone={(method.availableCredit ?? 0) < 0 ? 'neg' : 'pos'}
            />
            <button type="button" className={`stat-as-btn ${tileOn('in') ? 'on' : ''}`} onClick={() => pickTile('in')} aria-pressed={tileOn('in')} title={t.cards.tilePaidHint}>
              <StatCard label={t.cards.paidThisCycle} value={paidThisCycle} currency={cur} icon={<Banknote size={20} />} color="#10b981" tone="pos" hint={t.cards.tilePaidHint} />
            </button>
          </>
        ) : (
          <>
            <button type="button" className={`stat-as-btn ${tileOn('all') ? 'on' : ''}`} onClick={() => pickTile('all')} aria-pressed={tileOn('all')} title={t.cards.tileAllHint}>
              <StatCard
                label={t.cards.balance}
                value={method.balance}
                currency={cur}
                icon={<Wallet size={20} />}
                color={method.color}
                tone={method.balance < 0 ? 'neg' : 'pos'}
                hint={t.cards.tileAllHint}
              />
            </button>
            <button type="button" className={`stat-as-btn ${tileOn('out') ? 'on' : ''}`} onClick={() => pickTile('out')} aria-pressed={tileOn('out')} title={t.cards.tileOutHint}>
              <StatCard label={t.cards.spentThisMonth} value={method.spentThisMonth} currency={cur} icon={<TrendingDown size={20} />} color="#ef4444" hint={t.cards.tileOutHint} />
            </button>
            <button type="button" className={`stat-as-btn ${tileOn('in') ? 'on' : ''}`} onClick={() => pickTile('in')} aria-pressed={tileOn('in')} title={t.cards.tileInHint}>
              <StatCard label={t.cards.receivedThisMonth} value={method.receivedThisMonth} currency={cur} icon={<ArrowUpRight size={20} />} color="#10b981" tone="pos" hint={t.cards.tileInHint} />
            </button>
          </>
        )}
      </div>

      {isCard && limit > 0 && (
        <div className="card" style={{ marginTop: 8 }}>
          <div className="row" style={{ fontSize: 13, marginBottom: 8 }}>
            <span style={{ color: 'var(--text-muted)' }}>
              {formatMoney(method.balance, cur)} {t.cards.of} {formatMoney(limit, cur)}
            </span>
            <span style={{ color: 'var(--text-muted)' }}>
              {t.cards.spentThisMonth}: {formatMoney(method.spentThisMonth, cur)}
            </span>
          </div>
          <div className="progress">
            <span style={{ width: `${usedPct}%`, background: usedPct >= 100 ? 'var(--danger)' : method.color }} />
          </div>
          {(method.statementDay || method.paymentDueDay) && (
            <div className="row" style={{ fontSize: 13, marginTop: 12, gap: 20, justifyContent: 'flex-start' }}>
              {method.statementDay ? <span style={{ color: 'var(--text-muted)' }}>{t.cards.statementDay}: {method.statementDay}</span> : null}
              {method.paymentDueDay ? <span style={{ color: 'var(--text-muted)' }}>{t.cards.paymentDueDay}: {method.paymentDueDay}</span> : null}
            </div>
          )}
        </div>
      )}

      <h2 className="section-title" ref={listRef} style={{ scrollMarginTop: 80 }}>{isCard ? t.cards.chargesAndPayments : t.cards.movements}</h2>
      {movements.length > 0 && (
        <>
          <div className="filter-bar">
            <div className="filter-chips" role="group" aria-label={t.cards.periodLabel}>
              {[
                ['current', isCard && cycleDay ? t.cards.periodCycle : t.cards.periodMonth],
                ['previous', isCard && cycleDay ? t.cards.periodPrevCycle : t.cards.periodPrevMonth],
                ['last3', t.cards.periodLast3],
                ['all', t.cards.periodAll],
              ].map(([k, label]) => (
                <button key={k} type="button" className={`filter-chip ${periodKey === k ? 'active' : ''}`} aria-pressed={periodKey === k} onClick={() => setPeriod(k)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="filter-chips" role="group" aria-label={t.cards.movements}>
              {[
                ['all', t.cards.filterAll],
                ['out', isCard ? t.cards.filterCharges : t.cards.filterOut],
                ['in', isCard ? t.cards.filterPayments : t.cards.filterIn],
              ].map(([k, label]) => (
                <button key={k} type="button" className={`filter-chip ${dir === k ? 'active' : ''}`} aria-pressed={dir === k} onClick={() => setDir(k)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="activity-toolbar">
            <input
              type="search"
              className="activity-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.cards.searchPlaceholder}
            />
            <label className="activity-range">
              <span>{t.dashboard.dateFrom}</span>
              <input type="date" className="activity-date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="activity-range">
              <span>{t.dashboard.dateTo}</span>
              <input type="date" className="activity-date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
            </label>
            {hasFilters && (
              <button type="button" className="btn secondary" onClick={clearFilters}>{t.dashboard.clearFilters}</button>
            )}
            <div className="activity-spacer" />
            <label className="activity-pagesize">
              {t.dashboard.perPage}
              <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
                {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>
          <div className="filter-summary">
            <span>{filtered.length === 1 ? t.cards.resultsCountOne : t.cards.resultsCount.replace('{count}', filtered.length)}</span>
            {periodText && <span>{periodText}</span>}
            {totalOut > 0 && <span className="neg">{isCard ? t.cards.filterCharges : t.cards.filterOut}: −{formatMoney(totalOut, cur)}</span>}
            {totalIn > 0 && <span className="pos">{isCard ? t.cards.filterPayments : t.cards.filterIn}: +{formatMoney(totalIn, cur)}</span>}
          </div>
        </>
      )}
      {movements.length === 0 ? (
        <div className="empty">{t.cards.noCharges}</div>
      ) : filtered.length === 0 ? (
        <div className="empty">{t.dashboard.noResults}</div>
      ) : (
        <div className="list">
          {pageItems.map((mv) => (
            <div className="list-item tinted" key={mv.key} style={tintVars(mv.color)}>
              <span className="badge-icon">{mv.icon}</span>
              <div className="meta">
                <div className="title">{mv.title}</div>
                <div className="sub">{mv.sub}</div>
              </div>
              <div className="list-item-end">
                <span className={`amount ${mv.sign < 0 ? 'neg' : 'pos'}`}>
                  {mv.sign < 0 ? '−' : '+'}{formatMoney(mv.amount, mv.currency)}
                </span>
                {mv.editable && (
                  <button className="btn secondary" onClick={() => editMovement(mv)}>{t.common.edit}</button>
                )}
                {mv.kind === 'expense' && mv.creditId && (
                  <button className="btn secondary" onClick={() => editMovement(mv)}>{t.calendar.view}</button>
                )}
                {mv.deletable && (
                  <button
                    className="btn danger"
                    onClick={() => setConfirm({ message: t.common.confirmDelete, run: () => removePayment(mv.id) })}
                  >
                    {t.common.delete}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {filtered.length > 0 && totalPages > 1 && (
        <div className="activity-pager">
          <button type="button" className="btn secondary" disabled={currentPage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            {t.dashboard.prev}
          </button>
          <span className="activity-pageinfo">
            {t.dashboard.pageOf.replace('{page}', currentPage).replace('{total}', totalPages)}
          </span>
          <button type="button" className="btn secondary" disabled={currentPage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
            {t.dashboard.next}
          </button>
        </div>
      )}

      {showPay && (
        <PayCardModal
          methods={methods}
          preselectedCardId={method.id}
          onClose={() => setShowPay(false)}
          onDone={async () => { setShowPay(false); await load(true) }}
        />
      )}

      <ConfirmDialog
        open={!!confirm}
        message={confirm?.message}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => { await confirm.run(); setConfirm(null) }}
      />
    </div>
  )
}
