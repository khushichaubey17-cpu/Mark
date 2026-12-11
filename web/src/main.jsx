import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import './styles/index.css';

// Start loading the active lazy route chunk immediately alongside /api/meta/bootstrap
// instead of waiting for bootstrap to finish before mounting the router.
const routePreloaders = {
  '/': () => import('./pages/Overview.jsx'),
  '/board': () => import('./pages/Board.jsx'),
  '/review': () => import('./pages/Review.jsx'),
  '/discovery': () => import('./pages/Discovery.jsx'),
  '/foreign-deals': () => import('./pages/ForeignDeals.jsx'),
  '/admin/foreign-deals': () => import('./pages/ForeignDeals.jsx'),
  '/analytics': () => import('./pages/Analytics.jsx'),
  '/settings': () => import('./pages/Settings.jsx'),
  '/dev/ui': () => import('./pages/DevUI.jsx'),
};
const preload = routePreloaders[window.location.pathname];
if (preload) preload().catch(() => {});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
