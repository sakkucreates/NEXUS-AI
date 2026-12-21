import { useState } from 'react'
import { ApiError, continueWithGmailApi } from '../api'
import type { AuthResponse } from '../types'

type AuthScreenProps = {
  onAuthenticated: (auth: AuthResponse) => void
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const auth = await continueWithGmailApi({
        email: email.trim(),
        password,
      })
      onAuthenticated(auth)
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message)
      } else {
        setError('Could not connect to server. Please try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="ai-avatar auth-logo">✦</div>
          <h1>
            NEXUS <span>AI</span>
          </h1>
          <p>Log in with your Gmail &amp; password</p>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="settings-label">
            Gmail
            <input
              type="email"
              required
              className="modal-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@gmail.com"
              autoFocus
            />
          </label>

          <label className="settings-label">
            Password
            <input
              type="password"
              required
              className="modal-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
            />
          </label>

          {error && <div className="auth-error-banner">{error}</div>}

          <button
            type="submit"
            className="btn-primary auth-submit-btn"
            disabled={submitting}
          >
            {submitting ? 'Logging in...' : 'Log in'}
          </button>
        </form>
      </div>
    </div>
  )
}
