import HealthStatus from '../components/HealthStatus.jsx';

export default function HomePage({ navigate }) {
  function handleLoginClick(event) {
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
    navigate('/ta/login');
  }

  return (
    <main className="shell">
      <section className="card" aria-labelledby="app-title">
        <h1 id="app-title">نظام التقييم الأكاديمي المحلي</h1>
        <p className="subtitle">خادم الحضور والاختبارات عبر الشبكة المحلية بدون إنترنت</p>
        <HealthStatus />
        <div className="actions">
          <a href="/ta/login" className="button button-primary" onClick={handleLoginClick}>
            دخول المدرس
          </a>
        </div>
      </section>
    </main>
  );
}
