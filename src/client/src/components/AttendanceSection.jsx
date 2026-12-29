import { useCallback, useEffect, useState } from 'react';
import { downloadCsv } from './CsvControls.jsx';

const POLL_MS = 4000;

function formatDateTime(value) {
  if (!value) return '—';
  const normalized = String(value).includes('T') ? String(value) : String(value).replace(' ', 'T') + 'Z';
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('ar-EG');
}

export default function AttendanceSection({ apiFetch }) {
  const [courses, setCourses] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [selectedSessionId, setSelectedSessionId] = useState(null);
  const [sessionDetail, setSessionDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState({
    courseId: '',
    groupId: '',
    allowCrossGroup: false,
    requireClientIp: true
  });

  const loadCourses = useCallback(async () => {
    const result = await apiFetch('/courses');
    setCourses(result.courses);
    setForm((current) => {
      const course = result.courses.find((c) => String(c.id) === String(current.courseId)) || result.courses[0];
      const group = course?.groups.find((g) => String(g.id) === String(current.groupId)) || course?.groups[0];
      return {
        ...current,
        courseId: course ? String(course.id) : '',
        groupId: group ? String(group.id) : ''
      };
    });
  }, [apiFetch]);

  const loadSessions = useCallback(async () => {
    const result = await apiFetch('/attendance-sessions');
    setSessions(result.sessions);
  }, [apiFetch]);

  const loadSessionDetail = useCallback(
    async (sessionId, { silent = false } = {}) => {
      if (!silent) setDetailLoading(true);
      try {
        const result = await apiFetch(`/attendance-sessions/${sessionId}`);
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
    Promise.all([loadCourses(), loadSessions()])
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadCourses, loadSessions]);

  useEffect(() => {
    if (!selectedSessionId) {
      setSessionDetail(null);
      return undefined;
    }

    let active = true;
    let timerId;

    const tick = async () => {
      if (!active) return;
      await loadSessionDetail(selectedSessionId, { silent: true });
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
  }, [selectedSessionId, loadSessionDetail]);

  const selectedCourse = courses.find((course) => String(course.id) === String(form.courseId));
  const groups = selectedCourse?.groups ?? [];

  function handleCourseChange(event) {
    const courseId = event.target.value;
    const course = courses.find((c) => String(c.id) === String(courseId));
    setForm((current) => ({
      ...current,
      courseId,
      groupId: course?.groups[0] ? String(course.groups[0].id) : ''
    }));
  }

  async function handleCreate(event) {
    event.preventDefault();
    setError('');
    setPending(true);
    try {
      const result = await apiFetch('/attendance-sessions', {
        method: 'POST',
        body: JSON.stringify({
          courseId: Number(form.courseId),
          groupId: Number(form.groupId),
          allowCrossGroup: form.allowCrossGroup,
          requireClientIp: form.requireClientIp
        })
      });
      await loadSessions();
      setSelectedSessionId(result.session.id);
      setSessionDetail({ session: result.session, checkins: [] });
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  async function handleClose(sessionId) {
    setError('');
    try {
      await apiFetch(`/attendance-sessions/${sessionId}/close`, { method: 'POST' });
      await loadSessions();
      if (selectedSessionId === sessionId) {
        await loadSessionDetail(sessionId);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleReopen(sessionId) {
    setError('');
    try {
      await apiFetch(`/attendance-sessions/${sessionId}/reopen`, { method: 'POST' });
      await loadSessions();
      if (selectedSessionId === sessionId) {
        await loadSessionDetail(sessionId);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleExport(sessionId) {
    setError('');
    try {
      await downloadCsv(`/attendance-sessions/${sessionId}/export.csv`, `attendance-session-${sessionId}.csv`);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="card management-card" aria-labelledby="attendance-title">
      <h2 id="attendance-title">الحضور</h2>
      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {loading ? <p className="status status-loading" role="status">جاري تحميل بيانات الحضور...</p> : null}

      {!loading ? (
        <>
          <form className="inline-form" onSubmit={handleCreate}>
            <h3>فتح جلسة حضور جديدة</h3>
            {courses.length === 0 ? (
              <p className="subtitle">أضف مقررًا ومجموعة أولًا.</p>
            ) : (
              <>
                <div className="inline-fields">
                  <div className="field">
                    <label htmlFor="attendance-course">المقرر</label>
                    <select id="attendance-course" className="ltr-input" dir="ltr" lang="en" value={form.courseId} onChange={handleCourseChange} required>
                      {courses.map((course) => (
                        <option key={course.id} value={String(course.id)} dir="ltr" lang="en">
                          {course.code} — {course.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="attendance-group">المجموعة</label>
                    <select id="attendance-group" className="ltr-input" dir="ltr" lang="en" value={form.groupId} onChange={(e) => setForm((c) => ({ ...c, groupId: e.target.value }))} required>
                      {groups.map((group) => (
                        <option key={group.id} value={String(group.id)} dir="ltr" lang="en">
                          {group.code} — {group.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="checkbox-row">
                  <label className="checkbox-label">
                    <input type="checkbox" checked={form.allowCrossGroup} onChange={(e) => setForm((c) => ({ ...c, allowCrossGroup: e.target.checked }))} />
                    السماح بالحضور من مجموعة أخرى في نفس المقرر
                  </label>
                  <label className="checkbox-label">
                    <input type="checkbox" checked={form.requireClientIp} onChange={(e) => setForm((c) => ({ ...c, requireClientIp: e.target.checked }))} />
                    تقييد الجهاز بعنوان IP (افتراضي)
                  </label>
                </div>
                <div className="actions">
                  <button type="submit" className="button button-primary" disabled={pending || !form.courseId || !form.groupId}>
                    {pending ? 'جاري الفتح...' : 'فتح جلسة حضور'}
                  </button>
                </div>
              </>
            )}
          </form>

          <div className="section-header">
            <h3>جلسات الحضور</h3>
            <button type="button" className="button button-secondary button-small" onClick={() => loadSessions().catch((err) => setError(err.message))}>
              تحديث
            </button>
          </div>

          {sessions.length === 0 ? <p className="subtitle">لا توجد جلسات حضور بعد.</p> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>الرمز</th>
                    <th>المقرر</th>
                    <th>المجموعة</th>
                    <th>الحالة</th>
                    <th>عبر المجموعات</th>
                    <th>قفل IP</th>
                    <th>عدد الحضور</th>
                    <th>إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((session) => (
                    <tr key={session.id}>
                      <td dir="ltr" lang="en" className="ltr-cell">{session.code}</td>
                      <td dir="ltr" lang="en" className="ltr-cell">{session.courseCode}</td>
                      <td dir="ltr" lang="en" className="ltr-cell">{session.groupCode}</td>
                      <td>{session.status === 'open' ? <span className="badge badge-open">مفتوحة</span> : <span className="badge badge-closed">مغلقة</span>}</td>
                      <td>{session.allowCrossGroup ? 'نعم' : 'لا'}</td>
                      <td>{session.requireClientIp ? 'مفعّل' : 'غير مفعّل'}</td>
                      <td dir="ltr" lang="en" className="ltr-cell">{session.checkinCount}</td>
                      <td className="actions-cell">
                        <button type="button" className="button button-secondary button-small" onClick={() => setSelectedSessionId(session.id)}>عرض</button>
                        <button type="button" className="button button-secondary button-small" onClick={() => handleExport(session.id)}>تصدير CSV</button>
                        {session.status === 'open' ? (
                          <button type="button" className="button button-danger button-small" onClick={() => handleClose(session.id)}>إغلاق</button>
                        ) : (
                          <button type="button" className="button button-primary button-small" onClick={() => handleReopen(session.id)}>إعادة فتح</button>
                        )}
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
                  سجل الحضور
                  {sessionDetail?.session ? (
                    <span dir="ltr" lang="en" className="inline-code"> ({sessionDetail.session.code})</span>
                  ) : null}
                </h3>
                <button type="button" className="button button-secondary button-small" onClick={() => loadSessionDetail(selectedSessionId).catch((err) => setDetailError(err.message))}>
                  تحديث الآن
                </button>
              </div>
              {detailError ? <p className="alert alert-error" role="alert">{detailError}</p> : null}
              {detailLoading && !sessionDetail ? <p className="status status-loading" role="status">جاري تحميل السجل...</p> : null}
              {sessionDetail ? (
                <>
                  <p className="subtitle">
                    الحالة: {sessionDetail.session.status === 'open' ? 'مفتوحة' : 'مغلقة'}
                    {' — '}
                    عدد الحضور: <span dir="ltr" lang="en">{sessionDetail.checkins.length}</span>
                    {sessionDetail.session.status === 'open' ? ' — يتم التحديث تلقائيًا كل 4 ثوانٍ.' : ''}
                  </p>
                  {sessionDetail.checkins.length === 0 ? <p className="subtitle">لا يوجد تسجيل حضور بعد.</p> : (
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>رقم الطالب</th>
                            <th>الاسم</th>
                            <th>المجموعة المسجلة</th>
                            <th>عبر مجموعة</th>
                            <th>وقت التسجيل</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sessionDetail.checkins.map((checkin) => (
                            <tr key={checkin.id}>
                              <td dir="ltr" lang="en" className="ltr-cell">{checkin.studentId}</td>
                              <td>{checkin.studentName}</td>
                              <td dir="ltr" lang="en" className="ltr-cell">{checkin.assignedGroupCode}</td>
                              <td>{checkin.isCrossGroup ? <span className="badge badge-warning">نعم</span> : 'لا'}</td>
                              <td dir="ltr" lang="en" className="ltr-cell">{formatDateTime(checkin.checkedInAt)}</td>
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
