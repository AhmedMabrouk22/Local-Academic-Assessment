import { Router } from 'express';
import {
  exportAttendanceCsv,
  exportQuizGradesCsv,
  importQuizQuestionsCsv,
  importRosterCsv
} from '../services/csv-import-export.js';

export function createTaCsvRouter({ db }) {
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('createTaCsvRouter requires an initialized db instance.');
  }

  const router = Router();

  router.post('/students/import-csv', (req, res, next) => {
    try {
      const result = importRosterCsv(db, req.body);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  });

  router.post('/quizzes/:quizId/import-questions-csv', (req, res, next) => {
    try {
      const result = importQuizQuestionsCsv(db, req.params.quizId, req.body);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  });

  router.get('/attendance-sessions/:sessionId/export.csv', (req, res, next) => {
    try {
      exportAttendanceCsv(db, req.params.sessionId, res);
    } catch (error) {
      next(error);
    }
  });

  router.get('/quiz-sessions/:sessionId/export.csv', (req, res, next) => {
    try {
      exportQuizGradesCsv(db, req.params.sessionId, res);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
