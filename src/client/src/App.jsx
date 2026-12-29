import { useCallback, useEffect, useState } from 'react';
import AttendancePage from './pages/AttendancePage.jsx';
import HomePage from './pages/HomePage.jsx';
import QuizPage from './pages/QuizPage.jsx';
import TaDashboardPage from './pages/TaDashboardPage.jsx';
import TaLoginPage from './pages/TaLoginPage.jsx';

export default function App() {
  const [path, setPath] = useState(() => window.location.pathname);

  useEffect(() => {
    function handlePopState() {
      setPath(window.location.pathname);
    }

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const navigate = useCallback((to, { replace = false } = {}) => {
    if (replace) {
      window.history.replaceState(null, '', to);
    } else {
      window.history.pushState(null, '', to);
    }
    setPath(window.location.pathname);
  }, []);

  const isKnownPath = path === '/' || path === '/ta/login' || path === '/ta' || path === '/attendance' || path === '/quiz';

  useEffect(() => {
    if (!isKnownPath) {
      navigate('/', { replace: true });
    }
  }, [isKnownPath, navigate]);

  if (path === '/') {
    return <HomePage navigate={navigate} />;
  }
  if (path === '/attendance') {
    return <AttendancePage navigate={navigate} />;
  }
  if (path === '/quiz') {
    return <QuizPage navigate={navigate} />;
  }
  if (path === '/ta/login') {
    return <TaLoginPage navigate={navigate} />;
  }
  if (path === '/ta') {
    return <TaDashboardPage navigate={navigate} />;
  }
  return null;
}
