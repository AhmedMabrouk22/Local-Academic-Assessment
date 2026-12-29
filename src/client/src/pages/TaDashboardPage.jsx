import { useEffect, useState } from 'react';
import HealthStatus from '../components/HealthStatus.jsx';

export default function TaDashboardPage({ navigate }) {
  const [status, setStatus] = useState('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');

  useEffect(() => {
    let active = true;

    fetch('/api/ta/session')
      .then((response) => {
        if (!active) return;
        if (response.status === 401) {
          navigate('/ta/login', { replace: true });
          return;
        }
        if (response.ok) {
          setStatus('authenticated');
          return;
        }
        setErrorMessage('تعذّر التحقق من الجلسة. حاول مرة أخرى.');
        setStatus('error');
      })
      .catch(() => {
        if (!active) return;
        setErrorMessage('تعذّر الاتصال بالخادم. حاول مرة أخرى.');
        setStatus('error');
      });

    return () => {
      active = false;
    };
  }, [navigate, attempt]);

  function handleRetry() {
    setErrorMessage('');
    setStatus('loading');
    setAttempt((current) => current + 1);
  }

  async function handleLogout() {
    if (loggingOut) return;

    setLogoutError('');
    setLoggingOut(true);

    try {
      const response = await fetch('/api/ta/logout', { method: 'POST' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      navigate('/ta/login', { replace: true });
    } catch {
      setLogoutError('تعذّر تسجيل الخروج. حاول مرة أخرى.');
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <main className="shell">
      <section className="card" aria-labelledby="ta-title">
        <h1 id="ta-title">صفحة المدرس</h1>
        {status === 'loading' ? (
          <p className="status status-loading" role="status">
            جاري التحقق من الجلسة...
          </p>
        ) : null}
        {status === 'error' ? (
          <>
            <p className="alert alert-error" role="alert">
              {errorMessage}
            </p>
            <div className="actions">
              <button type="button" className="button button-primary" onClick={handleRetry}>
                إعادة المحاولة
              </button>
            </div>
          </>
        ) : null}
        {status === 'authenticated' ? (
          <>
            <p className="status status-ok">تم تسجيل الدخول بنجاح</p>
            <div className="spaced">
              <HealthStatus />
            </div>
            {logoutError ? (
              <p className="alert alert-error" role="alert">
                {logoutError}
              </p>
            ) : null}
            <div className="actions">
              <button
                type="button"
                className="button button-danger"
                onClick={handleLogout}
                disabled={loggingOut}
              >
                {loggingOut ? 'جاري تسجيل الخروج...' : 'تسجيل الخروج'}
              </button>
            </div>
          </>
        ) : null}
      </section>
    </main>
  );
}
