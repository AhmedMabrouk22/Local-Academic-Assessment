import { Router } from 'express';
import { parseCookies } from '../middleware/auth.js';
import {
  DEVICE_COOKIE_MAX_AGE_SECONDS,
  DEVICE_COOKIE_NAME,
  generateDeviceToken,
  joinQuizSession,
  saveQuizAnswers,
  submitQuizAttempt
} from '../services/quiz-runtime.js';

function deviceCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: false,
    path: '/',
    maxAge: DEVICE_COOKIE_MAX_AGE_SECONDS * 1000
  };
}

function resolveDeviceToken(req) {
  const cookies = parseCookies(req.headers?.cookie);
  let deviceToken = cookies[DEVICE_COOKIE_NAME];
  let issuedDeviceToken = false;

  if (typeof deviceToken !== 'string' || !/^[a-f0-9]{64}$/i.test(deviceToken.trim())) {
    deviceToken = generateDeviceToken();
    issuedDeviceToken = true;
  } else {
    deviceToken = deviceToken.trim();
  }
  return { deviceToken, issuedDeviceToken };
}

function attachDeviceCookie(res, deviceToken) {
  res.cookie(DEVICE_COOKIE_NAME, deviceToken, deviceCookieOptions());
}

export function createQuizPublicRouter({ db }) {
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('createQuizPublicRouter requires an initialized db instance.');
  }

  const router = Router();

  router.post('/join', (req, res, next) => {
    const { deviceToken, issuedDeviceToken } = resolveDeviceToken(req);
    try {
      const result = joinQuizSession(db, req.body, {
        deviceToken,
        clientIp: req.socket?.remoteAddress ?? ''
      });
      if (issuedDeviceToken) {
        attachDeviceCookie(res, deviceToken);
      }
      return res.status(result.created ? 201 : 200).json({
        ...(result.attempt ? { attempt: result.attempt } : {}),
        ...(result.result ? { result: result.result } : {})
      });
    } catch (error) {
      if (issuedDeviceToken && !res.headersSent) {
        attachDeviceCookie(res, deviceToken);
      }
      return next(error);
    }
  });

  router.patch('/attempts/:attemptId/answers', (req, res, next) => {
    try {
      const result = saveQuizAnswers(db, req.params.attemptId, req.body, {
        deviceToken: parseCookies(req.headers?.cookie)[DEVICE_COOKIE_NAME]
      });
      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  });

  router.post('/attempts/:attemptId/submit', (req, res, next) => {
    try {
      const result = submitQuizAttempt(db, req.params.attemptId, req.body, {
        deviceToken: parseCookies(req.headers?.cookie)[DEVICE_COOKIE_NAME]
      });
      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
