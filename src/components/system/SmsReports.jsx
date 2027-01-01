import { useState } from 'react';
import { momentText } from '@/lib/dates';
import { admin } from '@/lib/api';

export function Report({ result }) {
  const numeric = value => Number.isSafeInteger(value) && value >= 0 ? value : 'Unknown';
  return <div role="status">
    <strong>{Number.isSafeInteger(result.delivered) && result.delivered > 0 ? 'Delivery reported' : 'Delivery unconfirmed'}</strong>
    <p>Reference {result.supportRef} / Sent {numeric(result.sent)} / Delivered {numeric(result.delivered)} / Provider status {numeric(result.status)}</p>
  </div>;
}

export default function SmsReports() {
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  async function read(body) {
    if (busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      if (body) {
        const data = await admin.smsReport(body);
        if (!data?.report?.supportRef) throw new Error();
        setResult(data.report);
        if (body.id) setItems(null);
      } else {
        const data = await admin.smsDispatches();
        if (!Array.isArray(data?.items)) throw new Error();
        setItems(data.items);
      }
    } catch (e) {
      setError(e?.statusCode === 403 ? 'System access is required.' : 'Report unavailable. Check the reference and try again.');
    } finally { setBusy(false); }
  }
  return <section aria-label="SMS delivery reports" style={{ padding: '16px 0' }}>
    <h3>SMS delivery reports</h3>
    <p className="i-small">Moolre acceptance does not confirm handset delivery. Check status reads the existing report without sending another text.</p>
    <button className="i-btn i-btn--outline" disabled={busy} onClick={() => read()}>{items ? 'Refresh dispatches' : 'Recent verification texts'}</button>
    {items?.length === 0 && <p>No dispatches recorded yet.</p>}
    {items?.map(item => <div key={item.id} className="i-row">
      <span className="i-row__main">{item.supportRef}<small className="i-row__meta">{item.delivered === undefined ? 'Accepted' : item.delivered > 0 ? 'Delivery reported' : 'Delivery unconfirmed'} / {momentText(item.recordedAt)}</small></span>
      <button className="i-btn i-btn--outline" disabled={busy} onClick={() => read({ id: item.id })}>Check status</button>
    </div>)}
    <form style={{marginBlock:16}} onSubmit={e => {e.preventDefault(); read({reference:reference.trim()});}}>
      <label>Full dispatch reference from older logs
        <input className="i-input" autoComplete="off" required maxLength={36} disabled={busy} value={reference}
          onChange={e=>{setReference(e.target.value); setResult(null); setError('');}} />
      </label>
      <button className="i-btn i-btn--outline" disabled={busy || reference.trim().length!==36}>Check reference</button>
    </form>
    {busy && <p role="status">Checking...</p>}
    {error && <p role="alert">{error}</p>}
    {result && <Report result={result} />}
  </section>;
}
