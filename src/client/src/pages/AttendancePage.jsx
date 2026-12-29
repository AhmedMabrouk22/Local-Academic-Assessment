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
        throw new Error(data?.error || 'Could not check in. Try again.');
      }
      setResult(data.checkin);
      setForm((current) => ({ ...current, studentId: '' }));
    } catch (err) {
      setError(err.message || 'Could not connect to the server. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="shell">
      <section className="card" aria-labelledby="attendance-title">
        <h1 id="attendance-title">Check In</h1>
        <p className="subtitle">Enter the session code and your Student ID to check in.</p>

        {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
        {result ? (
          <div className="alert alert-success" role="status">
            <p className="success-title">Checked in successfully.</p>
            <p>
              Student: <strong>{result.studentName}</strong>{' '}
              (<span dir="ltr" lang="en">{result.studentId}</span>)
            </p>
            <p>
              Course: <span dir="ltr" lang="en">{result.courseCode}</span> — Group:{' '}
              <span dir="ltr" lang="en">{result.assignedGroupCode}</span>
            </p>
            {result.isCrossGroup ? (
              <p className="warning-text">Your attendance was recorded as a cross-group participant.</p>
            ) : null}
          </div>
        ) : null}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="attendance-code">Session code</label>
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
            <label htmlFor="attendance-student-id">Student ID</label>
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
              {pending ? 'Checking in...' : 'Check In'}
            </button>
            <a href="/" className="button button-secondary" onClick={handleHomeClick}>
              Back to Home
            </a>
          </div>
        </form>
      </section>
    </main>
  );
}
