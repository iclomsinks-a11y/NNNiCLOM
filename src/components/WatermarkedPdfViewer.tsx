'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react';

interface WatermarkedPdfViewerProps {
  pdfUrl: string;
  fileName: string;
  watermarkStamp: string;
  onClose: () => void;
}

export function WatermarkedPdfViewer({
  pdfUrl,
  fileName,
  watermarkStamp,
  onClose,
}: WatermarkedPdfViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [numPages, setNumPages] = useState(1);
  const [pageNum, setPageNum] = useState(1);
  const [scale, setScale] = useState(1.25);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function renderPdfPage() {
      setLoading(true);
      setError(null);
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

        const loadingTask = pdfjs.getDocument({ url: pdfUrl, withCredentials: false });
        const pdf = await loadingTask.promise;
        if (cancelled) return;

        setNumPages(pdf.numPages);
        const safePage = Math.min(Math.max(1, pageNum), pdf.numPages);
        const page = await pdf.getPage(safePage);
        if (cancelled) return;

        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = viewport.width;
        canvas.height = viewport.height;

        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        if (cancelled) return;

        // Marca de agua dinámica diagonal repetida (usuario + fecha/hora)
        ctx.save();
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = '#d93829';
        ctx.font = '600 15px Inter, Candara, sans-serif';
        ctx.textAlign = 'center';

        const stepX = 360;
        const stepY = 190;
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(-Math.PI / 6);
        for (let y = -canvas.height; y <= canvas.height; y += stepY) {
          for (let x = -canvas.width; x <= canvas.width; x += stepX) {
            ctx.fillText(watermarkStamp, x, y);
          }
        }
        ctx.restore();
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Error cargando PDF');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    renderPdfPage();
    return () => {
      cancelled = true;
    };
  }, [pdfUrl, pageNum, scale, watermarkStamp]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex flex-col animate-modal"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Toolbar */}
      <div className="h-14 px-4 sm:px-6 bg-[#1c1c1e]/95 border-b border-white/10 text-white flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold truncate">{fileName}</div>
          <div className="text-[13px] text-amber-400 truncate">{watermarkStamp}</div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setScale((s) => Math.max(0.75, Number((s - 0.2).toFixed(2))))}
            className="p-2 rounded-lg hover:bg-white/10 cursor-pointer"
            title="Zoom -"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-xs w-12 text-center">{Math.round(scale * 100)}%</span>
          <button
            onClick={() => setScale((s) => Math.min(2.5, Number((s + 0.2).toFixed(2))))}
            className="p-2 rounded-lg hover:bg-white/10 cursor-pointer"
            title="Zoom +"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <div className="h-4 w-px bg-white/15 mx-1" />

          <button
            disabled={pageNum <= 1}
            onClick={() => setPageNum((p) => Math.max(1, p - 1))}
            className="p-2 rounded-lg hover:bg-white/10 disabled:opacity-35 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs">
            {pageNum} / {numPages}
          </span>
          <button
            disabled={pageNum >= numPages}
            onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
            className="p-2 rounded-lg hover:bg-white/10 disabled:opacity-35 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            onClick={onClose}
            className="ml-2 p-2 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Canvas Container */}
      <div className="flex-1 overflow-auto p-4 sm:p-8 flex justify-center items-start select-none">
        {loading && (
          <div className="text-sm text-neutral-300 mt-12">Renderizando plano protegido...</div>
        )}
        {error && (
          <div className="text-sm text-red-400 mt-12 bg-red-500/10 px-4 py-3 rounded-xl border border-red-500/20">
            {error}
          </div>
        )}
        <canvas
          ref={canvasRef}
          className={`shadow-2xl rounded-lg bg-white max-w-full ${loading || error ? 'hidden' : 'block'}`}
        />
      </div>
    </div>
  );
}
