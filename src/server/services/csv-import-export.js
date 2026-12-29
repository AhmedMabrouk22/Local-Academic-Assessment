import { parseCsvRecords, csvTextFromBody, formulaSafeValue, csvResponse, CsvError } from './csv.js';

export const ROSTER_HEADERS = ['student_id', 'name', 'email', 'course_code', 'group_code'];
export const QUESTION_HEADERS = ['type', 'text', 'points', 'option_1', 'option_2', 'option_3', 'option_4', 'option_5', 'option_6', 'correct_option'];
export const ATTENDANCE_EXPORT_HEADERS = ['session_code', 'course_code', 'course_name', 'group_code', 'group_name', 'student_id', 'student_name', 'student_email', 'assigned_group_code', 'assigned_group_name', 'is_cross_group', 'checked_in_at', 'client_ip'];
export const QUIZ_GRADES_EXPORT_HEADERS = ['session_code', 'quiz_title', 'course_code', 'course_name', 'student_id', 'student_name', 'student_email', 'status', 'score_earned', 'score_total', 'submitted_at', 'deadline_at'];

const STUDENT_ID_PATTERN = /^[0-9]{1,32}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const MAX_NAME_LENGTH = 120;
const MAX_EMAIL_LENGTH = 254;
const MAX_ERRORS = 200;

export class CsvImportExportError extends Error {
  constructor(status, message, details = undefined) {
    super(message);
    this.name = 'CsvImportExportError';
    this.status = status;
    this.expose = true;
    this.details = details;
  }
}

function badRequest(message, details) {
  return new CsvImportExportError(400, message, details);
}

function notFound(message) {
  return new CsvImportExportError(404, message);
}

function conflict(message) {
  return new CsvImportExportError(409, message);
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
      // Preserve original error.
    }
    throw error;
  }
}

function pushError(errors, row, field, message) {
  if (errors.length < MAX_ERRORS) {
    errors.push({ row, field, message });
  }
}

function requireCsvText(body) {
  const csv = csvTextFromBody(body);
  if (csv === null) {
    throw badRequest('جسم الطلب يجب أن يحتوي على حقل csv نصي.');
  }
  return csv;
}

function parseRecordsOrThrow(csvText, headers) {
  try {
    return parseCsvRecords(csvText, headers);
  } catch (error) {
    if (error instanceof CsvError) {
      throw badRequest(error.message);
    }
    throw error;
  }
}

function isValidCode(value) {
  return CODE_PATTERN.test(value);
}

export function importRosterCsv(db, body) {
  const csvText = requireCsvText(body);
  const records = parseRecordsOrThrow(csvText, ROSTER_HEADERS);
  const errors = [];

  const seenStudentRows = new Map(); // student_id -> {rowNumber, name, emailLower}
  const seenEmails = new Map(); // emailLower -> {rowNumber, studentId}
  const seenEnrollmentKeys = new Map(); // student_id\u0000course_id -> rowNumber

  // Preload courses/groups for resolution.
  const courses = db.prepare('SELECT id, code, name FROM courses').all();
  const groups = db.prepare('SELECT id, course_id, code, name FROM groups').all();
  const courseByCode = new Map(courses.map((c) => [c.code, c]));
  const groupByCourseAndCode = new Map(groups.map((g) => [`${g.course_id}\u0000${g.code}`, g]));

  const normalized = [];

  for (const { rowNumber, data } of records) {
    const studentId = data.student_id;
    const name = data.name;
    const email = data.email;
    const courseCode = data.course_code;
    const groupCode = data.group_code;
    let rowOk = true;

    if (!STUDENT_ID_PATTERN.test(studentId)) {
      pushError(errors, rowNumber, 'student_id', 'رقم الطالب يجب أن يتكون من 1 إلى 32 رقمًا.');
      rowOk = false;
    }
    if (!name) {
      pushError(errors, rowNumber, 'name', 'اسم الطالب مطلوب.');
      rowOk = false;
    } else if (name.length > MAX_NAME_LENGTH) {
      pushError(errors, rowNumber, 'name', 'اسم الطالب طويل جدًا.');
      rowOk = false;
    }
    if (!email) {
      pushError(errors, rowNumber, 'email', 'البريد الإلكتروني مطلوب.');
      rowOk = false;
    } else if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
      pushError(errors, rowNumber, 'email', 'صيغة البريد الإلكتروني غير صحيحة.');
      rowOk = false;
    }
    if (!courseCode || !isValidCode(courseCode)) {
      pushError(errors, rowNumber, 'course_code', 'رمز المقرر غير صالح.');
      rowOk = false;
    }
    if (!groupCode || !isValidCode(groupCode)) {
      pushError(errors, rowNumber, 'group_code', 'رمز المجموعة غير صالح.');
      rowOk = false;
    }

    const emailLower = email.toLowerCase();
    if (STUDENT_ID_PATTERN.test(studentId)) {
      const prev = seenStudentRows.get(studentId);
      if (prev) {
        if (prev.name !== name || prev.emailLower !== emailLower) {
          pushError(errors, rowNumber, 'student_id', `بيانات الطالب مكررة بشكل متعارض في الملف (الصف ${prev.rowNumber}).`);
          rowOk = false;
        }
      } else {
        seenStudentRows.set(studentId, { rowNumber, name, emailLower });
      }
    }
    if (email && EMAIL_PATTERN.test(email)) {
      const prevEmail = seenEmails.get(emailLower);
      if (prevEmail && prevEmail.studentId !== studentId) {
        pushError(errors, rowNumber, 'email', `البريد الإلكتروني مكرر في الملف لطالب مختلف (الصف ${prevEmail.rowNumber}).`);
        rowOk = false;
      } else if (!prevEmail) {
        seenEmails.set(emailLower, { rowNumber, studentId });
      }
    }

    let course = null;
    let group = null;
    if (courseCode && isValidCode(courseCode)) {
      course = courseByCode.get(courseCode) || null;
      if (!course) {
        pushError(errors, rowNumber, 'course_code', 'المقرر غير موجود.');
        rowOk = false;
      }
    }
    if (course && groupCode && isValidCode(groupCode)) {
      group = groupByCourseAndCode.get(`${course.id}\u0000${groupCode}`) || null;
      if (!group) {
        pushError(errors, rowNumber, 'group_code', 'المجموعة غير موجودة ضمن هذا المقرر.');
        rowOk = false;
      }
    }

    if (rowOk && course && group) {
      const enrollKey = `${studentId}\u0000${course.id}`;
      if (seenEnrollmentKeys.has(enrollKey)) {
        pushError(errors, rowNumber, 'student_id', `تسجيل الطالب في هذا المقرر مكرر في الملف (الصف ${seenEnrollmentKeys.get(enrollKey)}).`);
        rowOk = false;
      } else {
        seenEnrollmentKeys.set(enrollKey, rowNumber);
        normalized.push({ rowNumber, studentId, name, email, emailLower, course, group });
      }
    }
  }

  // DB conflict checks (only for rows that passed basic validation).
  if (errors.length === 0) {
    const findStudentById = db.prepare('SELECT student_id, email FROM students WHERE student_id = ?');
    const findStudentByEmail = db.prepare('SELECT student_id, email FROM students WHERE lower(email) = lower(?)');
    for (const row of normalized) {
      const byId = findStudentById.get(row.studentId);
      const byEmail = findStudentByEmail.get(row.email);
      if (byEmail && byEmail.student_id !== row.studentId) {
        pushError(errors, row.rowNumber, 'email', 'البريد الإلكتروني مسجل بالفعل لطالب آخر.');
      }
      // if byId exists and emails differ, update is allowed as long as email not owned by another (checked above)
      void byId;
    }
  }

  if (errors.length > 0) {
    throw badRequest('تعذر استيراد ملف الطلاب. يرجى تصحيح الأخطاء.', errors);
  }

  const summary = runInTransaction(db, () => {
    const findStudentById = db.prepare('SELECT student_id, email FROM students WHERE student_id = ?');
    const findStudentByEmail = db.prepare('SELECT student_id FROM students WHERE lower(email) = lower(?)');
    const insertStudent = db.prepare('INSERT INTO students (student_id, name, email) VALUES (?, ?, ?)');
    const updateStudent = db.prepare('UPDATE students SET name = ?, email = ? WHERE student_id = ?');
    const upsertEnrollment = db.prepare(`
      INSERT INTO enrollments (student_id, course_id, group_id)
      VALUES (?, ?, ?)
      ON CONFLICT(student_id, course_id) DO UPDATE SET group_id = excluded.group_id
    `);

    let studentsCreated = 0;
    let studentsUpdated = 0;
    let enrollmentsUpserted = 0;

    for (const row of normalized) {
      const existing = findStudentById.get(row.studentId);
      const emailOwner = findStudentByEmail.get(row.email);
      if (emailOwner && emailOwner.student_id !== row.studentId) {
        throw badRequest('تعذر استيراد ملف الطلاب. يرجى تصحيح الأخطاء.', [
          { row: row.rowNumber, field: 'email', message: 'البريد الإلكتروني مسجل بالفعل لطالب آخر.' }
        ]);
      }

      if (!existing) {
        insertStudent.run(row.studentId, row.name, row.email);
        studentsCreated += 1;
      } else {
        updateStudent.run(row.name, row.email, row.studentId);
        studentsUpdated += 1;
      }

      upsertEnrollment.run(row.studentId, row.course.id, row.group.id);
      enrollmentsUpserted += 1;
    }

    return {
      ok: true,
      rows: normalized.length,
      studentsCreated,
      studentsUpdated,
      enrollmentsUpserted
    };
  });

  return summary;
}
