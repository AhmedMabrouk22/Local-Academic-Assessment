import { useCallback, useEffect, useState } from 'react';
import { CsvImportControl } from './CsvControls.jsx';

const QUESTION_COLUMNS = 'type,text,points,option_1,option_2,option_3,option_4,option_5,option_6,correct_option';

function emptyMcqOptions() {
  return [
    { text: '', isCorrect: true },
    { text: '', isCorrect: false }
  ];
}

function emptyQuestionForm() {
  return {
    type: 'mcq',
    text: '',
    points: '1',
    correctBool: true,
    options: emptyMcqOptions()
  };
}

function questionToForm(question) {
  if (question.type === 'true_false') {
    return {
      type: 'true_false',
      text: question.text,
      points: String(question.points),
      correctBool: question.correctBool,
      options: emptyMcqOptions()
    };
  }
  return {
    type: 'mcq',
    text: question.text,
    points: String(question.points),
    correctBool: true,
    options: question.options.map((option) => ({ text: option.text, isCorrect: option.isCorrect }))
  };
}

export default function QuizzesSection({ apiFetch }) {
  const [courses, setCourses] = useState([]);
  const [quizzes, setQuizzes] = useState([]);
  const [selectedQuizId, setSelectedQuizId] = useState(null);
  const [quizDetail, setQuizDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [pending, setPending] = useState(false);
  const [createForm, setCreateForm] = useState({ courseId: '', title: '', durationMinutes: '10' });
  const [quizEdit, setQuizEdit] = useState(null);
  const [questionForm, setQuestionForm] = useState(emptyQuestionForm());
  const [editingQuestionId, setEditingQuestionId] = useState(null);

  const loadCourses = useCallback(async () => {
    const result = await apiFetch('/courses');
    setCourses(result.courses);
    setCreateForm((current) => {
      const course = result.courses.find((c) => String(c.id) === String(current.courseId)) || result.courses[0];
      return { ...current, courseId: course ? String(course.id) : '' };
    });
  }, [apiFetch]);

  const loadQuizzes = useCallback(async () => {
    const result = await apiFetch('/quizzes');
    setQuizzes(result.quizzes);
  }, [apiFetch]);

  const loadQuizDetail = useCallback(async (quizId) => {
    setDetailLoading(true);
    try {
      const result = await apiFetch(`/quizzes/${quizId}`);
      setQuizDetail(result.quiz);
      setDetailError('');
    } catch (err) {
      setDetailError(err.message);
    } finally {
      setDetailLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    let active = true;
    Promise.all([loadCourses(), loadQuizzes()])
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadCourses, loadQuizzes]);

  useEffect(() => {
    if (!selectedQuizId) {
      setQuizDetail(null);
      setEditingQuestionId(null);
      setQuestionForm(emptyQuestionForm());
      return;
    }
    loadQuizDetail(selectedQuizId).catch(() => {});
  }, [selectedQuizId, loadQuizDetail]);

  async function handleCreateQuiz(event) {
    event.preventDefault();
    setError('');
    setPending(true);
    try {
      const result = await apiFetch('/quizzes', {
        method: 'POST',
        body: JSON.stringify({
          courseId: Number(createForm.courseId),
          title: createForm.title,
          durationMinutes: Number(createForm.durationMinutes)
        })
      });
      setCreateForm((current) => ({ ...current, title: '', durationMinutes: '10' }));
      await loadQuizzes();
      setSelectedQuizId(result.quiz.id);
      setQuizDetail(result.quiz);
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  async function handleSaveQuiz(event) {
    event.preventDefault();
    if (!quizEdit) return;
    setError('');
    setPending(true);
    try {
      await apiFetch(`/quizzes/${quizEdit.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: quizEdit.title,
          durationMinutes: Number(quizEdit.durationMinutes)
        })
      });
      setQuizEdit(null);
      await loadQuizzes();
      if (selectedQuizId === quizEdit.id) {
        await loadQuizDetail(quizEdit.id);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  async function handleDeleteQuiz(quizId) {
    if (!window.confirm('هل تريد حذف هذا الاختبار وجميع أسئلته؟')) return;
    setError('');
    setPending(true);
    try {
      await apiFetch(`/quizzes/${quizId}`, { method: 'DELETE' });
      if (selectedQuizId === quizId) {
        setSelectedQuizId(null);
        setQuizDetail(null);
      }
      await loadQuizzes();
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  function updateQuestionOption(index, patch) {
    setQuestionForm((current) => ({
      ...current,
      options: current.options.map((option, i) => (i === index ? { ...option, ...patch } : option))
    }));
  }

  function setCorrectOption(index) {
    setQuestionForm((current) => ({
      ...current,
      options: current.options.map((option, i) => ({ ...option, isCorrect: i === index }))
    }));
  }

  function addOption() {
    setQuestionForm((current) => {
      if (current.options.length >= 6) return current;
      return { ...current, options: [...current.options, { text: '', isCorrect: false }] };
    });
  }

  function removeOption(index) {
    setQuestionForm((current) => {
      if (current.options.length <= 2) return current;
      const next = current.options.filter((_, i) => i !== index);
      if (!next.some((o) => o.isCorrect)) {
        next[0] = { ...next[0], isCorrect: true };
      }
      return { ...current, options: next };
    });
  }

  async function handleSubmitQuestion(event) {
    event.preventDefault();
    if (!selectedQuizId) return;
    setDetailError('');
    setPending(true);
    try {
      const payload = {
        type: questionForm.type,
        text: questionForm.text,
        points: Number(questionForm.points)
      };
      if (questionForm.type === 'mcq') {
        payload.options = questionForm.options.map((option) => ({
          text: option.text,
          isCorrect: option.isCorrect
        }));
      } else {
        payload.correctBool = questionForm.correctBool;
      }

      if (editingQuestionId) {
        await apiFetch(`/questions/${editingQuestionId}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
      } else {
        await apiFetch(`/quizzes/${selectedQuizId}/questions`, {
          method: 'POST',
          body: JSON.stringify(payload)
        });
      }

      setEditingQuestionId(null);
      setQuestionForm(emptyQuestionForm());
      await loadQuizDetail(selectedQuizId);
      await loadQuizzes();
    } catch (err) {
      setDetailError(err.message);
    } finally {
      setPending(false);
    }
  }

  function startEditQuestion(question) {
    setEditingQuestionId(question.id);
    setQuestionForm(questionToForm(question));
    setDetailError('');
  }

  function cancelEditQuestion() {
    setEditingQuestionId(null);
    setQuestionForm(emptyQuestionForm());
  }

  async function handleDeleteQuestion(questionId) {
    if (!window.confirm('هل تريد حذف هذا السؤال؟')) return;
    setDetailError('');
    setPending(true);
    try {
      await apiFetch(`/questions/${questionId}`, { method: 'DELETE' });
      if (editingQuestionId === questionId) {
        cancelEditQuestion();
      }
      if (selectedQuizId) {
        await loadQuizDetail(selectedQuizId);
        await loadQuizzes();
      }
    } catch (err) {
      setDetailError(err.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card management-card" aria-labelledby="quizzes-title">
      <h2 id="quizzes-title">الاختبارات</h2>
      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {loading ? <p className="status status-loading" role="status">جاري تحميل الاختبارات...</p> : null}

      {!loading ? (
        <>
          <form className="inline-form" onSubmit={handleCreateQuiz}>
            <h3>إنشاء اختبار جديد</h3>
            {courses.length === 0 ? (
              <p className="subtitle">أضف مقررًا أولًا قبل إنشاء الاختبارات.</p>
            ) : (
              <div className="inline-fields">
                <div className="field">
                  <label htmlFor="quiz-course">المقرر</label>
                  <select
                    id="quiz-course"
                    className="ltr-input"
                    dir="ltr"
                    lang="en"
                    value={createForm.courseId}
                    onChange={(e) => setCreateForm((c) => ({ ...c, courseId: e.target.value }))}
                    required
                  >
                    {courses.map((course) => (
                      <option key={course.id} value={String(course.id)} dir="ltr" lang="en">
                        {course.code} — {course.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="quiz-title">عنوان الاختبار (بالإنجليزية)</label>
                  <input
                    id="quiz-title"
                    className="ltr-input"
                    dir="ltr"
                    lang="en"
                    value={createForm.title}
                    maxLength={120}
                    required
                    onChange={(e) => setCreateForm((c) => ({ ...c, title: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label htmlFor="quiz-duration">المدة (بالدقائق)</label>
                  <input
                    id="quiz-duration"
                    className="ltr-input"
                    dir="ltr"
                    lang="en"
                    type="number"
                    min="1"
                    max="300"
                    value={createForm.durationMinutes}
                    required
                    onChange={(e) => setCreateForm((c) => ({ ...c, durationMinutes: e.target.value }))}
                  />
                </div>
                <button type="submit" className="button button-primary" disabled={pending || !createForm.courseId}>
                  إنشاء اختبار
                </button>
              </div>
            )}
          </form>

          <div className="section-header">
            <h3>قائمة الاختبارات</h3>
            <button type="button" className="button button-secondary button-small" onClick={() => loadQuizzes().catch((err) => setError(err.message))}>
              تحديث
            </button>
          </div>

          {quizzes.length === 0 ? <p className="subtitle">لا توجد اختبارات بعد.</p> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>المقرر</th>
                    <th>عنوان الاختبار</th>
                    <th>المدة (دقائق)</th>
                    <th>عدد الأسئلة</th>
                    <th>إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {quizzes.map((quiz) => (
                    <tr key={quiz.id}>
                      <td dir="ltr" lang="en" className="ltr-cell">{quiz.courseCode}</td>
                      <td dir="ltr" lang="en" className="ltr-cell">{quiz.title}</td>
                      <td dir="ltr" lang="en" className="ltr-cell">{quiz.durationMinutes}</td>
                      <td dir="ltr" lang="en" className="ltr-cell">{quiz.questionCount}</td>
                      <td className="actions-cell">
                        <button type="button" className="button button-secondary button-small" onClick={() => { setSelectedQuizId(quiz.id); setQuizEdit(null); }}>فتح</button>
                        <button type="button" className="button button-secondary button-small" onClick={() => setQuizEdit({ id: quiz.id, title: quiz.title, durationMinutes: String(quiz.durationMinutes) })}>تعديل</button>
                        <button type="button" className="button button-danger button-small" onClick={() => handleDeleteQuiz(quiz.id)} disabled={pending}>حذف</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {quizEdit ? (
            <form className="inline-form spaced" onSubmit={handleSaveQuiz}>
              <h3>تعديل الاختبار</h3>
              <div className="inline-fields">
                <div className="field">
                  <label htmlFor="quiz-edit-title">عنوان الاختبار (بالإنجليزية)</label>
                  <input id="quiz-edit-title" className="ltr-input" dir="ltr" lang="en" value={quizEdit.title} maxLength={120} required onChange={(e) => setQuizEdit((c) => ({ ...c, title: e.target.value }))} />
                </div>
                <div className="field">
                  <label htmlFor="quiz-edit-duration">المدة (بالدقائق)</label>
                  <input id="quiz-edit-duration" className="ltr-input" dir="ltr" lang="en" type="number" min="1" max="300" value={quizEdit.durationMinutes} required onChange={(e) => setQuizEdit((c) => ({ ...c, durationMinutes: e.target.value }))} />
                </div>
                <button type="submit" className="button button-primary" disabled={pending}>حفظ</button>
                <button type="button" className="button button-secondary" onClick={() => setQuizEdit(null)} disabled={pending}>إلغاء</button>
              </div>
            </form>
          ) : null}

          {selectedQuizId ? (
            <div className="detail-card spaced">
              <div className="section-header">
                <h3>
                  أسئلة الاختبار
                  {quizDetail ? <span dir="ltr" lang="en" className="inline-code"> ({quizDetail.title})</span> : null}
                </h3>
                <button type="button" className="button button-secondary button-small" onClick={() => loadQuizDetail(selectedQuizId).catch((err) => setDetailError(err.message))}>
                  تحديث الآن
                </button>
              </div>
              {detailError ? <p className="alert alert-error" role="alert">{detailError}</p> : null}
              {detailLoading && !quizDetail ? <p className="status status-loading" role="status">جاري تحميل الاختبار...</p> : null}

              {quizDetail ? (
                <>
                  <p className="subtitle">
                    المقرر: <span dir="ltr" lang="en">{quizDetail.courseCode}</span>
                    {' — '}
                    المدة: <span dir="ltr" lang="en">{quizDetail.durationMinutes}</span> دقيقة
                    {' — '}
                    عدد الأسئلة: <span dir="ltr" lang="en">{quizDetail.questions.length}</span>
                  </p>

                  <CsvImportControl
                    apiFetch={apiFetch}
                    endpoint={`/quizzes/${selectedQuizId}/import-questions-csv`}
                    title="استيراد أسئلة الاختبار (يستبدل الأسئلة الحالية)"
                    columns={QUESTION_COLUMNS}
                    onSuccess={async () => {
                      await Promise.all([loadQuizDetail(selectedQuizId), loadQuizzes()]);
                    }}
                  />

                  {quizDetail.questions.length === 0 ? <p className="subtitle">لا توجد أسئلة بعد.</p> : (
                    <div className="stack">
                      {quizDetail.questions.map((question, index) => (
                        <div key={question.id} className="question-card">
                          <div className="section-header">
                            <h4>
                              <span dir="ltr" lang="en">Q{index + 1}</span>
                              {' — '}
                              {question.type === 'mcq' ? 'اختيار من متعدد' : 'صح / خطأ'}
                              {' — '}
                              <span dir="ltr" lang="en">{question.points}</span> درجة
                            </h4>
                            <div className="row-actions">
                              <button type="button" className="button button-secondary button-small" onClick={() => startEditQuestion(question)} disabled={pending}>تعديل</button>
                              <button type="button" className="button button-danger button-small" onClick={() => handleDeleteQuestion(question.id)} disabled={pending}>حذف</button>
                            </div>
                          </div>
                          <p dir="ltr" lang="en" className="question-text">{question.text}</p>
                          {question.type === 'true_false' ? (
                            <p className="subtitle">الإجابة الصحيحة: <span dir="ltr" lang="en" className="ltr">{question.correctBool ? 'True' : 'False'}</span></p>
                          ) : (
                            <ul className="option-list">
                              {question.options.map((option) => (
                                <li key={option.id} className={option.isCorrect ? 'option-correct' : undefined}>
                                  <span dir="ltr" lang="en">{option.text}</span>
                                  {option.isCorrect ? <span className="badge badge-open">الإجابة الصحيحة</span> : null}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  <form className="inline-form spaced" onSubmit={handleSubmitQuestion}>
                    <h3>{editingQuestionId ? 'تعديل السؤال' : 'إضافة سؤال'}</h3>
                    <div className="inline-fields">
                      <div className="field">
                        <label htmlFor="question-type">نوع السؤال</label>
                        <select id="question-type" value={questionForm.type} onChange={(e) => {
                          const type = e.target.value;
                          setQuestionForm((current) => ({
                            ...current,
                            type,
                            correctBool: true,
                            options: type === 'mcq' ? (current.options.length >= 2 ? current.options : emptyMcqOptions()) : current.options
                          }));
                        }}>
                          <option value="mcq">اختيار من متعدد (MCQ)</option>
                          <option value="true_false">صح / خطأ (True/False)</option>
                        </select>
                      </div>
                      <div className="field">
                        <label htmlFor="question-points">الدرجة</label>
                        <input id="question-points" className="ltr-input" dir="ltr" lang="en" type="number" min="1" max="100" value={questionForm.points} required onChange={(e) => setQuestionForm((c) => ({ ...c, points: e.target.value }))} />
                      </div>
                    </div>
                    <div className="field">
                      <label htmlFor="question-text">نص السؤال (بالإنجليزية)</label>
                      <textarea id="question-text" className="ltr-input" dir="ltr" lang="en" value={questionForm.text} maxLength={1000} required rows={3} onChange={(e) => setQuestionForm((c) => ({ ...c, text: e.target.value }))} />
                    </div>

                    {questionForm.type === 'true_false' ? (
                      <div className="field">
                        <label htmlFor="question-tf-answer">الإجابة الصحيحة</label>
                        <select id="question-tf-answer" className="ltr-input" dir="ltr" lang="en" value={questionForm.correctBool ? 'true' : 'false'} onChange={(e) => setQuestionForm((c) => ({ ...c, correctBool: e.target.value === 'true' }))}>
                          <option value="true">True</option>
                          <option value="false">False</option>
                        </select>
                      </div>
                    ) : (
                      <div className="options-editor">
                        <div className="section-header">
                          <h4>الخيارات (بالإنجليزية)</h4>
                          <button type="button" className="button button-secondary button-small" onClick={addOption} disabled={pending || questionForm.options.length >= 6}>إضافة خيار</button>
                        </div>
                        {questionForm.options.map((option, index) => (
                          <div key={index} className="option-row">
                            <label className="radio-label">
                              <input type="radio" name="correct-option" checked={option.isCorrect} onChange={() => setCorrectOption(index)} />
                              <span>صحيح</span>
                            </label>
                            <input
                              className="ltr-input option-input"
                              dir="ltr"
                              lang="en"
                              aria-label={`الخيار ${index + 1}`}
                              value={option.text}
                              maxLength={500}
                              required
                              onChange={(e) => updateQuestionOption(index, { text: e.target.value })}
                            />
                            <button type="button" className="button button-danger button-small" onClick={() => removeOption(index)} disabled={pending || questionForm.options.length <= 2}>حذف</button>
                          </div>
                        ))}
                        <p className="subtitle">اختر إجابة صحيحة واحدة. (2 إلى 6 خيارات)</p>
                      </div>
                    )}

                    <div className="actions">
                      <button type="submit" className="button button-primary" disabled={pending}>
                        {editingQuestionId ? 'حفظ تعديلات السؤال' : 'إضافة السؤال'}
                      </button>
                      {editingQuestionId ? (
                        <button type="button" className="button button-secondary" onClick={cancelEditQuestion} disabled={pending}>إلغاء التعديل</button>
                      ) : null}
                    </div>
                  </form>
                </>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
