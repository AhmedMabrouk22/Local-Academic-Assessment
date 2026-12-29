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
  if (status === 'submitted') return 'تم التسليم';
  if (status === 'auto_submitted') return 'تصحيح تلقائي';
  return 'قيد الإجابة';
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
    if (!window.confirm('هل تريد إغلاق جلسة الاختبار وتصحيح جميع المحاولات الجارية؟')) return;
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
      <h2 id="quiz-sessions-title">جلسات الاختبار</h2>
      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {loading ? <p className="status status-loading" role="status">جاري تحميل جلسات الاختبار...</p> : null}

      {!loading ? (
        <>
          <form className="inline-form" onSubmit={handleCreate}>
            <h3>فتح جلسة اختبار جديدة</h3>
            {quizzes.length === 0 ? (
              <p className="subtitle">أنشئ اختبارًا وأضف أسئلته أولًا من تبويب الاختبارات.</p>
            ) : (
              <>
                <div className="inline-fields">
                  <div className="field">
                    <label htmlFor="quiz-session-quiz">الاختبار</label>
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
                    تقييد الجهاز بعنوان IP (افتراضي)
                  </label>
                </div>
                <div className="actions">
                  <button type="submit" className="button button-primary" disabled={pending || !form.quizId}>
                    {pending ? 'جاري الفتح...' : 'فتح جلسة اختبار'}
                  </button>
                </div>
              </>
            )}
          </form>

          <div className="section-header">
            <h3>قائمة جلسات الاختبار</h3>
            <button type="button" className="button button-secondary button-small" onClick={() => loadSessions().catch((err) => setError(err.message))}>
              تحديث
            </button>
          </div>

          {sessions.length === 0 ? <p className="subtitle">لا توجد جلسات اختبار بعد.</p> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>الرمز</th>
                    <th>الاختبار</th>
                    <th>المقرر</th>
                    <th>المدة (دقائق)</th>
                    <th>الحالة</th>
                    <th>قفل IP</th>
                    <th>المحاولات</th>
                    <th>إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((session) => (
                    <tr key={session.id}>
                      <td dir="ltr" lang="en" className="ltr-cell inline-code">{session.code}</td>
                      <td dir="ltr" lang="en" className="ltr-cell">{session.quizTitle}</td>
                      <td dir="ltr" lang="en" className="ltr-cell">{session.courseCode}</td>
                      <td dir="ltr" lang="en" className="ltr-cell">{session.durationMinutes}</td>
                      <td>{session.status === 'open' ? <span className="badge badge-open">مفتوحة</span> : <span className="badge badge-closed">مغلقة</span>}</td>
                      <td>{session.requireClientIp ? 'مفعّل' : 'غير مفعّل'}</td>
                      <td dir="ltr" lang="en" className="ltr-cell">{session.attemptCount}</td>
                      <td className="actions-cell">
                        <button type="button" className="button button-secondary button-small" onClick={() => setSelectedSessionId(session.id)}>عرض</button>
                        <button type="button" className="button button-secondary button-small" onClick={() => handleExport(session.id)}>تصدير CSV</button>
                        {session.status === 'open' ? (
                          <button type="button" className="button button-danger button-small" onClick={() => handleClose(session.id)} disabled={pending}>إغلاق</button>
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
                  نتائج المحاولات
                  {sessionDetail?.session ? (
                    <span dir="ltr" lang="en" className="inline-code"> ({sessionDetail.session.code})</span>
                  ) : null}
                </h3>
                <button type="button" className="button button-secondary button-small" onClick={() => loadSessionDetail(selectedSessionId).catch((err) => setDetailError(err.message))}>
                  تحديث الآن
                </button>
              </div>
              {detailError ? <p className="alert alert-error" role="alert">{detailError}</p> : null}
              {detailLoading && !sessionDetail ? <p className="status status-loading" role="status">جاري تحميل النتائج...</p> : null}
              {sessionDetail ? (
                <>
                  <p className="subtitle">
                    الحالة: {sessionDetail.session.status === 'open' ? 'مفتوحة' : 'مغلقة'}
                    {' — '}
                    المحاولات: <span dir="ltr" lang="en">{sessionDetail.attempts.length}</span>
                    {' — '}
                    قيد الإجابة: <span dir="ltr" lang="en">{sessionDetail.session.inProgressCount}</span>
                    {sessionDetail.session.status === 'open' ? ' — يتم التحديث تلقائيًا كل 4 ثوانٍ.' : ''}
                  </p>
                  {sessionDetail.attempts.length === 0 ? <p className="subtitle">لا توجد محاولات بعد.</p> : (
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>رقم الطالب</th>
                            <th>الاسم</th>
                            <th>الحالة</th>
                            <th>الدرجة</th>
                            <th>وقت البدء</th>
                            <th>وقت التسليم</th>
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
