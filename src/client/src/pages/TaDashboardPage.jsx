import { useCallback, useEffect, useState } from 'react';
import HealthStatus from '../components/HealthStatus.jsx';
import AttendanceSection from '../components/AttendanceSection.jsx';
import CoursesSection from '../components/CoursesSection.jsx';
import EnrollmentsSection from '../components/EnrollmentsSection.jsx';
import QuizzesSection from '../components/QuizzesSection.jsx';
import QuizSessionsSection from '../components/QuizSessionsSection.jsx';
import StudentsSection from '../components/StudentsSection.jsx';

export default function TaDashboardPage({ navigate }) {
  const [status, setStatus] = useState('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [tab, setTab] = useState('courses');

  const apiFetch = useCallback(
    async (apiPath, options = {}) => {
      const response = await fetch(`/api/ta${apiPath}`, {
        ...options,
        headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) }
      });
      if (response.status === 401) {
        navigate('/ta/login', { replace: true });
        throw new Error('انتهت الجلسة. يرجى تسجيل الدخول.');
      }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const err = new Error(data?.error || 'تعذّر تنفيذ الطلب. حاول مرة أخرى.');
        if (Array.isArray(data?.details)) {
          err.details = data.details;
        }
        throw err;
      }
      return data;
    },
    [navigate]
  );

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
    <main className="shell shell-wide">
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
            <div className="section-header">
              <p className="status status-ok">تم تسجيل الدخول بنجاح</p>
              <button
                type="button"
                className="button button-danger"
                onClick={handleLogout}
                disabled={loggingOut}
              >
                {loggingOut ? 'جاري تسجيل الخروج...' : 'تسجيل الخروج'}
              </button>
            </div>
            {logoutError ? (
              <p className="alert alert-error spaced" role="alert">
                {logoutError}
              </p>
            ) : null}
            <div className="spaced">
              <HealthStatus />
            </div>
            <nav className="tabs" aria-label="أقسام الإدارة">
              <button
                type="button"
                className={tab === 'courses' ? 'tab tab-active' : 'tab'}
                aria-current={tab === 'courses' ? 'page' : undefined}
                onClick={() => setTab('courses')}
              >
                المقررات والمجموعات
              </button>
              <button
                type="button"
                className={tab === 'students' ? 'tab tab-active' : 'tab'}
                aria-current={tab === 'students' ? 'page' : undefined}
                onClick={() => setTab('students')}
              >
                الطلاب
              </button>
              <button
                type="button"
                className={tab === 'enrollments' ? 'tab tab-active' : 'tab'}
                aria-current={tab === 'enrollments' ? 'page' : undefined}
                onClick={() => setTab('enrollments')}
              >
                تسجيل الطلاب في المجموعات
              </button>
              <button
                type="button"
                className={tab === 'attendance' ? 'tab tab-active' : 'tab'}
                aria-current={tab === 'attendance' ? 'page' : undefined}
                onClick={() => setTab('attendance')}
              >
                الحضور
              </button>
              <button
                type="button"
                className={tab === 'quizzes' ? 'tab tab-active' : 'tab'}
                aria-current={tab === 'quizzes' ? 'page' : undefined}
                onClick={() => setTab('quizzes')}
              >
                الاختبارات
              </button>
              <button
                type="button"
                className={tab === 'quiz-sessions' ? 'tab tab-active' : 'tab'}
                aria-current={tab === 'quiz-sessions' ? 'page' : undefined}
                onClick={() => setTab('quiz-sessions')}
              >
                جلسات الاختبار
              </button>
            </nav>
            <div className="spaced">
              {tab === 'courses' ? <CoursesSection apiFetch={apiFetch} /> : null}
              {tab === 'students' ? <StudentsSection apiFetch={apiFetch} /> : null}
              {tab === 'enrollments' ? <EnrollmentsSection apiFetch={apiFetch} /> : null}
              {tab === 'attendance' ? <AttendanceSection apiFetch={apiFetch} /> : null}
              {tab === 'quizzes' ? <QuizzesSection apiFetch={apiFetch} /> : null}
              {tab === 'quiz-sessions' ? <QuizSessionsSection apiFetch={apiFetch} /> : null}
            </div>
          </>
        ) : null}
      </section>
    </main>
  );
}
