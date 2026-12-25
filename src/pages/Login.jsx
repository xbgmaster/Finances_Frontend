import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useI18n } from '../i18n/I18nContext'
import LanguageSwitcher from '../components/LanguageSwitcher'
import ThemeSwitcher from '../components/ThemeSwitcher'
import BrandLogo from '../components/BrandLogo'
import AuthLaserBackground from '../components/AuthLaserBackground'
import GoogleSignInButton from '../components/GoogleSignInButton'
import { takeGoogleRedirect } from '../utils/googleHomeScreen'

export default function Login() {
  const { t } = useI18n()
  const { login, loginWithGoogle } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [form, setForm] = useState({ email: '', password: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const user = await login(form.email, form.password)
      // Always land on Summary after login; never restore the previous route
      // (preserving the last hash causes the wrong page on APK cold-start).
      const dest = !user.onboardingCompleted ? '/onboarding' : '/'
      navigate(dest, { replace: true })
    } catch (err) {
      if (!err?.response) setError(t.auth.networkError)
      else if (err.response.status === 400) setError(t.auth.invalidCredentials)
      else if (err.response.status === 409) setError(t.auth.tooManyAttempts)
      else setError(t.auth.genericError)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const pending = takeGoogleRedirect()
    if (!pending) return
    if (pending.error || !pending.idToken) {
      setError(t.auth.googleFailed)
      return
    }
    signInWithGoogle(pending.idToken)
    // Only on the first paint, after Google sends the browser back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const signInWithGoogle = async (idToken) => {
    setError('')
    setLoading(true)
    try {
      const user = await loginWithGoogle(idToken)
      const dest = !user.onboardingCompleted ? '/onboarding' : '/'
      navigate(dest, { replace: true })
    } catch (err) {
      const detail = err?.response?.data?.detail
      setError(detail || t.auth.googleFailed)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-page auth-page--laser">
      <AuthLaserBackground />
      <div className="auth-topbar"><ThemeSwitcher compact /><LanguageSwitcher /></div>
      <div className="auth-card">
        <div className="auth-brand"><BrandLogo className="logo" size={40} /><span>{t.appName}</span></div>
        <h1>{t.auth.loginTitle}</h1>
        <p className="hint">{t.auth.loginSubtitle}</p>
        <form onSubmit={submit}>
          <div className="field">
            <label>{t.auth.email}</label>
            <input type="email" required autoFocus value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@email.com" />
          </div>
          <div className="field">
            <label>{t.auth.password}</label>
            <input type="password" required value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="••••••••" />
          </div>
          {error && <div className="auth-error">{error}</div>}
          <button type="submit" className="btn block" disabled={loading}>
            {loading ? t.auth.signingIn : t.auth.signIn}
          </button>
        </form>
        <GoogleSignInButton onCredential={signInWithGoogle} disabled={loading} />
        <p className="auth-switch">{t.auth.noAccount} <Link to="/register">{t.auth.signUp}</Link></p>
        <p className="auth-switch"><Link to="/password">{t.auth.changePassword}</Link></p>
      </div>
      <p className="auth-tagline">{t.auth.tagline}</p>
    </div>
  )
}
