import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  CircleAlert,
  Clock,
  Database,
  Download,
  FileCheck2,
  Globe,
  HardDrive,
  Key,
  Layers,
  Lock,
  Package,
  Plus,
  RefreshCw,
  Scale,
  Settings as SettingsIcon,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import api, { setActingUser } from '../api.js';
import { useApp } from '../app/context.js';
import { cx } from '../lib/cx.js';
import { dateTime, mb, money, shortDate, timeAgo } from '../lib/format.js';
import { Icon } from '../ui/Icon.jsx';
import { Avatar } from '../ui/Avatar.jsx';
import { Badge } from '../ui/Badge.jsx';
import { Button } from '../ui/Button.jsx';
import { Dialog } from '../ui/Dialog.jsx';
import { Checkbox, Field, Input, Switch, Textarea } from '../ui/Field.jsx';
import { Select } from '../ui/Select.jsx';
import { Card, CardHeader, Callout, Divider, EmptyState, KV, KVRow, Overline, Page, PageHeader, Skeleton } from '../ui/Surface.jsx';
import { Table, TableEmpty, Td, Th, Tr } from '../ui/Table.jsx';
import { SegmentedControl } from '../ui/Tabs.jsx';
import { useToast } from '../ui/Toast.jsx';

const TABS = [
  { value: 'Scoring', label: 'Scoring', icon: Sliders },
  { value: 'Team', label: 'Team', icon: Users },
  { value: 'Packages', label: 'Packages', icon: Package },
  { value: 'Services', label: 'Services', icon: Layers },
  { value: 'Providers', label: 'Providers', icon: HardDrive },
  { value: 'Jurisdictions', label: 'Jurisdictions', icon: Scale },
  { value: 'System', label: 'System', icon: Wrench },
];

export default function Settings() {
  const [searchParams, setSearchParams] = useSearchParams();
  const currentTab = searchParams.get('tab') || 'Scoring';

  const tab = useMemo(() => {
    return TABS.some((t) => t.value === currentTab) ? currentTab : 'Scoring';
  }, [currentTab]);

  const setTab = (nextTab) => {
    setSearchParams({ tab: nextTab });
  };

  return (
    <Page>
      <PageHeader
        title="Settings"
        description="Scoring weights, team capacity caps, service catalogue, provider rate limits, compliance jurisdictions, and database persistence."
      />

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
        {/* Sections: a list down the side on wide screens, a row of choices on narrow ones. */}
        <nav aria-label="Settings sections" className="hidden lg:block">
          <ul className="sticky top-6 flex flex-col gap-0.5">
            {TABS.map((t) => (
              <li key={t.value}>
                <button
                  type="button"
                  aria-current={tab === t.value ? 'page' : undefined}
                  onClick={() => setTab(t.value)}
                  className={cx(
                    'flex h-8 w-full items-center gap-2.5 rounded-sm px-2 text-left text-sm font-medium transition-colors duration-150',
                    tab === t.value ? 'bg-wash-strong text-fg' : 'text-muted hover:bg-wash hover:text-fg'
                  )}
                >
                  <Icon icon={t.icon} className={tab === t.value ? 'text-accent-fg' : 'text-faint'} />
                  {t.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="lg:hidden">
          <SegmentedControl value={tab} onChange={setTab} options={TABS} label="Settings section" />
        </div>

        <div className="flex min-w-0 flex-col gap-6">
        {/* Tab Panels */}
        {tab === 'Scoring' && <ScoringSection />}
        {tab === 'Team' && <TeamSection />}
        {tab === 'Packages' && <PackagesSection />}
        {tab === 'Services' && <ServicesSection />}
        {tab === 'Providers' && <ProvidersSection />}
        {tab === 'Jurisdictions' && <JurisdictionsSection />}
        {tab === 'System' && <SystemSection />}
        </div>
      </div>
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* 1. Scoring Weights                                                 */
/* ------------------------------------------------------------------ */

function ScoringSection() {
  const toast = useToast();
  const [state, setState] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.getScoring()
      .then((r) => {
        setState(r);
        setDraft(structuredClone(r.config));
      })
      .catch((err) => toast.error('Failed to load scoring: ' + err.message));
  }, [toast]);

  if (!draft) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-24" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      </div>
    );
  }

  const setPath = (path, value) => {
    const next = structuredClone(draft);
    let node = next;
    for (let i = 0; i < path.length - 1; i++) {
      node = node[path[i]];
    }
    node[path[path.length - 1]] = value;
    setDraft(next);
  };

  const save = async () => {
    setBusy(true);
    try {
      const r = await api.saveScoring({ config: draft, rescore: true });
      toast.success(`Saved as config version ${r.version}. Rescoring every lead now.`);
      setState(await api.getScoring());
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const Num = ({ path, label, hint }) => {
    const val = path.reduce((o, k) => o?.[k], draft);
    return (
      <Field label={label} hint={hint}>
        <Input
          type="number"
          step="0.5"
          value={val ?? 0}
          onChange={(e) => setPath(path, Number(e.target.value))}
        />
      </Field>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <Callout tone="info" title="Continuous feedback calibration:">
        These are starting weights, not fixed truth. After roughly 30 closed deals, check{' '}
        <strong>Analytics → Which score component predicts a close</strong> and calibrate the numbers
        that are carrying no empirical signal.
      </Callout>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Demand */}
        <Card>
          <CardHeader
            title="Demand — how much real business they already have"
            description="Reviews, rating floors, tenure, and multiple locations."
          />
          <div className="flex flex-col gap-4 p-4 pt-2">
            <Num
              path={['demand', 'reviewLogCoef']}
              label="Review coefficient"
              hint="points = coef * log10(reviews + 1)"
            />
            <Num
              path={['demand', 'unknownReviewsPoints']}
              label="Points when review count is unknown"
              hint="Keep at 0. Rewarding missing data ranks unverified leads falsely."
            />
            <div className="grid grid-cols-2 gap-3">
              <Num path={['demand', 'ratingBonus', 'min']} label="Rating threshold" />
              <Num path={['demand', 'ratingBonus', 'points']} label="Rating bonus" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Num path={['demand', 'tenureBonus', 'minYears']} label="Years threshold" />
              <Num path={['demand', 'tenureBonus', 'points']} label="Tenure bonus" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Num path={['demand', 'multiLocation', 'min']} label="Locations threshold" />
              <Num path={['demand', 'multiLocation', 'points']} label="Multi-site bonus" />
            </div>
          </div>
        </Card>

        {/* Digital gap */}
        <Card>
          <CardHeader
            title="Digital gap — the part you sell"
            description="Missing websites, insecure protocols, non-mobile builds, and low social footprint."
          />
          <div className="flex flex-col gap-4 p-4 pt-2">
            <div className="grid grid-cols-2 gap-3">
              <Num path={['digital', 'noWebsite']} label="No website" />
              <Num path={['digital', 'placeholderSite']} label="Placeholder site" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Num path={['digital', 'noHttps']} label="No HTTPS" />
              <Num path={['digital', 'notMobileFriendly']} label="Not mobile" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Num
                path={['digital', 'reviewToFollowerRatio', 'min']}
                label="Review:follower ratio"
                hint="High customers, low audience"
              />
              <Num path={['digital', 'reviewToFollowerRatio', 'points']} label="Ratio points" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Num path={['digital', 'lowInstagram', 'max']} label="Low IG threshold" />
              <Num path={['digital', 'lowInstagram', 'points']} label="Low IG points" />
            </div>
            <Num path={['digital', 'notRunningAds']} label="Not running ads" />
          </div>
        </Card>

        {/* Technical Signals */}
        <Card>
          <CardHeader
            title="Signals read off site, Maps and Instagram"
            description="Tracking tags, conversion avenues, SEO indexing, and SSL validity."
          />
          <div className="flex flex-col gap-4 p-4 pt-2">
            <div className="grid grid-cols-2 gap-3">
              <Num
                path={['digital', 'noTracking']}
                label="No analytics at all"
                hint="No tag manager, pixel, or analytics"
              />
              <Num
                path={['digital', 'noConversionPath']}
                label="No way to enquire"
                hint="No booking form, WhatsApp, or click-to-call"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Num
                path={['digital', 'noindex']}
                label="Hidden from Google"
                hint="robots noindex tag on homepage"
              />
              <Num
                path={['digital', 'sslInvalid']}
                label="Invalid SSL"
                hint="Security warnings in browser"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Num path={['digital', 'outdatedTech']} label="Outdated tech" />
              <Num
                path={['digital', 'adsAlreadyRunning']}
                label="Ads already running"
                hint="Negative: pixel detected means existing marketing agency"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Num path={['digital', 'lowRating', 'max']} label="Low rating at or below" />
              <Num path={['digital', 'lowRating', 'points']} label="Low rating points" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Num path={['digital', 'dormantInstagram', 'days']} label="Instagram dormant (days)" />
              <Num path={['digital', 'dormantInstagram', 'points']} label="Dormant IG points" />
            </div>
          </div>
        </Card>

        {/* Affordability & Floors */}
        <Card>
          <CardHeader
            title="Affordability & Qualification Floors"
            description="Category ticket tiers, qualification thresholds, and minimum review floors."
          />
          <div className="flex flex-col gap-4 p-4 pt-2">
            <div className="grid grid-cols-3 gap-3">
              <Num path={['affordability', 'tierPoints', 'T1']} label="T1 high ticket" />
              <Num path={['affordability', 'tierPoints', 'T2']} label="T2 mid ticket" />
              <Num path={['affordability', 'tierPoints', 'T3']} label="T3 low ticket" />
            </div>
            <Num path={['affordability', 'unknownPoints']} label="Unclassified category points" />
            <div className="grid grid-cols-2 gap-3">
              <Num path={['tiers', 'A']} label="Tier A score threshold" />
              <Num path={['tiers', 'B']} label="Tier B score threshold" />
            </div>
            <Num
              path={['disqualify', 'minReviews']}
              label="Minimum reviews to qualify"
              hint="Businesses below this review threshold fail demand verification"
            />
            <Divider className="my-1" />
            <p className="text-xs text-faint">
              Currently on scoring config version <strong>{state?.version}</strong>. Every save creates an immutable version log.
            </p>
          </div>
        </Card>
      </div>

      <div className="flex items-center gap-3">
        <Button variant="primary" loading={busy} onClick={save}>
          {busy ? 'Saving and rescoring...' : 'Save and rescore everything'}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            if (state?.defaults) {
              setDraft(structuredClone(state.defaults));
              toast.info('Draft reset to system defaults. Click save to apply.');
            }
          }}
        >
          Reset to defaults
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 2. Team & Rep Capacity                                             */
/* ------------------------------------------------------------------ */

function TeamSection() {
  const toast = useToast();
  const app = useApp();
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState({ name: '', role: 'rep', openLeadCap: 25 });
  const [adding, setAdding] = useState(false);

  const load = useCallback(() => {
    return api.users()
      .then(setUsers)
      .catch((err) => toast.error('Failed to load team: ' + err.message));
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const add = async (e) => {
    e?.preventDefault();
    if (!form.name.trim()) return;
    setAdding(true);
    try {
      await api.saveUser(form);
      setForm({ name: '', role: 'rep', openLeadCap: 25 });
      await load();
      await app.reload();
      toast.success('Team member added.');
    } catch (err) {
      toast.error(err);
    } finally {
      setAdding(false);
    }
  };

  const patch = async (id, body) => {
    try {
      await api.patchUser(id, body);
      await load();
      await app.reload();
      toast.success('Updated.');
    } catch (err) {
      toast.error(err);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader
          title="Team & Capacity Caps"
          description="Reps, roles, and maximum concurrent open leads. Prevents bulk approval overload."
        />
        <div className="p-4 pt-2">
          <Table label="Team members table">
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Role</Th>
                <Th align="right">Open Leads</Th>
                <Th align="right" tip="Maximum active leads permitted before blocking assignment">Cap</Th>
                <Th align="right">Status / Actions</Th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const atCap = (u.openLeads || 0) >= (u.open_lead_cap || 25);
                return (
                  <Tr key={u.id}>
                    <Td>
                      <div className="flex items-center gap-2">
                        <Avatar name={u.name} size="sm" />
                        <span className="font-medium text-fg">{u.name}</span>
                      </div>
                    </Td>
                    <Td>
                      <div className="w-36">
                        <Select
                          size="sm"
                          value={u.role}
                          onChange={(val) => patch(u.id, { role: val })}
                          options={[
                            { value: 'rep', label: 'Sales Rep' },
                            { value: 'team_lead', label: 'Team Lead' },
                            { value: 'admin', label: 'Admin' },
                          ]}
                          aria-label={`Role for ${u.name}`}
                        />
                      </div>
                    </Td>
                    <Td numeric>
                      <span className={atCap ? 'font-semibold text-bad-fg' : 'text-fg'}>
                        {u.openLeads || 0}
                      </span>
                    </Td>
                    <Td numeric>
                      <div className="ml-auto w-24">
                        <Input
                          size="sm"
                          numeric
                          defaultValue={u.open_lead_cap}
                          onBlur={(e) => patch(u.id, { openLeadCap: Number(e.target.value) })}
                          aria-label={`Cap for ${u.name}`}
                        />
                      </div>
                    </Td>
                    <Td numeric>
                      <Button
                        size="sm"
                        variant={u.active ? 'ghost' : 'secondary'}
                        onClick={() => patch(u.id, { active: !u.active })}
                      >
                        {u.active ? 'Disable' : 'Enable'}
                      </Button>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>

          <Callout tone="info" className="mt-4">
            The capacity cap is a safety guard: without it, a 200-lead bulk approval dumps all accounts onto a single rep, preventing proper multi-touch outreach.
          </Callout>
        </div>
      </Card>

      {/* Add Someone Form */}
      <Card>
        <CardHeader title="Add team member" />
        <form onSubmit={add} className="flex flex-col gap-4 p-4 pt-2">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Name" required>
              <Input
                placeholder="e.g. Maya Chen"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </Field>

            <Field label="Role">
              <Select
                value={form.role}
                onChange={(role) => setForm({ ...form, role })}
                options={[
                  { value: 'rep', label: 'Sales Rep' },
                  { value: 'team_lead', label: 'Team Lead' },
                  { value: 'admin', label: 'Admin' },
                ]}
              />
            </Field>

            <Field label="Open Lead Cap">
              <Input
                type="number"
                numeric
                value={form.openLeadCap}
                onChange={(e) => setForm({ ...form, openLeadCap: Number(e.target.value) })}
              />
            </Field>
          </div>

          <div className="flex justify-start">
            <Button type="submit" variant="primary" icon={Plus} loading={adding} disabled={!form.name.trim() || adding}>
              Add team member
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 3. Packages                                                        */
/* ------------------------------------------------------------------ */

function PackagesSection() {
  const toast = useToast();
  const app = useApp();
  const [packages, setPackages] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    return api.packages()
      .then(setPackages)
      .catch((err) => toast.error('Failed to load packages: ' + err.message))
      .finally(() => setLoading(false));
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const patch = async (id, body) => {
    try {
      await api.patchPackage(id, body);
      await load();
      await app.reload();
      toast.success('Package updated.');
    } catch (err) {
      toast.error(err);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Commercial Packages"
        description="These packages are injected verbatim into AI system prompts, and recommended by ID in pre-call briefs. Keep price bands accurate."
      />
      <div className="p-4 pt-2">
        {loading ? (
          <Skeleton className="h-44" />
        ) : (
          <Table label="Commercial packages table">
            <thead>
              <tr>
                <Th>Package Name</Th>
                <Th>Best For</Th>
                <Th align="right">From</Th>
                <Th align="right">To</Th>
                <Th>Billing</Th>
                <Th align="right">Visibility</Th>
              </tr>
            </thead>
            <tbody>
              {packages.map((p) => (
                <Tr key={p.id}>
                  <Td>
                    <div className="font-semibold text-fg">{p.name}</div>
                    <div className="font-mono text-2xs text-faint">{p.id}</div>
                  </Td>
                  <Td>
                    <span className="text-muted">{p.best_for}</span>
                  </Td>
                  <Td numeric>
                    <div className="ml-auto w-28">
                      <Input
                        size="sm"
                        numeric
                        defaultValue={p.price_min}
                        onBlur={(e) => patch(p.id, { priceMin: Number(e.target.value) })}
                        aria-label={`Minimum price for ${p.name}`}
                      />
                    </div>
                  </Td>
                  <Td numeric>
                    <div className="ml-auto w-28">
                      <Input
                        size="sm"
                        numeric
                        defaultValue={p.price_max ?? ''}
                        placeholder="Open"
                        onBlur={(e) =>
                          patch(p.id, {
                            priceMax: e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                        aria-label={`Maximum price for ${p.name}`}
                      />
                    </div>
                  </Td>
                  <Td>
                    <span className="text-xs text-muted">
                      {p.billing === 'monthly' ? 'Monthly Retainer' : 'One-Off Project'}
                    </span>
                  </Td>
                  <Td numeric>
                    <Button
                      size="sm"
                      variant={p.active ? 'ghost' : 'secondary'}
                      onClick={() => patch(p.id, { active: !p.active })}
                    >
                      {p.active ? 'Hide' : 'Show'}
                    </Button>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* 4. Services Catalogue                                              */
/* ------------------------------------------------------------------ */

function ServicesSection() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [toggling, setToggling] = useState(null);

  const load = useCallback(() => {
    return api.catalog()
      .then(setData)
      .catch((err) => toast.error('Failed to load catalogue: ' + err.message));
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  if (!data) return <Skeleton className="h-64" />;

  const handleToggle = async (service) => {
    setToggling(service.id);
    try {
      await api.patchCatalogItem(service.id, { active: !service.active });
      await load();
      toast.success(`${service.name} ${!service.active ? 'enabled' : 'disabled'}`);
    } catch (err) {
      toast.error(err);
    } finally {
      setToggling(null);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Service Catalogue"
        description="Core service offerings mapped to diagnostic digital gaps. The AI can only pitch services configured as active."
      />
      <div className="flex flex-col gap-6 p-4 pt-2">
        {Object.entries(data.grouped || {}).map(([group, rows]) => (
          <div key={group} className="flex flex-col gap-2">
            <Overline>{group}</Overline>
            <div className="flex flex-wrap gap-2">
              {rows.map((r) => {
                const title =
                  (r.gap_tags || []).length > 0
                    ? `Answers gaps: ${r.gap_tags.join(', ')}`
                    : 'No specific gap mapping';
                return (
                  <button
                    key={r.id}
                    type="button"
                    title={title}
                    disabled={toggling === r.id}
                    onClick={() => handleToggle(r)}
                    className={cx(
                      'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors duration-150',
                      r.active
                        ? 'border-accent/40 bg-accent-soft text-accent-fg'
                        : 'border-line-strong text-muted hover:bg-wash-strong hover:text-fg'
                    )}
                  >
                    <span
                      className={cx('size-1.5 rounded-full', r.active ? 'bg-accent' : 'bg-faint')}
                      aria-hidden="true"
                    />
                    <span>{r.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* 5. Providers & Budget Plane                                        */
/* ------------------------------------------------------------------ */

function ProvidersSection() {
  const toast = useToast();
  const [providers, setProviders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showKillDialog, setShowKillDialog] = useState(false);
  const [killing, setKilling] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    api.listPlatformProviders()
      .then((r) => setProviders(r.providers || []))
      .catch((err) => toast.error('Failed to load providers: ' + err.message))
      .finally(() => setLoading(false));
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (p) => {
    try {
      await api.patchPlatformProvider(p.id, { enabled: !p.enabled });
      toast.success(`${p.name} ${!p.enabled ? 'enabled' : 'disabled'}`);
      load();
    } catch (e) {
      toast.error(e);
    }
  };

  const executeKillAllPaid = async () => {
    setKilling(true);
    try {
      const paid = providers.filter((p) => !['direct_crawlee', 'playwright_local'].includes(p.id));
      for (const p of paid) {
        if (p.enabled) {
          await api.patchPlatformProvider(p.id, { enabled: false });
        }
      }
      toast.success('Kill switch engaged: All paid providers disabled.');
      setShowKillDialog(false);
      load();
    } catch (e) {
      toast.error(e);
    } finally {
      setKilling(false);
    }
  };

  const total30d = providers.reduce((acc, p) => acc + (p.spend_30d || 0), 0);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader
          title="Foreign Deals Provider Controls"
          description="Live website monitoring uses direct HTTP. Model calls are reserved and metered; unknown charges stay unpriced. Bright Data SERP is optional. Other listed adapters remain unavailable until integrated."
          actions={
            <div className="flex items-center gap-3">
              <Badge tone="accent">30d Spend: ${total30d.toFixed(2)}</Badge>
              <Button size="sm" variant="danger" icon={ShieldAlert} onClick={() => setShowKillDialog(true)}>
                Emergency Kill Switch
              </Button>
            </div>
          }
        />
        <div className="p-4 pt-2">
          {loading ? (
            <Skeleton className="h-44" />
          ) : (
            <Table label="Platform providers and cost limits table">
              <thead>
                <tr>
                  <Th className="w-16">Status</Th>
                  <Th>Adapter / Provider</Th>
                  <Th>Unit Rate Card</Th>
                  <Th align="right">Run Cap</Th>
                  <Th align="right">Monthly Cap</Th>
                  <Th align="right">30d Spend</Th>
                  <Th>Policy / Credentials</Th>
                </tr>
              </thead>
              <tbody>
                {providers.map((p) => (
                  <Tr key={p.id}>
                    <Td>
                      <Switch
                        checked={Boolean(p.enabled)}
                        onChange={() => toggle(p)}
                        disabled={!p.implemented}
                        label={`Toggle ${p.name}`}
                      />
                    </Td>
                    <Td>
                      <div className="flex items-center gap-2 font-semibold text-fg">
                        {p.name}
                        {!p.implemented ? <Badge tone="neutral">Not integrated</Badge> : null}
                      </div>
                      <div className="font-mono text-2xs text-faint">{p.id}</div>
                    </Td>
                    <Td>
                      {p.unit_type === 'tokens' ? (
                        <span className="text-xs text-muted">Model rates in environment</span>
                      ) : (
                        <>
                          <span className="font-mono text-xs text-fg">
                            ${Number(p.unit_rate || 0).toFixed(4)}
                          </span>{' '}
                          <span className="text-xs text-muted">/ {p.unit_type || 'call'}</span>
                        </>
                      )}
                    </Td>
                    <Td numeric>
                      <span className="tabular text-fg">
                        {p.budget_config?.run_cap != null
                          ? `$${Number(p.budget_config.run_cap).toFixed(2)}`
                          : '-'}
                      </span>
                    </Td>
                    <Td numeric>
                      <span className="tabular text-fg">
                        {p.budget_config?.monthly_cap != null
                          ? `$${Number(p.budget_config.monthly_cap).toFixed(2)}`
                          : '-'}
                      </span>
                    </Td>
                    <Td numeric>
                      <span
                        className={cx(
                          'tabular font-medium',
                          p.spend_30d > 0 ? 'text-accent-fg' : 'text-muted'
                        )}
                      >
                        ${Number(p.spend_30d || 0).toFixed(2)}
                      </span>
                      {p.unpriced_events > 0 ? (
                        <div className="tabular text-2xs text-faint">{p.unpriced_events} unpriced</div>
                      ) : null}
                    </Td>
                    <Td>
                      <span className="text-xs text-muted">
                        {p.credentials_ref ? `Key: ${p.credentials_ref}` : 'No external API key required'}
                      </span>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
      </Card>

      <Dialog
        open={showKillDialog}
        onOpenChange={setShowKillDialog}
        title="Emergency Kill Switch"
        description="Immediately shut off all paid proxies and external paid APIs."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setShowKillDialog(false)} disabled={killing}>
              Cancel
            </Button>
            <Button variant="danger-solid" loading={killing} disabled={killing} onClick={executeKillAllPaid}>
              Disable All Paid Providers
            </Button>
          </>
        }
      >
        <Callout tone="bad" title="Immediate spend halt:">
          This turns off Bright Data, Decodo, Oxylabs, Hunter, and all other paid providers. Direct HTTP/Cheerio and local Playwright stay active.
        </Callout>
      </Dialog>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 6. Jurisdiction Rules & Global Suppression                         */
/* ------------------------------------------------------------------ */

function JurisdictionsSection() {
  const toast = useToast();
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('opt_out');
  const [submitting, setSubmitting] = useState(false);

  const handleSuppress = async (e) => {
    e.preventDefault();
    if (!target.trim()) return;
    setSubmitting(true);
    try {
      await api.addSuppression({ target: target.trim(), reason });
      toast.success(`"${target}" added to global suppression list.`);
      setTarget('');
    } catch (e) {
      toast.error(e);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader
          title="Outreach setup"
          description="Messages are drafts for human review. Automated email delivery is not integrated. Configure your real sender identity and postal address, review the applicable recipient rules, and stop on opt-out. This screen does not certify jurisdiction clearance."
        />
        <div className="grid grid-cols-1 gap-2 p-4 pt-2 sm:grid-cols-3">
          {[
            ['Drafts only', 'A person reviews and sends each message'],
            ['Sender identity', 'Real name and postal address'],
            ['Opt-out', 'Suppressed contacts are blocked'],
          ].map(([k, v]) => (
            <div key={k} className="rounded-md border border-line bg-raised p-3">
              <div className="text-sm font-medium text-fg">{k}</div>
              <div className="text-xs text-muted">{v}</div>
            </div>
          ))}
        </div>
      </Card>

      {/* Global Suppression Form */}
      <Card>
        <CardHeader
          title="Global Suppression Management"
          description="Suppressed contacts and domains are blocked from new drafts and approvals. Automatic delivery remains disabled."
        />
        <form onSubmit={handleSuppress} className="flex flex-col gap-4 p-4 pt-2">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Domain or Email to Suppress" required className="sm:col-span-2">
              <Input
                placeholder="e.g. competitor.com or founder@target.com"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              />
            </Field>

            <Field label="Suppression Reason">
              <Select
                value={reason}
                onChange={setReason}
                options={[
                  { value: 'opt_out', label: 'Opt-out / Unsubscribe' },
                  { value: 'bounce', label: 'Hard Bounce' },
                  { value: 'legal_block', label: 'Legal / Compliance Block' },
                  { value: 'competitor', label: 'Competitor / Internal' },
                ]}
              />
            </Field>
          </div>

          <div className="flex justify-start">
            <Button
              type="submit"
              variant="danger"
              icon={Shield}
              loading={submitting}
              disabled={submitting || !target.trim()}
            >
              Add to Global Suppression
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 7. System, Health & Data Backups                                   */
/* ------------------------------------------------------------------ */

const HOUSEKEEP_LABEL = {
  finishedJobs: 'finished background jobs',
  failedJobs: 'old failed jobs',
  usageRows: 'old usage rows',
  aiCache: 'unused AI drafts',
  aiSuperseded: 'superseded AI drafts',
  orphanedRuns: 'stuck sweeps closed',
  emptyRuns: 'empty sweeps removed',
  rejectedLeads: 'old rejected leads purged',
  candidates: 'stale found values cleared',
  danglingRunIds: 'broken sweep links fixed',
  dncNormalised: 'do-not-contact numbers fixed',
  dncDuplicates: 'duplicate do-not-contact rows',
  oldMaintenanceRuns: 'old cleanup reports',
};

function CleanupReport({ report }) {
  const s = report.steps || {};
  const housekeeping = Object.entries(s.housekeep || {}).filter(([, n]) => Number(n) > 0);
  return (
    <div className="mt-3 flex flex-col gap-2 text-xs">
      <KV>
        <KVRow label="Fields fixed">
          {s.normalise?.changed ?? 0} leads (
          {Object.entries(s.normalise?.fields || {})
            .map(([k, n]) => `${k} ${n}`)
            .join(', ') || 'nothing'}
          )
        </KVRow>
        <KVRow label="Re-categorised">{s.reclassify?.changed ?? 0}</KVRow>
        <KVRow label="Not prospects">
          {s.exclude?.flagged ?? 0}{' '}
          {Object.keys(s.exclude?.byKind || {}).length
            ? `(${Object.entries(s.exclude.byKind)
                .map(([k, n]) => `${n} ${k}`)
                .join(', ')})`
            : ''}
        </KVRow>
        <KVRow label="Duplicates merged">
          {s.merge?.merged ?? 0}
          {s.merge?.needsReview ? ` · ${s.merge.needsReview} left for review` : ''}
        </KVRow>
        <KVRow label="Housekeeping">
          {housekeeping.map(([k, n]) => `${n} ${HOUSEKEEP_LABEL[k] || k}`).join(', ') || 'nothing to do'}
        </KVRow>
        <KVRow label="After">
          {s.rescore?.qualified ?? '?'} qualified · {s.rescore?.hot ?? '?'} hot ·{' '}
          {s.rescore?.warm ?? '?'} warm
        </KVRow>
        <KVRow label="Leads">
          {report.totals?.leadsBefore} → {report.totals?.leadsAfter}
        </KVRow>
      </KV>
    </div>
  );
}

function SystemSection() {
  const app = useApp();
  const toast = useToast();
  const [health, setHealth] = useState(null);
  const [voice, setVoice] = useState(app.tenant?.brand_voice || '');
  const [savingVoice, setSavingVoice] = useState(false);

  // Storage and Backups state
  const [storageInfo, setStorageInfo] = useState(null);
  const [backups, setBackups] = useState(null);
  const [backingUp, setBackingUp] = useState(false);
  const [restoringId, setRestoringId] = useState(null);
  const [restoreTarget, setRestoreTarget] = useState(null);
  const [confirmStoredText, setConfirmStoredText] = useState('');
  const [restoreFile, setRestoreFile] = useState(null);
  const [confirmText, setConfirmText] = useState('');
  const [restoringFile, setRestoringFile] = useState(false);

  // Maintenance state
  const [maintenance, setMaintenance] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busyMaintenance, setBusyMaintenance] = useState(null);

  const loadData = useCallback(() => {
    api.health().then(setHealth).catch((e) => toast.error('Health check failed: ' + e.message));
    api.storage().then(setStorageInfo).catch(() => null);
    api.listBackups().then(setBackups).catch(() => null);
    api.maintenance().then(setMaintenance).catch(() => null);
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Poll maintenance while running
  useEffect(() => {
    if (!maintenance?.pending && maintenance?.runs?.[0]?.status !== 'running') return;
    const interval = setInterval(loadData, 3000);
    return () => clearInterval(interval);
  }, [maintenance, loadData]);

  const saveVoice = async () => {
    setSavingVoice(true);
    try {
      await api.patchTenant({ brand_voice: voice });
      await app.reload();
      toast.success('Brand voice guidelines saved.');
    } catch (e) {
      toast.error(e);
    } finally {
      setSavingVoice(false);
    }
  };

  const handleCreateBackup = async () => {
    setBackingUp(true);
    try {
      const b = await api.createBackup();
      toast.success(`Backed up ${b.counts?.leads || 0} leads and ${b.counts?.discovery_runs || 0} sweeps.`);
      loadData();
    } catch (e) {
      toast.error(e);
    } finally {
      setBackingUp(false);
    }
  };

  const executeRestoreStored = async () => {
    if (!restoreTarget || confirmStoredText !== 'RESTORE') return;
    const b = restoreTarget;
    setRestoringId(b.id);
    try {
      const res = await api.restoreStoredBackup(b.id);
      toast.success(`Restored ${res.restored?.leads || 0} leads and ${res.restored?.discovery_runs || 0} sweeps. Reloading.`);
      setActingUser(null);
      setRestoreTarget(null);
      setTimeout(() => window.location.reload(), 1500);
    } catch (e) {
      toast.error(e);
    } finally {
      setRestoringId(null);
    }
  };

  const handleRestoreFromFile = async () => {
    if (!restoreFile || confirmText !== 'RESTORE') return;
    setRestoringFile(true);
    try {
      const res = await api.restoreBackup(restoreFile);
      toast.success(`Restored ${res.restored?.leads || 0} leads and ${res.restored?.discovery_runs || 0} sweeps. Reloading.`);
      setActingUser(null);
      setTimeout(() => window.location.reload(), 1500);
    } catch (e) {
      toast.error(e);
    } finally {
      setRestoringFile(false);
    }
  };

  const runMaintenancePreview = async () => {
    setBusyMaintenance('preview');
    try {
      setPreview(await api.runMaintenance({ dryRun: true }));
    } catch (e) {
      toast.error(e);
    } finally {
      setBusyMaintenance(null);
    }
  };

  const runMaintenanceNow = async () => {
    setBusyMaintenance('run');
    try {
      const r = await api.runMaintenance({ dryRun: false });
      toast.success(r.queued ? 'Cleanup queued - running in background.' : r.note);
      setPreview(null);
      loadData();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusyMaintenance(null);
    }
  };

  const db = storageInfo?.database;
  const backupsList = backups?.backups || [];
  const lastMaintenance = maintenance?.runs?.find((r) => !r.dry_run);

  return (
    <div className="flex flex-col gap-6">
      {/* 1. Brand Voice */}
      <Card>
        <CardHeader
          title="Brand Voice Guidelines"
          description="Injected directly into the system prompt for Luna and outreach drafting. Governs tone, vocabulary, and agency positioning."
        />
        <div className="flex flex-col gap-3 p-4 pt-2">
          <Textarea
            value={voice}
            onChange={(e) => setVoice(e.target.value)}
            placeholder="Describe your agency's tone: e.g. Direct, engineering-first, consultative, no marketing jargon..."
            className="min-h-28"
          />
          <div className="flex justify-start">
            <Button
              size="sm"
              variant="primary"
              loading={savingVoice}
              disabled={savingVoice}
              onClick={saveVoice}
            >
              Save brand voice
            </Button>
          </div>
        </div>
      </Card>

      {/* 2. System Status */}
      <Card>
        <CardHeader title="System & Pipeline Health" />
        <div className="p-4 pt-2">
          {!health ? (
            <Skeleton className="h-44" />
          ) : (
            <KV wide>
              <KVRow label="Database">
                {health.db?.ok ? (
                  <Badge tone="good">Connected (PostgreSQL)</Badge>
                ) : (
                  <Badge tone="bad">{health.db?.error || 'Disconnected'}</Badge>
                )}
              </KVRow>

              <KVRow label="Discovery Source">
                <div className="flex flex-col gap-1">
                  <div>
                    <Badge tone={health.discoverySource === 'places' ? 'good' : 'info'}>
                      {health.discoverySource}
                    </Badge>
                  </div>
                  {health.discoverySource === 'gemini' ? (
                    <span className="text-xs text-warn-fg">
                      Model recall. Every lead needs a human check before a rep sees it.
                    </span>
                  ) : null}
                </div>
              </KVRow>

              <KVRow label="AI Drafts & Research">
                <div className="flex flex-col gap-1">
                  <div>
                    {!health.gemini?.configured ? (
                      <Badge tone="warn">Not configured - templates only</Badge>
                    ) : health.gemini?.keyAccepted === false ? (
                      <Badge tone="bad">Key refused by Google</Badge>
                    ) : (
                      <Badge tone="good">
                        {health.gemini?.modelMain}
                        {health.gemini?.reasoningEffort ? ` · ${health.gemini.reasoningEffort}` : ''}
                      </Badge>
                    )}
                  </div>
                  {health.gemini?.keyAccepted === false ? (
                    <div className="text-xs text-bad-fg">
                      {health.gemini.keyProblem}. Maps lookups, social search and AI drafts are disabled until GEMINI_API_KEY is updated.
                    </div>
                  ) : null}
                  <span className="text-xs text-faint">
                    Research: {health.gemini?.modelSearch}
                    {health.gemini?.rpmUsed != null ? ` · ${health.gemini.rpmUsed}/${health.gemini.rpmLimit} req/min` : ''}
                  </span>
                </div>
              </KVRow>

              <KVRow label="PageSpeed Audits">
                <Badge tone={health.pagespeed?.configured ? 'good' : 'neutral'}>
                  {health.pagespeed?.configured ? 'Active' : 'Disabled'}
                </Badge>
              </KVRow>

              <KVRow label="Google Maps Lookup">
                <div className="flex flex-col gap-1">
                  <div>
                    <Badge tone={health.mapsLookup?.configured ? 'good' : 'neutral'}>
                      {health.mapsLookup?.configured ? 'Active' : 'Disabled'}
                    </Badge>
                  </div>
                  {health.mapsLookup?.thinkingLevel ? (
                    <span className="text-xs text-faint">
                      Thinking {health.mapsLookup.thinkingLevel}, {health.mapsLookup.concurrency} calls across{' '}
                      {health.mapsLookup.categoryConcurrency} categories.
                    </span>
                  ) : null}
                </div>
              </KVRow>

              <KVRow label="Social Intelligence">
                <Badge tone={health.socialLookup?.configured ? 'good' : 'neutral'}>
                  {health.socialLookup?.configured
                    ? `Active (${health.socialLookup.method === 'meta_graph_api' ? "Meta Graph API" : 'Web Search'})`
                    : 'Disabled'}
                </Badge>
              </KVRow>

              <KVRow label="Background Worker">
                <div className="flex items-center gap-2">
                  <Badge tone={health.queue?.running ? 'good' : 'bad'}>
                    {health.queue?.running ? 'Running' : 'Stopped'}
                  </Badge>
                  <span className="text-xs text-faint">{health.queue?.activeJobs || 0} active jobs</span>
                </div>
              </KVRow>
            </KV>
          )}
        </div>
      </Card>

      {/* 3. Data & Backups */}
      <Card>
        <CardHeader
          title="Data Persistence & Backups"
          description="Full table archives exported as CSV collections inside zipped snapshots."
        />
        <div className="flex flex-col gap-4 p-4 pt-2">
          {storageInfo ? (
            <KV wide>
              <KVRow label="Stored on">
                <div className="flex flex-col gap-1">
                  <div>
                    <Badge tone={storageInfo.persistent === true ? 'good' : storageInfo.persistent === false ? 'bad' : 'neutral'}>
                      {storageInfo.label}
                    </Badge>
                    {storageInfo.volume ? <span className="ml-2 font-mono text-xs text-faint">{storageInfo.volume}</span> : null}
                  </div>
                  {storageInfo.warning ? (
                    <span className="text-xs font-medium text-bad-fg">{storageInfo.warning}</span>
                  ) : null}
                </div>
              </KVRow>

              <KVRow label="Database created">
                {db?.createdAt ? dateTime(db.createdAt) : 'Unknown'}
              </KVRow>

              <KVRow label="Holding">
                {db ? `${db.leads ?? 0} leads, ${db.sweeps ?? 0} sweeps` : '-'}
                {db?.sizeBytes ? ` · ${mb(db.sizeBytes)}` : ''}
              </KVRow>
            </KV>
          ) : null}

          {storageInfo?.persistent === false ? (
            <Callout tone="bad" title="Ephemeral volume warning:">
              This deployment is running on non-persistent storage: the next container redeploy will erase every lead and sweep. Create and download a backup snapshot immediately.
            </Callout>
          ) : null}

          <div className="flex items-center gap-3">
            <Button
              size="sm"
              variant="primary"
              icon={Download}
              loading={backingUp}
              disabled={backingUp}
              onClick={handleCreateBackup}
            >
              Back up now
            </Button>
            <span className="text-xs text-faint">
              Every table and activity log compressed as CSV files in one zip, stored inside database.
            </span>
          </div>

          {backupsList.length > 0 ? (
            <Table label="Stored backups table">
              <thead>
                <tr>
                  <Th>Timestamp</Th>
                  <Th>Trigger</Th>
                  <Th align="right">Leads</Th>
                  <Th align="right">Sweeps</Th>
                  <Th align="right">Activities</Th>
                  <Th align="right">Size</Th>
                  <Th align="right">Actions</Th>
                </tr>
              </thead>
              <tbody>
                {backupsList.map((b) => (
                  <Tr key={b.id}>
                    <Td>{shortDate(b.created_at)}</Td>
                    <Td>
                      <span className="text-xs text-muted" title={b.note || ''}>
                        {b.label}
                      </span>
                    </Td>
                    <Td numeric>{b.counts?.leads ?? '-'}</Td>
                    <Td numeric>{b.counts?.discovery_runs ?? '-'}</Td>
                    <Td numeric>{b.counts?.activities ?? '-'}</Td>
                    <Td numeric>{mb(b.bytes)}</Td>
                    <Td numeric>
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          href={`/api/settings/backups/${b.id}/download`}
                          download
                        >
                          Download CSV
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={restoringId === b.id}
                          disabled={Boolean(restoringId)}
                          onClick={() => {
                            setRestoreTarget(b);
                            setConfirmStoredText('');
                          }}
                        >
                          Restore
                        </Button>
                      </div>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <span className="text-xs text-faint">No stored backups yet. Click "Back up now" to generate the first one.</span>
          )}

          {/* Restore from File */}
          <Divider className="my-2" />
          <div>
            <h3 className="text-sm font-semibold text-fg">Restore from a file</h3>
            <p className="mt-0.5 text-xs text-muted">
              For disaster recovery when the database container was recreated. Select a previously downloaded backup zip.
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-3">
              <input
                type="file"
                aria-label="Backup file to restore"
                accept=".zip,.gz,.json,application/zip,application/gzip,application/json"
                onChange={(e) => setRestoreFile(e.target.files?.[0] || null)}
                className="text-xs text-muted file:mr-2 file:rounded-sm file:border file:border-line-strong file:bg-raised file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-fg hover:file:bg-raised-hover"
              />
              <Input
                size="sm"
                placeholder="Type RESTORE"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                className="w-36"
              />
              <Button
                size="sm"
                variant="danger"
                icon={Upload}
                loading={restoringFile}
                disabled={!restoreFile || confirmText !== 'RESTORE' || restoringFile}
                onClick={handleRestoreFromFile}
              >
                Replace everything with this backup
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* 4. Data Cleanup / Maintenance */}
      <Card>
        <CardHeader
          title="Automated Data Hygiene & Cleanup"
          description="Normalises dialling formats, merges duplicates, purges orphaned jobs, clears expired AI drafts, and rescores leads."
        />
        <div className="flex flex-col gap-4 p-4 pt-2">
          {maintenance ? (
            <KV wide>
              <KVRow label="Schedule">
                {maintenance.auto
                  ? `Every ${maintenance.intervalHours || 24} hours`
                  : 'Manual runs only (MAINTENANCE_AUTO=false)'}
              </KVRow>
              <KVRow label="Last run">
                {lastMaintenance
                  ? `${dateTime(lastMaintenance.started_at)} · ${lastMaintenance.status}`
                  : 'Never'}
                {maintenance.pending ? (
                  <Badge tone="warn" className="ml-2">
                    {maintenance.pending.status}
                  </Badge>
                ) : null}
              </KVRow>
              <KVRow label="Retention policy">
                Jobs {maintenance.retention?.finishedJobsDays}d · AI drafts{' '}
                {maintenance.retention?.unusedAiDays}d · Rejected leads{' '}
                {maintenance.retention?.rejectedLeadsDays}d · Usage logs{' '}
                {maintenance.retention?.usageDays}d
              </KVRow>
            </KV>
          ) : null}

          {lastMaintenance?.report && !preview ? (
            <CleanupReport report={lastMaintenance.report} />
          ) : null}

          {preview ? (
            <Callout tone="info" title="Dry Run Preview — No changes made:">
              <CleanupReport report={preview} />
            </Callout>
          ) : null}

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              loading={busyMaintenance === 'preview'}
              disabled={Boolean(busyMaintenance)}
              onClick={runMaintenancePreview}
            >
              Preview cleanup
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={busyMaintenance === 'run'}
              disabled={Boolean(busyMaintenance) || Boolean(maintenance?.pending)}
              onClick={runMaintenanceNow}
            >
              Run cleanup now
            </Button>
          </div>
        </div>
      </Card>

      {/* 5. Before You Go Live */}
      <Card>
        <CardHeader title="Operational Compliance Checklist" />
        <div className="space-y-2 p-4 pt-2 text-xs leading-relaxed text-muted">
          <div className="flex items-start gap-2">
            <Icon icon={ShieldAlert} className="mt-0.5 text-warn-fg" />
            <span>
              <strong>Cold WhatsApp Anti-Ban: </strong>
              Cold automated messaging via WhatsApp Business API triggers instant number bans. Tanz LeadOS only ever constructs human-verified click-to-chat links where a person reviews and taps send.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <Icon icon={CheckCircle2} className="mt-0.5 text-good-fg" />
            <span>
              <strong>DPDP Legitimacy: </strong>
              Publicly published commercial contacts are defensible under legitimate business interest. Bulk auto-dialling and private personal numbers are strictly forbidden.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <Icon icon={Clock} className="mt-0.5 text-info-fg" />
            <span>
              <strong>Google Directory Freshness: </strong>
              Google terms allow caching place IDs indefinitely, but all other metadata must refresh within 30 days. The automated hygiene cycle manages cache invalidation automatically.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <Icon icon={Lock} className="mt-0.5 text-accent-fg" />
            <span>
              <strong>Session Security: </strong>
              Authentication currently uses an acting user header for local development and demo testing. Bind OAuth/SSO reverse proxy headers before public exposure.
            </span>
          </div>
        </div>
      </Card>

      {/* Restore Stored Backup Confirmation Modal */}
      <Dialog
        open={Boolean(restoreTarget)}
        onOpenChange={(open) => {
          if (!open) setRestoreTarget(null);
        }}
        title="Restore Database Snapshot"
        description="Replaces every lead, sweep, activity, and setting with the selected stored snapshot."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRestoreTarget(null)} disabled={Boolean(restoringId)}>
              Cancel
            </Button>
            <Button
              variant="danger-solid"
              loading={Boolean(restoringId)}
              disabled={confirmStoredText !== 'RESTORE' || Boolean(restoringId)}
              onClick={executeRestoreStored}
            >
              Replace Everything
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Callout tone="warn" title="Destructive action:">
            Restoring snapshot from{' '}
            <strong>{restoreTarget ? dateTime(restoreTarget.created_at) : ''}</strong> (
            {restoreTarget?.counts?.leads ?? 0} leads). Current database state is backed up first so it can be recovered.
          </Callout>

          <Field label="Type RESTORE to confirm" required>
            <Input
              placeholder="RESTORE"
              value={confirmStoredText}
              onChange={(e) => setConfirmStoredText(e.target.value)}
            />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
