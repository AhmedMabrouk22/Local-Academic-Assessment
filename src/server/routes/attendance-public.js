import { Router } from 'express';
import { parseCookies } from '../middleware/auth.js';
import {
  DEVICE_COOKIE_MAX_AGE_SECONDS,
  DEVICE_COOKIE_NAME,
  checkInToAttendanceSession,
  generateDeviceToken
} from '../services/attendance.js';

function deviceCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: false,
    path: '/',
    maxAge: DEVICE_COOKIE_MAX_AGE_SECONDS * 1000
  };
}

export function createAttendancePublicRouter({ db }) {
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('createAttendancePublicRouter requires an initialized db instance.');
  }

  const router = Router();

  router.post('/check-in', (req, res, next) => {
    const cookies = parseCookies(req.headers?.cookie);
    let deviceToken = cookies[DEVICE_COOKIE_NAME];
    let issuedDeviceToken = false;

    if (typeof deviceToken !== 'string' || !/^[a-f0-9]{64}$/i.test(deviceToken.trim())) {
      deviceToken = generateDeviceToken();
      issuedDeviceToken = true;
    } else {
      deviceToken = deviceToken.trim();
    }

    try {
      const result = checkInToAttendanceSession(db, req.body, {
        deviceToken,
        clientIp: req.socket?.remoteAddress ?? ''
      });

      if (issuedDeviceToken) {
        res.cookie(DEVICE_COOKIE_NAME, deviceToken, deviceCookieOptions());
      }

      return res.status(201).json(result);
    } catch (error) {
      if (issuedDeviceToken && !res.headersSent) {
        res.cookie(DEVICE_COOKIE_NAME, deviceToken, deviceCookieOptions());
      }
      return next(error);
    }
  });

  return router;
}
