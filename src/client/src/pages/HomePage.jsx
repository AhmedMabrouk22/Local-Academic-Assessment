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
    <main className="shell home-shell">
      <section className="home-hero" aria-labelledby="app-title">
        <h1 id="app-title">Local Academic Assessment</h1>
        <p className="subtitle">
          Check in to attendance or take a quiz on your lab PC using a code from your TA.
        </p>
      </section>

      <nav className="home-grid" aria-label="Student actions">
        <a
          href="/attendance"
          className="home-action-card"
          onClick={(event) => handleNav(event, '/attendance')}
        >
          <span className="home-card-tag" aria-hidden="true">01</span>
          <h2>Attendance</h2>
          <p>Mark your attendance with the session code provided by your TA.</p>
          <span className="home-card-link">Go to Attendance →</span>
        </a>
        <a
          href="/quiz"
          className="home-action-card"
          onClick={(event) => handleNav(event, '/quiz')}
        >
          <span className="home-card-tag" aria-hidden="true">02</span>
          <h2>Quiz</h2>
          <p>Start or resume a quiz with your quiz code and Student ID.</p>
          <span className="home-card-link">Go to Quiz →</span>
        </a>
      </nav>
    </main>
  );
}
