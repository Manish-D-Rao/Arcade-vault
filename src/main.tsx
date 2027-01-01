import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ArcadeCursor } from './components/ArcadeCursor.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

if (import.meta.env.DEV && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => {
    regs.forEach((reg) => {
      void reg.unregister();
    });
  }).catch(() => undefined);
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <ArcadeCursor />
    <App />
  </ErrorBoundary>
);
