import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { FaHatCowboy, FaTimes } from 'react-icons/fa';
import { v4 as uuid } from 'uuid';
import FullscreenButton from '@/components/ui/FullscreenButton';
import { socketService } from '@/services/socketService';
import { useGameStore } from '@/store/gameStore';
import { useAuthStore } from '@/store/authStore';
import './entry.css';

export function EntryShell({ children, tools, home = true, room = false }: { children: ReactNode; tools?: ReactNode; home?: boolean; room?: boolean }) {
  const mark = <><FaHatCowboy aria-hidden="true" /><span>MAFIA</span></>;
  return (
    <div className={room ? 'entry-shell entry-room' : 'entry-shell'}>
      <header className="entry-nav">
        <div className="entry-wrap entry-nav-inner">
          {home ? <Link to="/" aria-label="Mafia home" className="entry-wordmark">{mark}</Link> : <span className="entry-wordmark">{mark}</span>}
          <nav aria-label="Game controls" className="entry-tools">{tools}<FullscreenButton /></nav>
        </div>
      </header>
      <main className="entry-wrap entry-main">{children}</main>
    </div>
  );
}

export function EntryDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pressedBackdrop = useRef(false);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} className="entry-dialog" aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onPointerDown={event => { pressedBackdrop.current = event.target === dialog.current; }}
      onClick={event => {
        if (pressedBackdrop.current && event.target === dialog.current) onClose();
        pressedBackdrop.current = false;
      }}>
      <div className="entry-dialog-body">
        <header className="entry-section-head"><h2 id={titleId}>{title}</h2>
          <button type="button" className="entry-icon" aria-label="Close dialog" onClick={onClose}><FaTimes /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function useEntryPlayer() {
  const account = useAuthStore(state => state.user);
  const player = useGameStore(state => state.user);
  return account || player;
}

export async function connectPlayer(name: string) {
  const account = useAuthStore.getState().user;
  const { user, setUser } = useGameStore.getState();
  const username = (account?.username || name).trim();
  if (username.length < 2 || username.length > 24) throw new Error('Choose a name between 2 and 24 characters.');
  const player = { oderId: account?.oderId || user?.oderId || uuid(), username };
  await socketService.connect(player.oderId, player.username);
  if (user?.oderId !== player.oderId || user.username !== player.username) setUser(player);
  return player;
}

export function errorMessage(reason: unknown, fallback: string) {
  return reason instanceof Error && reason.message ? reason.message : fallback;
}
