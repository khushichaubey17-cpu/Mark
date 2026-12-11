import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { LazyMotion, domAnimation, m } from 'motion/react';
import { CalendarClock, Compass, Ellipsis, Lock, RefreshCw, SquareKanban, Trophy } from 'lucide-react';
import api from '../api.js';
import { useApp, useLeads, useLeadsChanged } from '../app/context.js';
import { cx } from '../lib/cx.js';
import { useHotkeys } from '../lib/hooks.js';
import { dayMonth, daysOverdue, isOverdue, money } from '../lib/format.js';
import { Icon } from '../ui/Icon.jsx';
import { Avatar } from '../ui/Avatar.jsx';
import { Kbd } from '../ui/Badge.jsx';
import { Button } from '../ui/Button.jsx';
import { Dialog } from '../ui/Dialog.jsx';
import { Field, Input, SearchInput } from '../ui/Field.jsx';
import { Menu, MenuItem, MenuLabel } from '../ui/Menu.jsx';
import { Select } from '../ui/Select.jsx';
import { Callout, EmptyState, Skeleton } from '../ui/Surface.jsx';
import { SegmentedControl } from '../ui/Tabs.jsx';
import { useToast } from '../ui/Toast.jsx';
import { ScoreTriplet } from '../features/lead/pips.jsx';

const FORWARD = ['todo', 'in_discussion', 'follow_up_1', 'follow_up_2', 'follow_up_3'];
const CLOSED = ['success', 'failed'];

/**
 * Whether a lead may move to a stage, by the same rules the server enforces:
 * one step forward (and only after something has been logged), anywhere
 * backwards, closed from any open stage, and a closed lead reopens only into
 * To Do or In Discussion.
 *
 * This only decides what the board shows while you drag. The server still has
 * the last word on every move, and its reason is what gets reported.
 */
function moveVerdict(lead, to) {
  const from = lead.stage;
  if (from === to) return { same: true };
  const logged = lead.activity_count == null ? null : Number(lead.activity_count);
  if (CLOSED.includes(from)) {
    if (!CLOSED.includes(to) && to !== 'todo' && to !== 'in_discussion') return { blocked: 'A closed lead reopens into To Do or In Discussion' };
    return {};
  }
  if (to === 'success') return logged === 0 ? { blocked: 'Log the call that closed it first' } : {};
  if (to === 'failed') return {};
  const fi = FORWARD.indexOf(from);
  const ti = FORWARD.indexOf(to);
  if (fi === -1 || ti === -1 || ti < fi) return {};
  if (logged === 0) return { blocked: 'Log an activity before moving it forward' };
  if (ti - fi > 1) return { blocked: 'One stage at a time' };
  return {};
}

/** What a card shows. Shared by the card on the board and the copy that follows the pointer. */
function CardBody({ lead }) {
  const overdue = isOverdue(lead.next_due_at) && !CLOSED.includes(lead.stage);
  const days = daysOverdue(lead.next_due_at);
  return (
    <>
      <div className="min-w-0 pr-7">
        <div className="truncate text-sm font-medium leading-5 text-fg">{lead.name}</div>
        <div className="truncate text-xs text-faint">{[lead.category, lead.locality].filter(Boolean).join(' · ')}</div>
      </div>
      <ScoreTriplet lead={lead} className="mt-2" />
      {lead.gaps?.length > 0 ? (
        <ul className="mt-2 flex flex-col gap-0.5">
          {lead.gaps.slice(0, 2).map((g, i) => (
            <li key={i} className="flex gap-1.5 text-xs leading-snug text-muted">
              <span className="mt-[7px] size-1 shrink-0 rounded-full bg-warn" aria-hidden="true" />
              <span className="min-w-0 truncate">{g}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-2.5 flex h-6 items-center gap-2 text-xs">
        <Avatar name={lead.assignee_name} size="sm" title={lead.assignee_name ? 'Owner: ' + lead.assignee_name : false} />
        <span className="min-w-0 flex-1 truncate text-faint">{lead.assignee_name || 'Unassigned'}</span>
        {lead.stage === 'success' && lead.won_amount ? (
          <span className="tabular font-medium text-good-fg">{money(lead.won_amount)}</span>
        ) : overdue ? (
          <span className="tabular flex items-center gap-1 font-medium text-bad-fg">
            <Icon icon={CalendarClock} />
            {days < 1 ? 'overdue' : days + 'd overdue'}
          </span>
        ) : lead.next_due_at && !CLOSED.includes(lead.stage) ? (
          <span className="tabular text-faint">due {dayMonth(lead.next_due_at)}</span>
        ) : null}
      </div>
    </>
  );
}

const CARD = 'relative rounded-md border bg-raised p-3 text-left';

function LeadCard({ lead, stages, dragging, settling, menuOpen, onMenuOpenChange, onOpen, onPointerDown, onMove }) {
  const Wrap = settling ? m.div : 'div';
  const spring = settling
    ? { initial: { scale: 1.05, y: -8 }, animate: { scale: 1, y: 0 }, transition: { type: 'spring', stiffness: 520, damping: 26, mass: 0.8 } }
    : {};
  return (
    <Wrap
      {...spring}
      role="button"
      tabIndex={0}
      data-lead-id={lead.id}
      aria-label={lead.name + ', ' + (lead.category || '') + '. Press Enter to open, M to move.'}
      onPointerDown={onPointerDown}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
      className={cx(
        CARD,
        'group cursor-grab touch-pan-y select-none border-line outline-none transition-colors duration-150 hover:border-line-strong hover:bg-raised-hover focus-visible:border-accent-fg',
        dragging && 'opacity-35'
      )}
    >
      <CardBody lead={lead} />
      <div className="absolute right-1.5 top-1.5" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
        <Menu
          open={menuOpen}
          onOpenChange={onMenuOpenChange}
          trigger={
            <button
              type="button"
              aria-label={'Move ' + lead.name + ' to another stage'}
              className={cx(
                'flex size-6 items-center justify-center rounded-xs text-faint transition-opacity duration-150 hover:bg-wash-strong hover:text-fg',
                'opacity-0 focus-visible:opacity-100 group-hover:opacity-100 group-focus-visible:opacity-100 data-[state=open]:opacity-100'
              )}
            >
              <Icon icon={Ellipsis} />
            </button>
          }
        >
          <MenuLabel>Move to</MenuLabel>
          {stages.map((s) => {
            const v = moveVerdict(lead, s.id);
            return (
              <MenuItem
                key={s.id}
                disabled={Boolean(v.same)}
                hint={v.same ? 'It is here now' : v.blocked ? 'Blocked: ' + v.blocked.toLowerCase() : undefined}
                onSelect={() => onMove(s.id)}
              >
                {s.label}
              </MenuItem>
            );
          })}
        </Menu>
      </div>
    </Wrap>
  );
}

/** Success and failure both demand information the board cannot infer. */
function CloseDialog({ lead, stage, onCancel, onConfirm }) {
  const app = useApp();
  const [lossReason, setLossReason] = useState('');
  const [packageId, setPackageId] = useState(app.packages[0]?.id || '');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);

  const won = stage === 'success';
  const ok = won ? Number(amount) > 0 : Boolean(lossReason);
  const reason = app.lossReasons.find((r) => r.id === lossReason);

  const confirm = async () => {
    if (!ok || busy) return;
    setBusy(true);
    await onConfirm(won ? { proposal: { packageId, amount: Number(amount), currency: app.tenant.currency } } : { lossReason });
    setBusy(false);
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onCancel()}
      size="sm"
      title={won ? 'Close ' + lead.name + ' as won' : 'Close ' + lead.name + ' as lost'}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant={won ? 'primary' : 'danger-solid'} onClick={confirm} loading={busy} disabled={!ok || busy}>
            {busy ? 'Saving' : won ? 'Mark won' : 'Mark lost'}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          confirm();
        }}
      >
        {won ? (
          <>
            <Field label="Package sold">
              <Select aria-label="Package sold" value={packageId} onChange={setPackageId} options={app.packages.map((p) => ({ value: p.id, label: p.name }))} />
            </Field>
            <Field label={'Amount (' + app.tenant.currency + ')'} required>
              <Input type="number" numeric min="0" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
            </Field>
            <Callout tone="info">A won deal without an amount makes every revenue number downstream wrong, so it is required.</Callout>
          </>
        ) : (
          <>
            <Field label="Why was it lost?" required>
              <Select
                aria-label="Why was it lost?"
                placeholder="Pick a reason"
                value={lossReason}
                onChange={setLossReason}
                options={app.lossReasons.map((r) => ({ value: r.id, label: r.label, hint: r.recycle ? 'comes back in ' + r.recycleDays + ' days' : undefined }))}
              />
            </Field>
            {reason?.recycle ? (
              <Callout tone="good">This is a timing loss, not a real one. It will come back automatically in {reason.recycleDays} days.</Callout>
            ) : null}
            {!lossReason ? <Callout tone="warn">Free text here is how loss analytics dies. Pick the closest reason.</Callout> : null}
          </>
        )}
      </form>
    </Dialog>
  );
}

function BoardSkeleton({ stages }) {
  return (
    <div className="flex min-h-0 flex-1 gap-3 overflow-hidden px-6 pb-6" aria-busy="true" aria-label="Loading the board">
      {stages.map((s, i) => (
        <div key={s.id} className="flex w-[292px] shrink-0 flex-col gap-2 rounded-lg border border-line bg-panel p-2">
          <Skeleton className="m-1 h-5 w-28" />
          {Array.from({ length: 3 - (i % 2) }).map((_, j) => (
            <Skeleton key={j} className="h-[132px] rounded-md" />
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * The sales board. Only leads that made it all the way through the discovery
 * pipeline appear here - the server will not return anything else, and the
 * database will not even store a stage on an unqualified lead.
 *
 * Cards are dragged with the pointer (mouse, pen or touch) and can also be
 * moved from each card's menu, so the keyboard reaches everything.
 */
export default function Board() {
  const app = useApp();
  const toast = useToast();
  const { openLead, notify } = useLeads();

  const [board, setBoard] = useState(null);
  // `/board?owner=<user id>` opens on one person's leads - the Overview's team chart links here.
  const [params] = useSearchParams();
  const [filters, setFilters] = useState(() => ({ assignedTo: params.get('owner') || '', tier: '', search: '' }));
  const [search, setSearch] = useState('');
  const [closing, setClosing] = useState(null);
  const [menuFor, setMenuFor] = useState(null);
  const [settled, setSettled] = useState(null);
  const [celebrate, setCelebrate] = useState(0);
  const searchRef = useRef(null);

  // Typing searches after a pause, not on every keystroke.
  useEffect(() => {
    if (search === filters.search) return undefined;
    const t = setTimeout(() => setFilters((f) => ({ ...f, search })), 200);
    return () => clearTimeout(t);
  }, [search, filters.search]);

  // Only the newest load may draw the board: a search answered out of order
  // used to replace the results for what is typed now with an older query's.
  const inFlight = useRef(null);
  const load = useCallback(async () => {
    const params = {};
    if (filters.assignedTo) params.assignedTo = filters.assignedTo;
    if (filters.tier) params.tier = filters.tier;
    if (filters.search) params.search = filters.search;
    inFlight.current?.abort();
    const ctrl = new AbortController();
    inFlight.current = ctrl;
    try {
      const data = await api.board(params, ctrl.signal);
      if (!ctrl.signal.aborted) setBoard(data);
    } catch (e) {
      if (e.name !== 'AbortError' && !ctrl.signal.aborted) toast.error(e);
    }
  }, [filters, toast]);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => () => inFlight.current?.abort(), []);
  useLeadsChanged(load);

  const stageLabel = useMemo(() => Object.fromEntries(app.stages.map((s) => [s.id, s.label])), [app.stages]);

  const move = async (lead, toStage, extra = {}) => {
    try {
      await api.moveStage(lead.id, { stage: toStage, ...extra });
      setSettled(lead.id);
      setTimeout(() => setSettled((id) => (id === lead.id ? null : id)), 700);
      if (toStage === 'success') {
        setCelebrate((n) => n + 1);
        toast.success(lead.name + ' closed as won.');
      }
      notify();
    } catch (e) {
      // The guards are the product working, not an error to bury.
      toast.error(e);
      load();
    }
  };

  const requestMove = (lead, stage) => {
    if (!lead || lead.stage === stage) return;
    // These two need information the board cannot guess.
    if (stage === 'failed' || stage === 'success') {
      setClosing({ lead, stage });
      return;
    }
    move(lead, stage);
  };

  /* ---------------- dragging ---------------- */

  const [drag, setDrag] = useState(null); // { lead, width, height }
  const [hover, setHover] = useState(null);
  const ghostRef = useRef(null);
  const scrollerRef = useRef(null);
  const gesture = useRef(null);
  const suppressClick = useRef(false);

  const endDrag = useCallback(() => {
    const g = gesture.current;
    if (g) {
      window.removeEventListener('pointermove', g.onMove);
      window.removeEventListener('pointerup', g.onUp);
      window.removeEventListener('pointercancel', g.onCancel);
      window.removeEventListener('keydown', g.onKey, true);
      window.removeEventListener('blur', g.onCancel);
      cancelAnimationFrame(g.raf);
    }
    gesture.current = null;
    document.documentElement.classList.remove('is-dragging');
    setDrag(null);
    setHover(null);
  }, []);

  useEffect(() => endDrag, [endDrag]);

  const onCardPointerDown = (lead) => (e) => {
    if (e.button !== 0 || gesture.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const g = {
      lead,
      startX: e.clientX,
      startY: e.clientY,
      dx: e.clientX - rect.left,
      dy: e.clientY - rect.top,
      x: e.clientX,
      y: e.clientY,
      active: false,
      stage: null,
      raf: 0,
    };

    const place = () => {
      const el = ghostRef.current;
      if (el) {
        el.style.setProperty('--x', g.x - g.dx + 'px');
        el.style.setProperty('--y', g.y - g.dy + 'px');
      }
    };

    // While the pointer rests near an edge the board keeps scrolling under it.
    const autoScroll = () => {
      const sc = scrollerRef.current;
      if (sc && g.active) {
        const r = sc.getBoundingClientRect();
        const edge = 72;
        if (g.x < r.left + edge) sc.scrollLeft -= Math.ceil((r.left + edge - g.x) / 5);
        else if (g.x > r.right - edge) sc.scrollLeft += Math.ceil((g.x - (r.right - edge)) / 5);
      }
      g.raf = requestAnimationFrame(autoScroll);
    };

    g.onMove = (ev) => {
      g.x = ev.clientX;
      g.y = ev.clientY;
      if (!g.active) {
        if (Math.hypot(g.x - g.startX, g.y - g.startY) < 6) return;
        g.active = true;
        document.documentElement.classList.add('is-dragging');
        setDrag({ lead, width: rect.width });
        g.raf = requestAnimationFrame(autoScroll);
        requestAnimationFrame(place);
      }
      place();
      const under = document.elementFromPoint(g.x, g.y)?.closest?.('[data-stage]');
      const stage = under ? under.getAttribute('data-stage') : null;
      if (stage !== g.stage) {
        g.stage = stage;
        setHover(stage);
      }
    };
    g.onUp = () => {
      const { active, stage } = g;
      endDrag();
      if (!active) return;
      // The click that follows a drag must not open the card.
      suppressClick.current = true;
      setTimeout(() => { suppressClick.current = false; }, 0);
      if (stage) requestMove(lead, stage);
    };
    g.onCancel = () => endDrag();
    g.onKey = (ev) => {
      if (ev.key === 'Escape' && g.active) {
        ev.stopPropagation();
        endDrag();
      }
    };

    gesture.current = g;
    window.addEventListener('pointermove', g.onMove);
    window.addEventListener('pointerup', g.onUp);
    window.addEventListener('pointercancel', g.onCancel);
    window.addEventListener('keydown', g.onKey, true);
    window.addEventListener('blur', g.onCancel);
  };

  useHotkeys({
    '/': () => searchRef.current?.focus(),
    m: () => {
      const id = document.activeElement?.getAttribute?.('data-lead-id');
      if (!id) return false;
      setMenuFor(id);
      return true;
    },
  });

  /* ---------------- render ---------------- */

  const all = board ? app.stages.flatMap((s) => board.columns[s.id] || []) : [];
  const open = all.filter((l) => !CLOSED.includes(l.stage));
  const overdue = open.filter((l) => isOverdue(l.next_due_at)).length;
  const wonLeads = board ? board.columns.success || [] : [];
  const booked = wonLeads.reduce((n, l) => n + Number(l.won_amount || 0), 0);
  const filtered = Boolean(filters.assignedTo || filters.tier || filters.search);
  const empty = board && board.total === 0;

  return (
    <LazyMotion features={domAnimation} strict>
      <div className="flex h-full flex-col">
        <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-3 px-6 pb-4 pt-5">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-fg">Board</h1>
            {/* Counted from the stages on screen - what is open, what is late, what has closed. */}
            <div className="tabular mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-muted">
              {board ? (
                <>
                  <span>
                    <strong className="font-semibold text-fg">{board.total}</strong> in the pipeline
                  </span>
                  <span>
                    <strong className="font-semibold text-fg">{open.length}</strong> open
                  </span>
                  <span className={overdue ? 'text-bad-fg' : undefined}>
                    <strong className="font-semibold">{overdue}</strong> overdue
                  </span>
                  <span>
                    <strong className="font-semibold text-fg">{wonLeads.length}</strong> won
                    {booked > 0 ? ' · ' + money(booked, app.tenant.currency) : ''}
                  </span>
                  <span>
                    <strong className="font-semibold text-fg">{(board.columns.failed || []).length}</strong> lost
                  </span>
                </>
              ) : (
                <Skeleton className="h-4 w-80" />
              )}
            </div>
          </div>
          <span className="flex-1" />
          <SearchInput
            ref={searchRef}
            className="w-56"
            aria-label="Search leads"
            placeholder="Search leads"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onClear={() => setSearch('')}
            onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()}
            hint={<Kbd>/</Kbd>}
          />
          <Select
            aria-label="Owner"
            className="w-44"
            value={filters.assignedTo}
            onChange={(v) => setFilters({ ...filters, assignedTo: v })}
            options={[{ value: '', label: 'Everyone' }, { value: 'none', label: 'Unassigned' }, ...app.users.map((u) => ({ value: u.id, label: u.name }))]}
          />
          <SegmentedControl
            label="Opportunity tier"
            value={filters.tier}
            onChange={(v) => setFilters({ ...filters, tier: v })}
            options={[
              { value: '', label: 'All tiers' },
              { value: 'A', label: 'A', title: 'Tier A' },
              { value: 'B', label: 'B', title: 'Tier B' },
              { value: 'C', label: 'C', title: 'Tier C' },
            ]}
          />
          <Button variant="ghost" icon={RefreshCw} onClick={load}>
            Refresh
          </Button>
        </div>

        {!board ? (
          <BoardSkeleton stages={app.stages} />
        ) : empty && !filtered ? (
          <EmptyState
            icon={SquareKanban}
            title="Nothing on the board yet"
            action={
              <Button variant="primary" to="/discovery" icon={Compass}>
                Go to Discovery
              </Button>
            }
          >
            Leads reach here only after they have been verified, qualified and approved. Run a sweep in Discovery, then work the verification
            and review queues.
          </EmptyState>
        ) : (
          <div ref={scrollerRef} className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-6 pb-6">
            {app.stages.map((s) => {
              const items = board.columns[s.id] || [];
              const verdict = drag ? moveVerdict(drag.lead, s.id) : null;
              const over = hover === s.id;
              return (
                <section
                  key={s.id}
                  data-stage={s.id}
                  aria-label={s.label + ', ' + items.length + ' leads'}
                  className={cx(
                    'flex w-[292px] shrink-0 flex-col rounded-lg border bg-panel transition-colors duration-150',
                    !drag || verdict.same
                      ? 'border-line'
                      : verdict.blocked
                        ? over
                          ? 'border-bad bg-bad-soft'
                          : 'border-dashed border-bad/40'
                        : over
                          ? 'border-accent-fg bg-accent-soft'
                          : 'border-dashed border-accent/50'
                  )}
                >
                  <header className="flex h-10 shrink-0 items-center gap-2 px-3">
                    {s.id === 'success' ? (
                      <span className="relative flex text-good-fg">
                        <Icon icon={Trophy} />
                        {celebrate > 0 ? (
                          <span key={celebrate} className="pointer-events-none absolute -inset-2 animate-celebrate rounded-full border-2 border-good" aria-hidden="true" />
                        ) : null}
                      </span>
                    ) : (
                      <span className={cx('size-2 rounded-full', s.id === 'failed' ? 'bg-bad' : s.id === 'todo' ? 'bg-neutral' : 'bg-accent')} aria-hidden="true" />
                    )}
                    <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">{s.label}</h2>
                    <span className="tabular rounded-full bg-wash-strong px-2 text-xs font-medium leading-5 text-muted">{items.length}</span>
                  </header>

                  {/* While a card is in the air each column says whether it can land there, and why not. */}
                  {drag && verdict.blocked ? (
                    <p className="mx-2 mb-2 flex items-start gap-1.5 rounded-sm bg-bad-soft px-2 py-1.5 text-xs leading-snug text-bad-fg">
                      <Icon icon={Lock} />
                      {verdict.blocked}
                    </p>
                  ) : null}

                  <div className="flex min-h-16 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
                    {items.length === 0 ? (
                      <div className="px-2 py-5 text-center text-xs text-faint">
                        {filtered ? 'Nothing matches here' : s.id === 'todo' ? 'Approve leads to fill this' : 'Nothing here'}
                      </div>
                    ) : null}
                    {items.map((lead) => (
                      <LeadCard
                        key={lead.id}
                        lead={lead}
                        stages={app.stages}
                        dragging={drag?.lead.id === lead.id}
                        settling={settled === lead.id}
                        menuOpen={menuFor === lead.id}
                        onMenuOpenChange={(o) => setMenuFor(o ? lead.id : null)}
                        onOpen={() => {
                          if (!suppressClick.current) openLead(lead.id);
                        }}
                        onPointerDown={onCardPointerDown(lead)}
                        onMove={(stage) => requestMove(lead, stage)}
                      />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        {/* The copy of the card that follows the pointer: lifted, tilted, and out of the way of hit-testing. */}
        {drag
          ? createPortal(
              <div ref={ghostRef} className="pointer-events-none fixed left-0 top-0 z-[90] w-(--w) translate-x-(--x) translate-y-(--y)" style={{ '--w': drag.width + 'px' }}>
                <m.div
                  className={cx(CARD, 'border-line-strong shadow-drag')}
                  initial={{ scale: 1, rotate: 0 }}
                  animate={{ scale: 1.04, rotate: 1.6 }}
                  transition={{ type: 'spring', stiffness: 480, damping: 24 }}
                >
                  <CardBody lead={drag.lead} />
                </m.div>
                {hover && hover !== drag.lead.stage ? (
                  <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-overlay px-2.5 py-1 text-xs font-medium text-fg shadow-popover">
                    {moveVerdict(drag.lead, hover).blocked ? <Icon icon={Lock} className="text-bad-fg" /> : null}
                    {stageLabel[hover]}
                  </div>
                ) : null}
              </div>,
              document.body
            )
          : null}

        {closing ? (
          <CloseDialog
            {...closing}
            onCancel={() => setClosing(null)}
            onConfirm={async (extra) => {
              await move(closing.lead, closing.stage, extra);
              setClosing(null);
            }}
          />
        ) : null}
      </div>
    </LazyMotion>
  );
}
