import React, { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom'
import {
  LayoutDashboard, CreditCard, TrendingDown, Landmark, CalendarDays,
  Sparkles, ShieldCheck, Tag, Settings, LogOut, Briefcase, Users, SlidersHorizontal, ChevronDown,
  HelpCircle, Bell, Plus, LayoutGrid, X, TrendingUp, ArrowLeftRight,
} from 'lucide-react'
import { useI18n } from '../i18n/I18nContext'
import { useAuth } from '../auth/AuthContext'
import { CreditsApi, ProfileApi } from '../api/client'
import { formatDate } from '../utils/format'
import LanguageSwitcher from './LanguageSwitcher'
import CurrencySwitcher from './CurrencySwitcher'
import ThemeSwitcher from './ThemeSwitcher'
import BrandLogo from './BrandLogo'
import { useTheme } from '../theme/ThemeContext'
import { useCurrency } from '../currency/CurrencyContext'
import { startTour, isTourPending, markTourPending as _mark } from '../tour/useTour'

// Heavy WebGL/ogl effect: load it only once the authenticated app shell renders.
const MoltenMetal = lazy(() => import('./MoltenMetal'))

class PageErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }
  static getDerivedStateFromError(error) {
    return { error }
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="card" style={{ marginTop: 12 }}>
        <p>{this.state.error?.message || 'Error'}</p>
        <button type="button" className="btn" onClick={() => this.setState({ error: null })}>OK</button>
      </div>
    )
  }
}

const POLL_MS = 5 * 60 * 1000

export default function Layout() {
  const { t } = useI18n()
  const { theme } = useTheme()
  const { user, isAdmin, canAccess, logout, updateUser } = useAuth()
  const { setCurrency } = useCurrency()
  const navigate = useNavigate()
  const location = useLocation()

  const [alerts, setAlerts] = useState(null)
  const [bellOpen, setBellOpen] = useState(false)
  const [bellSeen, setBellSeen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [adminOpen, setAdminOpen] = useState(
    () => location.pathname.startsWith('/admin'),
  )
  const [quickOpen, setQuickOpen] = useState(false)
  const bellRef = useRef(null)

  const loadAlerts = async () => {
    try {
      setAlerts(await CreditsApi.alerts())
    } catch {
      // Silent: the bell is non-critical. Keep the previous state.
    }
  }

  useEffect(() => {
    loadAlerts()
    const id = setInterval(loadAlerts, POLL_MS)
    return () => clearInterval(id)
  }, [])

  // Auto-start the tour when the user first arrives after onboarding.
  useEffect(() => {
    if (isTourPending()) {
      // Small delay so nav elements are painted before driver.js measures them.
      const tid = setTimeout(() => startTour(t), 600)
      return () => clearTimeout(tid)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Close the dropdown when clicking outside it.
  useEffect(() => {
    if (!bellOpen) return
    const onClick = (e) => {
      if (bellRef.current && !bellRef.current.contains(e.target)) setBellOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [bellOpen])


  // Close the mobile drawer whenever the route changes.
  useEffect(() => {
    setMenuOpen(false)
    setQuickOpen(false)
  }, [location.pathname])

  // Lock body scroll while the mobile drawer is open.
  useEffect(() => {
    document.body.style.overflow = (menuOpen || quickOpen) ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [menuOpen, quickOpen])

  useEffect(() => {
    const onTourMenu = (e) => setMenuOpen(!!e.detail?.open)
    window.addEventListener('tishe:tour-menu', onTourMenu)
    return () => window.removeEventListener('tishe:tour-menu', onTourMenu)
  }, [])

  // Role and menu permissions can change while the session is open.
  useEffect(() => {
    let alive = true
    ProfileApi.get()
      .then((p) => {
        if (!alive || !p) return
        updateUser({ role: p.role, disabledFeatures: p.disabledFeatures || [] })
      })
      .catch(() => {})
    return () => { alive = false }
  }, [location.pathname])

  const allLinks = {
    summary: { to: '/', label: t.nav.summary, icon: <LayoutDashboard size={18} />, end: true, tour: 'nav-summary' },
    expenses: { to: '/expenses', label: t.nav.expenses, icon: <TrendingDown size={18} />, feature: 'expenses', tour: 'nav-expenses' },
    cards: { to: '/cards', label: t.nav.cards, icon: <CreditCard size={18} />, feature: 'cards', tour: 'nav-cards' },
    budget: { to: '/budget-history', label: t.nav.budgetHistory, icon: <CalendarDays size={18} />, feature: 'budget', tour: 'nav-budget' },
    projections: { to: '/projections', label: t.nav.projections, icon: <Sparkles size={18} />, feature: 'projections', tour: 'nav-projections' },
    credits: { to: '/credits', label: t.nav.credits, icon: <Landmark size={18} />, feature: 'credits', tour: 'nav-credits', badge: 'credits' },
    payroll: { to: '/payroll', label: t.nav.payroll, icon: <Briefcase size={18} />, feature: 'payroll', tour: 'nav-payroll' },
    categories: { to: '/categories', label: t.nav.categories, icon: <Tag size={18} /> },
    settings: { to: '/settings', label: t.settings.menuItem, icon: <Settings size={18} /> },
  }
  const allowed = (l) => !l.feature || canAccess(l.feature)
  const navGroups = [
    { label: t.nav.groupMoney, items: [allLinks.summary, allLinks.expenses, allLinks.cards] },
    { label: t.nav.groupPlanning, items: [allLinks.budget, allLinks.projections, allLinks.credits, allLinks.payroll] },
    { label: t.nav.groupSettings, items: [allLinks.categories, allLinks.settings] },
  ].map((g) => ({ ...g, items: g.items.filter(allowed) })).filter((g) => g.items.length > 0)

  // All admin-only options live together under a collapsible "Administration" group.
  const adminLinks = isAdmin ? [
    { to: '/admin', label: t.nav.users, icon: <Users size={18} />, end: true },
    { to: '/admin/features', label: t.nav.featureAccess, icon: <SlidersHorizontal size={18} /> },
  ] : []

  const onLogout = () => {
    logout()
    navigate('/login', { replace: true })
  }

  const displayName = user?.fullName || user?.email || ''
  const initial = (displayName || '?').charAt(0).toUpperCase()

  const openQuick = (kind) => {
    setQuickOpen(false)
    navigate('/', { state: { quick: kind } })
  }

  const cardAlertCount = alerts?.cardAlertCount ?? 0
  const count = (alerts?.overdueCount ?? 0) + (alerts?.dueSoonCount ?? 0) + cardAlertCount
  const hasOverdue = (alerts?.overdueCount ?? 0) > 0 || (alerts?.cardAlerts ?? []).some((a) => a.alertType === 'OverLimit')
  const creditBadge = (alerts?.overdueCount ?? 0) + (alerts?.dueSoonCount ?? 0)
  const creditBadgeOver = (alerts?.overdueCount ?? 0) > 0
  // Reset "seen" whenever the alert count changes so new alerts show again.
  const prevCount = useRef(count)
  useEffect(() => {
    if (prevCount.current !== count) {
      prevCount.current = count
      setBellSeen(false)
    }
  }, [count])

  const openCredit = (alert) => {
    if (alert?.currency) setCurrency(alert.currency)
    setBellOpen(false)
    navigate(`/credits/${alert.creditId}`)
  }

  const openCardAlert = (alert) => {
    if (alert?.currency) setCurrency(alert.currency)
    setBellOpen(false)
    navigate('/cards')
  }

  const itemSub = (a) => {
    if (a.alertLevel === 'Overdue') return t.notifications.overdueOn.replace('{date}', formatDate(a.nextDueDate))
    if (a.daysUntilDue === 0) return t.notifications.dueToday
    return t.notifications.dueOn.replace('{date}', formatDate(a.nextDueDate))
  }

  return (
    <>
      <div className="app-molten-bg" aria-hidden="true">
        <Suspense fallback={null}>
          <MoltenMetal
            color1={theme === 'dark' ? '#0e2a24' : '#D7E4DC'}
            color2={theme === 'dark' ? '#8a6b22' : '#D4B05A'}
            color3={theme === 'dark' ? '#0a1512' : '#FFF8EE'}
            colorMode="molten"
            speed={0.32}
            scale={4}
            detail={3}
            glow={theme === 'dark' ? 1.3 : 1.55}
            coreSize={0.12}
            swirl={0.95}
            fold={-0.18}
            blackPoint={0.04}
            brightness={theme === 'dark' ? 1.0 : 1.28}
            opacity={theme === 'dark' ? 0.4 : 0.52}
            grain
            grainIntensity={0.035}
            mouseInteraction
            mouseStrength={0.22}
          />
        </Suspense>
      </div>
      <div className="app">
      <header className="mobile-header">
        <button
          className="hamburger"
          onClick={() => setMenuOpen(true)}
          aria-label={t.nav.menu}
          aria-expanded={menuOpen}
        >
          <span /><span /><span />
        </button>
        <div className="brand brand-mobile">
          <BrandLogo className="logo" size={34} />
          <span>{t.appName}</span>
        </div>
      </header>

      {menuOpen && <div className="sidebar-overlay" onClick={() => setMenuOpen(false)} />}

      <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
        <div className="brand">
          <BrandLogo className="logo" size={38} />
          <span>{t.appName}</span>
          <button
            className="sidebar-close"
            onClick={() => setMenuOpen(false)}
            aria-label={t.common.close}
          >
            ✕
          </button>
        </div>
        <nav className="sidebar-nav" aria-label={t.nav.menu}>
          {navGroups.map((g) => (
            <div className="nav-section" key={g.label}>
              <span className="nav-section-label">{g.label}</span>
              {g.items.map((l) => (
                <NavLink
                  key={l.to}
                  to={l.to}
                  end={l.end}
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                  data-tour={l.tour}
                >
                  <span className="ic">{l.icon}</span>
                  <span className="nav-text">{l.label}</span>
                  {l.badge === 'credits' && creditBadge > 0 && (
                    <span className={`nav-badge ${creditBadgeOver ? 'over' : ''}`}>{creditBadge}</span>
                  )}
                </NavLink>
              ))}
            </div>
          ))}

          {isAdmin && (
            <div className="nav-group">
              <button
                type="button"
                className="nav-link nav-group-toggle"
                onClick={() => setAdminOpen((o) => !o)}
                aria-expanded={adminOpen}
              >
                <span className="ic"><ShieldCheck size={18} /></span>
                {t.nav.admin}
                <ChevronDown size={16} className={`nav-caret ${adminOpen ? 'open' : ''}`} />
              </button>
              {adminOpen && (
                <div className="nav-subgroup">
                  {adminLinks.map((l) => (
                    <NavLink
                      key={l.to}
                      to={l.to}
                      end={l.end}
                      onClick={() => setMenuOpen(false)}
                      className={({ isActive }) => `nav-link nav-sublink ${isActive ? 'active' : ''}`}
                    >
                      <span className="ic">{l.icon}</span>
                      {l.label}
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
          )}
        </nav>
        <div className="sidebar-footer">
          <button
            type="button"
            className="tour-help-btn"
            data-tour="help-btn"
            onClick={() => startTour(t, location.pathname)}
          >
            <HelpCircle size={16} /> {t.tour.helpTitle}
          </button>
          <ThemeSwitcher />
          <div className="sidebar-user">
            <span className="su-avatar">{initial}</span>
            <span className="su-info">
              <span className="su-name">{displayName}</span>
              {user?.role && <span className="su-role">{user.role}</span>}
            </span>
            <button type="button" className="su-logout" onClick={onLogout} aria-label={t.auth.logout} title={t.auth.logout}>
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      <main className="content">
        <div className="topbar">
          <div className="topbar-left">
            <LanguageSwitcher />
            <span data-tour="currency-lens">
              <CurrencySwitcher />
            </span>
          </div>
          <div className="topbar-right">
            <div className="bell-wrap" ref={bellRef}>
              <button
                className="bell-btn"
                onClick={() => { setBellOpen((o) => !o); if (count > 0) setBellSeen(true) }}
                aria-label={t.notifications.title}
              >
                <Bell size={18} />
                {count > 0 && !bellSeen && (
                  <span className={`bell-badge ${hasOverdue ? 'over' : 'soon'}`}>{count}</span>
                )}
              </button>
              {bellOpen && (
                <div className="bell-dropdown">
                  <div className="bell-head">{t.notifications.title}</div>
                  {count === 0 ? (
                    <div className="bell-empty">{t.notifications.empty}</div>
                  ) : (
                    <>
                      <div className="bell-list">
                        {alerts.items.map((a) => (
                          <button key={a.creditId} className="bell-item" onClick={() => openCredit(a)}>
                            <span className={`bell-dot ${a.alertLevel === 'Overdue' ? 'over' : 'soon'}`} />
                            <span className="bell-item-body">
                              <span className="bell-item-title">{a.name}</span>
                              <span className="bell-item-sub">{itemSub(a)}</span>
                            </span>
                          </button>
                        ))}
                        {(alerts.cardAlerts ?? []).map((c, i) => (
                          <button key={`ca-${i}`} className="bell-item" onClick={() => openCardAlert(c)}>
                            <span className={`bell-dot ${c.alertType === 'OverLimit' ? 'over' : 'soon'}`} />
                            <span className="bell-item-body">
                              <span className="bell-item-title">{c.name}</span>
                              <span className="bell-item-sub">
                                {c.alertType === 'OverLimit'
                                  ? `${t.notifications.overLimit} ${c.overByAmount} ${c.currency}`
                                  : c.alertType === 'StatementSoon'
                                    ? `${t.notifications.statementIn} ${c.daysUntilDate}d`
                                    : `${t.notifications.paymentDueIn} ${c.daysUntilDate}d`}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>
                      <button className="bell-foot" onClick={() => { setBellOpen(false); navigate('/credits') }}>
                        {t.notifications.viewCredits}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        <PageErrorBoundary>
          <Outlet />
        </PageErrorBoundary>
      </main>
      </div>

      <nav className={`bottom-nav ${menuOpen ? 'under-drawer' : ''}`} aria-label={t.nav.menu}>
        <NavLink to="/" end className={({ isActive }) => `bn-item ${isActive ? 'active' : ''}`}>
          <span className="bn-ic"><LayoutDashboard size={20} /></span>{t.nav.summary}
        </NavLink>
        {canAccess('expenses') && (
          <NavLink to="/expenses" className={({ isActive }) => `bn-item ${isActive ? 'active' : ''}`}>
            <span className="bn-ic"><TrendingDown size={20} /></span>{t.nav.expenses}
          </NavLink>
        )}
        <button type="button" className="bn-fab" onClick={() => setQuickOpen(true)} aria-label={t.nav.quickTitle}>
          <Plus size={26} strokeWidth={2.2} />
        </button>
        {canAccess('cards') && (
          <NavLink to="/cards" className={({ isActive }) => `bn-item ${isActive ? 'active' : ''}`}>
            <span className="bn-ic"><CreditCard size={20} /></span>{t.nav.cards}
          </NavLink>
        )}
        <button type="button" className={`bn-item ${menuOpen ? 'active' : ''}`} onClick={() => setMenuOpen(true)}>
          <span className="bn-ic"><LayoutGrid size={20} /></span>{t.nav.more}
        </button>
      </nav>

      {quickOpen && (
        <>
          <div className="quick-overlay" onClick={() => setQuickOpen(false)} />
          <div className="quick-sheet" role="dialog" aria-label={t.nav.quickTitle}>
            <span className="qs-handle" />
            <div className="qs-head">
              <span className="qs-title">{t.nav.quickTitle}</span>
              <button type="button" className="qs-close" onClick={() => setQuickOpen(false)} aria-label={t.common.close}><X size={18} /></button>
            </div>
            <button type="button" className="qs-item" onClick={() => openQuick('expense')}>
              <span className="qs-ic exp"><TrendingDown size={20} /></span>{t.nav.quickExpense}
            </button>
            <button type="button" className="qs-item" onClick={() => openQuick('income')}>
              <span className="qs-ic inc"><TrendingUp size={20} /></span>{t.nav.quickIncome}
            </button>
            <button type="button" className="qs-item" onClick={() => openQuick('exchange')}>
              <span className="qs-ic exc"><ArrowLeftRight size={20} /></span>{t.nav.quickExchange}
            </button>
          </div>
        </>
      )}
    </>
  )
}
