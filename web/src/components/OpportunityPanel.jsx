import React, { useEffect, useRef, useState } from 'react';
import api, { workspaceRequest as req } from '../api.js';
import { useApp } from '../app/context.js';
import { useToast } from '../ui/Toast.jsx';

const stamp = (value) => (value ? new Date(value).toLocaleString() : 'Unknown');
const safe = (value) => {
  try {
    const u = new URL(value);
    return ['https:', 'http:'].includes(u.protocol) &&
      !u.username &&
      !u.password
      ? u.href
      : null;
  } catch {
    return null;
  }
};
export default function OpportunityPanel({ id, onClose, onRun }) {
  const app = useApp(),
    toast = useToast();
  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [rep, setRep] = useState('');
  const [copying, setCopying] = useState(false),
    [copyText, setCopyText] = useState('');
  const panel = useRef(null),
    previousFocus = useRef(document.activeElement),
    close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    let live = true;
    req('/accounts/' + id)
      .then((d) => {
        if (live) setData(d);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [id]);
  useEffect(() => {
    const handler = (e) => {
      if (e.key === 'Escape') close.current();
      if (e.key === 'Tab') {
        const nodes = [
          ...panel.current.querySelectorAll(
            'button:not([disabled]),a[href],input:not([disabled]),select,textarea',
          ),
        ].filter((n) => n.offsetParent !== null);
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        }
        if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => {
      window.removeEventListener('keydown', handler);
      previousFocus.current?.focus();
    };
  }, []);
  const action = async (fn) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const a = data?.metadata?.assessment || {},
    website = data?.domain ? safe('https://' + data.domain) : null;
  const copy = async () => {
    const text = [a.subject, a.message].filter(Boolean).join('\n\n');
    try {
      if (!navigator.clipboard?.writeText) throw new Error();
      await navigator.clipboard.writeText(text);
      toast.success('Draft copied. Review facts before sending.');
    } catch {
      setCopyText(text);
      setCopying(true);
    }
  };
  return (
    <div
      className="ws-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="ws-dossier"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dossier-title"
        tabIndex={-1}
        ref={panel}
      >
        <div className="ws-section-head">
          <div>
            <h2 id="dossier-title">
              {data?.canonical_name || 'Loading account…'}
            </h2>
          </div>
          <button className="btn" onClick={onClose} autoFocus>
            Close
          </button>
        </div>
        {error && (
          <p role="alert" className="ws-alert">
            {error}
          </p>
        )}
        {data && (
          <>
            <p className="muted">
              {data.country} · {data.sector} · {data.warmth_state} ·{' '}
              {data.total_score}/100
            </p>
            <p className="small muted">
              Discovery: {(a.providers || []).join(' + ') || 'Legacy / unknown'}{' '}
              · Assessment: {a.model || (a.cached ? 'cached' : 'pending')}
            </p>
            {website && (
              <a href={website} target="_blank" rel="noopener noreferrer">
                Open official website ↗
              </a>
            )}
            <div className="ws-callout">
              <strong>
                {a.qualified
                  ? 'Fit prospect: review before contacting'
                  : 'Needs review'}
              </strong>
              <p>{a.reviewReason || 'Independent verification required.'}</p>
            </div>
            <section>
              <h3>Why this company</h3>
              <p>{data.why_company || 'Unknown'}</p>
              <h3>Why now</h3>
              <p>{data.why_now || 'No current buying signal established.'}</p>
              <p className="small muted">
                Source event date: {stamp(a.sourcePublishedAt)}
                <br />
                Last fetched / verified: {stamp(data.last_verified_at)}
                <br />
                First discovered: {stamp(data.created_at)}
              </p>
            </section>
            <section>
              <h3>Qualification decision</h3>
              <p>
                {a.outcome
                  ? a.outcome.replaceAll('_', ' ')
                  : 'Legacy assessment; recheck for current qualification rules.'}
              </p>
              <p>
                Business fit: {data.fit_score ?? 'Unknown'}/100 � Demonstrated
                need: {a.demonstratedNeed ? 'Yes' : 'Unconfirmed'} � Explicit
                buying intent: {a.explicitIntent ? 'Confirmed' : 'Unconfirmed'}
              </p>
              <p>Existing capability: {a.existingCapability || 'Unknown'}</p>
              <p>{a.qualificationReason}</p>
              {a.needQuote && <blockquote>{a.needQuote}</blockquote>}
              {safe(a.needSourceUrl) && (
                <a
                  href={safe(a.needSourceUrl)}
                  target="_blank"
                  rel="noreferrer"
                >
                  View need evidence
                </a>
              )}
            </section>
            <section>
              <h3>What to sell</h3>
              <p>
                {a.demonstratedNeed
                  ? data.recommended_service
                  : 'No qualified pitch. Investigate the need first.'}
              </p>
              <p>{a.observedPain}</p>
              <p>{a.brief}</p>
              {a.demonstratedNeed && Array.isArray(a.offerDeliverables) && (
                <ul>
                  {a.offerDeliverables
                    .slice(0, 5)
                    .filter((v) => typeof v === 'string')
                    .map((v, i) => (
                      <li key={i}>{v}</li>
                    ))}
                </ul>
              )}
              {a.demonstratedNeed && a.commercialHypothesis && (
                <p>Potential benefit (hypothesis): {a.commercialHypothesis}</p>
              )}
              <p>
                Next step:{' '}
                {a.nextStep ||
                  'Review the evidence before contacting this business.'}
              </p>
              <p className="muted small">
                Buyer budget: unknown. Project target is your search preference,
                not evidence of a buyer budget.
              </p>
            </section>
            <section>
              <h3>Evidence and observations</h3>
              {data.signals.length ? (
                data.signals.map((s) => (
                  <div className="ws-evidence" key={s.id}>
                    <span className="badge">{s.type.replaceAll('_', ' ')}</span>
                    <p>{s.evidence_excerpt}</p>
                    {safe(s.evidence_url) ? (
                      <a
                        href={safe(s.evidence_url)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        View original source ↗
                      </a>
                    ) : (
                      <span className="muted">Invalid source link</span>
                    )}
                    <small>
                      Detected {stamp(s.detected_at)} · event{' '}
                      {stamp(s.occurred_at)}
                    </small>
                  </div>
                ))
              ) : (
                <p className="muted">No source evidence saved.</p>
              )}
            </section>
            <section>
              <h3>Allocated research cost</h3>
              <p>
                ${Number(data.allocatedStageExposureUsd || 0).toFixed(4)}{' '}
                including retained reservations.
              </p>
              <p className="muted small">{data.stageCostNote}</p>
            </section>
            <section>
              <h3>Contact routes</h3>
              {data.contacts.length ? (
                data.contacts.map((c) => (
                  <div className="ws-evidence" key={c.id}>
                    <strong>{c.work_email || c.phone}</strong>
                    <small>
                      {c.verification_status}{' '}
                      {c.do_not_contact ? '· DO NOT CONTACT' : ''}
                    </small>
                  </div>
                ))
              ) : (
                <p className="muted">
                  No published contact found. Open the source or company contact
                  page; no number has been invented.
                </p>
              )}
            </section>
            <section>
              <h3>Draft message</h3>
              <p className="small muted">
                Generated with the brief. Nothing is sent automatically.
              </p>
              <pre className="ws-draft">
                {a.message || 'No generated draft available.'}
              </pre>
              {a.message && (
                <button className="btn" onClick={copy}>
                  Copy draft
                </button>
              )}
              {copying && (
                <label className="ws-field">
                  <span>
                    Clipboard unavailable over this connection. Select and copy:
                  </span>
                  <textarea
                    readOnly
                    rows={6}
                    value={copyText}
                    onFocus={(e) => e.target.select()}
                  />
                </label>
              )}
            </section>
            <section>
              <h3>Human review and handoff</h3>
              <label className="ws-field">
                <span>Assign to</span>
                <select value={rep} onChange={(e) => setRep(e.target.value)}>
                  <option value="">Choose a team member</option>
                  {app.users
                    .filter((u) => u.active !== false)
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                </select>
              </label>
              <div className="ws-actions">
                <button
                  className="btn primary"
                  disabled={busy || !rep || !a.qualified}
                  onClick={() =>
                    action(async () => {
                      await req('/accounts/' + id + '/assign', {
                        method: 'POST',
                        body: { repId: rep },
                      });
                      toast.success(
                        'Assigned to the sales board. Existing contact history is preserved.',
                      );
                      onClose();
                    })
                  }
                >
                  Approve and assign
                </button>
                <button
                  className="btn"
                  disabled={busy || !a.qualified}
                  onClick={() =>
                    action(async () => {
                      await api.reviewAccount(id, { action: 'approve' });
                      toast.success('Draft saved for human approval.');
                    })
                  }
                >
                  Save reviewed draft
                </button>
                <a
                  className="btn"
                  href={'/monitoring?account=' + encodeURIComponent(id)}
                >
                  Watch company
                </a>
              </div>
            </section>
            <section>
              <h3>Research controls</h3>
              <p className="muted small">
                Recheck reuses unchanged evidence for 24 hours. Refresh fetches
                again and can incur model charges. Run allowance: $2.
              </p>
              <div className="ws-actions">
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    action(async () => {
                      const r = await req('/accounts/' + id + '/research', {
                        method: 'POST',
                        body: { refresh: false, hardCap: 2 },
                      });
                      onRun(r.run.id);
                    })
                  }
                >
                  Recheck with cache
                </button>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    action(async () => {
                      const r = await req('/accounts/' + id + '/research', {
                        method: 'POST',
                        body: { refresh: true, hardCap: 2 },
                      });
                      onRun(r.run.id);
                    })
                  }
                >
                  Refresh evidence
                </button>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    action(async () => {
                      await api.reviewAccount(id, {
                        action: 'reject',
                        reason: 'Rejected during opportunity review',
                      });
                      toast.success('Account rejected.');
                      onClose();
                    })
                  }
                >
                  Reject
                </button>
              </div>
            </section>
            {!!data.outreach.length && (
              <section>
                <h3>Outreach history</h3>
                {data.outreach.map((o) => (
                  <p key={o.id}>
                    {stamp(o.created_at)} · {o.approval_state} · {o.outcome}
                  </p>
                ))}
              </section>
            )}
          </>
        )}
      </section>
    </div>
  );
}
