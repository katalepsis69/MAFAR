import { useCallback, useEffect, useRef, useState } from "react";
import { extractDocumentCode } from "@/shared/grammar";
import { Button } from "@/components/ui/button";

type BarcodeDetectorLike = {
  detect(source: ImageBitmapSource): Promise<{ rawValue?: string }[]>;
};

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

const MAX_SCAN_SIDE = 1200;

async function decodeCanvas(canvas: HTMLCanvasElement): Promise<string | null> {
  const Detector = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (Detector) {
    try {
      const detector = new Detector({ formats: ["qr_code"] });
      const hits = await detector.detect(canvas);
      const raw = hits.find((h) => typeof h.rawValue === "string" && h.rawValue.trim())?.rawValue;
      if (raw) return raw;
    } catch {
      // Fall through to jsQR when BarcodeDetector lacks qr_code support.
    }
  }

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { default: jsQR } = await import("jsqr");
  const hit = jsQR(data, width, height, { inversionAttempts: "attemptBoth" });
  return hit?.data ?? null;
}

function drawScaled(
  canvas: HTMLCanvasElement,
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
): boolean {
  if (srcWidth <= 0 || srcHeight <= 0) return false;
  const scale = Math.min(1, MAX_SCAN_SIDE / Math.max(srcWidth, srcHeight));
  canvas.width = Math.max(1, Math.round(srcWidth * scale));
  canvas.height = Math.max(1, Math.round(srcHeight * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return true;
}

/**
 * In-app QR scanner modal using a native `<dialog>` so focus trapping, Escape dismissal,
 * and background inertness come from the browser platform. Mount only while open; supports
 * live camera video on HTTPS/localhost and photo capture fallback on plain HTTP or desktop.
 */
export function QrScannerDialog({
  onClose,
  onDetected,
}: {
  onClose: () => void;
  onDetected: (code: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const canLiveCamera =
    typeof window !== "undefined" &&
    window.isSecureContext &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  const [cameraActive, setCameraActive] = useState(false);
  const [status, setStatus] = useState(() =>
    canLiveCamera
      ? "Starting camera..."
      : "Live camera needs HTTPS or localhost. Choose or take a QR photo below, or use a USB scanner.",
  );
  const [error, setError] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const handleClose = useCallback(() => {
    stopCamera();
    onClose();
  }, [onClose, stopCamera]);

  const handleRawValue = useCallback(
    (raw: string): boolean => {
      const code = extractDocumentCode(raw);
      if (code) {
        stopCamera();
        onDetected(code);
        return true;
      }
      setError("Scanned QR does not contain a MAFAR document code.");
      return false;
    },
    [onDetected, stopCamera],
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    if (!canLiveCamera) {
      return () => {
        if (dialog.open) dialog.close();
      };
    }

    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    let scanning = false;

    const canvas = (canvasRef.current ??= document.createElement("canvas"));

    void navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false })
      .then((stream) => {
        if (cancelled) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        streamRef.current = stream;
        setCameraActive(true);
        setStatus("Point your camera at a MAFAR QR label.");

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          void video.play().catch(() => {
            // Autoplay with muted+playsInline may still reject on restricted browsers.
          });
        }

        timer = setInterval(() => {
          if (cancelled || scanning || !videoRef.current) return;
          const v = videoRef.current;
          if (v.readyState < 2 || v.videoWidth === 0) return;
          if (!drawScaled(canvas, v, v.videoWidth, v.videoHeight)) return;
          scanning = true;
          void decodeCanvas(canvas)
            .then((raw) => {
              if (!cancelled && raw) handleRawValue(raw);
            })
            .finally(() => {
              scanning = false;
            });
        }, 250);
      })
      .catch(() => {
        if (cancelled) return;
        setCameraActive(false);
        setStatus("Camera access was unavailable. Choose or take a QR photo below, or use a USB scanner.");
      });

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      stopCamera();
      if (dialog.open) dialog.close();
    };
  }, [canLiveCamera, handleRawValue, stopCamera]);

  async function onPickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setError(null);
    setStatus("Reading QR from image...");

    const canvas = (canvasRef.current ??= document.createElement("canvas"));
    try {
      const bitmap = await createImageBitmap(file);
      try {
        if (!drawScaled(canvas, bitmap, bitmap.width, bitmap.height)) {
          setError("Could not read that image.");
          return;
        }
      } finally {
        bitmap.close();
      }
      const raw = await decodeCanvas(canvas);
      if (!raw) {
        setError("No QR code found in that image. Try a closer, sharper photo.");
        setStatus("Choose another photo or use the live camera.");
        return;
      }
      handleRawValue(raw);
    } catch {
      setError("Could not decode that image file.");
      setStatus("Choose another photo or use a USB scanner.");
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="qr-scan-title"
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) handleClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border bg-card p-0 text-foreground shadow-lg backdrop:bg-foreground/40"
    >
      <div className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="qr-scan-title" className="text-base font-semibold">
              Scan QR code
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Point a camera at a MAFAR label or upload a QR photo.
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" className="min-h-11 shrink-0" onClick={handleClose}>
            Close
          </Button>
        </div>

        <div className={cameraActive ? "overflow-hidden rounded-md border bg-muted" : "hidden"}>
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="aspect-square w-full object-cover"
          />
        </div>

        <p role="status" className="text-sm text-muted-foreground">
          {status}
        </p>

        {error && (
          <p
            role="alert"
            className="rounded-md border border-destructive/40 bg-card px-3 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        )}

        <div className="flex flex-wrap gap-2 border-t pt-4">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => void onPickPhoto(e)}
          />
          <Button
            type="button"
            variant="outline"
            className="min-h-11 flex-1"
            onClick={() => fileRef.current?.click()}
          >
            Take or choose QR photo
          </Button>
          <Button type="button" variant="ghost" className="min-h-11" onClick={handleClose}>
            Cancel
          </Button>
        </div>
      </div>
    </dialog>
  );
}
