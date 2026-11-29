import { trackCertificate } from '../analytics/tracker';
import { useEffect, useRef } from 'react';
import type { ARExperience } from './config';
import { finalCameraPath } from './finalExperiences';
import './CertificateAR.css';
export default function CertificateAR({ experience, onClose }: { experience:ARExperience; onClose:()=>void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const cameraFrame = frame.current;
    const previousFocus = document.activeElement as HTMLElement|null;
    const previousOverflow = document.body.style.overflow;
    const element = dialog.current!;
    element.showModal(); document.body.style.overflow = 'hidden';
    cameraFrame?.focus();
    const message = (event:MessageEvent) => {
      if (event.origin !== location.origin || event.source !== cameraFrame?.contentWindow) return;
      if (event.data?.type === 'vpa-ar-exit') onClose();
      if (event.data?.type === 'vpa-ar-camera-start') trackCertificate('ar_camera_start', experience.artworkId);
      if (event.data?.type === 'vpa-ar-target-found') trackCertificate('ar_target_found', experience.artworkId);
    };
    window.addEventListener('message',message);
    return () => {
      window.removeEventListener('message',message);
      cameraFrame?.contentWindow?.postMessage({type:'vpa-ar-stop'},location.origin);
      if (element.open) element.close();
      document.body.style.overflow = previousOverflow; previousFocus?.focus();
    };
  },[onClose, experience.artworkId]);
  return <dialog ref={dialog} className="certificate-ar-modal" aria-label={`${experience.title} augmented reality`} onCancel={event=>{event.preventDefault();onClose();}}>
    <iframe ref={frame} src={finalCameraPath(experience)} title={`${experience.title} augmented reality camera`} allow="camera; accelerometer; gyroscope; web-share" referrerPolicy="same-origin"/>
  </dialog>;
}
