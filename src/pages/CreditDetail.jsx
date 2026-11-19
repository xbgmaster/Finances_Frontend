import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CreditsApi, PaymentMethodsApi } from '../api/client'
import AmountInput from '../components/AmountInput'
import AccountOptionGroups from '../components/AccountOptionGroups'
import StatCard from '../components/StatCard'
import Modal from '../components/Modal'
import ConfirmDialog from '../components/ConfirmDialog'
import { useToast } from '../components/Toast'
import PageSpinner from '../components/PageSpinner'
import {
  CheckCircle2, Target, PiggyBank, Hourglass, CalendarDays, Receipt,
  TrendingUp, Landmark, Zap, Banknote, AlertTriangle, Clock,
} from 'lucide-react'
import { formatMoney, formatAmount, formatDate, localDate as today } from '../utils/format'
import { useI18n } from '../i18n/I18nContext'

const emptyPayment = { amount: '', date: today(), note: '', type: 'Installment', effect: 'ReduceTerm', paymentMethodId: '' }

export default function CreditDetail() {
  const { id } = useParams()
  const { t, accountLabel } = useI18n()
  const toast = useToast()
  const [summary, setSummary] = useState(null)
  const [schedule, setSchedule] = useState(null)
  const [payments, setPayments] = useState([])
  const [methods, setMethods] = useState([])
  const [loading, setLoading] = useState(true)

  // Payment modal handles both "add" (editing === null) and "edit" (editing = payment).
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState(emptyPayment)
  const [confirm, setConfirm] = useState(null)

  const load = async (silent = false) => {
    const scroller = document.querySelector('.content')
    const scrollTop = scroller?.scrollTop ?? 0
    if (!silent) setLoading(true)
    const [sum, sched, pays, pms] = await Promise.all([
      CreditsApi.summary(id),
      CreditsApi.schedule(id),
      CreditsApi.payments(id),
      PaymentMethodsApi.list(),
    ])
    setSummary(sum)
    setSchedule(sched)
    setPayments(pays)
    setMethods(pms)
    setLoading(false)
    if (silent && scroller) requestAnimationFrame(() => { scroller.scrollTop = scrollTop })
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const openAdd = () => {
    setEditing(null)
    setForm({ ...emptyPayment, effect: summary?.prepaymentEffect || 'ReduceTerm' })
    setModalOpen(true)
  }

  const openEdit = (p) => {
    setEditing(p)
    setForm({
      amount: String(p.amount),
      date: p.date.slice(0, 10),
      note: p.note ?? '',
      type: p.type || 'Installment',
      effect: p.effect || summary?.prepaymentEffect || 'ReduceTerm',
      paymentMethodId: p.paymentMethodId != null ? String(p.paymentMethodId) : '',
    })
    setModalOpen(true)
  }

  const submit = async (e) => {
    e.preventDefault()
    const entered = parseFloat(form.amount)
    if (!entered || entered <= 0) return

    setSaving(true)
    try {
      const isPrepayment = form.type === 'PrincipalPrepayment'
      const payload = {
        amount: Math.round((entered + Number.EPSILON) * 100) / 100,
        date: new Date(form.date).toISOString(),
        note: form.note.trim() || null,
        type: form.type,
        effect: isPrepayment ? form.effect : null,
        paymentMethodId: form.paymentMethodId ? Number(form.paymentMethodId) : null,
      }
      if (editing) await CreditsApi.updatePayment(id, editing.id, payload)
      else await CreditsApi.addPayment(id, payload)
      setModalOpen(false)
      await load(true)
      toast.success(t.common.savedOk)
    } catch (err) {
      toast.error(err?.response?.data?.message || t.common.saveError)
    } finally {
      setSaving(false)
    }
  }

  const removePayment = async (p) => {
    try {
      await CreditsApi.removePayment(id, p.id)
      await load(true)
      toast.success(t.common.deletedOk)
    } catch (err) {
      toast.error(err?.response?.data?.message || t.expenses.deleteError)
    }
  }

  if (loading || !summary) return <PageSpinner />

  const paidOff = summary.status === 'PaidOff'
  const cur = summary.currency
  const hasCharges = (summary.monthlyInsuranceRate || 0) > 0 || (summary.monthlyFixedFee || 0) > 0

  const fillMsg = (tpl) =>
    tpl
      .replace('{days}', String(Math.abs(summary.daysUntilDue)))
      .replace('{date}', formatDate(summary.nextDueDate))

  const dueBanner = () => {
    if (paidOff) return null
    const a = t.credits.alerts
    if (summary.isOverdue) {
      return (
        <div className="alert-banner alert-overdue">
          <span className="alert-icon"><AlertTriangle size={18} /></span>
          <div><strong>{a.overdue}.</strong> {fillMsg(a.overdueMsg)}</div>
        </div>
      )
    }
    if (summary.isDueSoon) {
      const dueToday = summary.daysUntilDue === 0
      return (
        <div className="alert-banner alert-duesoon">
          <span className="alert-icon"><Clock size={18} /></span>
          <div>
            <strong>{dueToday ? a.dueToday : a.dueSoon}.</strong>{' '}
            {fillMsg(dueToday ? a.dueTodayMsg : a.dueSoonMsg)}
          </div>
        </div>
      )
    }
    return (
      <div className="alert-banner alert-ok">
        <span className="alert-icon"><CheckCircle2 size={18} /></span>
        <div><strong>{a.upToDate}.</strong> {a.nextDue}: {formatDate(summary.nextDueDate)}</div>
      </div>
    )
  }

  return (
    <div>
      <div className="page-header row">
        <div>
          <Link to="/credits" className="hint" style={{ textDecoration: 'none' }}>{t.credits.back}</Link>
          <h1 style={{ marginTop: 6 }}>{summary.name}</h1>
          <p>
            {t.credits.types[summary.type] || summary.type}
            {' · '}{t.credits.interestModels[summary.interestModel] || summary.interestModel}
            {' · '}{summary.annualInterestRate}% · {summary.effectiveAnnualRate}% APR · {summary.termMonths} mo
            {cur ? ` · ${cur}` : ''}
            {' · '}{formatDate(summary.startDate)}
            {' · '}{t.credits.alerts.dueDayLabel} {summary.paymentDueDay}
          </p>
        </div>
        <button className="btn expense" onClick={openAdd}>{t.credits.addPayment}</button>
      </div>

      {dueBanner()}

      <div className="grid grid-4">
        <StatCard
          label={t.credits.payoffToday}
          value={summary.payoffAmountToday}
          icon={<Target size={20} />}
          color="#ef4444"
          tone="neg"
          currency={cur}
          hint={summary.prepaymentPenaltyAmount > 0
            ? `${t.credits.penaltyAmount}: ${formatMoney(summary.prepaymentPenaltyAmount, cur)}`
            : t.credits.payoffTodayHint}
        />
        <StatCard
          label={t.credits.savingsIfPaidOff}
          value={summary.netSavingsIfPaidOffToday}
          icon={<PiggyBank size={20} />}
          color="#10b981"
          tone="pos"
          currency={cur}
          hint={t.credits.savingsHint}
        />
        <StatCard label={t.credits.totalPaid} value={summary.totalPaid} icon={<CheckCircle2 size={20} />} color="#0f5c4d" currency={cur} />
        <StatCard label={t.credits.remainingTotal} value={summary.remainingTotal} icon={<Hourglass size={20} />} color="#f59e0b" currency={cur} />
      </div>

      <div className="grid grid-4" style={{ marginTop: 16 }}>
        <StatCard
          label={t.credits.monthlyInstallment}
          value={summary.monthlyInstallment}
          icon={<CalendarDays size={20} />}
          color="#b8943e"
          currency={cur}
          hint={hasCharges
            ? `${t.credits.totalWithCharges}: ${formatMoney(summary.monthlyTotalDue, cur)} (+${formatMoney(summary.monthlyCharges, cur)})`
            : undefined}
        />
        <StatCard label={t.credits.totalToPay} value={summary.totalToPay} icon={<Receipt size={20} />} color="#1a3a4a" currency={cur} />
        <StatCard label={t.credits.totalInterest} value={summary.totalInterest} icon={<TrendingUp size={20} />} color="#ef4444" currency={cur} />
        <StatCard label={t.credits.principalPaid} value={summary.principalPaid} icon={<Landmark size={20} />} color="#10b981" currency={cur} />
      </div>

      {summary.prepaidPrincipal > 0 && (
        <div className="grid grid-4" style={{ marginTop: 16 }}>
          <StatCard
            label={t.credits.prepaidPrincipal}
            value={summary.prepaidPrincipal}
            icon={<Zap size={20} />}
            color="#b8943e"
            currency={cur}
            hint={t.credits.prepaidHint}
          />
        </div>
      )}

      <div className="card" style={{ marginTop: 24 }}>
        <div className="row" style={{ marginBottom: 8 }}>
          <span style={{ fontWeight: 600 }}>{t.credits.progress}</span>
          <span className="hint">
            {summary.installmentsCovered} / {summary.termMonths} {t.credits.installmentsProgress} · {summary.progressPercent}%
          </span>
        </div>
        <div className="progress">
          <span style={{ width: `${Math.min(100, summary.progressPercent)}%`, background: 'var(--success)' }} />
        </div>
      </div>

      <h2 className="section-title">{t.credits.paymentsTitle}</h2>
      {payments.length === 0 ? (
        <div className="empty">{t.credits.noPayments}</div>
      ) : (
        <div className="list">
          {payments.map((p) => (
            <div className="list-item credit-payment" key={p.id}>
              <span className="badge-icon" style={{ background: 'rgba(16,185,129,0.15)', color: '#10b981' }}><Banknote size={20} /></span>
              <div className="meta">
                <div className="title">{formatMoney(p.amount, cur)}</div>
                {p.type === 'PrincipalPrepayment' && (
                  <div className="sub">
                    {t.credits.prepaymentBadge}{p.effect ? ` · ${t.credits.prepaymentEffects[p.effect] || p.effect}` : ''}
                  </div>
                )}
                <div className="sub">
                  {formatDate(p.date)}
                  {p.paymentMethodName ? ` · ${accountLabel(p.paymentMethodName)}` : ''}
                  {p.note ? ` · ${p.note}` : ''}
                </div>
              </div>
              <div className="list-item-actions">
                <button className="btn secondary" onClick={() => openEdit(p)}>{t.common.edit}</button>
                <button
                  className="btn danger"
                  onClick={() => setConfirm({ message: t.credits.paymentDeleteConfirm, run: () => removePayment(p) })}
                >
                  {t.common.delete}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <h2 className="section-title">{t.credits.schedule}</h2>
      <div className="card table-card">
        <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th>{t.credits.colNumber}</th>
              <th>{t.credits.colDueDate}</th>
              <th className="num">{t.credits.colInstallment}</th>
              <th className="num">{t.credits.colInterest}</th>
              <th className="num">{t.credits.colPrincipal}</th>
              {hasCharges && <th className="num">{t.credits.colCharges}</th>}
              {hasCharges && <th className="num">{t.credits.colTotalDue}</th>}
              <th className="num">{t.credits.colBalance}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {schedule.rows.map((r, idx) => {
              if (r.isPrepayment) {
                return (
                  <tr key={`p-${idx}`} className="schedule-prepay">
                    <td>↳</td>
                    <td>{formatDate(r.dueDate)}</td>
                    <td className="num">{formatMoney(r.installment, cur)}</td>
                    <td className="num">—</td>
                    <td className="num">{formatMoney(r.principal, cur)}</td>
                    {hasCharges && <td className="num">—</td>}
                    {hasCharges && <td className="num">{formatMoney(r.installment, cur)}</td>}
                    <td className="num">{formatMoney(r.remainingBalance, cur)}</td>
                    <td><span className="pill pill-admin">{t.credits.prepaymentRow}</span></td>
                  </tr>
                )
              }
              const isPaid = r.number <= summary.installmentsCovered
              return (
                <tr key={`i-${idx}`}>
                  <td>{r.number}</td>
                  <td>{formatDate(r.dueDate)}</td>
                  <td className="num">{formatMoney(r.installment, cur)}</td>
                  <td className="num">{formatMoney(r.interest, cur)}</td>
                  <td className="num">{formatMoney(r.principal, cur)}</td>
                  {hasCharges && <td className="num">{formatMoney(r.charges, cur)}</td>}
                  {hasCharges && <td className="num" style={{ fontWeight: 600 }}>{formatMoney(r.totalDue, cur)}</td>}
                  <td className="num">{formatMoney(r.remainingBalance, cur)}</td>
                  <td>{isPaid && <span className="pill pill-user">{t.credits.paid}</span>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        </div>
      </div>

      {modalOpen && (
        <Modal
          title={`${editing ? t.credits.editPayment : t.credits.registerPayment} · ${summary.name}`}
          onClose={() => setModalOpen(false)}
        >
          <form onSubmit={submit}>
            <div className="insight" style={{ marginBottom: 12, fontSize: 13 }}>
              {t.credits.expenseSyncHint}
            </div>
            <div className="field">
              <label>{t.credits.paymentType}</label>
              <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                {Object.keys(t.credits.paymentTypes).map((key) => (
                  <option key={key} value={key}>{t.credits.paymentTypes[key]}</option>
                ))}
              </select>
            </div>
            {form.type === 'PrincipalPrepayment' && (
              <div className="field">
                <label>{t.credits.paymentEffect}</label>
                <select value={form.effect} onChange={(e) => setForm({ ...form, effect: e.target.value })}>
                  {Object.keys(t.credits.prepaymentEffects).map((key) => (
                    <option key={key} value={key}>{t.credits.prepaymentEffects[key]}</option>
                  ))}
                </select>
                <div className="hint" style={{ marginTop: 6 }}>{t.credits.paymentEffectHint}</div>
              </div>
            )}
            <div className="field">
              <label>
                {t.credits.paymentAmount}{cur ? ` (${cur})` : ''}
              </label>
              <AmountInput
                currency={cur}
                autoFocus required
                value={form.amount}
                onChange={(v) => setForm({ ...form, amount: v })}
                placeholder={formatAmount(summary.monthlyInstallment, cur)}
              />
              {form.type === 'Installment' && (
                <div className="hint" style={{ marginTop: 6 }}>
                  {t.credits.monthlyInstallment}: {formatMoney(summary.monthlyInstallment, cur)}
                </div>
              )}
            </div>
            <div className="field">
              <label>{t.credits.paymentDate}</label>
              <input
                type="date" required
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
              />
            </div>
            <div className="field">
              <label>{t.common.paymentMethod}</label>
              <select
                value={form.paymentMethodId}
                onChange={(e) => setForm({ ...form, paymentMethodId: e.target.value })}
              >
                {!methods.some((m) => !m.archived && m.type === 'Cash' && (m.currency || cur) === cur) && (
                  <option value="">{t.cards.payExternal}</option>
                )}
                <AccountOptionGroups
                  methods={methods.filter((m) => !m.archived && (m.currency || cur) === cur)}
                  accountLabel={accountLabel}
                  labels={{
                    Debit: t.cards.sectionDebit,
                    CreditCard: t.cards.sectionCreditCard,
                    Cash: t.cards.sectionCash,
                  }}
                />
              </select>
            </div>
            <div className="field">
              <label>{t.credits.paymentNote}</label>
              <input
                type="text"
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
                placeholder={t.credits.paymentNotePlaceholder}
              />
            </div>
            <div className="row">
              <button type="button" className="btn secondary" onClick={() => setModalOpen(false)}>{t.common.cancel}</button>
              <button type="submit" className="btn expense" disabled={saving}>
                {saving ? t.common.saving : (editing ? t.credits.saveChanges : t.credits.registerPayment)}
              </button>
            </div>
          </form>
        </Modal>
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
