import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Calendar,
  Check,
  CheckCircle2,
  CircleAlert,
  Compass,
  Copy,
  DollarSign,
  ExternalLink,
  Flame,
  Globe,
  HelpCircle,
  Info,
  Layers,
  Mail,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  Trophy,
  User,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { useTheme } from '../app/context.js';
import { cx } from '../lib/cx.js';
import { Icon } from '../ui/Icon.jsx';
import { Avatar } from '../ui/Avatar.jsx';
import { Badge, Chip, Kbd } from '../ui/Badge.jsx';
import { Button, IconButton } from '../ui/Button.jsx';
import { CountUp, Meter, ScoreChip, ScoreRing, Sparkline, Stat, StatTile, Ticker } from '../ui/Figures.jsx';
import { Checkbox, Field, Input, SearchInput, Switch, Textarea } from '../ui/Field.jsx';
import { Select } from '../ui/Select.jsx';
import { Card, CardBody, CardHeader, Callout, CopyButton, Divider, EmptyState, KV, KVRow, Overline, Page, PageHeader, Progress, Skeleton, Stepper } from '../ui/Surface.jsx';
import { BarList, FunnelBars, SegmentedBar } from '../ui/charts/Bars.jsx';
import { Table, TableEmpty, Td, Th, Tr } from '../ui/Table.jsx';
import { SegmentedControl, TabPanel, Tabs } from '../ui/Tabs.jsx';
import { Explain, HoverCard, Tooltip } from '../ui/Tooltip.jsx';
import { Dialog } from '../ui/Dialog.jsx';
import { useToast } from '../ui/Toast.jsx';

export default function DevUI() {
  const { preference, resolved, setTheme, toggle } = useTheme();
  const toast = useToast();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [segmentedVal, setSegmentedVal] = useState('hot');
  const [tabVal, setTabVal] = useState('buttons');
  const [selectVal, setSelectVal] = useState('t1');
  const [switchVal, setSwitchVal] = useState(true);
  const [checkVal, setCheckVal] = useState(true);
  const [chipSelected, setChipSelected] = useState(true);
  const [progressStep, setProgressStep] = useState(1);
  const [searchVal, setSearchVal] = useState('');

  return (
    <Page wide>
      <PageHeader
        title="Tanz LeadOS Design System"
        description="Comprehensive primitive and token reference. All components strictly adhere to WCAG AA contrast standards across dark-first and light themes."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              icon={resolved === 'dark' ? Sun : Moon}
              onClick={toggle}
            >
              Theme: {resolved} ({preference})
            </Button>
            <Button variant="primary" icon={Sparkles} onClick={() => setDialogOpen(true)}>
              Open Dialog Demo
            </Button>
          </div>
        }
      />

      <div className="mt-8 flex flex-col gap-10">
        {/* 1. Color Tokens & Semantic Surfaces */}
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-fg">Surfaces & Palette Tokens</h2>
            <p className="text-xs text-muted">Core hierarchy from canvas to overlay, plus calibrated semantic tones.</p>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            <div className="rounded-md border border-line bg-bg p-3">
              <span className="text-2xs font-mono text-faint">--bg</span>
              <div className="mt-1 font-semibold text-fg">Canvas</div>
            </div>
            <div className="rounded-md border border-line bg-panel p-3">
              <span className="text-2xs font-mono text-faint">--panel</span>
              <div className="mt-1 font-semibold text-fg">Panel</div>
            </div>
            <div className="rounded-md border border-line bg-raised p-3">
              <span className="text-2xs font-mono text-faint">--raised</span>
              <div className="mt-1 font-semibold text-fg">Raised Card</div>
            </div>
            <div className="rounded-md border border-line bg-overlay p-3">
              <span className="text-2xs font-mono text-faint">--overlay</span>
              <div className="mt-1 font-semibold text-fg">Modal Overlay</div>
            </div>
            <div className="rounded-md border border-line bg-accent-soft p-3">
              <span className="text-2xs font-mono text-accent-fg">--accent</span>
              <div className="mt-1 font-semibold text-accent-fg">Indigo Accent</div>
            </div>
            <div className="rounded-md border border-line bg-wash-strong p-3">
              <span className="text-2xs font-mono text-faint">--wash</span>
              <div className="mt-1 font-semibold text-fg">Wash Hover</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Badge tone="good" className="justify-center py-2">good / hot (green)</Badge>
            <Badge tone="warn" className="justify-center py-2">warn / warm (amber)</Badge>
            <Badge tone="bad" className="justify-center py-2">bad / lost (ruby)</Badge>
            <Badge tone="info" className="justify-center py-2">info (sky)</Badge>
            <Badge tone="accent" className="justify-center py-2">accent (indigo)</Badge>
            <Badge tone="neutral" className="justify-center py-2">neutral / cold (slate)</Badge>
          </div>
        </section>

        <Divider />

        {/* 2. Buttons & Interactive Controls */}
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-fg">Buttons & Triggers</h2>
            <p className="text-xs text-muted">Single component handling buttons, router links, and anchor tags.</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary">Primary Action</Button>
            <Button variant="secondary">Secondary Action</Button>
            <Button variant="ghost">Ghost Button</Button>
            <Button variant="accent">Accent Soft</Button>
            <Button variant="danger">Danger Outline</Button>
            <Button variant="danger-solid">Danger Solid</Button>
            <Button variant="primary" loading>Loading State</Button>
            <Button variant="secondary" disabled>Disabled State</Button>
            <Button variant="primary" icon={Plus}>With Leading Icon</Button>
            <Button variant="secondary" iconRight={ArrowRight}>With Trailing Icon</Button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-muted">Sizes:</span>
            <Button size="sm" variant="secondary">Small (sm)</Button>
            <Button size="md" variant="secondary">Medium (md)</Button>
            <Button size="lg" variant="secondary">Large (lg)</Button>
            <IconButton icon={RefreshCw} label="Refresh action" size="sm" />
            <IconButton icon={RefreshCw} label="Refresh action" size="md" />
            <IconButton icon={RefreshCw} label="Refresh action" size="lg" />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-muted">Chips & Keys:</span>
            <Chip selected={chipSelected} onClick={() => setChipSelected(!chipSelected)} count={42}>
              Filter Chip
            </Chip>
            <Chip count={18}>Inactive Chip</Chip>
            <Kbd>⌘K</Kbd>
            <Kbd>Esc</Kbd>
            <Kbd>Enter</Kbd>
            <CopyButton text="Tanz LeadOS copy test string" label="Copy Text" />
          </div>
        </section>

        <Divider />

        {/* 3. Form Controls & Selects */}
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-fg">Form Inputs & Comboboxes</h2>
            <p className="text-xs text-muted">Inputs, cmdk-powered searchable Selects, Textareas, and Switches.</p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Standard Input" hint="Supports text, email, numbers">
              <Input placeholder="Placeholder text..." />
            </Field>

            <Field label="Search Input with Clear">
              <SearchInput
                value={searchVal}
                onChange={(e) => setSearchVal(e.target.value)}
                onClear={() => setSearchVal('')}
                placeholder="Search leads..."
              />
            </Field>

            <Field label="Searchable Combobox (cmdk)">
              <Select
                value={selectVal}
                onChange={setSelectVal}
                options={[
                  { value: 't1', label: 'T1 High Ticket', hint: 'Pays $10k+ retainer' },
                  { value: 't2', label: 'T2 Mid Ticket', hint: 'Pays $3k–$10k' },
                  { value: 't3', label: 'T3 Volume Ticket', hint: 'Under $3k' },
                ]}
              />
            </Field>

            <Field label="Numeric Field" aside={<span className="text-accent-fg">Auto-formatted</span>}>
              <Input numeric defaultValue={75000} />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Textarea Component">
              <Textarea placeholder="Multi-line input for pre-call notes and pitch angles..." rows={3} />
            </Field>

            <div className="flex flex-col justify-center gap-3 rounded-md border border-line bg-panel p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-fg">Feature Switch Toggle</span>
                <Switch checked={switchVal} onChange={setSwitchVal} label="Demo switch" />
              </div>
              <Divider />
              <Checkbox
                checked={checkVal}
                onChange={(e) => setCheckVal(e.target.checked)}
                label="Checkbox option"
                description="Controls boolean verification state in drawer"
              />
            </div>
          </div>
        </section>

        <Divider />

        {/* 4. Telemetry, Scores & Rings */}
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-fg">Scores, Meters & Data Rings</h2>
            <p className="text-xs text-muted">Independent Opportunity, Confidence, and Deal Readiness visualizers.</p>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <div className="flex flex-col items-center gap-2 rounded-md border border-line bg-panel p-4">
              <ScoreRing value={88} tone="good" label="Opportunity Score" />
              <span className="text-2xs font-semibold uppercase text-good-fg">Tier A (88/100)</span>
            </div>
            <div className="flex flex-col items-center gap-2 rounded-md border border-line bg-panel p-4">
              <ScoreRing value={64} tone="warn" label="Confidence Level" suffix="%" />
              <span className="text-2xs font-semibold uppercase text-warn-fg">Medium Conf (64%)</span>
            </div>
            <div className="flex flex-col items-center gap-2 rounded-md border border-line bg-panel p-4">
              <ScoreRing value={92} tone="accent" label="Deal Readiness" />
              <span className="text-2xs font-semibold uppercase text-accent-fg">Hot Deal (92/100)</span>
            </div>
            <div className="flex flex-col items-center gap-2 rounded-md border border-line bg-panel p-4">
              <ScoreRing value={42} tone="neutral" label="Cold Lead" />
              <span className="text-2xs font-semibold uppercase text-muted">Tier C (42/100)</span>
            </div>
            <div className="flex flex-col items-center gap-2 rounded-md border border-line bg-panel p-4">
              <ScoreRing value={18} tone="bad" label="Disqualified" />
              <span className="text-2xs font-semibold uppercase text-bad-fg">Blocked (18/100)</span>
            </div>
            <div className="flex flex-col items-center gap-2 rounded-md border border-line bg-panel p-4">
              <ScoreRing value={null} label="Unscored Lead" />
              <span className="text-2xs font-semibold uppercase text-faint">Unscored (-)</span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatTile
              icon={Flame}
              label="Pipeline Opportunities"
              value={<CountUp value={248} />}
              trend={<Sparkline data={[12, 19, 15, 27, 34, 42, 49, 58]} label="Pipeline trend" />}
              note="24 added in the last 24 hours"
            />
            <StatTile
              icon={Trophy}
              label="Booked Revenue"
              value="$184,500"
              badge={<Badge tone="good">+18% MoM</Badge>}
              note="Across 14 international accounts"
            />
            <StatTile
              icon={Globe}
              label="Live Intent Watcher"
              value={<Ticker value={142} />}
              note="Active intent signals detected"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ScoreChip label="Opp" value={85} tone="good" />
            <ScoreChip label="Conf" value="72%" tone="warn" />
            <ScoreChip label="Deal" value={91} tone="accent" />
            <ScoreChip label="T1" value="High" tone="good" />
            <ScoreChip label="Risk" value="Low" tone="good" />
          </div>
        </section>

        <Divider />

        {/* 5. Charts: Funnel, BarList & SegmentedBar */}
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-fg">Charts & Funnels</h2>
            <p className="text-xs text-muted">Visualizing conversion, loss causes, and score breakdown segments.</p>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="Conversion Funnel Sample" />
              <div className="p-4 pt-2">
                <FunnelBars
                  steps={[
                    { key: 'found', label: 'Discovered', count: 1240 },
                    { key: 'verified', label: 'Verified Real', count: 680 },
                    { key: 'qualified', label: 'Qualified (Score ≥ 70)', count: 320 },
                    { key: 'board', label: 'On Sales Board', count: 94 },
                    { key: 'won', label: 'Closed Won', count: 28, tone: 'good' },
                  ]}
                />
              </div>
            </Card>

            <Card>
              <CardHeader title="Loss Reasons Breakdown" />
              <div className="p-4 pt-2">
                <BarList
                  rows={[
                    { key: 'budget', label: 'No Budget / Price', value: 34, note: '34%', tone: 'bad' },
                    { key: 'timing', label: 'Timing / Call Back in 30d', value: 28, note: '28%', tone: 'warn', hint: 'Recyclable loss' },
                    { key: 'inhouse', label: 'In-house Team', value: 16, note: '16%', tone: 'bad' },
                    { key: 'ghosted', label: 'Ghosted After Demo', value: 12, note: '12%', tone: 'bad' },
                  ]}
                />
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader title="Segmented Score Composition (4-Part Score Bar)" />
            <div className="p-4 pt-2">
              <SegmentedBar
                parts={[
                  { key: 'demand', label: 'Demand', value: 32, of: 40, hint: 'Review volume & rating bonus' },
                  { key: 'digital', label: 'Digital Gap', value: 24, of: 30, hint: 'Missing site, no SSL, poor mobile' },
                  { key: 'afford', label: 'Affordability', value: 18, of: 20, hint: 'Category ticket value' },
                  { key: 'triggers', label: 'Intent Triggers', value: 8, of: 10, hint: 'Recent hiring or RFP' },
                ]}
              />
            </div>
          </Card>
        </section>

        <Divider />

        {/* 6. Callouts, Toasts & Steppers */}
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-fg">Feedback, Callouts & Stepper</h2>
            <p className="text-xs text-muted">Toasts, multi-tone contextual callouts, and sequential sweep flows.</p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => toast.info('Information notification: 4.5s persistence.')}
            >
              Trigger Info Toast
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => toast.success('Success notification: Sweep completed!')}
            >
              Trigger Success Toast
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => toast.error('Error notification: Rate limit exceeded on Google Places.')}
            >
              Trigger Error Toast
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Callout tone="info" title="Informational note:">
              This lead was verified via OpenStreetMap with Gemini place matching.
            </Callout>
            <Callout tone="good" title="High confidence qualified:">
              Evidence confirmed across live Google Maps rating and Instagram profile.
            </Callout>
            <Callout tone="warn" title="Timing pause:">
              Deal flagged as recyclable timing loss: re-appears automatically in 30 days.
            </Callout>
            <Callout tone="bad" title="Access guard:">
              Server rejected stage progression: at least 1 client activity must be logged first.
            </Callout>
          </div>

          <Card className="p-4">
            <Overline className="mb-2">Multi-Step Sweep Flow</Overline>
            <Stepper
              current={progressStep}
              onStep={setProgressStep}
              steps={[
                { label: 'Select Locality', note: 'Radius & coordinates' },
                { label: 'Choose Categories', note: 'ICP presets' },
                { label: 'Sweep & Enrich', note: 'Direct-first pipeline' },
              ]}
            />
          </Card>
        </section>
      </div>

      {/* Demo Radix Dialog */}
      <Dialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title="Design System Dialog Demo"
        description="Radix Dialog with accessible focus trapping, keyboard dismissal, and scrim overlay."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialogOpen(false)}>
              Close Demo
            </Button>
            <Button variant="primary" onClick={() => setDialogOpen(false)}>
              Confirm Action
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Callout tone="good" title="Modal Accessible Trapping:">
            Pressing <Kbd>Esc</Kbd> or clicking outside dismisses this dialog safely.
          </Callout>
          <Field label="Example Modal Field">
            <Input placeholder="Type anything here..." autoFocus />
          </Field>
        </div>
      </Dialog>
    </Page>
  );
}
