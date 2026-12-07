import React, { lazy, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter as Router, useLocation } from 'react-router-dom';
import App from '@/App';
import '@/index.css';
import '@/styles/lab-experience.css';
import { AuthProvider } from '@/contexts/AuthContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { SettingsProvider } from '@/contexts/SettingsContext';
import { Toaster } from '@/components/ui/toaster';
import { AppDataProvider } from '@/contexts/AppDataContext';
import AppWrapper from '@/AppWrapper';

// Cargar domGuards si estamos en DEV o si forzamos auditoría en producción vía variable VITE_ENABLE_DOM_GUARDS
if (import.meta.env.DEV || import.meta.env.VITE_ENABLE_DOM_GUARDS === '1') {
  import('./dev/domGuards').catch(e => console.warn('[domGuards] load failed', e));
}

const OwnerPortalPage = lazy(() => import('@/pages/OwnerPortalPage'));
const PlatformPublicPage = lazy(() => import('@/pages/PlatformPublicPage'));
const SubscriptionPage = lazy(() => import('@/pages/PlatformPublicPage').then(m => ({default:m.SubscriptionPage})));
const ReferrerPortalPage = lazy(() => import('@/pages/ReferrerPortalPage'));
const PatientPortalPage = lazy(() => import('@/pages/PatientPortalPage'));
function ApplicationEntry() {
  const location = useLocation();
  if (location.pathname === '/propietario' || location.pathname.startsWith('/propietario/')) return <Suspense fallback={<p>Cargando portal…</p>}><OwnerPortalPage /></Suspense>;
  if (['/activar-laboratorio','/conoce-labg40'].includes(location.pathname)) return <Suspense fallback={<p>Cargando…</p>}><PlatformPublicPage /></Suspense>;
  if (location.pathname === '/suscripcion') return <Suspense fallback={<p>Cargando…</p>}><SubscriptionPage /></Suspense>;
  if (location.pathname.startsWith('/portal-referentes/')) return <Suspense fallback={<p>Cargando portal…</p>}><ReferrerPortalPage key={location.pathname} /></Suspense>;
  if (location.pathname.startsWith('/mi-historial/')) return <Suspense fallback={<p>Cargando tu historial…</p>}><PatientPortalPage key={location.pathname} /></Suspense>;
  return (
    <AuthProvider>
      <ThemeProvider>
        <SettingsProvider>
          <AppDataProvider>
            <AppWrapper>
              <App />
            </AppWrapper>
          </AppDataProvider>
        </SettingsProvider>
        <Toaster />
      </ThemeProvider>
    </AuthProvider>
  );
}
ReactDOM.createRoot(document.getElementById('root')).render(<Router future={{ v7_startTransition:true, v7_relativeSplatPath:true }}><ApplicationEntry /></Router>);