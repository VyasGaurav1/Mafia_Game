import { useEffect, useRef, useState } from 'react';
import { FiMaximize, FiMinimize } from 'react-icons/fi';

type FullscreenDocument = Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
type FullscreenRoot = HTMLElement & { webkitRequestFullscreen?: () => void };

export default function FullscreenButton() {
  const doc = document as FullscreenDocument;
  const root = doc.documentElement as FullscreenRoot;
  const dialog = useRef<HTMLDialogElement>(null);
  const standalone = () => window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  const [active, setActive] = useState(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
  useEffect(() => {
    const update = () => setActive(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    doc.addEventListener('fullscreenchange', update);
    doc.addEventListener('webkitfullscreenchange', update);
    return () => { doc.removeEventListener('fullscreenchange', update); doc.removeEventListener('webkitfullscreenchange', update); };
  }, [doc]);
  async function toggle() {
    try {
      if (active) await (doc.exitFullscreen || doc.webkitExitFullscreen)?.call(doc);
      else if (root.requestFullscreen || root.webkitRequestFullscreen) await (root.requestFullscreen || root.webkitRequestFullscreen)!.call(root);
      else dialog.current?.showModal();
    } catch { dialog.current?.showModal(); }
  }
  if (!active && standalone()) return null;
  const label = active ? 'Exit fullscreen' : 'Enter fullscreen';
  return <>
    <button type="button" className="fullscreen-control" aria-label={label} title={label} onClick={toggle}>
      {active ? <FiMinimize aria-hidden="true"/> : <FiMaximize aria-hidden="true"/>}
    </button>
    <dialog className="fullscreen-help" ref={dialog} aria-label="Fullscreen options">
      <h2>Play in fullscreen</h2>
      <p>On iPhone, open the game in Safari, tap Share, then Add to Home Screen. Open Mafia from that icon for a standalone game window. On Android, use your browser’s Install app or Add to Home screen option.</p>
      <form method="dialog"><button autoFocus>Got it</button></form>
    </dialog>
  </>;
}
