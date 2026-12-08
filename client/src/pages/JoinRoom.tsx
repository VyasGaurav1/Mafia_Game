import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FaArrowRight, FaEnvelopeOpenText } from 'react-icons/fa';
import { useGameStore } from '@/store/gameStore';
import { socketService } from '@/services/socketService';
import { connectPlayer, EntryShell, errorMessage, useEntryPlayer } from './EntryShell';

export default function JoinRoom() {
  const code = useParams().roomCode?.trim().toUpperCase() || '';
  const valid = /^[A-Z0-9]{6}$/.test(code);
  const player = useEntryPlayer();
  const room = useGameStore(state => state.room);
  const navigate = useNavigate();
  const [name, setName] = useState(player?.username || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const attempted = useRef('');
  const pending = useRef(false);

  const join = useCallback(async (username: string, switchRoom = false) => {
    if (!valid || pending.current) return;
    attempted.current = code;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const identity = await connectPlayer(username);
      const previous = useGameStore.getState().room;
      if (previous && previous.code !== code && !switchRoom) return;
      if (previous && previous.code !== code) socketService.leaveRoom(previous.code);
      const joined = await socketService.joinRoom(code, identity.oderId, identity.username);
      navigate(`/${joined.isGameActive ? 'game' : 'lobby'}/${joined.code}`, { replace: true });
    } catch (reason) {
      setError(errorMessage(reason, 'Could not join this room. Check the code and try again.'));
    } finally { pending.current = false; setBusy(false); }
  }, [code, navigate, valid]);

  useEffect(() => {
    if (!valid || pending.current) return;
    if (room?.code === code) {
      navigate(`/${room.isGameActive ? 'game' : 'lobby'}/${code}`, { replace: true });
    } else if (!room && player && attempted.current !== code) {
      void join(player.username);
    }
  }, [code, valid, room, player, join, navigate]);

  function submit(event: FormEvent) {
    event.preventDefault();
    void join(player?.username || name, !!room && room.code !== code);
  }

  return <EntryShell><section className="entry-focus">
    <div className="entry-focus-art" aria-hidden="true" />
    <div className="entry-focus-body">
      <p className="entry-kicker"><FaEnvelopeOpenText /> Room invitation</p>
      <h1>{valid ? 'Join the table.' : 'Check your invite.'}</h1>
      {valid ? <>
        <p className="entry-muted">Room code <b className="entry-inline-code">{code}</b></p>
        <form className="entry-form" onSubmit={submit}>
          {player ? <p>Playing as <strong>{player.username}</strong>.</p> : <label>Your name
            <input className="entry-input" autoComplete="nickname" minLength={2} maxLength={24} required
              placeholder="Display name" value={name} onChange={event => setName(event.target.value)} /></label>}
          {room && room.code !== code && <p className="entry-muted">Joining this room will leave your seat in {room.name}.</p>}
          {error && <p role="alert" className="entry-error">{error}</p>}
          <button className="entry-btn entry-primary" disabled={busy}>{busy ? 'Joining room…' : room && room.code !== code ? 'Leave current room and join' : 'Join room'}<FaArrowRight /></button>
        </form>
      </> : <p className="entry-muted">A room code has six letters or numbers. Ask the host for a fresh link or enter the code on the home screen.</p>}
      <Link className="entry-text-link" to="/">Back to home</Link>
    </div>
  </section></EntryShell>;
}
