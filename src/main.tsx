import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ArcadeCursor } from './components/ArcadeCursor.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <ArcadeCursor />
    <App />
  </ErrorBoundary>
);
