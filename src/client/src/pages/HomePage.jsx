import HealthStatus from '../components/HealthStatus.jsx';

export default function HomePage({ navigate }) {
  function handleNav(event, to) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    navigate(to);
  }

  return (
    <main className="shell">
      <section className="card" aria-labelledby="app-title">
        <h1 id="app-title">نظام التقييم الأكاديمي المحلي</h1>
        <p className="subtitle">خادم الحضور والاختبارات عبر الشبكة المحلية بدون إنترنت</p>
        <HealthStatus />
        <div className="actions">
          <a href="/attendance" className="button button-primary" onClick={(event) => handleNav(event, '/attendance')}>
            تسجيل الحضور
          </a>
          <a href="/quiz" className="button button-primary" onClick={(event) => handleNav(event, '/quiz')}>
            أداء الاختبار
          </a>
          <a href="/ta/login" className="button button-secondary" onClick={(event) => handleNav(event, '/ta/login')}>
            دخول المدرس
          </a>
        </div>
      </section>
    </main>
  );
}
