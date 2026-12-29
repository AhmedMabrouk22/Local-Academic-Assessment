import { useEffect, useState } from 'react';

export default function HealthStatus() {
  const [health, setHealth] = useState({ state: 'loading', message: 'Checking server status...' });

  useEffect(() => {
    let active = true;

    fetch('/api/health')
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return response.json();
      })
      .then((data) => {
        if (!active) return;
        const ok = data.status === 'ok' && data.db === 'ok';
        setHealth({
          state: ok ? 'ok' : 'error',
          message: ok
            ? 'Server and database are ready.'
            : 'Unexpected response from server.'
        });
      })
      .catch(() => {
        if (!active) return;
        setHealth({
          state: 'error',
          message: 'Could not reach the health check endpoint.'
        });
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <p className={`status status-${health.state}`} role="status">
      {health.message}
    </p>
  );
}
