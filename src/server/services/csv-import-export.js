import { parseCsv, validateHeaders, formulaSafeValue, csvResponse, CsvError } from './csv.js';

export const ROSTER_HEADERS = ['student_id', 'name', 'email', 'course_code', 'group_code'];
export const QUESTION_HEADERS = ['type', 'text', 'points', 'option_1', 'option_2', 'option_3', 'option_4', 'option_5', 'option_6', 'correct_option'];
export const ATTENDANCE_EXPORT_HEADERS = ['session_code', 'course_code', 'course_name', 'group_code', 'group_name', 'student_id', 'student_name', 'student_email', 'assigned_group_code', 'assigned_group_name', 'is_cross_group', 'checked_in_at', 'client_ip'];
export const QUIZ_GRADES_EXPORT_HEADERS = ['session_code', 'quiz_title', 'course_code', 'course_name', 'student_id', 'student_name', 'student_email', 'status', 'score_earned', 'score_total', 'submitted_at', 'deadline_at'];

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

export function importRosterCsv(db, body) {
  void db;
  void body;
  throw badRequest('لم يتم تنفيذ استيراد ملف الطلاب بعد.');
}

export function importQuizQuestionsCsv(db, quizId, body) {
  void db;
  void quizId;
  void body;
  throw badRequest('لم يتم تنفيذ استيراد أسئلة الاختبار بعد.');
}

export function exportAttendanceCsv(db, sessionId, res) {
  void db;
  void sessionId;
  void res;
  throw badRequest('لم يتم تنفيذ تصدير الحضور بعد.');
}

export function exportQuizGradesCsv(db, sessionId, res) {
  void db;
  void sessionId;
  void res;
  throw badRequest('لم يتم تنفيذ تصدير الدرجات بعد.');
}
