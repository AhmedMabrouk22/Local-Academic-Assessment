import { Router } from 'express';
import {
  closeQuizSession,
  createQuizSession,
  getQuizSessionDetail,
  listQuizSessions
} from '../services/quiz-runtime.js';

export function createTaQuizRuntimeRouter({ db }) {
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('createTaQuizRuntimeRouter requires an initialized db instance.');
  }

  const router = Router();

  router.get('/quiz-sessions', (req, res, next) => {
    try {
      res.status(200).json(listQuizSessions(db, req.query ?? {}));
    } catch (error) {
      next(error);
    }
  });

  router.post('/quiz-sessions', (req, res, next) => {
    try {
      res.status(201).json(createQuizSession(db, req.body));
    } catch (error) {
      next(error);
    }
  });

  router.get('/quiz-sessions/:sessionId', (req, res, next) => {
    try {
      res.status(200).json(getQuizSessionDetail(db, req.params.sessionId));
    } catch (error) {
      next(error);
    }
  });

  router.post('/quiz-sessions/:sessionId/close', (req, res, next) => {
    try {
      res.status(200).json(closeQuizSession(db, req.params.sessionId));
    } catch (error) {
      next(error);
    }
  });

  return router;
}
