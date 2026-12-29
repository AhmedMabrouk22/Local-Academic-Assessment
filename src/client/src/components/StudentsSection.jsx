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
      <h2 id="students-title">Student Records</h2>
      {error ? (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      ) : null}

      <form className="inline-form" onSubmit={handleAddStudent}>
        <h3>Add Student</h3>
        <div className="inline-fields">
          <div className="field">
            <label htmlFor="student-id">Student ID</label>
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
            <label htmlFor="student-name">Name</label>
            <input
              id="student-name"
              value={form.name}
              maxLength={120}
              required
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>
          <div className="field">
            <label htmlFor="student-email">Email</label>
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
            Add Student
          </button>
        </div>
      </form>

      <p className="hint">Changing a Student ID updates their enrollments across all courses.</p>

      <CsvImportControl
        apiFetch={apiFetch}
        endpoint="/students/import-csv"
        title="Import student roster and enrollments"
        columns={ROSTER_COLUMNS}
        onSuccess={refresh}
      />

      {loading ? (
        <p className="status status-loading" role="status">
          Loading students...
        </p>
      ) : null}

      {!loading && students.length === 0 ? (
        <p className="subtitle">No students yet. Add a student to get started.</p>
      ) : null}

      {students.length > 0 ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Student ID</th>
                <th>Email</th>
                <th>Courses & Groups</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {students.map((student) =>
                edit?.originalStudentId === student.studentId ? (
                  <tr key={student.studentId}>
                    <td>
                      <input
                        aria-label="Student name"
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
                        aria-label="Student ID"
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
                        aria-label="Email"
                        type="email"
                        value={edit.email}
                        maxLength={254}
                        required
                        onChange={(e) => setEdit((s) => ({ ...s, email: e.target.value }))}
                      />
                    </td>
                    <td className="muted">Updated after saving</td>
                    <td>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="button button-primary button-small"
                          onClick={(e) => handleSaveStudent(e, student.studentId)}
                          disabled={pending}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          onClick={() => setEdit(null)}
                          disabled={pending}
                        >
                          Cancel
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
                        <span className="muted">Not enrolled</span>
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
                        Edit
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
