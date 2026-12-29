import { useCallback, useEffect, useState } from 'react';
import { CsvImportControl } from './CsvControls.jsx';

const EMPTY_FORM = { studentId: '', name: '', email: '' };
const ROSTER_COLUMNS = 'student_id,name,email,course_code,group_code';

export default function StudentsSection({ apiFetch }) {
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [edit, setEdit] = useState(null);

  const refresh = useCallback(async () => {
    const data = await apiFetch('/students');
    setStudents(data.students);
  }, [apiFetch]);

  useEffect(() => {
    let active = true;
    refresh()
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refresh]);

  async function runAction(action) {
    setError('');
    setPending(true);
    try {
      await action();
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  function handleAddStudent(event) {
    event.preventDefault();
    runAction(async () => {
      await apiFetch('/students', { method: 'POST', body: JSON.stringify(form) });
      setForm(EMPTY_FORM);
    });
  }

  function handleSaveStudent(event, originalStudentId) {
    event.preventDefault();
    runAction(async () => {
      await apiFetch(`/students/${encodeURIComponent(originalStudentId)}`, {
        method: 'PUT',
        body: JSON.stringify({
          studentId: edit.studentId,
          name: edit.name,
          email: edit.email
        })
      });
      setEdit(null);
    });
  }

  return (
    <section className="card management-card" aria-labelledby="students-title">
      <h2 id="students-title">سجل الطلاب</h2>
      {error ? (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      ) : null}

      <form className="inline-form" onSubmit={handleAddStudent}>
        <h3>إضافة طالب</h3>
        <div className="inline-fields">
          <div className="field">
            <label htmlFor="student-id">رقم الطالب</label>
            <input
              id="student-id"
              className="ltr-input"
              dir="ltr"
              lang="en"
              inputMode="numeric"
              pattern="[0-9]*"
              value={form.studentId}
              maxLength={32}
              required
              onChange={(e) => setForm((f) => ({ ...f, studentId: e.target.value }))}
            />
          </div>
          <div className="field">
            <label htmlFor="student-name">الاسم</label>
            <input
              id="student-name"
              value={form.name}
              maxLength={120}
              required
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>
          <div className="field">
            <label htmlFor="student-email">البريد الإلكتروني</label>
            <input
              id="student-email"
              type="email"
              className="ltr-input"
              dir="ltr"
              lang="en"
              value={form.email}
              maxLength={254}
              required
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            />
          </div>
          <button type="submit" className="button button-primary" disabled={pending}>
            إضافة طالب
          </button>
        </div>
      </form>

      <p className="hint">تغيير رقم الطالب يحدّث تسجيلاته في جميع المقررات.</p>

      <CsvImportControl
        apiFetch={apiFetch}
        endpoint="/students/import-csv"
        title="استيراد قائمة الطلاب والتسجيلات"
        columns={ROSTER_COLUMNS}
        onSuccess={refresh}
      />

      {loading ? (
        <p className="status status-loading" role="status">
          جاري تحميل الطلاب...
        </p>
      ) : null}

      {!loading && students.length === 0 ? (
        <p className="subtitle">لا يوجد طلاب بعد. أضف طالبًا للبدء.</p>
      ) : null}

      {students.length > 0 ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>الاسم</th>
                <th>رقم الطالب</th>
                <th>البريد الإلكتروني</th>
                <th>المقررات والمجموعات</th>
                <th>إجراء</th>
              </tr>
            </thead>
            <tbody>
              {students.map((student) =>
                edit?.originalStudentId === student.studentId ? (
                  <tr key={student.studentId}>
                    <td>
                      <input
                        aria-label="اسم الطالب"
                        value={edit.name}
                        maxLength={120}
                        required
                        onChange={(e) => setEdit((s) => ({ ...s, name: e.target.value }))}
                      />
                    </td>
                    <td>
                      <input
                        className="ltr-input"
                        dir="ltr"
                        lang="en"
                        aria-label="رقم الطالب"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={edit.studentId}
                        maxLength={32}
                        required
                        onChange={(e) => setEdit((s) => ({ ...s, studentId: e.target.value }))}
                      />
                    </td>
                    <td>
                      <input
                        className="ltr-input"
                        dir="ltr"
                        lang="en"
                        aria-label="البريد الإلكتروني"
                        type="email"
                        value={edit.email}
                        maxLength={254}
                        required
                        onChange={(e) => setEdit((s) => ({ ...s, email: e.target.value }))}
                      />
                    </td>
                    <td className="muted">تُحدَّث بعد الحفظ</td>
                    <td>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="button button-primary button-small"
                          onClick={(e) => handleSaveStudent(e, student.studentId)}
                          disabled={pending}
                        >
                          حفظ
                        </button>
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          onClick={() => setEdit(null)}
                          disabled={pending}
                        >
                          إلغاء
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr key={student.studentId}>
                    <td>{student.name}</td>
                    <td>
                      <span className="ltr" dir="ltr" lang="en">
                        {student.studentId}
                      </span>
                    </td>
                    <td>
                      <span className="ltr" dir="ltr" lang="en">
                        {student.email}
                      </span>
                    </td>
                    <td>
                      {student.enrollments.length === 0 ? (
                        <span className="muted">غير مسجّل</span>
                      ) : (
                        student.enrollments.map((enrollment) => (
                          <span
                            key={enrollment.courseId}
                            className="badge ltr"
                            dir="ltr"
                            lang="en"
                          >
                            {enrollment.courseCode}: {enrollment.groupCode}
                          </span>
                        ))
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        onClick={() =>
                          setEdit({
                            originalStudentId: student.studentId,
                            studentId: student.studentId,
                            name: student.name,
                            email: student.email
                          })
                        }
                        disabled={pending}
                      >
                        تعديل
                      </button>
                    </td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
