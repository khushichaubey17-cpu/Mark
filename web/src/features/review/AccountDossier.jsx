import React from 'react';
import { ExternalLink, X } from 'lucide-react';
import { humanize } from '../../lib/format.js';
import { copyText } from '../../lib/hooks.js';
import { Icon } from '../../ui/Icon.jsx';
import { Badge } from '../../ui/Badge.jsx';
import { Button, IconButton } from '../../ui/Button.jsx';
import { Card, EmptyState, Overline, Skeleton } from '../../ui/Surface.jsx';
import { Sheet } from '../../ui/Sheet.jsx';
import { useToast } from '../../ui/Toast.jsx';

const APPROVAL_TONE = { approved: 'good', pending: 'warn', rejected: 'bad' };

/**
 * One platform account's evidence and outreach drafts. Drafts are for a person
 * to review and send by hand; nothing here sends anything.
 */
export default function AccountDossier({ dossier, loading, onClose }) {
  const toast = useToast();
  const open = Boolean(dossier || loading);
  const signals = dossier?.signals || [];
  const drafts = dossier?.outreach || [];

  return (
    <Sheet open={open} onOpenChange={(o) => (o ? null : onClose())} label="Evidence and drafts" width="w-[min(720px,100vw)]">
      <div className="flex h-full flex-col">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-6 py-4">
          <div className="min-w-0 flex-1">
            <Overline>Evidence and drafts</Overline>
            <h2 className="mt-1 truncate text-lg font-semibold tracking-tight text-fg">{dossier?.canonical_name || 'Account'}</h2>
          </div>
          <IconButton icon={X} label="Close" size="sm" tooltip={false} onClick={onClose} />
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          {loading || !dossier ? (
            <div className="flex flex-col gap-4">
              <Skeleton className="h-28" />
              <Skeleton className="h-44" />
            </div>
          ) : (
            <div className="flex flex-col gap-6">
              <section className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold text-fg">
                  Evidence <span className="tabular text-faint">{signals.length}</span>
                </h3>
                {signals.length === 0 ? (
                  <p className="text-sm text-faint">No evidence recorded.</p>
                ) : (
                  signals.map((s) => (
                    <Card key={s.id} className="flex flex-col gap-2 p-4">
                      <div className="flex items-center gap-2">
                        {s.type ? <Badge tone="info">{humanize(s.type)}</Badge> : null}
                        {s.source_name ? <span className="truncate text-xs text-faint">{s.source_name}</span> : null}
                        <span className="flex-1" />
                        {s.evidence_url ? (
                          <a
                            href={s.evidence_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-accent-fg hover:underline"
                          >
                            Source <Icon icon={ExternalLink} size={12} />
                          </a>
                        ) : null}
                      </div>
                      {s.evidence_excerpt ? <p className="text-sm text-muted">{s.evidence_excerpt}</p> : null}
                    </Card>
                  ))
                )}
              </section>

              <section className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold text-fg">
                  Drafts <span className="tabular text-faint">{drafts.length}</span>
                </h3>
                {drafts.length === 0 ? (
                  <EmptyState heading="h4" title="No drafts yet" />
                ) : (
                  drafts.map((d) => (
                    <Card key={d.id} className="flex flex-col gap-3 p-4">
                      <div className="flex items-start gap-2">
                        <h4 className="min-w-0 flex-1 text-sm font-semibold text-fg">{d.subject || 'Untitled draft'}</h4>
                        {d.approval_state ? <Badge tone={APPROVAL_TONE[d.approval_state] || 'neutral'}>{humanize(d.approval_state)}</Badge> : null}
                      </div>
                      <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-md border border-line bg-raised p-3 font-sans text-sm text-muted">
                        {d.body}
                      </pre>
                      <div>
                        <Button
                          size="sm"
                          disabled={!d.body}
                          onClick={async () => {
                            if (await copyText(d.body)) toast.success('Draft copied for manual review and sending.');
                            else toast.error('Clipboard unavailable. Select the draft and copy it manually.');
                          }}
                        >
                          Copy draft
                        </Button>
                      </div>
                    </Card>
                  ))
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}
