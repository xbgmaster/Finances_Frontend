/**
 * Cash available balance for a currency as of the end of a calendar day
 * (inclusive). Same rule as the account Balance: only debit and cash accounts
 * in this currency. Credit-card charges and movements with no account are left out.
 */
export function cashBalanceAsOf({
  currency,
  asOfEnd,
  baseCurrency,
  incomes = [],
  expenses = [],
  exchanges = [],
  cardPayments = [],
  paymentMethods = [],
}) {
  const wallets = new Map(
    paymentMethods
      .filter((p) => p.type !== 'CreditCard' && !p.archived)
      .map((p) => [p.id, (p.currency || baseCurrency || '').toUpperCase()]),
  )
  const end = new Date(asOfEnd)
  end.setHours(23, 59, 59, 999)
  const onOrBefore = (iso) => {
    const d = new Date(iso)
    return !Number.isNaN(d.getTime()) && d <= end
  }
  const onAccount = (accountId, movementCurrency) => {
    if (accountId == null || !wallets.has(accountId)) return false
    const accountCurrency = wallets.get(accountId)
    const movement = (!movementCurrency ? baseCurrency : movementCurrency).toUpperCase()
    return accountCurrency === movement && accountCurrency === currency
  }

  let income = 0
  let expense = 0
  let exchangeNet = 0

  for (const i of incomes) {
    if (!onOrBefore(i.date) || !onAccount(i.paymentMethodId, i.currency)) continue
    income += Number(i.amount) || 0
  }
  for (const e of expenses) {
    if (!onOrBefore(e.date) || !onAccount(e.paymentMethodId, e.currency)) continue
    expense += Number(e.amount) || 0
  }
  for (const p of cardPayments) {
    if (!onOrBefore(p.date)) continue
    if (p.sourcePaymentMethodId == null || !wallets.has(p.sourcePaymentMethodId)) continue
    if (wallets.get(p.sourcePaymentMethodId) !== currency) continue
    expense += Number(p.amount) || 0
  }
  for (const x of exchanges) {
    if (!onOrBefore(x.date)) continue
    if (onAccount(x.fromPaymentMethodId, x.fromCurrency)) exchangeNet -= Number(x.fromAmount) || 0
    if (onAccount(x.toPaymentMethodId, x.toCurrency)) exchangeNet += Number(x.toAmount) || 0
  }

  return income - expense + exchangeNet
}

/** Last instant of a calendar month (local). */
export function endOfMonth(year, month) {
  return new Date(year, month, 0, 23, 59, 59, 999)
}

/** Last instant of the month before (year, month). */
export function endOfPreviousMonth(year, month) {
  return new Date(year, month - 1, 0, 23, 59, 59, 999)
}
