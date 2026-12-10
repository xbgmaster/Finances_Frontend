import { useNavigate } from 'react-router-dom'
import AmountInput from './AmountInput'
import { formatMoney } from '../utils/format'
import { useI18n } from '../i18n/I18nContext'

/**
 * Amount + currency row of the income form. An hourly paycheck is the sum of its Payroll
 * shifts, so its amount is shown read-only with a shortcut to fix the shifts instead.
 */
export default function IncomeAmountField({ form, setForm, activeCurrency }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const currency = form.currency || activeCurrency

  return (
    <>
      <div className="field-row">
        <div className="field" style={{ flex: 2 }}>
          <label>{t.common.amount}</label>
          {form.fromShifts ? (
            <div className="static-field">{formatMoney(parseFloat(form.amount) || 0, currency)}</div>
          ) : (
            <AmountInput
              currency={currency}
              autoFocus required
              value={form.amount}
              onChange={(v) => setForm({ ...form, amount: v })}
              placeholder="0.00"
            />
          )}
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label>{t.common.currency}</label>
          <div className="static-field" title={t.dashboard.currencyLensHint}>{currency}</div>
        </div>
      </div>
      {form.fromShifts && (
        <div className="insight shift-paycheck-note">
          <span>{t.payroll.paycheckFromShifts}</span>
          <button type="button" className="link-btn" onClick={() => navigate('/payroll')}>
            {t.payroll.adjustShifts}
          </button>
        </div>
      )}
    </>
  )
}
