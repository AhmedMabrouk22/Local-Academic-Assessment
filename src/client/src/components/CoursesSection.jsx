import { useCallback, useEffect, useState } from 'react';

export default function CoursesSection({ apiFetch }) {
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [courseForm, setCourseForm] = useState({ code: '', name: '' });
  const [courseEdit, setCourseEdit] = useState(null);
  const [groupForms, setGroupForms] = useState({});
  const [groupEdit, setGroupEdit] = useState(null);

  const refresh = useCallback(async () => {
    const data = await apiFetch('/courses');
    setCourses(data.courses);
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

  function handleAddCourse(event) {
    event.preventDefault();
    runAction(async () => {
      await apiFetch('/courses', {
        method: 'POST',
        body: JSON.stringify(courseForm)
      });
      setCourseForm({ code: '', name: '' });
    });
  }

  function handleSaveCourse(event, courseId) {
    event.preventDefault();
    runAction(async () => {
      await apiFetch(`/courses/${courseId}`, {
        method: 'PUT',
        body: JSON.stringify({ code: courseEdit.code, name: courseEdit.name })
      });
      setCourseEdit(null);
    });
  }

  function handleAddGroup(event, courseId) {
    event.preventDefault();
    const form = groupForms[courseId] ?? { code: '', name: '' };
    runAction(async () => {
      await apiFetch(`/courses/${courseId}/groups`, {
        method: 'POST',
        body: JSON.stringify(form)
      });
      setGroupForms((current) => ({ ...current, [courseId]: { code: '', name: '' } }));
    });
  }

  function handleSaveGroup(event, groupId) {
    event.preventDefault();
    runAction(async () => {
      await apiFetch(`/groups/${groupId}`, {
        method: 'PUT',
        body: JSON.stringify({ code: groupEdit.code, name: groupEdit.name })
      });
      setGroupEdit(null);
    });
  }

  function setGroupFormField(courseId, field, value) {
    setGroupForms((current) => ({
      ...current,
      [courseId]: { ...(current[courseId] ?? { code: '', name: '' }), [field]: value }
    }));
  }

  return (
    <section className="card management-card" aria-labelledby="courses-title">
      <h2 id="courses-title">Courses & Groups</h2>
      {error ? (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      ) : null}

      <form className="inline-form" onSubmit={handleAddCourse}>
        <h3>Add Course</h3>
        <div className="inline-fields">
          <div className="field">
            <label htmlFor="course-code">Course code</label>
            <input
              id="course-code"
              className="ltr-input"
              dir="ltr"
              lang="en"
              value={courseForm.code}
              maxLength={32}
              required
              onChange={(e) => setCourseForm((f) => ({ ...f, code: e.target.value }))}
            />
          </div>
          <div className="field">
            <label htmlFor="course-name">Course name (English)</label>
            <input
              id="course-name"
              className="ltr-input"
              dir="ltr"
              lang="en"
              value={courseForm.name}
              maxLength={120}
              required
              onChange={(e) => setCourseForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>
          <button type="submit" className="button button-primary" disabled={pending}>
            Add Course
          </button>
        </div>
      </form>

      {loading ? (
        <p className="status status-loading" role="status">
          Loading courses...
        </p>
      ) : null}

      {!loading && courses.length === 0 ? (
        <p className="subtitle">No courses yet. Add a course to get started.</p>
      ) : null}

      <div className="stack">
        {courses.map((course) => {
          const groupForm = groupForms[course.id] ?? { code: '', name: '' };
          return (
            <section key={course.id} className="course-card" aria-label={`Course ${course.code}`}>
              {courseEdit?.id === course.id ? (
                <form className="inline-form" onSubmit={(e) => handleSaveCourse(e, course.id)}>
                  <div className="inline-fields">
                    <div className="field">
                      <label htmlFor={`course-code-${course.id}`}>Course code</label>
                      <input
                        id={`course-code-${course.id}`}
                        className="ltr-input"
                        dir="ltr"
                        lang="en"
                        value={courseEdit.code}
                        maxLength={32}
                        required
                        onChange={(e) => setCourseEdit((c) => ({ ...c, code: e.target.value }))}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`course-name-${course.id}`}>Course name</label>
                      <input
                        id={`course-name-${course.id}`}
                        className="ltr-input"
                        dir="ltr"
                        lang="en"
                        value={courseEdit.name}
                        maxLength={120}
                        required
                        onChange={(e) => setCourseEdit((c) => ({ ...c, name: e.target.value }))}
                      />
                    </div>
                    <button type="submit" className="button button-primary" disabled={pending}>
                      Save
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => setCourseEdit(null)}
                      disabled={pending}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="section-header">
                  <h3>
                    <span className="ltr" dir="ltr" lang="en">
                      {course.code} — {course.name}
                    </span>
                  </h3>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setCourseEdit({ id: course.id, code: course.code, name: course.name })}
                    disabled={pending}
                  >
                    Edit
                  </button>
                </div>
              )}

              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Group code</th>
                      <th>Group name (English)</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {course.groups.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="muted">
                          No groups in this course.
                        </td>
                      </tr>
                    ) : null}
                    {course.groups.map((group) =>
                      groupEdit?.id === group.id ? (
                        <tr key={group.id}>
                          <td>
                            <input
                              className="ltr-input"
                              dir="ltr"
                              lang="en"
                              aria-label="Group code"
                              value={groupEdit.code}
                              maxLength={32}
                              required
                              onChange={(e) => setGroupEdit((g) => ({ ...g, code: e.target.value }))}
                            />
                          </td>
                          <td>
                            <input
                              className="ltr-input"
                              dir="ltr"
                              lang="en"
                              aria-label="Group name"
                              value={groupEdit.name}
                              maxLength={120}
                              required
                              onChange={(e) => setGroupEdit((g) => ({ ...g, name: e.target.value }))}
                            />
                          </td>
                          <td>
                            <div className="row-actions">
                              <button
                                type="button"
                                className="button button-primary button-small"
                                onClick={(e) => handleSaveGroup(e, group.id)}
                                disabled={pending}
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                onClick={() => setGroupEdit(null)}
                                disabled={pending}
                              >
                                Cancel
                              </button>
                            </div>
                          </td>
                        </tr>
                      ) : (
                        <tr key={group.id}>
                          <td>
                            <span className="ltr" dir="ltr" lang="en">
                              {group.code}
                            </span>
                          </td>
                          <td>
                            <span className="ltr" dir="ltr" lang="en">
                              {group.name}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              onClick={() =>
                                setGroupEdit({ id: group.id, code: group.code, name: group.name })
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

              <form className="inline-form" onSubmit={(e) => handleAddGroup(e, course.id)}>
                <div className="inline-fields">
                  <div className="field">
                    <label htmlFor={`group-code-${course.id}`}>Group code</label>
                    <input
                      id={`group-code-${course.id}`}
                      className="ltr-input"
                      dir="ltr"
                      lang="en"
                      value={groupForm.code}
                      maxLength={32}
                      required
                      onChange={(e) => setGroupFormField(course.id, 'code', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`group-name-${course.id}`}>Group name (English)</label>
                    <input
                      id={`group-name-${course.id}`}
                      className="ltr-input"
                      dir="ltr"
                      lang="en"
                      value={groupForm.name}
                      maxLength={120}
                      required
                      onChange={(e) => setGroupFormField(course.id, 'name', e.target.value)}
                    />
                  </div>
                  <button type="submit" className="button button-primary" disabled={pending}>
                    Add Group
                  </button>
                </div>
              </form>
            </section>
          );
        })}
      </div>
    </section>
  );
}
