// Centralized API URL resolver for local development, Cloud Run, and GitHub Pages static hosting
const CLOUD_RUN_ORIGIN = 'https://ais-pre-eduyjcol5xtt4juixpydcn-853562113376.asia-southeast1.run.app';

export function getApiUrl(path: string): string {
  // If explicitly provided via Vite env var (e.g. VITE_API_BASE_URL)
  const customBase = import.meta.env.VITE_API_BASE_URL;
  if (customBase) {
    return `${customBase.replace(/\/$/, '')}${path}`;
  }

  // When running on GitHub Pages (e.g. *.github.io) or another external static host,
  // route backend AI tutor requests to the deployed Cloud Run service
  if (typeof window !== 'undefined' && window.location.hostname.includes('github.io')) {
    return `${CLOUD_RUN_ORIGIN}${path}`;
  }

  // Default to relative same-origin path
  return path;
}
