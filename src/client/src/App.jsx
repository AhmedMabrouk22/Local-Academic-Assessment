import { useEffect, useState } from 'react';

export default function App() {
  const [health, setHealth] = useState({ state: 'loading', message: 'جاري التحقق من حالة الخادم...' });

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
            ? 'الخادم وقاعدة البيانات جاهزان.'
            : 'استجابة غير متوقعة من الخادم.'
        });
      })
      .catch(() => {
        if (!active) return;
        setHealth({
          state: 'error',
          message: 'تعذّر الاتصال بنقطة فحص الخادم.'
        });
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="shell">
      <section className="card" aria-labelledby="app-title">
        <h1 id="app-title">نظام التقييم الأكاديمي المحلي</h1>
        <p className="subtitle">خادم الحضور والاختبارات عبر الشبكة المحلية بدون إنترنت</p>
        <p className={`status status-${health.state}`} role="status">
          {health.message}
        </p>
      </section>
    </main>
  );
}
