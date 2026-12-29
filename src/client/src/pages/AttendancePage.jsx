import { useState } from 'react';

export default function AttendancePage({ navigate }) {
  const [form, setForm] = useState({ code: '', studentId: '' });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  function handleHomeClick(event) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    navigate('/');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setResult(null);
    setPending(true);

    try {
      const response = await fetch('/api/attendance/check-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: form.code,
          studentId: form.studentId
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || 'تعذّر تسجيل الحضور. حاول مرة أخرى.');
      }
      setResult(data.checkin);
      setForm((current) => ({ ...current, studentId: '' }));
    } catch (err) {
      setError(err.message || 'تعذّر الاتصال بالخادم. حاول مرة أخرى.');
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="shell">
      <section className="card" aria-labelledby="attendance-title">
        <h1 id="attendance-title">تسجيل الحضور</h1>
        <p className="subtitle">أدخل رمز الجلسة ورقم الطالب لتسجيل الحضور.</p>

        {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
        {result ? (
          <div className="alert alert-success" role="status">
            <p className="success-title">تم تسجيل الحضور بنجاح.</p>
            <p>
              الطالب: <strong>{result.studentName}</strong>{' '}
              (<span dir="ltr" lang="en">{result.studentId}</span>)
            </p>
            <p>
              المقرر: <span dir="ltr" lang="en">{result.courseCode}</span> — المجموعة:{' '}
              <span dir="ltr" lang="en">{result.assignedGroupCode}</span>
            </p>
            {result.isCrossGroup ? (
              <p className="warning-text">تم تسجيل حضورك كمشارك من مجموعة أخرى.</p>
            ) : null}
          </div>
        ) : null}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="attendance-code">رمز الجلسة</label>
            <input
              id="attendance-code"
              name="code"
              type="text"
              className="ltr-input"
              dir="ltr"
              lang="en"
              autoComplete="off"
              value={form.code}
              onChange={(e) => setForm((c) => ({ ...c, code: e.target.value }))}
              required
              disabled={pending}
            />
          </div>
          <div className="field">
            <label htmlFor="attendance-student-id">رقم الطالب</label>
            <input
              id="attendance-student-id"
              name="studentId"
              type="text"
              className="ltr-input"
              dir="ltr"
              lang="en"
              inputMode="numeric"
              autoComplete="off"
              value={form.studentId}
              onChange={(e) => setForm((c) => ({ ...c, studentId: e.target.value }))}
              required
              disabled={pending}
            />
          </div>
          <div className="actions">
            <button type="submit" className="button button-primary" disabled={pending}>
              {pending ? 'جاري التسجيل...' : 'تسجيل الحضور'}
            </button>
            <a href="/" className="button button-secondary" onClick={handleHomeClick}>
              العودة للرئيسية
            </a>
          </div>
        </form>
      </section>
    </main>
  );
}
