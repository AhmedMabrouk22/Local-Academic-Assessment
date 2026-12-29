import { randomInt } from 'node:crypto';
import {
  DEVICE_COOKIE_MAX_AGE_SECONDS,
  DEVICE_COOKIE_NAME,
  generateDeviceToken,
  hashDeviceToken
} from './attendance.js';

export { DEVICE_COOKIE_MAX_AGE_SECONDS, DEVICE_COOKIE_NAME, generateDeviceToken };

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
const STUDENT_ID_PATTERN = /^[0-9]{1,32}$/;
const MAX_GENERATION_ATTEMPTS = 10;

export const ERRORS = Object.freeze({
  invalidBody: 'Request body must be a valid object.',
  invalidId: 'Invalid ID.',
  invalidBoolean: 'Invalid value.',
  invalidCode: 'Invalid quiz code.',
  invalidStudentId: 'Student ID must contain digits only.',
  quizNotFound: 'Quiz not found.',
  quizHasNoQuestions: 'Cannot open a session for a quiz with no questions.',
  sessionNotFound: 'Quiz session not found.',
  sessionCodeNotFound: 'Invalid quiz session code.',
  sessionClosed: 'Quiz session is closed.',
  couldNotGenerateCode: 'Could not generate a unique session code. Try again.',
  studentNotFound: 'Student not found.',
  studentNotEnrolled: 'Student is not enrolled in this course.',
  alreadyAttempted: 'You have already taken this quiz in this session.',
  deviceAlreadyUsed: 'This device has already been used to take this quiz in this session.',
  ipAlreadyUsed: 'This IP address has already been used to take this quiz in this session.',
  attemptNotFound: 'Quiz attempt not found.',
  deviceMismatch: 'This attempt is linked to a different device.',
  attemptExpired: 'Quiz time has expired and the attempt was graded automatically.',
  attemptAlreadyGraded: 'This attempt has already been graded.',
  invalidAnswers: 'Invalid answers.',
  invalidAnswer: 'Invalid answer.',
  invalidQuestionId: 'Invalid question ID.',
  invalidOptionId: 'Invalid option ID.',
  invalidSelectedBool: 'Invalid true/false answer value.',
  duplicateQuestionAnswer: 'A question appears more than once in the answers.'
});

export class QuizRuntimeError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'QuizRuntimeError';
    this.status = status;
    this.expose = true;
  }
}

function badRequest(message) {
  return new QuizRuntimeError(400, message);
}

function notFound(message) {
  return new QuizRuntimeError(404, message);
}

function conflict(message) {
  return new QuizRuntimeError(409, message);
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

function parsePositiveIntField(value, message = ERRORS.invalidId) {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw badRequest(message);
    }
    return value;
  }
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed)) {
      return parsed;
    }
  }
  throw badRequest(message);
}

function validateBoolean(value, message = ERRORS.invalidBoolean) {
  if (typeof value !== 'boolean') {
    throw badRequest(message);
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

function validateDeviceToken(deviceToken) {
  if (typeof deviceToken !== 'string' || !deviceToken.trim()) {
    throw badRequest('Invalid device ID.');
  }
  const trimmed = deviceToken.trim();
  if (!/^[a-f0-9]{64}$/i.test(trimmed)) {
    throw badRequest('Invalid device ID.');
  }
  return trimmed;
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

function generateSessionCode() {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    code += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
  }
  return code;
}

function shuffled(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function parseTimestampMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim()) {
    const numeric = Number(value);
    if (Number.isSafeInteger(numeric)) {
      return numeric;
    }
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }
  return Date.now();
}

function remainingSeconds(deadlineAt) {
  return Math.max(0, Math.ceil((parseTimestampMs(deadlineAt) - Date.now()) / 1000));
}

function getQuizRow(db, quizId) {
  const row = db
    .prepare(
      `SELECT q.id, q.course_id, q.title, q.duration_minutes, c.code AS course_code, c.name AS course_name
       FROM quizzes q
       JOIN courses c ON c.id = q.course_id
       WHERE q.id = ?`
    )
    .get(quizId);
  if (!row) {
    throw notFound(ERRORS.quizNotFound);
  }
  return row;
}

function getSessionRow(db, sessionId) {
  const row = db
    .prepare(
      `SELECT s.id, s.quiz_id, s.course_id, s.code, s.duration_minutes, s.require_client_ip,
              s.status, s.created_at, s.closed_at,
              q.title AS quiz_title,
              c.code AS course_code, c.name AS course_name
       FROM quiz_sessions s
       JOIN quizzes q ON q.id = s.quiz_id
       JOIN courses c ON c.id = s.course_id
       WHERE s.id = ?`
    )
    .get(sessionId);
  if (!row) {
    throw notFound(ERRORS.sessionNotFound);
  }
  return row;
}

function mapSession(row, counts = {}) {
  return {
    id: row.id,
    quizId: row.quiz_id,
    quizTitle: row.quiz_title,
    courseId: row.course_id,
    courseCode: row.course_code,
    courseName: row.course_name,
    code: row.code,
    durationMinutes: row.duration_minutes,
    requireClientIp: row.require_client_ip === 1,
    status: row.status,
    createdAt: row.created_at,
    closedAt: row.closed_at,
    attemptCount: counts.attemptCount ?? 0,
    inProgressCount: counts.inProgressCount ?? 0,
    submittedCount: counts.submittedCount ?? 0,
    autoSubmittedCount: counts.autoSubmittedCount ?? 0
  };
}

function getSessionCounts(db, sessionId) {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS attempt_count,
              SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) AS in_progress_count,
              SUM(CASE WHEN status = 'submitted' THEN 1 ELSE 0 END) AS submitted_count,
              SUM(CASE WHEN status = 'auto_submitted' THEN 1 ELSE 0 END) AS auto_submitted_count
       FROM quiz_attempts
       WHERE session_id = ?`
    )
    .get(sessionId);
  return {
    attemptCount: row.attempt_count,
    inProgressCount: row.in_progress_count,
    submittedCount: row.submitted_count,
    autoSubmittedCount: row.auto_submitted_count
  };
}

function mapAttemptSummary(row) {
  return {
    id: row.id,
    studentId: row.student_id,
    studentName: row.student_name,
    studentEmail: row.student_email,
    status: row.status,
    scoreEarned: row.score_earned,
    scoreTotal: row.score_total,
    startedAt: row.started_at,
    deadlineAt: row.deadline_at,
    submittedAt: row.submitted_at
  };
}

function getAttemptRow(db, attemptId) {
  const row = db
    .prepare(
      `SELECT a.id, a.session_id, a.quiz_id, a.course_id, a.student_id, a.device_token_hash,
              a.client_ip, a.status, a.started_at, a.deadline_at, a.submitted_at,
              a.score_earned, a.score_total,
              s.code AS session_code, s.status AS session_status, s.duration_minutes,
              q.title AS quiz_title,
              c.code AS course_code, c.name AS course_name,
              st.name AS student_name, st.email AS student_email
       FROM quiz_attempts a
       JOIN quiz_sessions s ON s.id = a.session_id
       JOIN quizzes q ON q.id = a.quiz_id
       JOIN courses c ON c.id = a.course_id
       JOIN students st ON st.student_id = a.student_id
       WHERE a.id = ?`
    )
    .get(attemptId);
  if (!row) {
    throw notFound(ERRORS.attemptNotFound);
  }
  return row;
}

function mapResult(attemptRow) {
  return {
    scoreEarned: attemptRow.score_earned,
    scoreTotal: attemptRow.score_total,
    status: attemptRow.status
  };
}

function gradeAttemptInTransaction(db, attemptRow, status) {
  if (attemptRow.status !== 'in_progress') {
    return { result: mapResult(attemptRow), gradedNow: false };
  }

  const rows = db
    .prepare(
      `SELECT aq.id AS attempt_question_id, qq.type, qq.points, qq.correct_bool,
              ans.selected_option_id, ans.selected_bool
       FROM quiz_attempt_questions aq
       JOIN quiz_questions qq ON qq.id = aq.question_id
       LEFT JOIN quiz_attempt_answers ans ON ans.attempt_question_id = aq.id
       WHERE aq.attempt_id = ?`
    )
    .all(attemptRow.id);

  let scoreEarned = 0;
  let scoreTotal = 0;

  for (const row of rows) {
    scoreTotal += row.points;
    if (row.type === 'true_false') {
      if (row.selected_bool !== null && row.selected_bool === row.correct_bool) {
        scoreEarned += row.points;
      }
    } else if (row.selected_option_id !== null) {
      const correct = db
        .prepare('SELECT is_correct FROM quiz_options WHERE id = ?')
        .get(row.selected_option_id);
      if (correct?.is_correct === 1) {
        scoreEarned += row.points;
      }
    }
  }

  db.prepare(
    `UPDATE quiz_attempts
     SET status = ?, submitted_at = ?, score_earned = ?, score_total = ?
     WHERE id = ?`
  ).run(status, String(Date.now()), scoreEarned, scoreTotal, attemptRow.id);

  const updated = getAttemptRow(db, attemptRow.id);
  return { result: mapResult(updated), gradedNow: true };
}

function gradeExpiredAttemptsInTransaction(db, sessionId = null) {
  const now = String(Date.now());
  const expired = sessionId === null
    ? db
        .prepare("SELECT id FROM quiz_attempts WHERE status = 'in_progress' AND deadline_at <= ?")
        .all(now)
    : db
        .prepare("SELECT id FROM quiz_attempts WHERE session_id = ? AND status = 'in_progress' AND deadline_at <= ?")
        .all(sessionId, now);

  for (const row of expired) {
    const attempt = getAttemptRow(db, row.id);
    gradeAttemptInTransaction(db, attempt, 'auto_submitted');
  }
}

function loadAttemptView(db, attemptRow) {
  const questionRows = db
    .prepare(
      `SELECT aq.id AS attempt_question_id, aq.question_id, aq.position,
              qq.type, qq.text, qq.points,
              aa.selected_option_id, aa.selected_bool
       FROM quiz_attempt_questions aq
       JOIN quiz_questions qq ON qq.id = aq.question_id
       LEFT JOIN quiz_attempt_answers aa ON aa.attempt_question_id = aq.id
       WHERE aq.attempt_id = ?
       ORDER BY aq.position, aq.id`
    )
    .all(attemptRow.id);

  const optionStmt = db.prepare(
    `SELECT ao.option_id, ao.position, qo.text
     FROM quiz_attempt_options ao
     JOIN quiz_options qo ON qo.id = ao.option_id
     WHERE ao.attempt_question_id = ?
     ORDER BY ao.position, ao.id`
  );

  const questions = questionRows.map((row) => ({
    id: row.question_id,
    attemptQuestionId: row.attempt_question_id,
    type: row.type,
    text: row.text,
    points: row.points,
    position: row.position,
    ...(row.type === 'mcq'
      ? {
          options: optionStmt.all(row.attempt_question_id).map((option) => ({
            id: option.option_id,
            text: option.text,
            position: option.position
          })),
          selectedOptionId: row.selected_option_id
        }
      : { selectedBool: row.selected_bool === null ? null : row.selected_bool === 1 })
  }));

  return {
    attemptId: attemptRow.id,
    status: attemptRow.status,
    sessionCode: attemptRow.session_code,
    quizTitle: attemptRow.quiz_title,
    courseCode: attemptRow.course_code,
    courseName: attemptRow.course_name,
    studentId: attemptRow.student_id,
    studentName: attemptRow.student_name,
    durationMinutes: attemptRow.duration_minutes,
    startedAt: attemptRow.started_at,
    deadlineAt: attemptRow.deadline_at,
    remainingSeconds: remainingSeconds(attemptRow.deadline_at),
    scoreTotal: questions.reduce((sum, q) => sum + q.points, 0),
    questions,
    ...(attemptRow.status !== 'in_progress' ? { result: mapResult(attemptRow) } : {})
  };
}

function snapshotRandomizedQuestions(db, attemptId, quizId) {
  const questions = db
    .prepare(
      `SELECT id, type FROM quiz_questions WHERE quiz_id = ? ORDER BY position, id`
    )
    .all(quizId);
  if (questions.length === 0) {
    throw conflict(ERRORS.quizHasNoQuestions);
  }

  const insertQuestion = db.prepare(
    'INSERT INTO quiz_attempt_questions (attempt_id, question_id, position) VALUES (?, ?, ?)'
  );
  const loadOptions = db.prepare(
    'SELECT id FROM quiz_options WHERE question_id = ? ORDER BY position, id'
  );
  const insertOption = db.prepare(
    'INSERT INTO quiz_attempt_options (attempt_question_id, option_id, position) VALUES (?, ?, ?)'
  );

  shuffled(questions).forEach((question, position) => {
    const inserted = insertQuestion.run(attemptId, question.id, position);
    const attemptQuestionId = Number(inserted.lastInsertRowid);
    if (question.type === 'mcq') {
      const options = loadOptions.all(question.id);
      shuffled(options).forEach((option, optionPosition) => {
        insertOption.run(attemptQuestionId, option.id, optionPosition);
      });
    }
  });
}

export function createQuizSession(db, body) {
  const payload = requireObject(body);
  const quizId = parsePositiveIntField(payload.quizId, ERRORS.invalidId);
  const requireClientIp = validateBoolean(payload.requireClientIp);

  return runInTransaction(db, () => {
    const quiz = getQuizRow(db, quizId);
    const questionCount = db
      .prepare('SELECT COUNT(*) AS count FROM quiz_questions WHERE quiz_id = ?')
      .get(quizId).count;
    if (questionCount === 0) {
      throw badRequest(ERRORS.quizHasNoQuestions);
    }

    for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt += 1) {
      const code = generateSessionCode();
      const openConflict = db
        .prepare("SELECT 1 FROM quiz_sessions WHERE code = ? AND status = 'open'")
        .get(code);
      if (openConflict) {
        continue;
      }
      try {
        const result = db
          .prepare(
            `INSERT INTO quiz_sessions (quiz_id, course_id, code, duration_minutes, require_client_ip, status)
             VALUES (?, ?, ?, ?, ?, 'open')`
          )
          .run(quizId, quiz.course_id, code, quiz.duration_minutes, requireClientIp ? 1 : 0);
        const row = getSessionRow(db, Number(result.lastInsertRowid));
        return { session: mapSession(row) };
      } catch (error) {
        if (String(error?.message ?? '').includes('idx_quiz_sessions_open_code')) {
          continue;
        }
        throw error;
      }
    }

    throw conflict(ERRORS.couldNotGenerateCode);
  });
}

export function listQuizSessions(db, query = {}) {
  const hasQuizFilter = query.quizId !== undefined && query.quizId !== '';
  const quizId = hasQuizFilter ? parsePositiveIntField(query.quizId) : null;
  const hasCourseFilter = query.courseId !== undefined && query.courseId !== '';
  const courseId = hasCourseFilter ? parsePositiveIntField(query.courseId) : null;

  return runInTransaction(db, () => {
    gradeExpiredAttemptsInTransaction(db);
    if (quizId !== null) {
      getQuizRow(db, quizId);
    }
    const rows = db
      .prepare(
        `SELECT s.id, s.quiz_id, s.course_id, s.code, s.duration_minutes, s.require_client_ip,
                s.status, s.created_at, s.closed_at,
                q.title AS quiz_title,
                c.code AS course_code, c.name AS course_name
         FROM quiz_sessions s
         JOIN quizzes q ON q.id = s.quiz_id
         JOIN courses c ON c.id = s.course_id
         WHERE (? IS NULL OR s.quiz_id = ?) AND (? IS NULL OR s.course_id = ?)
         ORDER BY s.id DESC`
      )
      .all(quizId, quizId, courseId, courseId);
    return {
      sessions: rows.map((row) => mapSession(row, getSessionCounts(db, row.id)))
    };
  });
}

export function getQuizSessionDetail(db, rawSessionId) {
  const sessionId = parsePositiveIntParam(rawSessionId);

  return runInTransaction(db, () => {
    gradeExpiredAttemptsInTransaction(db, sessionId);
    const session = getSessionRow(db, sessionId);
    const attempts = db
      .prepare(
        `SELECT a.id, a.student_id, a.status, a.score_earned, a.score_total,
                a.started_at, a.deadline_at, a.submitted_at,
                st.name AS student_name, st.email AS student_email
         FROM quiz_attempts a
         JOIN students st ON st.student_id = a.student_id
         WHERE a.session_id = ?
         ORDER BY a.id DESC`
      )
      .all(sessionId)
      .map(mapAttemptSummary);
    return { session: mapSession(session, getSessionCounts(db, sessionId)), attempts };
  });
}

export function closeQuizSession(db, rawSessionId) {
  const sessionId = parsePositiveIntParam(rawSessionId);

  return runInTransaction(db, () => {
    const existing = getSessionRow(db, sessionId);
    if (existing.status !== 'closed') {
      db.prepare(
        "UPDATE quiz_sessions SET status = 'closed', closed_at = datetime('now') WHERE id = ?"
      ).run(sessionId);
    }
    const inProgress = db
      .prepare("SELECT id FROM quiz_attempts WHERE session_id = ? AND status = 'in_progress'")
      .all(sessionId);
    for (const row of inProgress) {
      gradeAttemptInTransaction(db, getAttemptRow(db, row.id), 'auto_submitted');
    }
    const session = getSessionRow(db, sessionId);
    return { session: mapSession(session, getSessionCounts(db, sessionId)) };
  });
}

export function joinQuizSession(db, body, { deviceToken, clientIp }) {
  const payload = requireObject(body);
  const code = validateSessionCode(payload.code);
  const studentId = validateStudentId(payload.studentId);
  const token = validateDeviceToken(deviceToken);
  const deviceTokenHash = hashDeviceToken(token);
  const normalizedIp = normalizeClientIp(clientIp);

  return runInTransaction(db, () => {
    gradeExpiredAttemptsInTransaction(db);
    const session = db
      .prepare(
        `SELECT s.id, s.quiz_id, s.course_id, s.code, s.duration_minutes,
                s.require_client_ip, s.status,
                c.code AS course_code, c.name AS course_name
         FROM quiz_sessions s
         JOIN courses c ON c.id = s.course_id
         WHERE s.code = ?`
      )
      .get(code);

    if (!session) {
      throw notFound(ERRORS.sessionCodeNotFound);
    }

    const student = db
      .prepare('SELECT student_id, name FROM students WHERE student_id = ?')
      .get(studentId);
    if (!student) {
      throw notFound(ERRORS.studentNotFound);
    }

    const existingByStudent = db
      .prepare('SELECT id, device_token_hash, status FROM quiz_attempts WHERE session_id = ? AND student_id = ?')
      .get(session.id, studentId);
    if (existingByStudent) {
      if (existingByStudent.device_token_hash !== deviceTokenHash) {
        throw conflict(ERRORS.deviceMismatch);
      }
      const attempt = getAttemptRow(db, existingByStudent.id);
      if (attempt.status === 'in_progress') {
        if (session.status !== 'open') {
          throw conflict(ERRORS.sessionClosed);
        }
        return { attempt: loadAttemptView(db, attempt), created: false };
      }
      return { result: mapResult(attempt), created: false };
    }

    if (session.status !== 'open') {
      throw conflict(ERRORS.sessionClosed);
    }

    const enrollment = db
      .prepare('SELECT 1 FROM enrollments WHERE student_id = ? AND course_id = ?')
      .get(studentId, session.course_id);
    if (!enrollment) {
      throw conflict(ERRORS.studentNotEnrolled);
    }

    const existingByDevice = db
      .prepare('SELECT id, student_id FROM quiz_attempts WHERE session_id = ? AND device_token_hash = ?')
      .get(session.id, deviceTokenHash);
    if (existingByDevice) {
      throw conflict(ERRORS.deviceAlreadyUsed);
    }

    if (session.require_client_ip === 1) {
      const existingByIp = db
        .prepare(
          'SELECT id FROM quiz_attempts WHERE session_id = ? AND client_ip = ? AND device_token_hash != ?'
        )
        .get(session.id, normalizedIp, deviceTokenHash);
      if (existingByIp) {
        throw conflict(ERRORS.ipAlreadyUsed);
      }
    }

    try {
      const now = Date.now();
      const deadline = now + session.duration_minutes * 60 * 1000;
      const result = db
        .prepare(
          `INSERT INTO quiz_attempts
            (session_id, quiz_id, course_id, student_id, device_token_hash, client_ip, status, started_at, deadline_at)
           VALUES (?, ?, ?, ?, ?, ?, 'in_progress', ?, ?)`
        )
        .run(
          session.id,
          session.quiz_id,
          session.course_id,
          studentId,
          deviceTokenHash,
          normalizedIp,
          String(now),
          String(deadline)
        );
      const attemptId = Number(result.lastInsertRowid);
      snapshotRandomizedQuestions(db, attemptId, session.quiz_id);
      return { attempt: loadAttemptView(db, getAttemptRow(db, attemptId)), created: true };
    } catch (error) {
      const message = String(error?.message ?? '');
      if (message.includes('quiz_attempts.session_id, quiz_attempts.student_id')) {
        throw conflict(ERRORS.alreadyAttempted);
      }
      if (message.includes('quiz_attempts.session_id, quiz_attempts.device_token_hash')) {
        throw conflict(ERRORS.deviceAlreadyUsed);
      }
      throw error;
    }
  });
}

function loadAttemptQuestionMap(db, attemptId) {
  const rows = db
    .prepare(
      `SELECT aq.id AS attempt_question_id, aq.question_id, qq.type
       FROM quiz_attempt_questions aq
       JOIN quiz_questions qq ON qq.id = aq.question_id
       WHERE aq.attempt_id = ?`
    )
    .all(attemptId);
  const byAttemptQuestionId = new Map();
  const byQuestionId = new Map();
  for (const row of rows) {
    byAttemptQuestionId.set(row.attempt_question_id, row);
    byQuestionId.set(row.question_id, row);
  }
  return { byAttemptQuestionId, byQuestionId };
}

function normalizeAndSaveAnswers(db, attemptRow, body) {
  const payload = requireObject(body);
  if (!Array.isArray(payload.answers)) {
    throw badRequest(ERRORS.invalidAnswers);
  }

  const { byAttemptQuestionId, byQuestionId } = loadAttemptQuestionMap(db, attemptRow.id);
  const seen = new Set();
  const normalized = payload.answers.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw badRequest(ERRORS.invalidAnswer);
    }
    const questionId = parsePositiveIntField(item.questionId, ERRORS.invalidQuestionId);
    const question = byQuestionId.get(questionId);
    if (!question) {
      throw badRequest(ERRORS.invalidQuestionId);
    }
    if (seen.has(question.attempt_question_id)) {
      throw badRequest(ERRORS.duplicateQuestionAnswer);
    }
    seen.add(question.attempt_question_id);

    const hasOption = Object.prototype.hasOwnProperty.call(item, 'selectedOptionId') && item.selectedOptionId !== null && item.selectedOptionId !== undefined;
    const hasBool = Object.prototype.hasOwnProperty.call(item, 'selectedBool') && item.selectedBool !== null && item.selectedBool !== undefined;

    if (question.type === 'mcq') {
      if (hasBool) {
        throw badRequest(ERRORS.invalidSelectedBool);
      }
      if (!hasOption) {
        return { attemptQuestionId: question.attempt_question_id, selectedOptionId: null, selectedBool: null };
      }
      const optionId = parsePositiveIntField(item.selectedOptionId, ERRORS.invalidOptionId);
      const option = db
        .prepare('SELECT 1 FROM quiz_attempt_options WHERE attempt_question_id = ? AND option_id = ?')
        .get(question.attempt_question_id, optionId);
      if (!option) {
        throw badRequest(ERRORS.invalidOptionId);
      }
      return { attemptQuestionId: question.attempt_question_id, selectedOptionId: optionId, selectedBool: null };
    }

    if (hasOption) {
      throw badRequest(ERRORS.invalidOptionId);
    }
    if (!hasBool) {
      return { attemptQuestionId: question.attempt_question_id, selectedOptionId: null, selectedBool: null };
    }
    if (typeof item.selectedBool !== 'boolean') {
      throw badRequest(ERRORS.invalidSelectedBool);
    }
    return {
      attemptQuestionId: question.attempt_question_id,
      selectedOptionId: null,
      selectedBool: item.selectedBool ? 1 : 0
    };
  });

  const upsert = db.prepare(
    `INSERT INTO quiz_attempt_answers (attempt_question_id, selected_option_id, selected_bool)
     VALUES (?, ?, ?)
     ON CONFLICT(attempt_question_id) DO UPDATE SET
       selected_option_id = excluded.selected_option_id,
       selected_bool = excluded.selected_bool`
  );
  const clear = db.prepare('DELETE FROM quiz_attempt_answers WHERE attempt_question_id = ?');

  for (const answer of normalized) {
    if (answer.selectedOptionId === null && answer.selectedBool === null) {
      clear.run(answer.attemptQuestionId);
    } else {
      upsert.run(answer.attemptQuestionId, answer.selectedOptionId, answer.selectedBool);
    }
  }
  return byAttemptQuestionId;
}

function requireAttemptForDevice(db, attemptId, deviceToken) {
  const token = validateDeviceToken(deviceToken);
  const attempt = getAttemptRow(db, attemptId);
  if (attempt.device_token_hash !== hashDeviceToken(token)) {
    throw conflict(ERRORS.deviceMismatch);
  }
  return attempt;
}

export function saveQuizAnswers(db, rawAttemptId, body, { deviceToken }) {
  const attemptId = parsePositiveIntField(rawAttemptId);

  return runInTransaction(db, () => {
    const attempt = requireAttemptForDevice(db, attemptId, deviceToken);
    if (attempt.status !== 'in_progress') {
      throw conflict(ERRORS.attemptAlreadyGraded);
    }
    if (parseTimestampMs(attempt.deadline_at) <= Date.now()) {
      gradeAttemptInTransaction(db, attempt, 'auto_submitted');
      throw conflict(ERRORS.attemptExpired);
    }

    normalizeAndSaveAnswers(db, attempt, body);
    const updated = getAttemptRow(db, attempt.id);
    return { saved: true, remainingSeconds: remainingSeconds(updated.deadline_at) };
  });
}

export function submitQuizAttempt(db, rawAttemptId, body, { deviceToken }) {
  const attemptId = parsePositiveIntField(rawAttemptId);

  return runInTransaction(db, () => {
    let attempt = requireAttemptForDevice(db, attemptId, deviceToken);
    if (attempt.status !== 'in_progress') {
      return { result: mapResult(attempt) };
    }
    const hasAnswers = body && typeof body === 'object' && !Array.isArray(body) &&
      Object.prototype.hasOwnProperty.call(body, 'answers') && body.answers !== undefined;
    if (hasAnswers) {
      const payload = requireObject(body);
      if (parseTimestampMs(attempt.deadline_at) > Date.now()) {
        normalizeAndSaveAnswers(db, attempt, payload);
        attempt = getAttemptRow(db, attempt.id);
      }
    }
    const status = parseTimestampMs(attempt.deadline_at) <= Date.now() ? 'auto_submitted' : 'submitted';
    const { result } = gradeAttemptInTransaction(db, attempt, status);
    return { result };
  });
}
