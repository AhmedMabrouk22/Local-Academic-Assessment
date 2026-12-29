import { useCallback, useEffect, useState } from 'react';
import { downloadCsv } from './CsvControls.jsx';

const POLL_MS = 4000;

function formatTimestamp(value) {
  if (value === null || value === undefined || value === '') return '—';
  const date = new Date(Number(value));
  if (Number.isNaN(date.getTime())) {
    return String(value).includes('T') ? String(value) : String(value).replace(' ', 'T') + 'Z';
  }
  return date.toLocaleString('ar-EG');
}

function attemptStatusLabel(status) {
  if (status === 'submitted') return 'Submitted';
  if (status === 'auto_submitted') return 'Auto-graded';
  return 'In progress';
}

export default function QuizSessionsSection({ apiFetch }) {
  const [quizzes, setQuizzes] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [selectedSessionId, setSelectedSessionId] = useState(null);
  const [sessionDetail, setSessionDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState({ quizId: '', requireClientIp: true });

  const loadQuizzes = useCallback(async () => {
    const result = await apiFetch('/quizzes');
    setQuizzes(result.quizzes);
    setForm((current) => {
      const quiz = result.quizzes.find((q) => String(q.id) === String(current.quizId)) || result.quizzes[0];
      return { ...current, quizId: quiz ? String(quiz.id) : '' };
    });
  }, [apiFetch]);

  const loadSessions = useCallback(async () => {
    const result = await apiFetch('/quiz-sessions');
    setSessions(result.sessions);
  }, [apiFetch]);

  const loadSessionDetail = useCallback(
    async (sessionId, { silent = false } = {}) => {
      if (!silent) setDetailLoading(true);
      try {
        const result = await apiFetch(`/quiz-sessions/${sessionId}`);
        setSessionDetail(result);
        setDetailError('');
      } catch (err) {
        if (!silent) setDetailError(err.message);
      } finally {
        if (!silent) setDetailLoading(false);
      }
    },
    [apiFetch]
  );

  useEffect(() => {
    let active = true;
    Promise.all([loadQuizzes(), loadSessions()])
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadQuizzes, loadSessions]);

  useEffect(() => {
    if (!selectedSessionId) {
      setSessionDetail(null);
      return undefined;
    }

    let active = true;
    let timerId;

    const tick = async () => {
      if (!active) return;
      await Promise.all([
        loadSessionDetail(selectedSessionId, { silent: true }),
        loadSessions().catch(() => {})
      ]);
      if (active) {
        timerId = window.setTimeout(tick, POLL_MS);
      }
    };

    loadSessionDetail(selectedSessionId).catch(() => {});
    timerId = window.setTimeout(tick, POLL_MS);

    return () => {
      active = false;
      window.clearTimeout(timerId);
    };
  }, [selectedSessionId, loadSessionDetail, loadSessions]);

  async function handleCreate(event) {
    event.preventDefault();
    setError('');
    setPending(true);
    try {
      const result = await apiFetch('/quiz-sessions', {
        method: 'POST',
        body: JSON.stringify({
          quizId: Number(form.quizId),
          requireClientIp: form.requireClientIp
        })
      });
      await loadSessions();
      setSelectedSessionId(result.session.id);
      setSessionDetail({ session: result.session, attempts: [] });
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  async function handleClose(sessionId) {
    if (!window.confirm('Close this quiz session and grade all in-progress attempts?')) return;
    setError('');
    setPending(true);
    try {
      await apiFetch(`/quiz-sessions/${sessionId}/close`, { method: 'POST' });
      await loadSessions();
      if (selectedSessionId === sessionId) {
        await loadSessionDetail(sessionId);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  async function handleExport(sessionId) {
    setError('');
    try {
      await downloadCsv(`/quiz-sessions/${sessionId}/export.csv`, `quiz-grades-session-${sessionId}.csv`);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="card management-card" aria-labelledby="quiz-sessions-title">
      <h2 id="quiz-sessions-title">Quiz Sessions</h2>
      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {loading ? <p className="status status-loading" role="status">Loading quiz sessions...</p> : null}

      {!loading ? (
        <>
          <form className="inline-form" onSubmit={handleCreate}>
            <h3>Open a New Quiz Session</h3>
            {quizzes.length === 0 ? (
              <p className="subtitle">Create a quiz and add its questions in the Quizzes tab first.</p>
            ) : (
              <>
                <div className="inline-fields">
                  <div className="field">
                    <label htmlFor="quiz-session-quiz">Quiz</label>
                    <select
                      id="quiz-session-quiz"
                      className="ltr-input"
                      dir="ltr"
                      lang="en"
                      value={form.quizId}
                      onChange={(e) => setForm((c) => ({ ...c, quizId: e.target.value }))}
                      required
                    >
                      {quizzes.map((quiz) => (
                        <option key={quiz.id} value={String(quiz.id)} dir="ltr" lang="en">
                          {quiz.courseCode} — {quiz.title} ({quiz.questionCount} Q)
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="checkbox-row">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={form.requireClientIp}
                      onChange={(e) => setForm((c) => ({ ...c, requireClientIp: e.target.checked }))}
                    />
                    Lock device to client IP (default)
                  </label>
                </div>
                <div className="actions">
                  <button type="submit" className="button button-primary" disabled={pending || !form.quizId}>
                    {pending ? 'Opening...' : 'Open Quiz Session'}
                  </button>
                </div>
              </>
            )}
          </form>

          <div className="section-header">
            <h3>Quiz Session List</h3>
            <button type="button" className="button button-secondary button-small" onClick={() => loadSessions().catch((err) => setError(err.message))}>
              Refresh
            </button>
          </div>

          {sessions.length === 0 ? <p className="subtitle">No quiz sessions yet.</p> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Quiz</th>
                    <th>Course</th>
                    <th>Duration (min)</th>
                    <th>Status</th>
                    <th>IP Lock</th>
                    <th>Attempts</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((session) => (
                    <tr key={session.id}>
                      <td dir="ltr" lang="en" className="ltr-cell inline-code">{session.code}</td>
                      <td dir="ltr" lang="en" className="ltr-cell">{session.quizTitle}</td>
                      <td dir="ltr" lang="en" className="ltr-cell">{session.courseCode}</td>
                      <td dir="ltr" lang="en" className="ltr-cell">{session.durationMinutes}</td>
                      <td>{session.status === 'open' ? <span className="badge badge-open">Open</span> : <span className="badge badge-closed">Closed</span>}</td>
                      <td>{session.requireClientIp ? 'Enabled' : 'Disabled'}</td>
                      <td dir="ltr" lang="en" className="ltr-cell">{session.attemptCount}</td>
                      <td className="actions-cell">
                        <button type="button" className="button button-secondary button-small" onClick={() => setSelectedSessionId(session.id)}>View</button>
                        <button type="button" className="button button-secondary button-small" onClick={() => handleExport(session.id)}>Export CSV</button>
                        {session.status === 'open' ? (
                          <button type="button" className="button button-danger button-small" onClick={() => handleClose(session.id)} disabled={pending}>Close</button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {selectedSessionId ? (
            <div className="detail-card spaced">
              <div className="section-header">
                <h3>
                  Attempt Results
                  {sessionDetail?.session ? (
                    <span dir="ltr" lang="en" className="inline-code"> ({sessionDetail.session.code})</span>
                  ) : null}
                </h3>
                <button type="button" className="button button-secondary button-small" onClick={() => loadSessionDetail(selectedSessionId).catch((err) => setDetailError(err.message))}>
                  Refresh Now
                </button>
              </div>
              {detailError ? <p className="alert alert-error" role="alert">{detailError}</p> : null}
              {detailLoading && !sessionDetail ? <p className="status status-loading" role="status">Loading results...</p> : null}
              {sessionDetail ? (
                <>
                  <p className="subtitle">
                    Status: {sessionDetail.session.status === 'open' ? 'Open' : 'Closed'}
                    {' — '}
                    Attempts: <span dir="ltr" lang="en">{sessionDetail.attempts.length}</span>
                    {' — '}
                    In progress: <span dir="ltr" lang="en">{sessionDetail.session.inProgressCount}</span>
                    {sessionDetail.session.status === 'open' ? ' — refreshes automatically every 4 seconds.' : ''}
                  </p>
                  {sessionDetail.attempts.length === 0 ? <p className="subtitle">No attempts yet.</p> : (
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Student ID</th>
                            <th>Name</th>
                            <th>Status</th>
                            <th>Points</th>
                            <th>Started at</th>
                            <th>Submitted at</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sessionDetail.attempts.map((attempt) => (
                            <tr key={attempt.id}>
                              <td dir="ltr" lang="en" className="ltr-cell">{attempt.studentId}</td>
                              <td>{attempt.studentName}</td>
                              <td>{attemptStatusLabel(attempt.status)}</td>
                              <td dir="ltr" lang="en" className="ltr-cell">
                                {attempt.scoreEarned === null || attempt.scoreTotal === null
                                  ? '—'
                                  : `${attempt.scoreEarned} / ${attempt.scoreTotal}`}
                              </td>
                              <td dir="ltr" lang="en" className="ltr-cell">{formatTimestamp(attempt.startedAt)}</td>
                              <td dir="ltr" lang="en" className="ltr-cell">{formatTimestamp(attempt.submittedAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
