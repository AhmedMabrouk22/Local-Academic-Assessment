import { useRef, useState } from 'react';

export function CsvImportControl({ apiFetch, endpoint, title, columns, onSuccess }) {
  const inputRef = useRef(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState(null);
  const [rowErrors, setRowErrors] = useState([]);
  const [error, setError] = useState('');

  async function handleImport(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setPending(true);
    setError('');
    setResult(null);
    setRowErrors([]);
    try {
      const csv = await file.text();
      const data = await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({ csv })
      });
      setResult(data);
      if (onSuccess) await onSuccess();
    } catch (err) {
      setError(err.message);
      if (Array.isArray(err.details)) {
        setRowErrors(err.details);
      }
    } finally {
      setPending(false);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    }
  }

  return (
    <div className="csv-control">
      <h4>{title}</h4>
      <p className="hint" dir="ltr" lang="en">{columns}</p>
      <label className="button button-secondary button-small csv-file-label">
        {pending ? 'Importing...' : 'Choose CSV File'}
        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv,text/plain"
          onChange={handleImport}
          disabled={pending}
          hidden
        />
      </label>
      {error ? (
        <div className="alert alert-error" role="alert">
          <p>{error}</p>
          {rowErrors.length > 0 ? (
            <ul className="csv-error-list">
              {rowErrors.map((rowError, index) => (
                <li key={`${rowError.row}-${rowError.field}-${index}`}>
                  Row <span dir="ltr" lang="en">{rowError.row}</span>
                  {rowError.field ? (
                    <> — <span dir="ltr" lang="en">{rowError.field}</span></>
                  ) : null}
                  : {rowError.message}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {result ? (
        <p className="alert alert-success" role="status">
          Imported successfully: <span dir="ltr" lang="en">{result.rows ?? result.questionsImported}</span> rows.
        </p>
      ) : null}
    </div>
  );
}

export async function downloadCsv(apiPath, fallbackFilename) {
  const response = await fetch(`/api/ta${apiPath}`, {
    credentials: 'same-origin'
  });
  if (response.status === 401) {
    throw new Error('Session expired. Please sign in.');
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data?.error || 'Could not export the file.');
  }
  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition') || '';
  const match = /filename="([^"]+)"/.exec(disposition);
  const filename = match ? match[1] : fallbackFilename;
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(url);
}
