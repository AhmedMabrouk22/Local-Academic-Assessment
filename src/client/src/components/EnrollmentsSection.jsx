import { useCallback, useEffect, useState } from 'react';

export default function EnrollmentsSection({ apiFetch }) {
  const [courses, setCourses] = useState([]);
  const [students, setStudents] = useState([]);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ studentId: '', groupId: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const loadCourseEnrollments = useCallback(
    async (courseId) => {
      const result = await apiFetch(`/courses/${courseId}/enrollments`);
      setData(result);
      setForm((current) => ({
        studentId: '',
        groupId: String(result.groups[0]?.id ?? '')
      }));
    },
    [apiFetch]
  );

  useEffect(() => {
    let active = true;
    Promise.all([apiFetch('/courses'), apiFetch('/students')])
      .then(([coursesResult, studentsResult]) => {
        if (!active) return;
        setCourses(coursesResult.courses);
        setStudents(studentsResult.students);
        const firstId = String(coursesResult.courses[0]?.id ?? '');
        setSelectedCourseId(firstId);
        if (firstId) {
          loadCourseEnrollments(firstId).catch((err) => {
            if (active) setError(err.message);
          });
        }
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiFetch, loadCourseEnrollments]);

  function handleCourseChange(event) {
    const courseId = event.target.value;
    setSelectedCourseId(courseId);
    setError('');
    if (courseId) {
      loadCourseEnrollments(courseId).catch((err) => setError(err.message));
    } else {
      setData(null);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!selectedCourseId) return;
    setError('');
    setPending(true);
    try {
      await apiFetch(`/courses/${selectedCourseId}/enrollments`, {
        method: 'PUT',
        body: JSON.stringify({ studentId: form.studentId, groupId: Number(form.groupId) })
      });
      await Promise.all([
        loadCourseEnrollments(selectedCourseId),
        apiFetch('/students').then((result) => setStudents(result.students))
      ]);
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card management-card" aria-labelledby="enrollments-title">
      <h2 id="enrollments-title">Student Group Enrollments</h2>
      {error ? (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="status status-loading" role="status">
          Loading data...
        </p>
      ) : null}

      {!loading && courses.length === 0 ? (
        <p className="subtitle">Add a course, groups, and students before assigning enrollments.</p>
      ) : null}

      {courses.length > 0 ? (
        <>
          <form className="inline-form" onSubmit={handleSubmit}>
            <div className="inline-fields">
              <div className="field">
                <label htmlFor="enrollment-course">Course</label>
                <select
                  id="enrollment-course"
                  dir="ltr"
                  lang="en"
                  className="ltr-input"
                  value={selectedCourseId}
                  onChange={handleCourseChange}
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
                <label htmlFor="enrollment-student">Student</label>
                <select
                  id="enrollment-student"
                  dir="auto"
                  value={form.studentId}
                  onChange={(e) => setForm((f) => ({ ...f, studentId: e.target.value }))}
                  required
                >
                  <option value="">Select a student</option>
                  {students.map((student) => (
                    <option key={student.studentId} value={student.studentId}>
                      {student.name} ({student.studentId})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="enrollment-group">Group</label>
                <select
                  id="enrollment-group"
                  className="ltr-input"
                  dir="ltr"
                  lang="en"
                  value={form.groupId}
                  onChange={(e) => setForm((f) => ({ ...f, groupId: e.target.value }))}
                  required
                >
                  {(data?.groups ?? []).map((group) => (
                    <option key={group.id} value={String(group.id)} dir="ltr" lang="en">
                      {group.code} — {group.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="button button-primary"
                disabled={pending || students.length === 0 || (data?.groups.length ?? 0) === 0}
              >
                Assign / Update Group
              </button>
            </div>
          </form>

          <p className="hint">Selecting an already enrolled student moves them to the selected group.</p>

          {data ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Student ID</th>
                    <th>Email</th>
                    <th>Assigned Group</th>
                  </tr>
                </thead>
                <tbody>
                  {data.enrollments.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="muted">
                        No students enrolled in this course.
                      </td>
                    </tr>
                  ) : null}
                  {data.enrollments.map((enrollment) => (
                    <tr key={enrollment.studentId}>
                      <td>{enrollment.studentName}</td>
                      <td>
                        <span className="ltr" dir="ltr" lang="en">
                          {enrollment.studentId}
                        </span>
                      </td>
                      <td>
                        <span className="ltr" dir="ltr" lang="en">
                          {enrollment.studentEmail}
                        </span>
                      </td>
                      <td>
                        <span className="ltr" dir="ltr" lang="en">
                          {enrollment.groupCode} — {enrollment.groupName}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
