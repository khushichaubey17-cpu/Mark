import React, { lazy } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { ThemeProvider } from './app/Theme.jsx';
import { AppDataProvider } from './app/AppData.jsx';
import { LeadsProvider } from './app/Leads.jsx';
import { SweepProvider } from './app/Sweeps.jsx';
import Shell from './app/Shell.jsx';
import { ToastProvider } from './ui/Toast.jsx';
import { TooltipProvider } from './ui/Tooltip.jsx';
import { Button } from './ui/Button.jsx';
import { EmptyState } from './ui/Surface.jsx';

// Each screen is its own chunk: opening the app downloads the shell and the
// page you landed on, nothing else.
const Overview = lazy(() => import('./pages/Overview.jsx'));
const Board = lazy(() => import('./pages/Board.jsx'));
const Review = lazy(() => import('./pages/Review.jsx'));
const Discovery = lazy(() => import('./pages/Discovery.jsx'));
const ForeignDeals = lazy(() => import('./pages/ForeignDeals.jsx'));
const OpportunityWorkspace = lazy(() => import('./pages/OpportunityWorkspace.jsx'));
const Monitoring = lazy(() => import('./pages/Monitoring.jsx'));
const Prospector = lazy(() => import('./pages/Prospector.jsx'));
const Analytics = lazy(() => import('./pages/Analytics.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));
const DevUI = lazy(() => import('./pages/DevUI.jsx'));

function NotFound() {
  return (
    <EmptyState
      icon={Compass}
      title="There is no page here"
      action={
        <Button variant="primary" to="/">
          Go to Overview
        </Button>
      }
    >
      The address may be mistyped, or the page moved. Everything is reachable from the sidebar, or press <Link to="/" className="text-accent-fg underline underline-offset-2">Overview</Link>.
    </EmptyState>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <TooltipProvider>
        <ToastProvider>
          <AppDataProvider>
            <LeadsProvider>
              <SweepProvider>
                <Shell>
                  <Routes>
                    <Route path="/" element={<Overview />} />
                    <Route path="/board" element={<Board />} />
                    <Route path="/review" element={<Review />} />
                    <Route path="/discovery" element={<Discovery />} />
                    <Route path="/foreign-deals" element={<OpportunityWorkspace key="foreign" workspace="foreign" />} />
                    <Route path="/foreign-deals/archive" element={<ForeignDeals />} />
                    <Route path="/admin/foreign-deals" element={<Navigate to="/foreign-deals" replace />} />
                    <Route path="/india-monitor" element={<OpportunityWorkspace key="india" workspace="india" />} />
                    <Route path="/monitoring" element={<Monitoring />} />
                    <Route path="/prospector" element={<Prospector />} />
                    <Route path="/analytics" element={<Analytics />} />
                    <Route path="/settings" element={<Settings />} />
                    {/* The design system, every primitive in both themes. Deliberately not in the navigation. */}
                    <Route path="/dev/ui" element={<DevUI />} />
                    <Route path="*" element={<NotFound />} />
                  </Routes>
                </Shell>
              </SweepProvider>
            </LeadsProvider>
          </AppDataProvider>
        </ToastProvider>
      </TooltipProvider>
    </ThemeProvider>
  );
}
