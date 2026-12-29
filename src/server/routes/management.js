import { Router } from 'express';
import {
  createCourse,
  createGroup,
  createStudent,
  getCourseEnrollments,
  listCourses,
  listStudents,
  updateCourse,
  updateGroup,
  updateStudent,
  upsertEnrollment
} from '../services/management.js';

export function createTaManagementRouter({ db }) {
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('createTaManagementRouter requires an initialized db instance.');
  }

  const router = Router();

  router.get('/courses', (req, res, next) => {
    try {
      res.status(200).json(listCourses(db));
    } catch (error) {
      next(error);
    }
  });

  router.post('/courses', (req, res, next) => {
    try {
      res.status(201).json(createCourse(db, req.body));
    } catch (error) {
      next(error);
    }
  });

  router.put('/courses/:courseId', (req, res, next) => {
    try {
      res.status(200).json(updateCourse(db, req.params.courseId, req.body));
    } catch (error) {
      next(error);
    }
  });

  router.post('/courses/:courseId/groups', (req, res, next) => {
    try {
      res.status(201).json(createGroup(db, req.params.courseId, req.body));
    } catch (error) {
      next(error);
    }
  });

  router.put('/groups/:groupId', (req, res, next) => {
    try {
      res.status(200).json(updateGroup(db, req.params.groupId, req.body));
    } catch (error) {
      next(error);
    }
  });

  router.get('/students', (req, res, next) => {
    try {
      res.status(200).json(listStudents(db));
    } catch (error) {
      next(error);
    }
  });

  router.post('/students', (req, res, next) => {
    try {
      res.status(201).json(createStudent(db, req.body));
    } catch (error) {
      next(error);
    }
  });

  router.put('/students/:studentId', (req, res, next) => {
    try {
      res.status(200).json(updateStudent(db, req.params.studentId, req.body));
    } catch (error) {
      next(error);
    }
  });

  router.get('/courses/:courseId/enrollments', (req, res, next) => {
    try {
      res.status(200).json(getCourseEnrollments(db, req.params.courseId));
    } catch (error) {
      next(error);
    }
  });

  router.put('/courses/:courseId/enrollments', (req, res, next) => {
    try {
      res.status(200).json(upsertEnrollment(db, req.params.courseId, req.body));
    } catch (error) {
      next(error);
    }
  });

  return router;
}
