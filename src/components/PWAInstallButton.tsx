import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showDesktopHelp, setShowDesktopHelp] = useState(false);

  // If already running as an installed standalone PWA, suppress the button
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Desktop flow with active prompt
  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title="Install ArcadeVault as a standalone app"
        className="comic-btn comic-btn-secondary px-2.5 sm:px-3.5 py-2 text-xs sm:text-sm shrink-0"
      >
        <Download className="w-4 h-4 text-cyan-400" />
        <span className="hidden sm:inline">Install App</span>
      </button>
    );
  }

  // iOS Safari flow (Apple Safari does not support beforeinstallprompt)
  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Install on iPhone / iPad"
          className="comic-btn comic-btn-secondary px-2.5 sm:px-3.5 py-2 text-xs sm:text-sm shrink-0"
        >
          <Smartphone className="w-4 h-4 text-cyan-400" />
          <span className="hidden sm:inline">Install App</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center p-4"
            style={{ backgroundColor: 'rgba(5,7,13,0.72)' }}
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="comic-panel max-w-sm w-full p-6 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-xl font-bold flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-cyan-400" />
                  Install on iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="comic-btn comic-btn-secondary w-8 h-8 p-0"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3 text-sm leading-relaxed" style={{ color: 'var(--text-main)' }}>
                <div className="flex items-start gap-3 p-2.5 rounded-lg border-2" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-recessed)' }}>
                  <span className="w-6 h-6 rounded-full bg-cyan-400 text-black font-bold flex items-center justify-center shrink-0 text-xs">1</span>
                  <p>Tap the <strong className="text-cyan-400 flex items-center gap-1 inline-flex"><Share className="w-3.5 h-3.5" /> Share</strong> icon in the Safari bottom bar.</p>
                </div>

                <div className="flex items-start gap-3 p-2.5 rounded-lg border-2" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-recessed)' }}>
                  <span className="w-6 h-6 rounded-full bg-cyan-400 text-black font-bold flex items-center justify-center shrink-0 text-xs">2</span>
                  <p>Scroll down the share sheet and tap <strong>"Add to Home Screen"</strong>.</p>
                </div>

                <div className="flex items-start gap-3 p-2.5 rounded-lg border-2" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-recessed)' }}>
                  <span className="w-6 h-6 rounded-full bg-cyan-400 text-black font-bold flex items-center justify-center shrink-0 text-xs">3</span>
                  <p>Tap <strong>Add</strong> in the top right. ArcadeVault will launch like a real app without browser bars!</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="comic-btn comic-btn-primary w-full py-2.5 text-sm"
              >
                Got It!
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  // Desktop or general browser fallback helper
  return (
    <>
      <button
        type="button"
        onClick={() => setShowDesktopHelp(true)}
        title="Download / Install ArcadeVault"
        className="comic-btn comic-btn-secondary px-2.5 sm:px-3.5 py-2 text-xs sm:text-sm shrink-0"
      >
        <Download className="w-4 h-4 text-cyan-400" />
        <span className="hidden sm:inline">Install App</span>
      </button>

      {showDesktopHelp && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(5,7,13,0.72)' }}
          onClick={() => setShowDesktopHelp(false)}
        >
          <div
            className="comic-panel max-w-sm w-full p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-xl font-bold flex items-center gap-2">
                <Download className="w-5 h-5 text-cyan-400" />
                Install ArcadeVault
              </h3>
              <button
                type="button"
                onClick={() => setShowDesktopHelp(false)}
                className="comic-btn comic-btn-secondary w-8 h-8 p-0"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              ArcadeVault is a full Progressive Web App (PWA). You can install it on your PC, Mac, Android phone, or iPhone:
            </p>

            <div className="space-y-2.5 text-xs sm:text-sm">
              <div className="p-3 rounded-lg border" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-recessed)' }}>
                <p className="font-bold text-cyan-400">Desktop (Chrome / Edge / Brave):</p>
                <p className="mt-1 text-gray-300">Click the <strong>Install icon</strong> in your browser address bar (top right) or open browser menu <strong className="text-white">⋮ &gt; Save and share &gt; Install ArcadeVault</strong>.</p>
              </div>

              <div className="p-3 rounded-lg border" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-recessed)' }}>
                <p className="font-bold text-cyan-400">Mobile (Android / iPhone):</p>
                <p className="mt-1 text-gray-300">Open in Chrome or Safari and select <strong>"Add to Home screen"</strong> to get a standalone app icon with full-screen access.</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowDesktopHelp(false)}
              className="comic-btn comic-btn-primary w-full py-2.5 text-sm"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}
