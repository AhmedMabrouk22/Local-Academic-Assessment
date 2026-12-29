import { useCallback, useEffect, useRef, useState } from 'react';

const PAGE_SIZE = 5;

function buildAnswersPayload(attempt, answers) {
  return attempt.questions.map((question) => {
    const selected = answers[question.id];
    if (question.type === 'mcq') {
      return {
        questionId: question.id,
        selectedOptionId: selected?.selectedOptionId ?? null
      };
    }
    return {
      questionId: question.id,
      selectedBool: selected?.selectedBool ?? null
    };
  });
}

function extractAnswers(attempt) {
  const result = {};
  for (const question of attempt.questions) {
    if (question.type === 'mcq') {
      result[question.id] = { selectedOptionId: question.selectedOptionId ?? null };
    } else {
      result[question.id] = { selectedBool: question.selectedBool ?? null };
    }
  }
  return result;
}

export default function QuizPage({ navigate }) {
  const [form, setForm] = useState({ code: '', studentId: '' });
  const [attempt, setAttempt] = useState(null);
  const [answers, setAnswers] = useState({});
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [page, setPage] = useState(0);
  const [result, setResult] = useState(null);
  const [pending, setPending] = useState(false);
  const [saveState, setSaveState] = useState('');
  const [error, setError] = useState('');
  const finishingRef = useRef(false);
  const answersRef = useRef({});
  const attemptRef = useRef(null);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    attemptRef.current = attempt;
  }, [attempt]);

  const finishAttempt = useCallback(
    async (reason = 'submit') => {
      const current = attemptRef.current;
      if (!current || finishingRef.current) return;
      finishingRef.current = true;
      setPending(true);
      setError('');
      try {
        const response = await fetch(`/api/quiz/attempts/${current.attemptId}/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ answers: buildAnswersPayload(current, answersRef.current) })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data?.error || 'تعذّر تسليم الاختبار. حاول مرة أخرى.');
        }
        setResult(data.result);
        setAttempt(null);
        setSaveState('');
      } catch (err) {
        setError(err.message || 'تعذّر الاتصال بالخادم. حاول مرة أخرى.');
        if (reason === 'timer') {
          finishingRef.current = false;
        }
      } finally {
        setPending(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!attempt || result) return undefined;
    if (remainingSeconds <= 0) {
      finishAttempt('timer');
      return undefined;
    }
    const timerId = window.setTimeout(() => {
      setRemainingSeconds((current) => Math.max(0, current - 1));
    }, 1000);
    return () => window.clearTimeout(timerId);
  }, [attempt, result, remainingSeconds, finishAttempt]);

  useEffect(() => {
    if (!attempt || result) return undefined;
    setSaveState('جاري الحفظ...');
    const timerId = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/quiz/attempts/${attempt.attemptId}/answers`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ answers: buildAnswersPayload(attempt, answersRef.current) })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          if (response.status === 409) {
            setError(data?.error || 'تم إنهاء المحاولة.');
            await finishAttempt('timer');
            return;
          }
          throw new Error(data?.error || 'تعذّر حفظ الإجابات.');
        }
        if (typeof data.remainingSeconds === 'number') {
          setRemainingSeconds(data.remainingSeconds);
        }
        setSaveState('تم حفظ الإجابات');
      } catch (err) {
        setSaveState('تعذّر الحفظ');
        if (responseUnavailable(err)) {
          return;
        }
        setError(err.message);
      }
    }, 700);
    return () => window.clearTimeout(timerId);
  }, [attempt, answers, result, finishAttempt]);

  async function handleJoin(event) {
    event.preventDefault();
    setPending(true);
    setError('');
    setResult(null);
    try {
      const response = await fetch('/api/quiz/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: form.code, studentId: form.studentId })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || 'تعذّر الانضمام إلى الاختبار.');
      }
      if (data.result) {
        setResult(data.result);
        setAttempt(null);
        return;
      }
      finishingRef.current = false;
      setAttempt(data.attempt);
      setAnswers(extractAnswers(data.attempt));
      setRemainingSeconds(data.attempt.remainingSeconds);
      setPage(0);
      setSaveState('تم حفظ الإجابات');
    } catch (err) {
      setError(err.message || 'تعذّر الاتصال بالخادم. حاول مرة أخرى.');
    } finally {
      setPending(false);
    }
  }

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

  function setAnswer(question, patch) {
    setAnswers((current) => ({
      ...current,
      [question.id]: { ...(current[question.id] ?? {}), ...patch }
    }));
  }

  const pageCount = attempt ? Math.ceil(attempt.questions.length / PAGE_SIZE) : 0;
  const visibleQuestions = attempt
    ? attempt.questions.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
    : [];

  return (
    <main className="shell">
      <section className="card quiz-card" aria-labelledby="quiz-title">
        <h1 id="quiz-title">أداء الاختبار</h1>
        <p className="subtitle">أدخل رمز جلسة الاختبار ورقم الطالب للبدء أو استئناف محاولتك.</p>
        {error ? <p className="alert alert-error" role="alert">{error}</p> : null}

        {result ? (
          <div className="alert alert-success" role="status">
            <p className="success-title">تم تصحيح الاختبار.</p>
            <p className="quiz-score" dir="ltr" lang="en">
              {result.scoreEarned} / {result.scoreTotal}
            </p>
          </div>
        ) : null}

        {!attempt && !result ? (
          <form onSubmit={handleJoin}>
            <div className="field">
              <label htmlFor="quiz-code">رمز الاختبار</label>
              <input
                id="quiz-code"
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
              <label htmlFor="quiz-student-id">رقم الطالب</label>
              <input
                id="quiz-student-id"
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
                {pending ? 'جاري التحميل...' : 'بدء / استئناف الاختبار'}
              </button>
              <a href="/" className="button button-secondary" onClick={handleHomeClick}>
                العودة للرئيسية
              </a>
            </div>
          </form>
        ) : null}

        {attempt ? (
          <div className="spaced">
            <div className="quiz-status-bar">
              <div>
                <p className="subtitle">
                  الاختبار: <span dir="ltr" lang="en">{attempt.quizTitle}</span>
                  {' — '}
                  المقرر: <span dir="ltr" lang="en">{attempt.courseCode}</span>
                </p>
                <p className="hint">{saveState}</p>
              </div>
              <div className="quiz-timer" dir="ltr" lang="en" role="timer" aria-label="الوقت المتبقي">
                {formatTimer(remainingSeconds)}
              </div>
            </div>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                finishAttempt('submit');
              }}
            >
              <div className="stack">
                {visibleQuestions.map((question) => {
                  const displayIndex = question.position + 1;
                  const selected = answers[question.id] ?? {};
                  return (
                    <div key={question.id} className="question-card" dir="ltr" lang="en">
                      <div className="section-header">
                        <h4>
                          Q{displayIndex} — {question.points} pt
                        </h4>
                      </div>
                      <p className="question-text">{question.text}</p>
                      {question.type === 'mcq' ? (
                        <ul className="option-list quiz-options">
                          {question.options.map((option) => (
                            <li key={option.id}>
                              <label className="radio-label">
                                <input
                                  type="radio"
                                  name={`question-${question.id}`}
                                  checked={selected.selectedOptionId === option.id}
                                  onChange={() => setAnswer(question, { selectedOptionId: option.id })}
                                />
                                <span>{option.text}</span>
                              </label>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <ul className="option-list quiz-options">
                          {[true, false].map((value) => (
                            <li key={String(value)}>
                              <label className="radio-label">
                                <input
                                  type="radio"
                                  name={`question-${question.id}`}
                                  checked={selected.selectedBool === value}
                                  onChange={() => setAnswer(question, { selectedBool: value })}
                                />
                                <span>{value ? 'True' : 'False'}</span>
                              </label>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>

              {pageCount > 1 ? (
                <div className="quiz-pagination">
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    disabled={page === 0 || pending}
                  >
                    السابق
                  </button>
                  <span dir="ltr" lang="en" className="inline-code">
                    {page + 1} / {pageCount}
                  </span>
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                    disabled={page >= pageCount - 1 || pending}
                  >
                    التالي
                  </button>
                </div>
              ) : null}

              <div className="actions">
                <button type="submit" className="button button-primary" disabled={pending}>
                  {pending ? 'جاري التسليم...' : 'تسليم الاختبار'}
                </button>
              </div>
            </form>
          </div>
        ) : null}
      </section>
    </main>
  );
}

function formatTimer(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function responseUnavailable(error) {
  return error instanceof TypeError;
}
