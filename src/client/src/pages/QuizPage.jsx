import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildAnswersPayload,
  clampQuestionIndex,
  extractAnswers,
  formatTimer,
  getAnsweredCount,
  getNavigatorItems,
  getPrevNextState,
  getUnansweredIndexes,
  isTimerLow
} from '../utils/exam.js';

export default function QuizPage({ navigate }) {
  const [form, setForm] = useState({ code: '', studentId: '' });
  const [attempt, setAttempt] = useState(null);
  const [answers, setAnswers] = useState({});
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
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
          throw new Error(data?.error || 'Could not submit the quiz. Try again.');
        }
        setResult(data.result);
        setAttempt(null);
        setShowSubmitModal(false);
        setSaveState('');
      } catch (err) {
        setError(err.message || 'Could not connect to the server. Try again.');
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
    setSaveState('Saving...');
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
            setError(data?.error || 'Attempt has ended.');
            await finishAttempt('timer');
            return;
          }
          throw new Error(data?.error || 'Could not save answers.');
        }
        if (typeof data.remainingSeconds === 'number') {
          setRemainingSeconds(data.remainingSeconds);
        }
        setSaveState('Answers saved');
      } catch (err) {
        setSaveState('Save failed');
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
        throw new Error(data?.error || 'Could not join the quiz.');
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
      setCurrentIndex(0);
      setShowSubmitModal(false);
      setSaveState('Answers saved');
    } catch (err) {
      setError(err.message || 'Could not connect to the server. Try again.');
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

  function goToIndex(index) {
    if (!attempt) return;
    setCurrentIndex(clampQuestionIndex(index, attempt.questions.length));
  }

  function openSubmitModal() {
    if (pending) return;
    setShowSubmitModal(true);
  }

  function jumpToQuestion(index) {
    goToIndex(index);
    setShowSubmitModal(false);
  }

  const questions = attempt?.questions ?? [];
  const safeIndex = clampQuestionIndex(currentIndex, questions.length);
  const currentQuestion = attempt ? questions[safeIndex] : null;
  const navigatorItems = attempt ? getNavigatorItems(questions, answers, safeIndex) : [];
  const answeredCount = attempt ? getAnsweredCount(questions, answers) : 0;
  const unansweredIndexes = attempt ? getUnansweredIndexes(questions, answers) : [];
  const { canPrev, canNext } = getPrevNextState(safeIndex, questions.length, pending);

  return (
    <main className={`shell${attempt ? ' exam-shell' : ''}`}>
      <section
        className={`card ${attempt ? 'card-exam' : 'quiz-card'}`}
        aria-labelledby="quiz-title"
      >
        {error ? <p className="alert alert-error" role="alert">{error}</p> : null}

        {result ? (
          <div className="alert alert-success" role="status">
            <h1 id="quiz-title" className="success-title">Quiz graded.</h1>
            <p className="quiz-score" dir="ltr" lang="en">
              {result.scoreEarned} / {result.scoreTotal}
            </p>
          </div>
        ) : null}

        {!attempt && !result ? (
          <>
            <h1 id="quiz-title">Take a Quiz</h1>
            <p className="subtitle">
              Enter the quiz code and your Student ID to start or resume your attempt.
            </p>
            <form onSubmit={handleJoin}>
              <div className="field">
                <label htmlFor="quiz-code">Quiz code</label>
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
                <label htmlFor="quiz-student-id">Student ID</label>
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
                  {pending ? 'Loading...' : 'Start / Resume Quiz'}
                </button>
                <a href="/" className="button button-secondary" onClick={handleHomeClick}>
                  Back to Home
                </a>
              </div>
            </form>
          </>
        ) : null}

        {attempt && currentQuestion ? (
          <div className="exam-container">
            <header className="exam-topbar">
              <div className="exam-topbar-info">
                <h1 id="quiz-title" className="exam-title" dir="ltr" lang="en">
                  {attempt.quizTitle}
                </h1>
                <p className="exam-meta">
                  Course: <span dir="ltr" lang="en">{attempt.courseCode}</span>
                  {' — '}
                  <span className="exam-save-state">{saveState}</span>
                </p>
              </div>
              <div
                className={`quiz-timer${isTimerLow(remainingSeconds) ? ' quiz-timer-low' : ''}`}
                dir="ltr"
                lang="en"
                role="timer"
                aria-label="Time remaining"
              >
                {formatTimer(remainingSeconds)}
              </div>
            </header>

            <form className="exam-form" onSubmit={(event) => event.preventDefault()}>
              <div className="exam-layout">
                <aside className="exam-sidebar" aria-label="Exam navigation">
                  <nav aria-label="Question navigator">
                    <h2 className="exam-sidebar-title">Questions</h2>
                    <div className="navigator-grid">
                      {navigatorItems.map((item) => {
                        const classes = ['navigator-btn'];
                        if (item.answered) classes.push('is-answered');
                        if (item.isCurrent) classes.push('is-current');
                        return (
                          <button
                            key={item.index}
                            type="button"
                            className={classes.join(' ')}
                            aria-current={item.isCurrent ? 'step' : undefined}
                            aria-label={`Question ${item.number} (${item.answered ? 'answered' : 'unanswered'})`}
                            onClick={() => goToIndex(item.index)}
                            disabled={pending}
                          >
                            {item.number}
                          </button>
                        );
                      })}
                    </div>
                    <ul className="navigator-legend" aria-label="Navigator legend">
                      <li><span className="legend-swatch legend-current" aria-hidden="true" /> Current</li>
                      <li><span className="legend-swatch legend-answered" aria-hidden="true" /> Answered</li>
                      <li><span className="legend-swatch legend-unanswered" aria-hidden="true" /> Unanswered</li>
                    </ul>
                  </nav>
                  <div className="exam-sidebar-footer">
                    <button
                      type="button"
                      className="button button-primary button-full"
                      onClick={openSubmitModal}
                      disabled={pending}
                    >
                      Submit Exam
                    </button>
                  </div>
                </aside>

                <div className="exam-question-area">
                  <div className="question-card exam-question-card" dir="ltr" lang="en">
                    <div className="exam-question-header">
                      <h2>
                        Question {safeIndex + 1} of {questions.length}
                      </h2>
                      <span className="exam-points">{currentQuestion.points} pt</span>
                    </div>
                    <p className="question-text">{currentQuestion.text}</p>
                    {currentQuestion.type === 'mcq' ? (
                      <ul className="option-list exam-options">
                        {currentQuestion.options.map((option) => {
                          const selected = answers[currentQuestion.id] ?? {};
                          const isSelected = selected.selectedOptionId === option.id;
                          return (
                            <li key={option.id}>
                              <label className={`exam-option${isSelected ? ' is-selected' : ''}`}>
                                <input
                                  type="radio"
                                  name={`question-${currentQuestion.id}`}
                                  checked={isSelected}
                                  onChange={() =>
                                    setAnswer(currentQuestion, { selectedOptionId: option.id })
                                  }
                                />
                                <span>{option.text}</span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <ul className="option-list exam-options">
                        {[true, false].map((value) => {
                          const selected = answers[currentQuestion.id] ?? {};
                          const isSelected = selected.selectedBool === value;
                          return (
                            <li key={String(value)}>
                              <label className={`exam-option${isSelected ? ' is-selected' : ''}`}>
                                <input
                                  type="radio"
                                  name={`question-${currentQuestion.id}`}
                                  checked={isSelected}
                                  onChange={() => setAnswer(currentQuestion, { selectedBool: value })}
                                />
                                <span>{value ? 'True' : 'False'}</span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  <div className="exam-controls">
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => goToIndex(safeIndex - 1)}
                      disabled={!canPrev}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => goToIndex(safeIndex + 1)}
                      disabled={!canNext}
                    >
                      Next
                    </button>
                    {safeIndex === questions.length - 1 ? (
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={openSubmitModal}
                        disabled={pending}
                      >
                        Submit Exam
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </form>

            {showSubmitModal ? (
              <div
                className="modal-backdrop"
                onClick={() => {
                  if (!pending) setShowSubmitModal(false);
                }}
              >
                <div
                  className="modal-panel"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="submit-modal-title"
                  onClick={(event) => event.stopPropagation()}
                >
                  <h2 id="submit-modal-title">Submit exam?</h2>
                  <p className="modal-summary">
                    Answered: <strong>{answeredCount} / {questions.length}</strong>
                  </p>
                  <p className="modal-summary">
                    Unanswered: <strong>{unansweredIndexes.length}</strong>
                  </p>
                  {unansweredIndexes.length > 0 ? (
                    <div className="unanswered-jump">
                      <p className="hint">Jump to an unanswered question:</p>
                      <div className="unanswered-jump-grid">
                        {unansweredIndexes.map((index) => (
                          <button
                            key={index}
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => jumpToQuestion(index)}
                          >
                            Question {index + 1}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="modal-all-answered">All questions are answered.</p>
                  )}
                  <div className="actions modal-actions">
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => setShowSubmitModal(false)}
                      disabled={pending}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => finishAttempt('submit')}
                      disabled={pending}
                    >
                      {pending ? 'Submitting...' : 'Confirm Submit'}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
    </main>
  );
}

function responseUnavailable(error) {
  return error instanceof TypeError;
}
