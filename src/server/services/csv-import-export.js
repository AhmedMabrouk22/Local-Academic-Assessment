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
    throw badRequest('Request body must include a text csv field.');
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
      pushError(errors, rowNumber, 'student_id', 'Student ID must be 1 to 32 digits.');
      rowOk = false;
    }
    if (!name) {
      pushError(errors, rowNumber, 'name', 'Student name is required.');
      rowOk = false;
    } else if (name.length > MAX_NAME_LENGTH) {
      pushError(errors, rowNumber, 'name', 'Student name is too long.');
      rowOk = false;
    }
    if (!email) {
      pushError(errors, rowNumber, 'email', 'Email is required.');
      rowOk = false;
    } else if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
      pushError(errors, rowNumber, 'email', 'Invalid email format.');
      rowOk = false;
    }
    if (!courseCode || !isValidCode(courseCode)) {
      pushError(errors, rowNumber, 'course_code', 'Invalid course code.');
      rowOk = false;
    }
    if (!groupCode || !isValidCode(groupCode)) {
      pushError(errors, rowNumber, 'group_code', 'Invalid group code.');
      rowOk = false;
    }

    const emailLower = email.toLowerCase();
    if (STUDENT_ID_PATTERN.test(studentId)) {
      const prev = seenStudentRows.get(studentId);
      if (prev) {
        if (prev.name !== name || prev.emailLower !== emailLower) {
          pushError(errors, rowNumber, 'student_id', `Conflicting duplicate student data in file (row ${prev.rowNumber}).`);
          rowOk = false;
        }
      } else {
        seenStudentRows.set(studentId, { rowNumber, name, emailLower });
      }
    }
    if (email && EMAIL_PATTERN.test(email)) {
      const prevEmail = seenEmails.get(emailLower);
      if (prevEmail && prevEmail.studentId !== studentId) {
        pushError(errors, rowNumber, 'email', `Email duplicated in file for a different student (row ${prevEmail.rowNumber}).`);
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
        pushError(errors, rowNumber, 'course_code', 'Course not found.');
        rowOk = false;
      }
    }
    if (course && groupCode && isValidCode(groupCode)) {
      group = groupByCourseAndCode.get(`${course.id}\u0000${groupCode}`) || null;
      if (!group) {
        pushError(errors, rowNumber, 'group_code', 'Group not found in this course.');
        rowOk = false;
      }
    }

    if (rowOk && course && group) {
      const enrollKey = `${studentId}\u0000${course.id}`;
      if (seenEnrollmentKeys.has(enrollKey)) {
        pushError(errors, rowNumber, 'student_id', `Duplicate enrollment for this student in this course (row ${seenEnrollmentKeys.get(enrollKey)}).`);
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
        pushError(errors, row.rowNumber, 'email', 'Email is already registered to another student.');
      }
      // if byId exists and emails differ, update is allowed as long as email not owned by another (checked above)
      void byId;
    }
  }

  if (errors.length > 0) {
    throw badRequest('Could not import student file. Fix the errors and try again.', errors);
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
        throw badRequest('Could not import student file. Fix the errors and try again.', [
          { row: row.rowNumber, field: 'email', message: 'Email is already registered to another student.' }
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

function parsePositiveIntParam(raw) {
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw)) {
    throw badRequest('Invalid quiz ID.');
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw badRequest('Invalid quiz ID.');
  }
  return value;
}

function getQuizRow(db, quizId) {
  const row = db.prepare('SELECT id, title FROM quizzes WHERE id = ?').get(quizId);
  if (!row) {
    throw notFound('Quiz not found.');
  }
  return row;
}

function assertQuizHasNoSessions(db, quizId) {
  const row = db.prepare('SELECT 1 AS found FROM quiz_sessions WHERE quiz_id = ? LIMIT 1').get(quizId);
  if (row) {
    throw conflict('Cannot modify questions for this quiz because it has quiz sessions.');
  }
}

function parseMcqOptions(data, rowNumber, errors) {
  const raw = [data.option_1, data.option_2, data.option_3, data.option_4, data.option_5, data.option_6];
  const options = [];
  let seenEmpty = false;
  for (let i = 0; i < raw.length; i += 1) {
    const value = raw[i];
    if (!value) {
      seenEmpty = true;
      continue;
    }
    if (seenEmpty) {
      pushError(errors, rowNumber, `option_${i + 1}`, 'An empty option cannot appear before a later option.');
      return null;
    }
    if (value.length > 500) {
      pushError(errors, rowNumber, `option_${i + 1}`, 'Option text is too long.');
      return null;
    }
    options.push({ position: options.length, text: value });
  }
  if (options.length < 2 || options.length > 6) {
    pushError(errors, rowNumber, 'options', 'MCQ questions must have between 2 and 6 options.');
    return null;
  }
  return options;
}

export function importQuizQuestionsCsv(db, quizIdParam, body) {
  const quizId = parsePositiveIntParam(quizIdParam);
  const csvText = requireCsvText(body);
  const records = parseRecordsOrThrow(csvText, QUESTION_HEADERS);
  const errors = [];

  const quiz = getQuizRow(db, quizId);
  assertQuizHasNoSessions(db, quizId);

  const normalized = [];

  for (const { rowNumber, data } of records) {
    const type = data.type.toLowerCase();
    const textValue = data.text;
    const pointsRaw = data.points;
    const correctRaw = data.correct_option;

    if (type !== 'mcq' && type !== 'true_false') {
      pushError(errors, rowNumber, 'type', 'Invalid question type. Use mcq or true_false.');
      continue;
    }
    if (!textValue) {
      pushError(errors, rowNumber, 'text', 'Question text is required.');
      continue;
    }
    if (textValue.length > 1000) {
      pushError(errors, rowNumber, 'text', 'Question text is too long.');
      continue;
    }
    if (!/^[1-9]\d*$/.test(pointsRaw)) {
      pushError(errors, rowNumber, 'points', 'Question points must be an integer between 1 and 100.');
      continue;
    }
    const points = Number(pointsRaw);
    if (!Number.isSafeInteger(points) || points < 1 || points > 100) {
      pushError(errors, rowNumber, 'points', 'Question points must be an integer between 1 and 100.');
      continue;
    }

    if (type === 'true_false') {
      const hasOptions = [data.option_1, data.option_2, data.option_3, data.option_4, data.option_5, data.option_6].some((v) => v !== '');
      if (hasOptions) {
        pushError(errors, rowNumber, 'options', 'True/false questions must not have options.');
        continue;
      }
      const correctLower = correctRaw.toLowerCase();
      if (correctLower !== 'true' && correctLower !== 'false') {
        pushError(errors, rowNumber, 'correct_option', 'True/false answer must be True or False.');
        continue;
      }
      normalized.push({ rowNumber, type, text: textValue, points, correctBool: correctLower === 'true' ? 1 : 0, options: [] });
      continue;
    }

    const options = parseMcqOptions(data, rowNumber, errors);
    if (!options) continue;
    if (!/^[1-9]\d*$/.test(correctRaw)) {
      pushError(errors, rowNumber, 'correct_option', 'Invalid correct option number for MCQ question.');
      continue;
    }
    const correctIndex = Number(correctRaw);
    if (!Number.isInteger(correctIndex) || correctIndex < 1 || correctIndex > options.length) {
      pushError(errors, rowNumber, 'correct_option', 'Correct option number must reference an existing option.');
      continue;
    }
    normalized.push({
      rowNumber,
      type,
      text: textValue,
      points,
      correctBool: null,
      options: options.map((opt, index) => ({ ...opt, isCorrect: index + 1 === correctIndex ? 1 : 0 }))
    });
  }

  if (normalized.length === 0 && errors.length === 0) {
    throw badRequest('CSV file contains no valid questions.');
  }
  if (errors.length > 0) {
    throw badRequest('Could not import quiz questions. Fix the errors and try again.', errors);
  }

  return runInTransaction(db, () => {
    getQuizRow(db, quizId);
    assertQuizHasNoSessions(db, quizId);
    db.prepare('DELETE FROM quiz_questions WHERE quiz_id = ?').run(quizId);
    const insertQuestion = db.prepare(`
      INSERT INTO quiz_questions (quiz_id, type, text, points, position, correct_bool)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const insertOption = db.prepare(`
      INSERT INTO quiz_options (question_id, text, is_correct, position)
      VALUES (?, ?, ?, ?)
    `);
    for (let i = 0; i < normalized.length; i += 1) {
      const q = normalized[i];
      const result = insertQuestion.run(quiz.id, q.type, q.text, q.points, i, q.correctBool);
      const questionId = Number(result.lastInsertRowid);
      for (const opt of q.options) {
        insertOption.run(questionId, opt.text, opt.isCorrect, opt.position);
      }
    }
    return { ok: true, quizId: quiz.id, questionsImported: normalized.length };
  });
}

function parsePositiveIntId(raw, message) {
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw)) {
    throw badRequest(message);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw badRequest(message);
  }
  return value;
}

function safeFilenamePart(value, fallback) {
  const cleaned = String(value ?? '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

export function exportAttendanceCsv(db, sessionIdParam, res) {
  const sessionId = parsePositiveIntId(sessionIdParam, 'Invalid attendance session ID.');
  const session = db.prepare(`
    SELECT s.id, s.code, s.status,
           c.code AS course_code, c.name AS course_name,
           g.code AS group_code, g.name AS group_name
    FROM attendance_sessions s
    JOIN courses c ON c.id = s.course_id
    JOIN groups g ON g.id = s.group_id AND g.course_id = s.course_id
    WHERE s.id = ?
  `).get(sessionId);
  if (!session) {
    throw notFound('Attendance session not found.');
  }

  const rows = db.prepare(`
    SELECT
      st.student_id,
      st.name AS student_name,
      st.email AS student_email,
      ag.code AS assigned_group_code,
      ag.name AS assigned_group_name,
      ac.is_cross_group,
      ac.checked_in_at,
      ac.client_ip
    FROM attendance_checkins ac
    JOIN students st ON st.student_id = ac.student_id
    JOIN groups ag ON ag.id = ac.assigned_group_id AND ag.course_id = ac.course_id
    WHERE ac.session_id = ?
    ORDER BY ac.checked_in_at ASC, ac.id ASC
  `).all(sessionId);

  const data = [ATTENDANCE_EXPORT_HEADERS];
  for (const row of rows) {
    data.push([
      formulaSafeValue(session.code),
      formulaSafeValue(session.course_code),
      formulaSafeValue(session.course_name),
      formulaSafeValue(session.group_code),
      formulaSafeValue(session.group_name),
      formulaSafeValue(row.student_id),
      formulaSafeValue(row.student_name),
      formulaSafeValue(row.student_email),
      formulaSafeValue(row.assigned_group_code),
      formulaSafeValue(row.assigned_group_name),
      row.is_cross_group ? 'true' : 'false',
      formulaSafeValue(row.checked_in_at),
      formulaSafeValue(row.client_ip)
    ]);
  }

  return csvResponse(res, `attendance-session-${safeFilenamePart(session.code, String(session.id))}.csv`, data);
}

export function exportQuizGradesCsv(db, sessionIdParam, res) {
  const sessionId = parsePositiveIntId(sessionIdParam, 'Invalid quiz session ID.');
  const session = db.prepare(`
    SELECT qs.id, qs.code, qs.status,
           q.title AS quiz_title,
           c.code AS course_code, c.name AS course_name
    FROM quiz_sessions qs
    JOIN quizzes q ON q.id = qs.quiz_id
    JOIN courses c ON c.id = qs.course_id
    WHERE qs.id = ?
  `).get(sessionId);
  if (!session) {
    throw notFound('Quiz session not found.');
  }

  const rows = db.prepare(`
    SELECT
      st.student_id,
      st.name AS student_name,
      st.email AS student_email,
      qa.status,
      qa.score_earned,
      qa.score_total,
      qa.submitted_at,
      qa.deadline_at
    FROM quiz_attempts qa
    JOIN students st ON st.student_id = qa.student_id
    WHERE qa.session_id = ?
    ORDER BY qa.started_at ASC, qa.id ASC
  `).all(sessionId);

  const data = [QUIZ_GRADES_EXPORT_HEADERS];
  for (const row of rows) {
    data.push([
      formulaSafeValue(session.code),
      formulaSafeValue(session.quiz_title),
      formulaSafeValue(session.course_code),
      formulaSafeValue(session.course_name),
      formulaSafeValue(row.student_id),
      formulaSafeValue(row.student_name),
      formulaSafeValue(row.student_email),
      formulaSafeValue(row.status),
      row.score_earned === null || row.score_earned === undefined ? '' : String(row.score_earned),
      row.score_total === null || row.score_total === undefined ? '' : String(row.score_total),
      formulaSafeValue(row.submitted_at ?? ''),
      formulaSafeValue(row.deadline_at ?? '')
    ]);
  }

  return csvResponse(res, `quiz-grades-session-${safeFilenamePart(session.code, String(session.id))}.csv`, data);
}
