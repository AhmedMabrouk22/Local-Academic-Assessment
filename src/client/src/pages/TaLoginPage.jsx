import { useEffect, useState } from 'react';

export default function TaLoginPage({ navigate }) {
  const [checkingSession, setCheckingSession] = useState(true);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    fetch('/api/ta/session')
      .then((response) => {
        if (!active) return;
        if (response.status === 200) {
          setPassword('');
          navigate('/ta', { replace: true });
          return;
        }
        setCheckingSession(false);
      })
      .catch(() => {
        if (!active) return;
        setCheckingSession(false);
      });

    return () => {
      active = false;
    };
  }, [navigate]);

  useEffect(() => {
    return () => {
      setPassword('');
    };
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setError('');
    setSubmitting(true);

    try {
      const response = await fetch('/api/ta/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });

      if (response.ok) {
        setPassword('');
        navigate('/ta', { replace: true });
        return;
      }

      let message = 'Could not sign in. Try again.';
      try {
        const data = await response.json();
        if (data && typeof data.error === 'string' && data.error.length > 0) {
          message = data.error;
        }
      } catch {
        // Keep the English fallback when the response body is not JSON.
      }
      setError(message);
    } catch {
      setError('Could not connect to the server. Try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="shell">
      <section className="card" aria-labelledby="login-title">
        <h1 id="login-title">TA Login</h1>
        <p className="subtitle">Enter your password to access the TA dashboard</p>
        {checkingSession ? (
          <p className="status status-loading" role="status">
            Checking session...
          </p>
        ) : (
          <form onSubmit={handleSubmit}>
            {error ? (
              <p className="alert alert-error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="field">
              <label htmlFor="ta-password">Password</label>
              <input
                id="ta-password"
                name="password"
                type="password"
                dir="ltr"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={submitting}
              />
            </div>
            <div className="actions">
              <button type="submit" className="button button-primary" disabled={submitting}>
                {submitting ? 'Signing in...' : 'Sign In'}
              </button>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
