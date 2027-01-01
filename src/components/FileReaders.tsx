import { createElement, Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import * as mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ChevronLeft, ChevronRight, RotateCw, WrapText, ZoomIn, ZoomOut } from 'lucide-react';
import { isSafeHttpUrl } from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

/* ---------- Minimal Read-Only PDF Reader (Canvas via pdfjs-dist) ---------- */

export function PdfCanvasReader({ blob, title }: { blob: Blob; title: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNum, setPageNum] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [loadingDoc, setLoadingDoc] = useState(true);
  const [renderingPage, setRenderingPage] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    setLoadingDoc(true);
    setError(null);
    setPageNum(1);
    setPdfDoc(null);

    const openPdf = async () => {
      try {
        const buffer = await blob.arrayBuffer();
        loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
        const doc = await loadingTask.promise;
        if (!active) {
          await loadingTask.destroy();
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to open PDF file.');
        }
      } finally {
        if (active) setLoadingDoc(false);
      }
    };

    void openPdf();
    return () => {
      active = false;
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [blob]);

  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    const renderPage = async () => {
      setRenderingPage(true);
      try {
        const page = await pdfDoc.getPage(pageNum);
        if (cancelled || !canvasRef.current) return;
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // Fit container width cleanly on mobile and desktop, scaled by zoom & devicePixelRatio
        const baseViewport = page.getViewport({ scale: 1 });
        const parentWidth = canvas.parentElement?.clientWidth ? canvas.parentElement.clientWidth - 24 : 680;
        const fitScale = Math.max(0.5, Math.min(2, parentWidth / baseViewport.width));
        const effectiveScale = fitScale * zoom;
        const viewport = page.getViewport({ scale: effectiveScale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        renderTask = page.render({
          canvasContext: ctx,
          canvas,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });
        await renderTask.promise;
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          if (!msg.toLowerCase().includes('cancel')) {
            setError('Could not render this PDF page.');
          }
        }
      } finally {
        if (!cancelled) setRenderingPage(false);
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdfDoc, pageNum, zoom]);

  if (loadingDoc) {
    return <p className="text-sm py-10" style={{ color: 'var(--text-muted)' }}>Opening PDF reader...</p>;
  }

  if (error) {
    return (
      <div className="max-w-md text-center space-y-2 p-6">
        <p className="text-sm font-semibold" style={{ color: 'var(--accent-danger)' }}>{error}</p>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Use Download below to open this file in an external app.</p>
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col items-center gap-3">
      {/* Minimal Read-Only Toolbar */}
      <div
        className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-2"
        style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}
      >
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={pageNum <= 1}
            onClick={() => setPageNum((p) => Math.max(1, p - 1))}
            aria-label="Previous page"
            className="comic-btn comic-btn-secondary px-2.5 py-1 text-xs"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Prev
          </button>
          <span className="text-xs font-mono tabular-nums px-2" style={{ color: 'var(--text-main)' }}>
            Page {pageNum} / {numPages}
          </span>
          <button
            type="button"
            disabled={pageNum >= numPages}
            onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
            aria-label="Next page"
            className="comic-btn comic-btn-secondary px-2.5 py-1 text-xs"
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={zoom <= 0.6}
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))}
            aria-label="Zoom out"
            className="comic-btn comic-btn-secondary px-2 py-1 text-xs"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="text-xs font-mono tabular-nums px-2 py-1 cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            disabled={zoom >= 2.4}
            onClick={() => setZoom((z) => Math.min(2.4, Number((z + 0.2).toFixed(2))))}
            aria-label="Zoom in"
            className="comic-btn comic-btn-secondary px-2 py-1 text-xs"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Rendered PDF Page */}
      <div className="w-full overflow-auto flex justify-center py-2">
        <canvas
          ref={canvasRef}
          aria-label={`${title} page ${pageNum}`}
          className="rounded border-2 bg-white shadow-sm max-w-none"
          style={{ borderColor: 'var(--ink)', opacity: renderingPage ? 0.7 : 1 }}
        />
      </div>
    </div>
  );
}

/* ---------- Minimal Read-Only Word Reader (.docx via mammoth + safe React AST) ---------- */

function domNodeToReact(node: ChildNode, key: string): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  const children = Array.from(el.childNodes).map((child, idx) => domNodeToReact(child, `${key}-${idx}`));

  switch (tag) {
    case 'h1':
      return <h1 key={key} className="font-display text-2xl font-bold mt-4 mb-2">{children}</h1>;
    case 'h2':
      return <h2 key={key} className="font-display text-xl font-bold mt-4 mb-2">{children}</h2>;
    case 'h3':
      return <h3 key={key} className="font-display text-lg font-bold mt-3 mb-1.5">{children}</h3>;
    case 'h4':
    case 'h5':
    case 'h6':
      return <h4 key={key} className="font-bold text-base mt-3 mb-1">{children}</h4>;
    case 'p':
      return <p key={key} className="my-2 leading-relaxed">{children}</p>;
    case 'ul':
      return <ul key={key} className="list-disc pl-6 my-2 space-y-1">{children}</ul>;
    case 'ol':
      return <ol key={key} className="list-decimal pl-6 my-2 space-y-1">{children}</ol>;
    case 'li':
      return <li key={key} className="leading-relaxed">{children}</li>;
    case 'blockquote':
      return (
        <blockquote key={key} className="border-l-4 pl-3 my-2 italic opacity-90" style={{ borderColor: 'var(--accent-primary)' }}>
          {children}
        </blockquote>
      );
    case 'pre':
      return (
        <pre key={key} className="p-3 my-2 rounded border text-xs font-mono overflow-x-auto bg-slate-900 text-slate-100">
          {children}
        </pre>
      );
    case 'code':
      return <code key={key} className="px-1 py-0.5 rounded bg-slate-200 text-slate-900 font-mono text-[0.9em]">{children}</code>;
    case 'table':
      return (
        <div key={key} className="my-3 overflow-x-auto">
          <table className="w-full border-collapse border border-slate-400 text-sm">{children}</table>
        </div>
      );
    case 'thead':
      return <thead key={key} className="bg-slate-200">{children}</thead>;
    case 'tbody':
      return <tbody key={key}>{children}</tbody>;
    case 'tr':
      return <tr key={key} className="border-b border-slate-300">{children}</tr>;
    case 'th':
      return <th key={key} className="border border-slate-300 px-2.5 py-1.5 text-left font-bold">{children}</th>;
    case 'td':
      return <td key={key} className="border border-slate-300 px-2.5 py-1.5 align-top">{children}</td>;
    case 'strong':
    case 'b':
      return <strong key={key} className="font-bold">{children}</strong>;
    case 'em':
    case 'i':
      return <em key={key} className="italic">{children}</em>;
    case 'u':
      return <u key={key}>{children}</u>;
    case 's':
    case 'del':
      return <del key={key}>{children}</del>;
    case 'sup':
      return <sup key={key}>{children}</sup>;
    case 'sub':
      return <sub key={key}>{children}</sub>;
    case 'br':
      return <br key={key} />;
    case 'hr':
      return <hr key={key} className="my-3 border-slate-300" />;
    case 'a': {
      const href = el.getAttribute('href') ?? '';
      if (!isSafeHttpUrl(href)) {
        return createElement(Fragment, { key }, children);
      }
      return (
        <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="underline text-blue-700">
          {children}
        </a>
      );
    }
    case 'img': {
      const src = el.getAttribute('src') ?? '';
      if (!src.startsWith('data:image/')) return null;
      return (
        <img
          key={key}
          src={src}
          alt={el.getAttribute('alt') ?? 'Document image'}
          className="max-w-full h-auto my-2 rounded"
        />
      );
    }
    default:
      return createElement(Fragment, { key }, children);
  }
}

export function WordDocReader({ blob, fileName }: { blob: Blob; fileName: string }) {
  const [nodes, setNodes] = useState<ReactNode[] | null>(null);
  const [fontSize, setFontSize] = useState(15);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const isLegacyDoc = fileName.toLowerCase().endsWith('.doc');
    setLoading(true);
    setError(null);
    setNodes(null);

    if (isLegacyDoc) {
      setError('Legacy binary .doc files cannot be rendered directly in the browser. Use Download below or save as .docx.');
      setLoading(false);
      return;
    }

    const parseDocx = async () => {
      try {
        const arrayBuffer = await blob.arrayBuffer();
        const result = await mammoth.convertToHtml({ arrayBuffer });
        if (!active) return;
        const parsed = new DOMParser().parseFromString(result.value, 'text/html');
        const rendered = Array.from(parsed.body.childNodes).map((n, idx) => domNodeToReact(n, `doc-${idx}`));
        setNodes(rendered);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to read this Word document.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void parseDocx();
    return () => {
      active = false;
    };
  }, [blob, fileName]);

  if (loading) {
    return <p className="text-sm py-10" style={{ color: 'var(--text-muted)' }}>Opening Word reader...</p>;
  }

  if (error) {
    return (
      <div className="max-w-md text-center space-y-2 p-6">
        <p className="text-sm font-semibold" style={{ color: 'var(--accent-danger)' }}>{error}</p>
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col gap-3">
      <div
        className="w-full flex items-center justify-between gap-2 px-3 py-2 border-2"
        style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}
      >
        <span className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>
          Read-only Word View
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={fontSize <= 12}
            onClick={() => setFontSize((s) => Math.max(12, s - 1))}
            className="comic-btn comic-btn-secondary px-2.5 py-1 text-xs"
          >
            A-
          </button>
          <span className="text-xs font-mono tabular-nums px-1" style={{ color: 'var(--text-muted)' }}>
            {fontSize}px
          </span>
          <button
            type="button"
            disabled={fontSize >= 22}
            onClick={() => setFontSize((s) => Math.min(22, s + 1))}
            className="comic-btn comic-btn-secondary px-2.5 py-1 text-xs"
          >
            A+
          </button>
        </div>
      </div>

      <div
        className="w-full rounded-lg border-2 bg-white text-slate-900 p-5 sm:p-7 overflow-auto max-h-[58vh]"
        style={{ borderColor: 'var(--ink)', fontSize: `${fontSize}px` }}
      >
        {nodes && nodes.length > 0 ? (
          nodes
        ) : (
          <p className="text-sm text-slate-500">This document has no readable text content.</p>
        )}
      </div>
    </div>
  );
}

/* ---------- Minimal Read-Only Image Reader ---------- */

export function ImageViewer({ objectUrl, title }: { objectUrl: string; title: string }) {
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  return (
    <div className="w-full flex flex-col items-center gap-3">
      <div
        className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-2"
        style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}
      >
        <span className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>
          Read-only Image View
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={zoom <= 0.5}
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
            aria-label="Zoom out image"
            className="comic-btn comic-btn-secondary px-2 py-1 text-xs"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setRotation(0);
            }}
            className="text-xs font-mono tabular-nums px-2 py-1 cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            disabled={zoom >= 3}
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
            aria-label="Zoom in image"
            className="comic-btn comic-btn-secondary px-2 py-1 text-xs"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            aria-label="Rotate 90 degrees"
            className="comic-btn comic-btn-secondary px-2.5 py-1 text-xs"
          >
            <RotateCw className="w-3.5 h-3.5" />
            Rotate
          </button>
        </div>
      </div>

      <div className="w-full max-h-[58vh] overflow-auto flex items-center justify-center p-2">
        <img
          src={objectUrl}
          alt={title}
          referrerPolicy="no-referrer"
          className="max-h-[54vh] max-w-full rounded-lg border-2 object-contain transition-transform"
          style={{
            borderColor: 'var(--ink)',
            transform: `scale(${zoom}) rotate(${rotation}deg)`,
          }}
        />
      </div>
    </div>
  );
}

/* ---------- Minimal Read-Only Text Reader ---------- */

export function TextDocReader({ blob }: { blob: Blob }) {
  const [content, setContent] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [wrap, setWrap] = useState(true);
  const [fontSize, setFontSize] = useState(14);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void blob
      .text()
      .then((text) => {
        if (active) setContent(text);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [blob]);

  if (loading) {
    return <p className="text-sm py-10" style={{ color: 'var(--text-muted)' }}>Opening text reader...</p>;
  }

  return (
    <div className="w-full flex flex-col gap-3">
      <div
        className="w-full flex items-center justify-between gap-2 px-3 py-2 border-2"
        style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}
      >
        <span className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>
          Read-only Text View
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setWrap((w) => !w)}
            className={`comic-btn px-2.5 py-1 text-xs ${wrap ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
          >
            <WrapText className="w-3.5 h-3.5" />
            Wrap
          </button>
          <button
            type="button"
            disabled={fontSize <= 11}
            onClick={() => setFontSize((s) => Math.max(11, s - 1))}
            className="comic-btn comic-btn-secondary px-2 py-1 text-xs"
          >
            A-
          </button>
          <button
            type="button"
            disabled={fontSize >= 20}
            onClick={() => setFontSize((s) => Math.min(20, s + 1))}
            className="comic-btn comic-btn-secondary px-2 py-1 text-xs"
          >
            A+
          </button>
        </div>
      </div>

      <pre
        className={`w-full rounded-lg border-2 p-4 sm:p-5 overflow-auto max-h-[58vh] font-mono leading-relaxed ${
          wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
        }`}
        style={{
          borderColor: 'var(--ink)',
          backgroundColor: 'var(--bg-panel)',
          color: 'var(--text-main)',
          fontSize: `${fontSize}px`,
        }}
      >
        {content || '(Empty file)'}
      </pre>
    </div>
  );
}
