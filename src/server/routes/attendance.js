import { Router } from 'express';
import {
  closeAttendanceSession,
  createAttendanceSession,
  getAttendanceSessionDetail,
  listAttendanceSessions,
  reopenAttendanceSession
} from '../services/attendance.js';

export function createTaAttendanceRouter({ db }) {
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('createTaAttendanceRouter requires an initialized db instance.');
  }

  const router = Router();

  router.get('/attendance-sessions', (req, res, next) => {
    try {
      res.status(200).json(listAttendanceSessions(db, req.query ?? {}));
    } catch (error) {
      next(error);
    }
  });

  router.post('/attendance-sessions', (req, res, next) => {
    try {
      res.status(201).json(createAttendanceSession(db, req.body));
    } catch (error) {
      next(error);
    }
  });

  router.get('/attendance-sessions/:sessionId', (req, res, next) => {
    try {
      res.status(200).json(getAttendanceSessionDetail(db, req.params.sessionId));
    } catch (error) {
      next(error);
    }
  });

  router.post('/attendance-sessions/:sessionId/close', (req, res, next) => {
    try {
      res.status(200).json(closeAttendanceSession(db, req.params.sessionId));
    } catch (error) {
      next(error);
    }
  });

  router.post('/attendance-sessions/:sessionId/reopen', (req, res, next) => {
    try {
      res.status(200).json(reopenAttendanceSession(db, req.params.sessionId));
    } catch (error) {
      next(error);
    }
  });

  return router;
}
