"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";

type Detector = { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string }>> };
declare global {
  interface Window {
    BarcodeDetector?: new (opts: { formats: string[] }) => Detector;
  }
}

/** Camera barcode scanner: the browser's BarcodeDetector where it exists, else ZXing. */
export function BarcodeScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop = () => {};
    let cancelled = false;
    (async () => {
      try {
        if (window.BarcodeDetector) {
          const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
          if (cancelled) return stream.getTracks().forEach((t) => t.stop());
          stop = () => stream.getTracks().forEach((t) => t.stop());
          video.current!.srcObject = stream;
          await video.current!.play();
          const detector = new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] });
          const tick = async () => {
            if (cancelled) return;
            const found = await detector.detect(video.current!).catch(() => []);
            if (found[0]) return onCode(found[0].rawValue);
            requestAnimationFrame(tick);
          };
          void tick();
        } else {
          const { BrowserMultiFormatReader } = await import("@zxing/browser");
          const controls = await new BrowserMultiFormatReader().decodeFromVideoDevice(undefined, video.current!, (result) => {
            if (result) onCode(result.getText());
          });
          stop = () => controls.stop();
          if (cancelled) stop();
        }
      } catch {
        setError("The camera could not be opened. Allow camera access, or type the barcode instead.");
      }
    })();
    return () => {
      cancelled = true;
      stop();
    };
  }, [onCode]);

  return (
    <div className="flex flex-col gap-3">
      {error ? <p className="text-sm text-danger">{error}</p> : <video ref={video} className="aspect-video w-full rounded-xl bg-black object-cover" muted playsInline aria-label="Camera view" />}
      <Button variant="secondary" onClick={onClose}>Close camera</Button>
    </div>
  );
}
