import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { CategoriesApi } from '../api/client'
import Modal from '../components/Modal'
import ConfirmDialog from '../components/ConfirmDialog'
import { useToast } from '../components/Toast'
import { ICON_KEYS, iconFor, COLOR_PALETTE } from '../utils/icons'
import { formatMoney } from '../utils/format'
import { useI18n } from '../i18n/I18nContext'
import { useCurrency } from '../currency/CurrencyContext'
import PageSpinner from '../components/PageSpinner'
import AmountInput from '../components/AmountInput'

const emptyForm = { name: '', icon: 'tag', color: '#0f5c4d', monthlyBudget: '' }

export default function Categories() {
  const { t, categoryLabel } = useI18n()
  const { currency: activeCurrency, baseCurrency } = useCurrency()
  const toast = useToast()
  const location = useLocation()
  const navigate = useNavigate()
  const [categories, setCategories] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(null)

  const load = async (silent = false) => {
    const scroller = document.querySelector('.content')
    const scrollTop = scroller?.scrollTop ?? 0
    if (!silent) setLoading(true)
    setCategories(await CategoriesApi.list())
    setLoading(false)
    if (silent && scroller) requestAnimationFrame(() => { scroller.scrollTop = scrollTop })
  }

  useEffect(() => {
    load()
  }, [])

  useEffect(() => {
    if (location.state?.openCreate) {
      openCreate()
      navigate(location.pathname, { replace: true, state: null })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state])

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm)
    setError('')
    setShowModal(true)
  }

  const budgetOf = (c) => {
    const map = c.budgets || {}
    const key = Object.keys(map).find((k) => k.toUpperCase() === activeCurrency.toUpperCase())
    if (key != null) return map[key]
    if (activeCurrency.toUpperCase() === (baseCurrency || '').toUpperCase() && c.monthlyBudget != null)
      return c.monthlyBudget
    return null
  }

  const openEdit = (c) => {
    setEditing(c)
    setForm({ name: categoryLabel(c.name), icon: c.icon, color: c.color, monthlyBudget: budgetOf(c) ?? '' })
    setError('')
    setShowModal(true)
  }

  const submit = async (e) => {
    e.preventDefault()
    if (!form.name.trim()) return
    const payload = {
      name: form.name.trim(),
      icon: form.icon,
      color: form.color,
      monthlyBudget: form.monthlyBudget === '' ? null : parseFloat(form.monthlyBudget),
      budgetCurrency: activeCurrency,
    }
    try {
      if (editing) await CategoriesApi.update(editing.id, payload)
      else await CategoriesApi.create(payload)
      setShowModal(false)
      await load(true)
      toast.success(t.common.savedOk)
    } catch (err) {
      setError(err?.response?.data?.message || t.common.saveError)
    }
  }

  const remove = async (c) => {
    try {
      await CategoriesApi.remove(c.id)
      await load(true)
      toast.success(t.common.deletedOk)
    } catch (err) {
      toast.error(err?.response?.data?.message || t.categories.deleteError)
    }
  }

  if (loading) return <PageSpinner />

  return (
    <div>
      <div className="page-header row">
        <div>
          <h1>{t.categories.title}</h1>
          <p>{t.categories.subtitle}</p>
        </div>
        <button className="btn" onClick={openCreate}>{t.categories.newCategory}</button>
      </div>

      {error && !showModal && <div className="insight" style={{ borderColor: 'var(--danger)', marginBottom: 16 }}>{error}</div>}

      <div className="grid grid-3">
        {categories.map((c) => (
          <div className="card" key={c.id}>
            <div className="row">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span className="badge-icon" style={{ background: `${c.color}22`, color: c.color }}>
                  {iconFor(c.icon)}
                </span>
                <div>
                  <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                    {c.isSystem ? t.categories.debtPaymentsName : categoryLabel(c.name)}
                    {c.isSystem && (
                      <span
                        className="tag"
                        title={t.categories.systemHint}
                        style={{ fontSize: 11, padding: '2px 8px', borderRadius: 999, background: 'var(--surface-2, #1f2430)', color: 'var(--text-muted)' }}
                      >
                        {t.categories.systemBadge}
                      </span>
                    )}
                  </div>
                  <div className="hint" style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                    {c.isSystem
                      ? t.categories.systemHint
                      : (budgetOf(c) != null
                        ? `${t.categories.budget} (${activeCurrency}): ${formatMoney(budgetOf(c), activeCurrency)}`
                        : `${t.categories.noBudget} · ${activeCurrency}`)}
                  </div>
                </div>
              </div>
            </div>
            {!c.isSystem && (
              <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn secondary" onClick={() => openEdit(c)}>{t.common.edit}</button>
                <button
                  className="btn danger"
                  onClick={() => setConfirm({
                    message: t.categories.deleteConfirm?.replace('{name}', categoryLabel(c.name)) || t.common.confirmDelete,
                    run: () => remove(c),
                  })}
                >
                  {t.common.delete}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <ConfirmDialog
        open={!!confirm}
        message={confirm?.message}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          await confirm.run()
          setConfirm(null)
        }}
      />

      {showModal && (
        <Modal title={editing ? t.categories.editTitle : t.categories.newTitle} onClose={() => setShowModal(false)}>
          <form onSubmit={submit}>
            {error && <div className="insight" style={{ borderColor: 'var(--danger)', marginBottom: 12 }}>{error}</div>}
            <div className="field">
              <label>{t.categories.name}</label>
              <input
                type="text" autoFocus required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder={t.categories.namePlaceholder}
              />
            </div>

            <div className="field">
              <label>{t.categories.icon}</label>
              <div className="icon-grid">
                {ICON_KEYS.map((key) => (
                  <button
                    type="button"
                    key={key}
                    className={`icon-pick ${form.icon === key ? 'active' : ''}`}
                    onClick={() => setForm({ ...form, icon: key })}
                  >
                    {iconFor(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>{t.categories.color}</label>
              <div className="color-grid">
                {COLOR_PALETTE.map((color) => (
                  <button
                    type="button"
                    key={color}
                    className={`color-pick ${form.color === color ? 'active' : ''}`}
                    style={{ background: color }}
                    onClick={() => setForm({ ...form, color })}
                  />
                ))}
              </div>
            </div>

            <div className="field">
              <label>{t.categories.monthlyBudget} ({activeCurrency})</label>
              <AmountInput
                currency={activeCurrency}
                value={form.monthlyBudget}
                onChange={(v) => setForm({ ...form, monthlyBudget: v })}
                placeholder="0.00"
              />
              <div className="hint" style={{ marginTop: 6 }}>{t.categories.budgetCurrencyHint.replace('{cur}', activeCurrency)}</div>
            </div>

            <div className="row">
              <button type="button" className="btn secondary" onClick={() => setShowModal(false)}>{t.common.cancel}</button>
              <button type="submit" className="btn">{editing ? t.common.saveChanges : t.common.create}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
