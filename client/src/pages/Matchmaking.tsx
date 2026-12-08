import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FaArrowRight, FaClock, FaSearch } from 'react-icons/fa';
import { useAuthStore } from '@/store/authStore';
import { useGameStore } from '@/store/gameStore';
import { matchmakingService, type MatchType } from '@/services/matchmakingService';

import { friendsService, type Friend } from '@/services/friendsService';
import { connectPlayer, EntryShell, errorMessage, useEntryPlayer } from './EntryShell';

export default function Matchmaking() {
  const player = useEntryPlayer();
  const account = useAuthStore(state => state.user);
  const room = useGameStore(state => state.room);
  const connection = useGameStore(state => state.connectionStatus);
  const navigate = useNavigate();
  const [name, setName] = useState(player?.username || '');
  const [mode, setMode] = useState<MatchType>('quick');
  const [busy, setBusy] = useState(false);
  const [queued, setQueued] = useState(false);
  const [position, setPosition] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const [friends, setFriends] = useState<Friend[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [friendError, setFriendError] = useState('');
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [foundRoom, setFoundRoom] = useState('');
  const mounted = useRef(false);
  const requested = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const offPosition = matchmakingService.onPositionUpdate(setPosition);
    const offCancel = matchmakingService.onCancelled(reason => { requested.current = false; setQueued(false); setError(reason); });
    const offFound = matchmakingService.onMatchFound(({roomCode}) => {
      requested.current = false;
      setQueued(false);
      setFoundRoom(roomCode);
      navigate(`/join/${roomCode}`, { replace: true });
    });
    return () => {
      mounted.current = false;
      offPosition(); offFound(); offCancel();
      if (requested.current) { requested.current = false; void matchmakingService.leaveQueue().catch(() => {}); }
    };
  }, [navigate]);

  useEffect(() => {
    if (!queued) return;
    if (connection === 'disconnected') {
      requested.current = false;
      setQueued(false);
      setError('Your connection dropped. Search again to rejoin the queue.');
      return;
    }
    const timer = window.setInterval(() => setElapsed(n => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [queued, connection]);

  useEffect(() => {
    if (mode !== 'friends') return;
    let active = true;
    setFriendsLoading(true);
    setFriendError('');
    friendsService.getOnlineFriends().then(items => { if (active) setFriends(items); })
      .catch(() => { if (active) setFriendError('Your friends list is unavailable. You can still invite people by sharing the room code.'); })
      .finally(() => { if (active) setFriendsLoading(false); });
    return () => { active = false; };
  }, [mode]);

  async function search(event: FormEvent) {
    event.preventDefault();
    if (busy || requested.current || room) return;
    setBusy(true);
    setError('');
    try {
      await connectPlayer(player?.username || name);
      if (!mounted.current) return;
      matchmakingService.reinitialize();
      if (mode === 'friends') {
        const code = await matchmakingService.createPrivateRoom(selected);
        if (mounted.current) navigate(`/join/${code}`, { replace: true });
        return;
      }
      requested.current = true;
      const result = await matchmakingService.joinQueue((!account || account.isGuest) ? 'guest' : mode);
      if (!mounted.current || !requested.current) return;
      setQueued(true); setPosition(result.position); setElapsed(0);
    } catch (reason) {
      requested.current = false;
      setError(errorMessage(reason, 'Could not start the search. Try again.'));
    } finally { if (mounted.current) setBusy(false); }
  }

  async function cancel() {
    setBusy(true);
    try { await matchmakingService.leaveQueue(); requested.current = false; setQueued(false); }
    catch (reason) { setError(errorMessage(reason, 'Could not leave the queue. Try again.')); }
    finally { setBusy(false); }
  }

  const registered = !!account && !account.isGuest;
  return <EntryShell><section className="entry-focus">
    <div className="entry-focus-art" aria-hidden="true" />
    <div className="entry-focus-body">
      <p className="entry-kicker"><FaSearch /> Matchmaking</p>
      <h1>{queued ? 'Finding your table.' : 'Find a game.'}</h1>
      {room ? <Link className="entry-btn entry-primary" to={`/${room.isGameActive ? 'game' : 'lobby'}/${room.code}`}>Return to your room <FaArrowRight /></Link> :
        queued ? <>
          <p className="entry-muted" role="status">Searching for players{position > 0 ? ` · Queue position ${position}` : ''}.</p>
          <div className="entry-time"><FaClock />{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</div>
          <button className="entry-btn entry-secondary entry-full" onClick={cancel} disabled={busy}>Cancel search</button>
        </> : <form className="entry-form" onSubmit={search}>
          {player ? <p className="entry-muted">Playing as <strong>{player.username}</strong></p> :
            <label>Your name<input className="entry-input" autoComplete="nickname" placeholder="Display name" value={name}
              onChange={event => setName(event.target.value)} minLength={2} maxLength={24} required /></label>}
          {registered && <label>Match type<select className="entry-input" value={mode} onChange={event => setMode(event.target.value as MatchType)}>
            <option value="quick">Quick play</option><option value="public">Player-only match</option><option value="friends">Private room with friends</option>
          </select></label>}
          {mode === 'friends' ? <div className="entry-friends"><strong>Invite online friends</strong>
            {friendsLoading ? <p>Loading friends…</p> : friendError ? <p>{friendError}</p> : !friends.length ? <p>No friends online. Share the invite link once your room opens.</p> :
              friends.map(friend => <label key={friend.oderId}><input type="checkbox" checked={selected.includes(friend.oderId)}
                onChange={event => setSelected(current => event.target.checked ? [...current, friend.oderId] : current.filter(id => id !== friend.oderId))} />{friend.displayName || friend.username}</label>)}
          </div> : <p className="entry-muted">{mode === 'public' ? 'Wait for a table of human players.' : 'Join other players in the queue. Bots fill the remaining seats if the table stays small.'}</p>}
          <button className="entry-btn entry-primary" disabled={busy || !!foundRoom}>{busy ? 'Connecting…' : mode === 'friends' ? 'Create private room' : 'Start search'}<FaArrowRight /></button>
        </form>}
      {error && <p role="alert" className="entry-error">{error}</p>}
      <Link className="entry-text-link" to="/">Back to home</Link>
    </div>
  </section></EntryShell>;
}
