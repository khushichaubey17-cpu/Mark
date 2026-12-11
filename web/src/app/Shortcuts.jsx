import React from 'react';
import { X } from 'lucide-react';
import { MOD } from '../lib/hooks.js';
import { Kbd } from '../ui/Badge.jsx';
import { IconButton } from '../ui/Button.jsx';
import { Sheet, SheetClose } from '../ui/Sheet.jsx';
import { Overline } from '../ui/Surface.jsx';

const GROUPS = [
  {
    title: 'Anywhere',
    rows: [
      [[MOD, 'K'], 'Search leads, jump to a page or queue'],
      [['?'], 'This list'],
      [['['], 'Collapse or expand the sidebar'],
      [['G', 'T'], 'Switch between dark and light'],
      [['Esc'], 'Close whatever is open'],
    ],
  },
  {
    title: 'Go to',
    rows: [
      [['G', 'O'], 'Overview'],
      [['G', 'B'], 'Board'],
      [['G', 'R'], 'Review queues'],
      [['G', 'D'], 'Discovery'],
      [['G', 'F'], 'Foreign Deals'],
      [['G', 'I'], 'India Monitor'],
      [['G', 'W'], 'Monitoring'],
      [['G', 'A'], 'Analytics'],
      [['G', 'S'], 'Settings'],
    ],
  },
  {
    title: 'Review queue',
    rows: [
      [['J'], 'Next row'],
      [['K'], 'Previous row'],
      [['X'], 'Select or deselect the row'],
      [['Enter'], 'Open the lead'],
      [['/'], 'Search this queue'],
      [['V'], 'Verify fast'],
    ],
  },
  {
    title: 'Verify fast',
    rows: [
      [['Enter'], 'Save and go to the next lead'],
      [['Alt', 'M'], 'Open the business on Google Maps'],
      [['Alt', 'S'], 'Skip this lead'],
      [['Alt', 'X'], 'Mark it not real'],
      [['Esc'], 'Stop verifying'],
    ],
  },
  {
    title: 'Board',
    rows: [
      [['Enter'], 'Open the focused card'],
      [['M'], 'Move the focused card to another stage'],
      [['/'], 'Search the board'],
    ],
  },
];

/** Every keyboard shortcut in the app, in one place. Opened with "?". */
export default function Shortcuts({ open, onOpenChange }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} label="Keyboard shortcuts" width="w-[min(420px,100vw)]">
      <header className="flex h-(--topbar-h) shrink-0 items-center gap-3 border-b border-line px-4">
        <h2 className="flex-1 text-base font-semibold tracking-tight">Keyboard shortcuts</h2>
        <SheetClose asChild>
          <IconButton icon={X} label="Close" size="sm" tooltip={false} />
        </SheetClose>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8">
        {GROUPS.map((g) => (
          <section key={g.title} className="pt-5">
            <Overline as="h3">{g.title}</Overline>
            <dl className="mt-2 flex flex-col">
              {g.rows.map(([keys, what]) => (
                <div key={what} className="flex min-h-9 items-center gap-3 border-b border-line py-1.5 last:border-b-0">
                  <dt className="min-w-0 flex-1 text-sm text-fg">{what}</dt>
                  <dd className="flex shrink-0 items-center gap-1">
                    {keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Sheet>
  );
}
