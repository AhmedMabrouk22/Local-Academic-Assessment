import { Router } from 'express';
import {
  createQuestion,
  createQuiz,
  deleteQuestion,
  deleteQuiz,
  getQuizDetail,
  listQuizzes,
  updateQuestion,
  updateQuiz
} from '../services/quizzes.js';

export function createTaQuizzesRouter({ db }) {
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('createTaQuizzesRouter requires an initialized db instance.');
  }

  const router = Router();

  router.get('/quizzes', (req, res, next) => {
    try {
      res.status(200).json(listQuizzes(db, req.query ?? {}));
    } catch (error) {
      next(error);
    }
  });

  router.post('/quizzes', (req, res, next) => {
    try {
      res.status(201).json(createQuiz(db, req.body));
    } catch (error) {
      next(error);
    }
  });

  router.get('/quizzes/:quizId', (req, res, next) => {
    try {
      res.status(200).json(getQuizDetail(db, req.params.quizId));
    } catch (error) {
      next(error);
    }
  });

  router.put('/quizzes/:quizId', (req, res, next) => {
    try {
      res.status(200).json(updateQuiz(db, req.params.quizId, req.body));
    } catch (error) {
      next(error);
    }
  });

  router.delete('/quizzes/:quizId', (req, res, next) => {
    try {
      res.status(200).json(deleteQuiz(db, req.params.quizId));
    } catch (error) {
      next(error);
    }
  });

  router.post('/quizzes/:quizId/questions', (req, res, next) => {
    try {
      res.status(201).json(createQuestion(db, req.params.quizId, req.body));
    } catch (error) {
      next(error);
    }
  });

  router.put('/questions/:questionId', (req, res, next) => {
    try {
      res.status(200).json(updateQuestion(db, req.params.questionId, req.body));
    } catch (error) {
      next(error);
    }
  });

  router.delete('/questions/:questionId', (req, res, next) => {
    try {
      res.status(200).json(deleteQuestion(db, req.params.questionId));
    } catch (error) {
      next(error);
    }
  });

  return router;
}
