const POSITIVE_INT_PATTERN = /^[1-9]\d*$/;
const MAX_TITLE_LENGTH = 120;
const MAX_QUESTION_TEXT_LENGTH = 1000;
const MAX_OPTION_TEXT_LENGTH = 500;
const MIN_DURATION = 1;
const MAX_DURATION = 300;
const MIN_POINTS = 1;
const MAX_POINTS = 100;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;

export const ERRORS = Object.freeze({
  invalidBody: 'Request body must be a valid object.',
  invalidId: 'Invalid ID.',
  invalidTitle: 'Quiz title is required.',
  titleTooLong: 'Quiz title is too long.',
  invalidDuration: 'Quiz duration must be an integer between 1 and 300 minutes.',
  invalidPoints: 'Question points must be an integer between 1 and 100.',
  invalidQuestionType: 'Invalid question type.',
  invalidQuestionText: 'Question text is required.',
  questionTextTooLong: 'Question text is too long.',
  invalidOptionText: 'Option text is required.',
  optionTextTooLong: 'Option text is too long.',
  invalidCorrectAnswer: 'Invalid correct answer.',
  invalidOptions: 'Invalid MCQ options.',
  optionsCount: 'MCQ questions must have between 2 and 6 options.',
  mcqOneCorrect: 'MCQ questions must have exactly one correct answer.',
  tfNoOptions: 'True/false questions do not accept options.',
  courseNotFound: 'Course not found.',
  quizNotFound: 'Quiz not found.',
  questionNotFound: 'Question not found.',
  quizHasSessions: 'This quiz or its questions cannot be modified because it has quiz sessions.'
});

export class QuizzesError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'QuizzesError';
    this.status = status;
    this.expose = true;
  }
}

function badRequest(message) {
  return new QuizzesError(400, message);
}

function notFound(message) {
  return new QuizzesError(404, message);
}

function conflict(message) {
  return new QuizzesError(409, message);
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
  if (typeof raw !== 'string' || !POSITIVE_INT_PATTERN.test(raw)) {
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
    if (!Number.isInteger(value) || !Number.isSafeInteger(value) || value < 1) {
      throw badRequest(message);
    }
    return value;
  }
  if (typeof value === 'string' && POSITIVE_INT_PATTERN.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed)) {
      return parsed;
    }
  }
  throw badRequest(message);
}

function parseOptionalPositiveIntQuery(value) {
  if (value === undefined || value === '') {
    return null;
  }
  return parsePositiveIntField(value, ERRORS.invalidId);
}

function requireTrimmedString(value, requiredMessage) {
  if (typeof value !== 'string') {
    throw badRequest(requiredMessage);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw badRequest(requiredMessage);
  }
  return trimmed;
}

function validateTitle(value) {
  const title = requireTrimmedString(value, ERRORS.invalidTitle);
  if (title.length > MAX_TITLE_LENGTH) {
    throw badRequest(ERRORS.titleTooLong);
  }
  return title;
}

function validateDuration(value) {
  const duration = parsePositiveIntField(value, ERRORS.invalidDuration);
  if (duration < MIN_DURATION || duration > MAX_DURATION) {
    throw badRequest(ERRORS.invalidDuration);
  }
  return duration;
}

function validatePoints(value) {
  const points = parsePositiveIntField(value, ERRORS.invalidPoints);
  if (points < MIN_POINTS || points > MAX_POINTS) {
    throw badRequest(ERRORS.invalidPoints);
  }
  return points;
}

function validateQuestionText(value) {
  const text = requireTrimmedString(value, ERRORS.invalidQuestionText);
  if (text.length > MAX_QUESTION_TEXT_LENGTH) {
    throw badRequest(ERRORS.questionTextTooLong);
  }
  return text;
}

function validateOptionText(value) {
  const text = requireTrimmedString(value, ERRORS.invalidOptionText);
  if (text.length > MAX_OPTION_TEXT_LENGTH) {
    throw badRequest(ERRORS.optionTextTooLong);
  }
  return text;
}

function validateQuestionType(value) {
  if (value !== 'mcq' && value !== 'true_false') {
    throw badRequest(ERRORS.invalidQuestionType);
  }
  return value;
}

function validateCorrectBool(value) {
  if (typeof value !== 'boolean') {
    throw badRequest(ERRORS.invalidCorrectAnswer);
  }
  return value;
}

function getCourseRow(db, courseId) {
  const row = db.prepare('SELECT id, code, name FROM courses WHERE id = ?').get(courseId);
  if (!row) {
    throw notFound(ERRORS.courseNotFound);
  }
  return row;
}

function getQuizRow(db, quizId) {
  const row = db
    .prepare(
      `SELECT q.id, q.course_id, q.title, q.duration_minutes, q.created_at,
              c.code AS course_code, c.name AS course_name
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

function getQuestionRow(db, questionId) {
  const row = db
    .prepare(
      `SELECT q.id, q.quiz_id, q.type, q.text, q.points, q.position, q.correct_bool,
              z.course_id
       FROM quiz_questions q
       JOIN quizzes z ON z.id = q.quiz_id
       WHERE q.id = ?`
    )
    .get(questionId);
  if (!row) {
    throw notFound(ERRORS.questionNotFound);
  }
  return row;
}

function assertQuizHasNoSessions(db, quizId) {
  const row = db.prepare('SELECT 1 AS found FROM quiz_sessions WHERE quiz_id = ? LIMIT 1').get(quizId);
  if (row) {
    throw conflict(ERRORS.quizHasSessions);
  }
}

function mapQuizSummary(row) {
  return {
    id: row.id,
    courseId: row.course_id,
    courseCode: row.course_code,
    courseName: row.course_name,
    title: row.title,
    durationMinutes: row.duration_minutes,
    createdAt: row.created_at,
    questionCount: row.question_count
  };
}

function mapQuizDetail(row, questions) {
  return {
    id: row.id,
    courseId: row.course_id,
    courseCode: row.course_code,
    courseName: row.course_name,
    title: row.title,
    durationMinutes: row.duration_minutes,
    createdAt: row.created_at,
    questions
  };
}

function loadQuestionOptions(db, questionId) {
  return db
    .prepare(
      'SELECT id, text, is_correct, position FROM quiz_options WHERE question_id = ? ORDER BY position, id'
    )
    .all(questionId)
    .map((row) => ({
      id: row.id,
      text: row.text,
      isCorrect: row.is_correct === 1,
      position: row.position
    }));
}

function loadQuizQuestions(db, quizId) {
  const rows = db
    .prepare(
      `SELECT id, quiz_id, type, text, points, position, correct_bool
       FROM quiz_questions
       WHERE quiz_id = ?
       ORDER BY position, id`
    )
    .all(quizId);

  return rows.map((row) => {
    const base = {
      id: row.id,
      quizId: row.quiz_id,
      type: row.type,
      text: row.text,
      points: row.points,
      position: row.position
    };
    if (row.type === 'true_false') {
      return { ...base, correctBool: row.correct_bool === 1 };
    }
    return { ...base, options: loadQuestionOptions(db, row.id) };
  });
}

function validateMcqOptions(value) {
  if (!Array.isArray(value)) {
    throw badRequest(ERRORS.invalidOptions);
  }
  if (value.length < MIN_OPTIONS || value.length > MAX_OPTIONS) {
    throw badRequest(ERRORS.optionsCount);
  }
  let correctCount = 0;
  const options = value.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw badRequest(ERRORS.invalidOptions);
    }
    const text = validateOptionText(item.text);
    if (typeof item.isCorrect !== 'boolean') {
      throw badRequest(ERRORS.invalidCorrectAnswer);
    }
    if (item.isCorrect) correctCount += 1;
    return { text, isCorrect: item.isCorrect, position: index };
  });
  if (correctCount !== 1) {
    throw badRequest(ERRORS.mcqOneCorrect);
  }
  return options;
}

function insertMcqOptions(db, questionId, options) {
  const stmt = db.prepare(
    'INSERT INTO quiz_options (question_id, text, is_correct, position) VALUES (?, ?, ?, ?)'
  );
  for (const option of options) {
    stmt.run(questionId, option.text, option.isCorrect ? 1 : 0, option.position);
  }
}

function normalizeQuestionPayload(body) {
  const payload = requireObject(body);
  const type = validateQuestionType(payload.type);
  const text = validateQuestionText(payload.text);
  const points = validatePoints(payload.points);

  if (type === 'true_false') {
    if (Object.prototype.hasOwnProperty.call(payload, 'options') && payload.options !== undefined) {
      throw badRequest(ERRORS.tfNoOptions);
    }
    const correctBool = validateCorrectBool(payload.correctBool);
    return { type, text, points, correctBool, options: null };
  }

  const options = validateMcqOptions(payload.options);
  if (Object.prototype.hasOwnProperty.call(payload, 'correctBool') && payload.correctBool !== undefined) {
    // ignore? no, better reject to avoid ambiguity
    throw badRequest(ERRORS.invalidCorrectAnswer);
  }
  return { type, text, points, correctBool: null, options };
}

export function listQuizzes(db, query = {}) {
  const courseId = parseOptionalPositiveIntQuery(query.courseId);
  return runInTransaction(db, () => {
    if (courseId !== null) {
      getCourseRow(db, courseId);
    }
    const rows = db
      .prepare(
        `SELECT q.id, q.course_id, q.title, q.duration_minutes, q.created_at,
                c.code AS course_code, c.name AS course_name,
                COUNT(qq.id) AS question_count
         FROM quizzes q
         JOIN courses c ON c.id = q.course_id
         LEFT JOIN quiz_questions qq ON qq.quiz_id = q.id
         WHERE (? IS NULL OR q.course_id = ?)
         GROUP BY q.id
         ORDER BY q.id DESC`
      )
      .all(courseId, courseId);
    return { quizzes: rows.map(mapQuizSummary) };
  });
}

export function getQuizDetail(db, rawQuizId) {
  const quizId = parsePositiveIntParam(rawQuizId);
  return runInTransaction(db, () => {
    const quiz = getQuizRow(db, quizId);
    const questions = loadQuizQuestions(db, quizId);
    return { quiz: mapQuizDetail(quiz, questions) };
  });
}

export function createQuiz(db, body) {
  const payload = requireObject(body);
  const courseId = parsePositiveIntField(payload.courseId, ERRORS.invalidId);
  const title = validateTitle(payload.title);
  const durationMinutes = validateDuration(payload.durationMinutes);

  return runInTransaction(db, () => {
    getCourseRow(db, courseId);
    const result = db
      .prepare('INSERT INTO quizzes (course_id, title, duration_minutes) VALUES (?, ?, ?)')
      .run(courseId, title, durationMinutes);
    const quiz = getQuizRow(db, Number(result.lastInsertRowid));
    return { quiz: mapQuizDetail(quiz, []) };
  });
}

export function updateQuiz(db, rawQuizId, body) {
  const quizId = parsePositiveIntParam(rawQuizId);
  const payload = requireObject(body);
  const title = validateTitle(payload.title);
  const durationMinutes = validateDuration(payload.durationMinutes);

  return runInTransaction(db, () => {
    getQuizRow(db, quizId);
    assertQuizHasNoSessions(db, quizId);
    db.prepare('UPDATE quizzes SET title = ?, duration_minutes = ? WHERE id = ?').run(
      title,
      durationMinutes,
      quizId
    );
    const quiz = getQuizRow(db, quizId);
    const questions = loadQuizQuestions(db, quizId);
    return { quiz: mapQuizDetail(quiz, questions) };
  });
}

export function deleteQuiz(db, rawQuizId) {
  const quizId = parsePositiveIntParam(rawQuizId);
  return runInTransaction(db, () => {
    getQuizRow(db, quizId);
    assertQuizHasNoSessions(db, quizId);
    db.prepare('DELETE FROM quizzes WHERE id = ?').run(quizId);
    return { deleted: true };
  });
}

export function createQuestion(db, rawQuizId, body) {
  const quizId = parsePositiveIntParam(rawQuizId);
  const question = normalizeQuestionPayload(body);

  return runInTransaction(db, () => {
    getQuizRow(db, quizId);
    assertQuizHasNoSessions(db, quizId);
    const next = db
      .prepare('SELECT COALESCE(MAX(position), -1) + 1 AS next_pos FROM quiz_questions WHERE quiz_id = ?')
      .get(quizId).next_pos;
    const result = db
      .prepare(
        `INSERT INTO quiz_questions (quiz_id, type, text, points, position, correct_bool)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(quizId, question.type, question.text, question.points, next, question.correctBool === null ? null : (question.correctBool ? 1 : 0));
    const questionId = Number(result.lastInsertRowid);
    if (question.type === 'mcq') {
      insertMcqOptions(db, questionId, question.options);
    }
    const row = getQuestionRow(db, questionId);
    const mapped = loadQuizQuestions(db, quizId).find((q) => q.id === questionId);
    // mapped should exist
    return { question: mapped ?? mapQuestionRowFallback(row, db) };
  });
}

function mapQuestionRowFallback(row, db) {
  const base = {
    id: row.id,
    quizId: row.quiz_id,
    type: row.type,
    text: row.text,
    points: row.points,
    position: row.position
  };
  if (row.type === 'true_false') {
    return { ...base, correctBool: row.correct_bool === 1 };
  }
  return { ...base, options: loadQuestionOptions(db, row.id) };
}

export function updateQuestion(db, rawQuestionId, body) {
  const questionId = parsePositiveIntParam(rawQuestionId);
  const question = normalizeQuestionPayload(body);

  return runInTransaction(db, () => {
    const existing = getQuestionRow(db, questionId);
    assertQuizHasNoSessions(db, existing.quiz_id);
    db.prepare(
      `UPDATE quiz_questions
       SET type = ?, text = ?, points = ?, correct_bool = ?
       WHERE id = ?`
    ).run(
      question.type,
      question.text,
      question.points,
      question.correctBool === null ? null : (question.correctBool ? 1 : 0),
      questionId
    );

    db.prepare('DELETE FROM quiz_options WHERE question_id = ?').run(questionId);
    if (question.type === 'mcq') {
      insertMcqOptions(db, questionId, question.options);
    }

    const mapped = loadQuizQuestions(db, existing.quiz_id).find((q) => q.id === questionId);
    return { question: mapped ?? mapQuestionRowFallback(getQuestionRow(db, questionId), db) };
  });
}

export function deleteQuestion(db, rawQuestionId) {
  const questionId = parsePositiveIntParam(rawQuestionId);
  return runInTransaction(db, () => {
    const existing = getQuestionRow(db, questionId);
    assertQuizHasNoSessions(db, existing.quiz_id);
    db.prepare('DELETE FROM quiz_questions WHERE id = ?').run(questionId);
    return { deleted: true };
  });
}
