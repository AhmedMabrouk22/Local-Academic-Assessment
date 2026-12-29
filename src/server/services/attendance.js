import { randomBytes, randomInt, createHash } from 'node:crypto';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
const STUDENT_ID_PATTERN = /^[0-9]{1,32}$/;
const MAX_GENERATION_ATTEMPTS = 10;

export const DEVICE_COOKIE_NAME = 'laa_device';
export const DEVICE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;
export const DEVICE_TOKEN_BYTES = 32;

export const ERRORS = Object.freeze({
  invalidBody: 'Request body must be a valid object.',
  invalidId: 'Invalid ID.',
  invalidCode: 'Invalid code.',
  invalidStudentId: 'Student ID must contain digits only.',
  invalidBoolean: 'Invalid value.',
  courseNotFound: 'Course not found.',
  groupNotFound: 'Group not found.',
  groupCourseMismatch: 'Group does not belong to this course.',
  sessionNotFound: 'Attendance session not found.',
  sessionCodeNotFound: 'Invalid attendance session code.',
  sessionClosed: 'Attendance session is closed.',
  sessionAlreadyOpen: 'An attendance session is already open.',
  studentNotFound: 'Student not found.',
  studentNotEnrolled: 'Student is not enrolled in this course.',
  crossGroupNotAllowed: 'Attendance from another group is not allowed for this session.',
  alreadyCheckedIn: 'This student has already checked in to this session.',
  deviceAlreadyUsed: 'This device has already been used to check in to this session.',
  ipAlreadyUsed: 'This IP address has already been used to check in to this session.',
  couldNotGenerateCode: 'Could not generate a unique session code. Try again.'
});

export class AttendanceError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'AttendanceError';
    this.status = status;
    this.expose = true;
  }
}

function badRequest(message) {
  return new AttendanceError(400, message);
}

function notFound(message) {
  return new AttendanceError(404, message);
}

function conflict(message) {
  return new AttendanceError(409, message);
}

function runInTransaction(db, fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Preserve the original error.
    }
    throw error;
  }
}

function requireObject(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest(ERRORS.invalidBody);
  }
  return body;
}

function parsePositiveIntParam(raw) {
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw)) {
    throw badRequest(ERRORS.invalidId);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw badRequest(ERRORS.invalidId);
  }
  return value;
}

function parsePositiveIntField(value) {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw badRequest(ERRORS.invalidId);
    }
    return value;
  }
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed)) {
      return parsed;
    }
  }
  throw badRequest(ERRORS.invalidId);
}

function validateBoolean(value, fieldName = ERRORS.invalidBoolean) {
  if (typeof value !== 'boolean') {
    throw badRequest(fieldName);
  }
  return value;
}

function validateStudentId(value) {
  if (typeof value !== 'string') {
    throw badRequest(ERRORS.invalidStudentId);
  }
  const studentId = value.trim();
  if (!STUDENT_ID_PATTERN.test(studentId)) {
    throw badRequest(ERRORS.invalidStudentId);
  }
  return studentId;
}

function validateSessionCode(value) {
  if (typeof value !== 'string') {
    throw badRequest(ERRORS.invalidCode);
  }
  const code = value.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,32}$/.test(code)) {
    throw badRequest(ERRORS.invalidCode);
  }
  return code;
}

function normalizeClientIp(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    return 'unknown';
  }
  const trimmed = raw.trim();
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  return trimmed;
}

export function hashDeviceToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function generateDeviceToken() {
  return randomBytes(DEVICE_TOKEN_BYTES).toString('hex');
}

function generateSessionCode() {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    code += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
  }
  return code;
}

function getCourseRow(db, courseId) {
  const row = db.prepare('SELECT id, code, name FROM courses WHERE id = ?').get(courseId);
  if (!row) {
    throw notFound(ERRORS.courseNotFound);
  }
  return row;
}

function getGroupRow(db, groupId) {
  const row = db
    .prepare('SELECT id, course_id, code, name FROM groups WHERE id = ?')
    .get(groupId);
  if (!row) {
    throw notFound(ERRORS.groupNotFound);
  }
  return row;
}

function getSessionRow(db, sessionId) {
  const row = db
    .prepare(
      `SELECT s.id, s.course_id, s.group_id, s.code, s.allow_cross_group, s.require_client_ip,
              s.status, s.created_at, s.closed_at,
              c.code AS course_code, c.name AS course_name,
              g.code AS group_code, g.name AS group_name
       FROM attendance_sessions s
       JOIN courses c ON c.id = s.course_id
       JOIN groups g ON g.id = s.group_id AND g.course_id = s.course_id
       WHERE s.id = ?`
    )
    .get(sessionId);
  if (!row) {
    throw notFound(ERRORS.sessionNotFound);
  }
  return row;
}

function mapSession(row, checkinCount = 0) {
  return {
    id: row.id,
    courseId: row.course_id,
    courseCode: row.course_code,
    courseName: row.course_name,
    groupId: row.group_id,
    groupCode: row.group_code,
    groupName: row.group_name,
    code: row.code,
    allowCrossGroup: row.allow_cross_group === 1,
    requireClientIp: row.require_client_ip === 1,
    status: row.status,
    createdAt: row.created_at,
    closedAt: row.closed_at,
    checkinCount
  };
}

function mapCheckin(row) {
  return {
    id: row.id,
    studentId: row.student_id,
    studentName: row.student_name,
    studentEmail: row.student_email,
    assignedGroupId: row.assigned_group_id,
    assignedGroupCode: row.assigned_group_code,
    assignedGroupName: row.assigned_group_name,
    isCrossGroup: row.is_cross_group === 1,
    checkedInAt: row.checked_in_at,
    clientIp: row.client_ip
  };
}

export function createAttendanceSession(db, body) {
  const payload = requireObject(body);
  const courseId = parsePositiveIntField(payload.courseId);
  const groupId = parsePositiveIntField(payload.groupId);
  const allowCrossGroup = validateBoolean(payload.allowCrossGroup, ERRORS.invalidBoolean);
  const requireClientIp = validateBoolean(payload.requireClientIp, ERRORS.invalidBoolean);

  return runInTransaction(db, () => {
    const course = getCourseRow(db, courseId);
    const group = getGroupRow(db, groupId);
    if (group.course_id !== course.id) {
      throw badRequest(ERRORS.groupCourseMismatch);
    }

    for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt += 1) {
      const code = generateSessionCode();
      const openConflict = db
        .prepare("SELECT 1 FROM attendance_sessions WHERE code = ? AND status = 'open'")
        .get(code);
      if (openConflict) {
        continue;
      }
      try {
        const result = db
          .prepare(
            `INSERT INTO attendance_sessions
              (course_id, group_id, code, allow_cross_group, require_client_ip, status)
             VALUES (?, ?, ?, ?, ?, 'open')`
          )
          .run(courseId, groupId, code, allowCrossGroup ? 1 : 0, requireClientIp ? 1 : 0);
        const row = getSessionRow(db, Number(result.lastInsertRowid));
        return { session: mapSession(row, 0) };
      } catch (error) {
        const message = String(error?.message ?? '');
        if (message.includes('idx_attendance_sessions_open_code')) {
          continue;
        }
        throw error;
      }
    }

    throw conflict(ERRORS.couldNotGenerateCode);
  });
}

export function listAttendanceSessions(db, query = {}) {
  const hasCourseFilter = query.courseId !== undefined && query.courseId !== '';
  const courseId = hasCourseFilter ? parsePositiveIntField(query.courseId) : null;

  return runInTransaction(db, () => {
    if (courseId !== null) {
      getCourseRow(db, courseId);
    }

    const rows = db
      .prepare(
        `SELECT s.id, s.course_id, s.group_id, s.code, s.allow_cross_group, s.require_client_ip,
                s.status, s.created_at, s.closed_at,
                c.code AS course_code, c.name AS course_name,
                g.code AS group_code, g.name AS group_name,
                COUNT(ac.id) AS checkin_count
         FROM attendance_sessions s
         JOIN courses c ON c.id = s.course_id
         JOIN groups g ON g.id = s.group_id AND g.course_id = s.course_id
         LEFT JOIN attendance_checkins ac ON ac.session_id = s.id
         WHERE (? IS NULL OR s.course_id = ?)
         GROUP BY s.id
         ORDER BY s.id DESC`
      )
      .all(courseId, courseId);

    return { sessions: rows.map((row) => mapSession(row, row.checkin_count)) };
  });
}

export function getAttendanceSessionDetail(db, rawSessionId) {
  const sessionId = parsePositiveIntParam(rawSessionId);

  return runInTransaction(db, () => {
    const sessionRow = getSessionRow(db, sessionId);
    const checkins = db
      .prepare(
        `SELECT ac.id, ac.student_id, st.name AS student_name, st.email AS student_email,
                ac.assigned_group_id, ag.code AS assigned_group_code, ag.name AS assigned_group_name,
                ac.is_cross_group, ac.checked_in_at, ac.client_ip
         FROM attendance_checkins ac
         JOIN students st ON st.student_id = ac.student_id
         JOIN groups ag ON ag.id = ac.assigned_group_id AND ag.course_id = ac.course_id
         WHERE ac.session_id = ?
         ORDER BY ac.checked_in_at DESC, ac.id DESC`
      )
      .all(sessionId)
      .map(mapCheckin);

    return { session: mapSession(sessionRow, checkins.length), checkins };
  });
}

export function closeAttendanceSession(db, rawSessionId) {
  const sessionId = parsePositiveIntParam(rawSessionId);

  return runInTransaction(db, () => {
    const row = getSessionRow(db, sessionId);
    if (row.status !== 'closed') {
      db.prepare(
        "UPDATE attendance_sessions SET status = 'closed', closed_at = datetime('now') WHERE id = ?"
      ).run(sessionId);
    }
    const updated = getSessionRow(db, sessionId);
    const count = db
      .prepare('SELECT COUNT(*) AS count FROM attendance_checkins WHERE session_id = ?')
      .get(sessionId).count;
    return { session: mapSession(updated, count) };
  });
}

export function reopenAttendanceSession(db, rawSessionId) {
  const sessionId = parsePositiveIntParam(rawSessionId);

  return runInTransaction(db, () => {
    const row = getSessionRow(db, sessionId);
    if (row.status === 'open') {
      const count = db
        .prepare('SELECT COUNT(*) AS count FROM attendance_checkins WHERE session_id = ?')
        .get(sessionId).count;
      return { session: mapSession(row, count) };
    }

    const openConflict = db
      .prepare(
        "SELECT id FROM attendance_sessions WHERE code = ? AND status = 'open' AND id != ?"
      )
      .get(row.code, sessionId);
    if (openConflict) {
      throw conflict('Cannot reopen this session because another open session uses the same code.');
    }

    db.prepare(
      "UPDATE attendance_sessions SET status = 'open', closed_at = NULL WHERE id = ?"
    ).run(sessionId);
    const updated = getSessionRow(db, sessionId);
    const count = db
      .prepare('SELECT COUNT(*) AS count FROM attendance_checkins WHERE session_id = ?')
      .get(sessionId).count;
    return { session: mapSession(updated, count) };
  });
}

export function checkInToAttendanceSession(db, body, { deviceToken, clientIp }) {
  const payload = requireObject(body);
  const code = validateSessionCode(payload.code);
  const studentId = validateStudentId(payload.studentId);

  if (typeof deviceToken !== 'string' || !deviceToken.trim()) {
    throw badRequest('Invalid device ID.');
  }
  const deviceTokenHash = hashDeviceToken(deviceToken);
  const normalizedIp = normalizeClientIp(clientIp);

  return runInTransaction(db, () => {
    const session = db
      .prepare(
        `SELECT s.id, s.course_id, s.group_id, s.code, s.allow_cross_group, s.require_client_ip,
                s.status, c.code AS course_code, c.name AS course_name,
                g.code AS group_code, g.name AS group_name
         FROM attendance_sessions s
         JOIN courses c ON c.id = s.course_id
         JOIN groups g ON g.id = s.group_id AND g.course_id = s.course_id
         WHERE s.code = ? AND s.status = 'open'
         LIMIT 1`
      )
      .get(code);

    if (!session) {
      const closedSession = db
        .prepare("SELECT id FROM attendance_sessions WHERE code = ? AND status = 'closed' LIMIT 1")
        .get(code);
      if (closedSession) {
        throw conflict(ERRORS.sessionClosed);
      }
      throw notFound(ERRORS.sessionCodeNotFound);
    }

    const student = db
      .prepare('SELECT student_id, name FROM students WHERE student_id = ?')
      .get(studentId);
    if (!student) {
      throw notFound(ERRORS.studentNotFound);
    }

    const enrollment = db
      .prepare(
        `SELECT e.group_id, g.code AS group_code, g.name AS group_name
         FROM enrollments e
         JOIN groups g ON g.id = e.group_id AND g.course_id = e.course_id
         WHERE e.student_id = ? AND e.course_id = ?`
      )
      .get(studentId, session.course_id);
    if (!enrollment) {
      throw conflict(ERRORS.studentNotEnrolled);
    }

    const isCrossGroup = enrollment.group_id !== session.group_id;
    if (isCrossGroup && session.allow_cross_group !== 1) {
      throw conflict(ERRORS.crossGroupNotAllowed);
    }

    const existingStudent = db
      .prepare('SELECT id FROM attendance_checkins WHERE session_id = ? AND student_id = ?')
      .get(session.id, studentId);
    if (existingStudent) {
      throw conflict(ERRORS.alreadyCheckedIn);
    }

    const existingDevice = db
      .prepare('SELECT id FROM attendance_checkins WHERE session_id = ? AND device_token_hash = ?')
      .get(session.id, deviceTokenHash);
    if (existingDevice) {
      throw conflict(ERRORS.deviceAlreadyUsed);
    }

    if (session.require_client_ip === 1) {
      const existingIp = db
        .prepare(
          'SELECT id FROM attendance_checkins WHERE session_id = ? AND client_ip = ? AND device_token_hash != ?'
        )
        .get(session.id, normalizedIp, deviceTokenHash);
      if (existingIp) {
        throw conflict(ERRORS.ipAlreadyUsed);
      }
    }

    try {
      const result = db
        .prepare(
          `INSERT INTO attendance_checkins
            (session_id, course_id, student_id, assigned_group_id, is_cross_group, device_token_hash, client_ip)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          session.id,
          session.course_id,
          studentId,
          enrollment.group_id,
          isCrossGroup ? 1 : 0,
          deviceTokenHash,
          normalizedIp
        );

      return {
        checkin: {
          id: Number(result.lastInsertRowid),
          sessionCode: session.code,
          courseCode: session.course_code,
          courseName: session.course_name,
          groupCode: session.group_code,
          groupName: session.group_name,
          studentId: student.student_id,
          studentName: student.name,
          assignedGroupCode: enrollment.group_code,
          assignedGroupName: enrollment.group_name,
          isCrossGroup,
          status: 'recorded'
        }
      };
    } catch (error) {
      const message = String(error?.message ?? '');
      if (message.includes('attendance_checkins.session_id, attendance_checkins.student_id')) {
        throw conflict(ERRORS.alreadyCheckedIn);
      }
      if (message.includes('attendance_checkins.session_id, attendance_checkins.device_token_hash')) {
        throw conflict(ERRORS.deviceAlreadyUsed);
      }
      throw error;
    }
  });
}
