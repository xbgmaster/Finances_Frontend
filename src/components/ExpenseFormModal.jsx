import Modal from './Modal'
import AmountInput from './AmountInput'
import ReceiptInput from './ReceiptInput'
import AccountOptionGroups from './AccountOptionGroups'
import { assetUrl } from '../api/client'
import { useI18n } from '../i18n/I18nContext'

/**
 * The one expense form, shared by Summary and Expenses so both behave the same.
 * The page keeps the form state; this renders it. `onDelete` (editing only) shows
 * the Delete button at the bottom left.
 */
export default function ExpenseFormModal({
  editing,
  form,
  setForm,
  categories,
  paymentMethods,
  pmLabel,
  activeCurrency,
  saving,
  error,
  descriptionPlaceholder,
  onSubmit,
  onClose,
  onCreateCategory,
  onDelete,
}) {
  const { t, categoryLabel, accountLabel } = useI18n()
  const currency = form.currency || activeCurrency

  return (
    <Modal title={editing ? t.dashboard.editExpenseTitle : t.dashboard.expenseModalTitle} onClose={onClose}>
      <form onSubmit={onSubmit}>
        <div className="field-row">
          <div className="field" style={{ flex: 2 }}>
            <label>{t.common.amount}</label>
            <AmountInput
              currency={currency}
              autoFocus required
              value={form.amount}
              onChange={(v) => setForm({ ...form, amount: v })}
              placeholder="0.00"
            />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label>{t.common.currency}</label>
            <div className="static-field" title={t.dashboard.currencyLensHint}>{currency}</div>
          </div>
        </div>
        <div className="field">
          <label>{t.common.category}</label>
          <select
            required
            value={form.categoryId}
            onChange={(e) => {
              if (e.target.value === '__new__') { onCreateCategory(); return }
              setForm({ ...form, categoryId: e.target.value })
            }}
          >
            <option value="" disabled>{t.common.select}</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{categoryLabel(c.name)}</option>)}
            <option value="__new__">{t.common.addNewCategory}</option>
          </select>
          {categories.length === 0 && (
            <div className="field-hint" style={{ marginTop: 8, marginBottom: 0 }}>
              {t.dashboard.noCategories}{' '}
              <button type="button" className="link-btn" onClick={onCreateCategory}>
                {t.dashboard.createCategoryLink}
              </button>
            </div>
          )}
        </div>
        <div className="field">
          <label>{t.common.paymentMethod}</label>
          <select
            required
            value={form.paymentMethodId}
            onChange={(e) => setForm({ ...form, paymentMethodId: e.target.value })}
          >
            <option value="" disabled>{t.common.select}</option>
            <AccountOptionGroups
              methods={paymentMethods.filter((p) => !p.archived
                && (p.currency === form.currency || String(p.id) === String(form.paymentMethodId)))}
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
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder={descriptionPlaceholder || t.common.optional}
          />
        </div>
        <div className="field">
          <label>{t.common.date}</label>
          <input
            type="date"
            value={form.date}
            onChange={(e) => setForm({ ...form, date: e.target.value })}
          />
        </div>
        <div className="field">
          <label>{t.common.receipt}</label>
          {form.existingReceiptUrl && !form.removeReceipt && !form.receipt ? (
            <div className="receipt-preview">
              <img src={assetUrl(form.existingReceiptUrl)} alt="receipt" />
              <button type="button" className="btn danger" onClick={() => setForm({ ...form, removeReceipt: true })}>
                {t.common.remove}
              </button>
              <div className="field-hint" style={{ marginTop: 8, marginBottom: 0 }}>{t.common.keepReceiptHint}</div>
            </div>
          ) : (
            <ReceiptInput file={form.receipt} onChange={(f) => setForm({ ...form, receipt: f, removeReceipt: false })} />
          )}
        </div>
        {error && <div className="insight" style={{ borderColor: 'var(--danger)', marginBottom: 12 }}>{error}</div>}
        <FormFooter onDelete={editing ? onDelete : null} onCancel={onClose}>
          <button type="submit" className="btn expense" disabled={saving}>{saving ? t.common.saving : t.common.save}</button>
        </FormFooter>
      </form>
    </Modal>
  )
}

/** Footer used by every edit form: Delete on the left (when given), Cancel + the submit on the right. */
export function FormFooter({ onDelete, onCancel, children }) {
  const { t } = useI18n()
  return (
    <div className="form-footer">
      {onDelete ? (
        <button type="button" className="btn danger form-delete" onClick={onDelete}>{t.common.delete}</button>
      ) : <span />}
      <div className="form-footer-actions">
        <button type="button" className="btn secondary" onClick={onCancel}>{t.common.cancel}</button>
        {children}
      </div>
    </div>
  )
}
