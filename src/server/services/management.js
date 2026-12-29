const CODE_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const STUDENT_ID_PATTERN = /^[0-9]{1,32}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const POSITIVE_INT_PATTERN = /^[1-9]\d*$/;
const MAX_NAME_LENGTH = 120;
const MAX_EMAIL_LENGTH = 254;

export const ERRORS = Object.freeze({
  invalidBody: 'Request body must be a valid object.',
  invalidId: 'Invalid ID.',
  invalidCode: 'Invalid code.',
  nameRequired: 'Name is required.',
  nameTooLong: 'Name is too long.',
  invalidStudentId: 'Student ID must contain digits only.',
  emailRequired: 'Email is required.',
  invalidEmail: 'Invalid email format.',
  duplicateCourseCode: 'Course code is already in use.',
  duplicateGroupCode: 'Group code is already in use in this course.',
  duplicateGroupName: 'Group name is already in use in this course.',
  duplicateStudentId: 'Student ID is already registered.',
  duplicateEmail: 'Email is already registered.',
  courseNotFound: 'Course not found.',
  groupNotFound: 'Group not found.',
  studentNotFound: 'Student not found.',
  groupCourseMismatch: 'Group does not belong to this course.'
});

export class ManagementError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'ManagementError';
    this.status = status;
    this.expose = true;
  }
}

function badRequest(message) {
  return new ManagementError(400, message);
}

function conflict(message) {
  return new ManagementError(409, message);
}

function notFound(message) {
  return new ManagementError(404, message);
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

function requireTrimmedString(value, errorMessage) {
  if (typeof value !== 'string') {
    throw badRequest(errorMessage);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw badRequest(errorMessage);
  }
  return trimmed;
}

function validateCode(value) {
  const code = requireTrimmedString(value, ERRORS.invalidCode);
  if (!CODE_PATTERN.test(code)) {
    throw badRequest(ERRORS.invalidCode);
  }
  return code;
}

function validateName(value) {
  const name = requireTrimmedString(value, ERRORS.nameRequired);
  if (name.length > MAX_NAME_LENGTH) {
    throw badRequest(ERRORS.nameTooLong);
  }
  return name;
}

function validateStudentId(value) {
  const studentId = requireTrimmedString(value, ERRORS.invalidStudentId);
  if (!STUDENT_ID_PATTERN.test(studentId)) {
    throw badRequest(ERRORS.invalidStudentId);
  }
  return studentId;
}

function validateEmail(value) {
  const email = requireTrimmedString(value, ERRORS.emailRequired);
  if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
    throw badRequest(ERRORS.invalidEmail);
  }
  return email;
}

function parsePositiveIntParam(raw) {
  if (typeof raw !== 'string' || !POSITIVE_INT_PATTERN.test(raw)) {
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
  if (typeof value === 'string' && POSITIVE_INT_PATTERN.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed)) {
      return parsed;
    }
  }
  throw badRequest(ERRORS.invalidId);
}

function translateUniqueError(error) {
  const message = String(error?.message ?? '');
  if (!message.startsWith('UNIQUE constraint failed:')) {
    throw error;
  }
  if (message.includes('courses.code')) {
    throw conflict(ERRORS.duplicateCourseCode);
  }
  if (message.includes('groups.course_id, groups.code')) {
    throw conflict(ERRORS.duplicateGroupCode);
  }
  if (message.includes('groups.course_id, groups.name')) {
    throw conflict(ERRORS.duplicateGroupName);
  }
  if (message.includes('students.student_id')) {
    throw conflict(ERRORS.duplicateStudentId);
  }
  if (message.includes('students.email')) {
    throw conflict(ERRORS.duplicateEmail);
  }
  throw error;
}

function mapCourse(row) {
  return { id: row.id, code: row.code, name: row.name };
}

function mapGroup(row) {
  return { id: row.id, courseId: row.course_id, code: row.code, name: row.name };
}

function mapStudent(row) {
  return { studentId: row.student_id, name: row.name, email: row.email };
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

function getStudentRow(db, studentId) {
  const row = db
    .prepare('SELECT student_id, name, email FROM students WHERE student_id = ?')
    .get(studentId);
  if (!row) {
    throw notFound(ERRORS.studentNotFound);
  }
  return row;
}

export function listCourses(db) {
  const courses = db.prepare('SELECT id, code, name FROM courses ORDER BY id').all();
  const groups = db
    .prepare('SELECT id, course_id, code, name FROM groups ORDER BY course_id, id')
    .all();
  const byCourse = new Map(courses.map((course) => [course.id, []]));
  for (const group of groups) {
    if (byCourse.has(group.course_id)) {
      byCourse.get(group.course_id).push({
        id: group.id,
        code: group.code,
        name: group.name
      });
    }
  }
  return {
    courses: courses.map((course) => ({ ...mapCourse(course), groups: byCourse.get(course.id) }))
  };
}

export function createCourse(db, body) {
  const payload = requireObject(body);
  const code = validateCode(payload.code);
  const name = validateName(payload.name);

  try {
    return runInTransaction(db, () => {
      const existing = db.prepare('SELECT 1 FROM courses WHERE code = ?').get(code);
      if (existing) {
        throw conflict(ERRORS.duplicateCourseCode);
      }
      const result = db.prepare('INSERT INTO courses (code, name) VALUES (?, ?)').run(code, name);
      return { course: { id: Number(result.lastInsertRowid), code, name } };
    });
  } catch (error) {
    return translateUniqueError(error);
  }
}

export function updateCourse(db, rawCourseId, body) {
  const courseId = parsePositiveIntParam(rawCourseId);
  const payload = requireObject(body);
  const code = validateCode(payload.code);
  const name = validateName(payload.name);

  try {
    return runInTransaction(db, () => {
      getCourseRow(db, courseId);
      const existing = db
        .prepare('SELECT 1 FROM courses WHERE code = ? AND id != ?')
        .get(code, courseId);
      if (existing) {
        throw conflict(ERRORS.duplicateCourseCode);
      }
      db.prepare('UPDATE courses SET code = ?, name = ? WHERE id = ?').run(code, name, courseId);
      return { course: { id: courseId, code, name } };
    });
  } catch (error) {
    return translateUniqueError(error);
  }
}

export function createGroup(db, rawCourseId, body) {
  const courseId = parsePositiveIntParam(rawCourseId);
  const payload = requireObject(body);
  const code = validateCode(payload.code);
  const name = validateName(payload.name);

  try {
    return runInTransaction(db, () => {
      getCourseRow(db, courseId);
      const existingCode = db
        .prepare('SELECT 1 FROM groups WHERE course_id = ? AND code = ?')
        .get(courseId, code);
      if (existingCode) {
        throw conflict(ERRORS.duplicateGroupCode);
      }
      const existingName = db
        .prepare('SELECT 1 FROM groups WHERE course_id = ? AND name = ?')
        .get(courseId, name);
      if (existingName) {
        throw conflict(ERRORS.duplicateGroupName);
      }
      const result = db
        .prepare('INSERT INTO groups (course_id, code, name) VALUES (?, ?, ?)')
        .run(courseId, code, name);
      return {
        group: { id: Number(result.lastInsertRowid), courseId, code, name }
      };
    });
  } catch (error) {
    return translateUniqueError(error);
  }
}

export function updateGroup(db, rawGroupId, body) {
  const groupId = parsePositiveIntParam(rawGroupId);
  const payload = requireObject(body);
  const code = validateCode(payload.code);
  const name = validateName(payload.name);

  try {
    return runInTransaction(db, () => {
      const group = getGroupRow(db, groupId);
      const courseId = group.course_id;
      const existingCode = db
        .prepare('SELECT 1 FROM groups WHERE course_id = ? AND code = ? AND id != ?')
        .get(courseId, code, groupId);
      if (existingCode) {
        throw conflict(ERRORS.duplicateGroupCode);
      }
      const existingName = db
        .prepare('SELECT 1 FROM groups WHERE course_id = ? AND name = ? AND id != ?')
        .get(courseId, name, groupId);
      if (existingName) {
        throw conflict(ERRORS.duplicateGroupName);
      }
      db.prepare('UPDATE groups SET code = ?, name = ? WHERE id = ?').run(code, name, groupId);
      return { group: { id: groupId, courseId, code, name } };
    });
  } catch (error) {
    return translateUniqueError(error);
  }
}

function getStudentEnrollments(db, studentId) {
  const rows = db
    .prepare(
      `SELECT e.course_id, c.code AS course_code, c.name AS course_name,
              e.group_id, g.code AS group_code, g.name AS group_name
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       JOIN groups g ON g.id = e.group_id AND g.course_id = e.course_id
       WHERE e.student_id = ?
       ORDER BY e.course_id`
    )
    .all(studentId);
  return rows.map((row) => ({
    courseId: row.course_id,
    courseCode: row.course_code,
    courseName: row.course_name,
    groupId: row.group_id,
    groupCode: row.group_code,
    groupName: row.group_name
  }));
}

export function listStudents(db) {
  const students = db
    .prepare('SELECT student_id, name, email FROM students ORDER BY student_id')
    .all();
  return {
    students: students.map((student) => ({
      ...mapStudent(student),
      enrollments: getStudentEnrollments(db, student.student_id)
    }))
  };
}

export function createStudent(db, body) {
  const payload = requireObject(body);
  const studentId = validateStudentId(payload.studentId);
  const name = validateName(payload.name);
  const email = validateEmail(payload.email);

  try {
    return runInTransaction(db, () => {
      const existingId = db
        .prepare('SELECT 1 FROM students WHERE student_id = ?')
        .get(studentId);
      if (existingId) {
        throw conflict(ERRORS.duplicateStudentId);
      }
      const existingEmail = db.prepare('SELECT 1 FROM students WHERE email = ?').get(email);
      if (existingEmail) {
        throw conflict(ERRORS.duplicateEmail);
      }
      db.prepare('INSERT INTO students (student_id, name, email) VALUES (?, ?, ?)').run(
        studentId,
        name,
        email
      );
      return { student: { studentId, name, email } };
    });
  } catch (error) {
    return translateUniqueError(error);
  }
}

export function updateStudent(db, rawStudentId, body) {
  const currentStudentId = validateStudentId(rawStudentId);
  const payload = requireObject(body);
  const studentId = validateStudentId(payload.studentId);
  const name = validateName(payload.name);
  const email = validateEmail(payload.email);

  try {
    return runInTransaction(db, () => {
      getStudentRow(db, currentStudentId);
      if (studentId !== currentStudentId) {
        const existingId = db
          .prepare('SELECT 1 FROM students WHERE student_id = ?')
          .get(studentId);
        if (existingId) {
          throw conflict(ERRORS.duplicateStudentId);
        }
      }
      const existingEmail = db
        .prepare('SELECT 1 FROM students WHERE email = ? AND student_id != ?')
        .get(email, currentStudentId);
      if (existingEmail) {
        throw conflict(ERRORS.duplicateEmail);
      }
      db.prepare(
        'UPDATE students SET student_id = ?, name = ?, email = ? WHERE student_id = ?'
      ).run(studentId, name, email, currentStudentId);
      return { student: { studentId, name, email } };
    });
  } catch (error) {
    return translateUniqueError(error);
  }
}

export function getCourseEnrollments(db, rawCourseId) {
  const courseId = parsePositiveIntParam(rawCourseId);
  return runInTransaction(db, () => {
    const course = mapCourse(getCourseRow(db, courseId));
    const groups = db
      .prepare('SELECT id, course_id, code, name FROM groups WHERE course_id = ? ORDER BY id')
      .all(courseId)
      .map(mapGroup)
      .map(({ id, code, name }) => ({ id, code, name }));
    const rows = db
      .prepare(
        `SELECT s.student_id, s.name AS student_name, s.email AS student_email,
                e.group_id, g.code AS group_code, g.name AS group_name
         FROM enrollments e
         JOIN students s ON s.student_id = e.student_id
         JOIN groups g ON g.id = e.group_id AND g.course_id = e.course_id
         WHERE e.course_id = ?
         ORDER BY s.student_id`
      )
      .all(courseId);
    return {
      course,
      groups,
      enrollments: rows.map((row) => ({
        studentId: row.student_id,
        studentName: row.student_name,
        studentEmail: row.student_email,
        groupId: row.group_id,
        groupCode: row.group_code,
        groupName: row.group_name
      }))
    };
  });
}

export function upsertEnrollment(db, rawCourseId, body) {
  const courseId = parsePositiveIntParam(rawCourseId);
  const payload = requireObject(body);
  const studentId = validateStudentId(payload.studentId);
  const groupId = parsePositiveIntField(payload.groupId);

  return runInTransaction(db, () => {
    getCourseRow(db, courseId);
    const group = getGroupRow(db, groupId);
    if (group.course_id !== courseId) {
      throw badRequest(ERRORS.groupCourseMismatch);
    }
    getStudentRow(db, studentId);
    db.prepare(
      `INSERT INTO enrollments (student_id, course_id, group_id) VALUES (?, ?, ?)
       ON CONFLICT (student_id, course_id) DO UPDATE SET group_id = excluded.group_id`
    ).run(studentId, courseId, groupId);
    return { enrollment: { studentId, courseId, groupId } };
  });
}
