import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FaArrowRight, FaBookOpen, FaDoorOpen, FaGlobeAmericas, FaKey, FaPlus, FaSignInAlt, FaSignOutAlt, FaSyncAlt, FaUsers } from 'react-icons/fa';
import { useAuthStore } from '@/store/authStore';
import { useGameStore } from '@/store/gameStore';
import { socketService } from '@/services/socketService';
import { RoomVisibility, type IRoom } from '@/types';
import { connectPlayer, EntryDialog, EntryShell, errorMessage, useEntryPlayer } from './EntryShell';

export default function Landing() {
  const navigate = useNavigate();
  const player = useEntryPlayer();
  const account = useAuthStore(state => state.user);
  const logout = useAuthStore(state => state.logout);
  const room = useGameStore(state => state.room);
  const [dialog, setDialog] = useState<'create' | 'rules' | null>(null);
  const [name, setName] = useState(player?.username || '');
  const [roomName, setRoomName] = useState('');
  const [visibility, setVisibility] = useState(RoomVisibility.PUBLIC);
  const [code, setCode] = useState('');
  const [rooms, setRooms] = useState<IRoom[]>([]);
  const [listError, setListError] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [codeError, setCodeError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    let fetching = false;
    async function loadRooms() {
      if (fetching) return;
      fetching = true;
      setLoading(true);
      try {
        const response = await fetch(`${import.meta.env.VITE_API_URL || ''}/api/rooms`, { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Array.isArray(data.rooms)) throw new Error();
        if (!controller.signal.aborted) {
          setRooms(data.rooms);
          setListError(false);
        }
      } catch {
        if (!controller.signal.aborted) setListError(true);
      } finally {
        fetching = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void loadRooms();
    const poll = window.setInterval(loadRooms, 15000);
    return () => { controller.abort(); window.clearInterval(poll); };
  }, [refreshCount]);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (creating) return;
    setCreating(true);
    setError('');
    try {
      const identity = await connectPlayer(account?.username || name);
      const newRoom = await socketService.createRoom(roomName.trim() || `${identity.username}'s room`, visibility);
      navigate(`/lobby/${newRoom.code}`);
    } catch (reason) {
      setError(errorMessage(reason, 'Could not create the room. Try again.'));
    } finally { setCreating(false); }
  }

  function join(event: FormEvent) {
    event.preventDefault();
    if (!/^[A-Z0-9]{6}$/.test(code)) { setCodeError('Enter the six characters from your invite.'); return; }
    navigate(`/join/${code}`);
  }

  async function signOut() {
    await logout();
    socketService.disconnect();
    useGameStore.getState().clearGame();
    useGameStore.getState().setUser(null);
    setName('');
  }

  return (
    <EntryShell tools={<>
      <button className="entry-nav-action" onClick={() => setDialog('rules')}><FaBookOpen /><span>How to play</span></button>
      {account ? <button className="entry-nav-action" onClick={signOut} aria-label={`Sign out ${account.username}`}><FaSignOutAlt /><span>Sign out</span></button> :
        <Link className="entry-nav-action" to="/login"><FaSignInAlt /><span>Sign in</span></Link>}
    </>}>
      <section className="entry-hero">
        <div className="entry-hero-content">
          <p className="entry-kicker">Multiplayer social deduction</p>
          <h1>Find the<br /><em>Mafia.</em></h1>
          <p className="entry-lede">A town with hidden roles. Read the room, defend your story, and vote before night falls.</p>
          <div className="entry-actions">
            {room ? <Link className="entry-btn entry-primary" to={`/${room.isGameActive ? 'game' : 'lobby'}/${room.code}`}>Return to room <FaArrowRight /></Link> : <>
              <button className="entry-btn entry-primary" onClick={() => { setName(player?.username || ''); setError(''); setDialog('create'); }}><FaPlus />Create room</button>
              <Link className="entry-btn entry-secondary" to="/matchmaking">Find a game <FaArrowRight /></Link>
            </>}
          </div>
        </div>
      </section>
      <div className="entry-home-grid">
        <section className="entry-panel">
          <h2><FaKey className="entry-heading-icon" />Join by code</h2>
          <p className="entry-muted">Have an invite? Enter the six-character room code.</p>
          <form onSubmit={join} className="entry-code-form">
            <input className="entry-input entry-code" aria-label="Room code" placeholder="Room code" autoCapitalize="characters"
              spellCheck={false} value={code} onChange={event => { setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)); setCodeError(''); }} />
            <button className="entry-btn entry-secondary" type="submit">Join <FaArrowRight /></button>
          </form>
          {codeError && <p role="alert" className="entry-error">{codeError}</p>}
        </section>
        <section className="entry-panel">
          <div className="entry-section-head"><h2><FaGlobeAmericas className="entry-heading-icon" />Open rooms</h2>
            <button className="entry-icon" aria-label="Refresh open rooms" disabled={loading} onClick={() => setRefreshCount(n => n + 1)}><FaSyncAlt className={loading ? 'entry-spin' : ''} /></button>
          </div>
          {listError ? <p role="status" className="entry-muted">The room list is unavailable. Refresh to try again.</p> :
            rooms.length ? <ul className="entry-room-list">{rooms.map(item => <li key={item.code}>
              <div><strong>{item.name}</strong><span><FaUsers /> {item.players.length} / {item.maxPlayers} players</span></div>
              {item.players.length < item.maxPlayers ? <Link className="entry-btn entry-secondary" to={`/join/${item.code}`}>Join <FaArrowRight /></Link> : <span>Full</span>}
            </li>)}</ul> : <div className="entry-empty"><span className="entry-empty-icon"><FaDoorOpen /></span><div>
              <strong>{loading ? 'Looking for rooms…' : 'No open rooms yet'}</strong>
              <p className="entry-muted">{loading ? 'Checking the town directory.' : 'Create a room to host the first table.'}</p>
            </div></div>}
        </section>
      </div>

      {dialog === 'create' && <EntryDialog title="Create a room" onClose={() => { if (!creating) setDialog(null); }}>
        <form className="entry-form" onSubmit={create}>
          <label>Your name<input className="entry-input" autoComplete="nickname" placeholder="Display name" required minLength={2} maxLength={24}
            value={account?.username || name} readOnly={!!account} onChange={event => setName(event.target.value)} /></label>
          <label>Room name <small>(optional)</small><input className="entry-input" maxLength={48} value={roomName}
            placeholder={`${(account?.username || name).trim() || 'Your'}’s room`} onChange={event => setRoomName(event.target.value)} /></label>
          <label>Who can join?<select className="entry-input" value={visibility} onChange={event => setVisibility(event.target.value as RoomVisibility)}>
            <option value={RoomVisibility.PUBLIC}>Anyone browsing open rooms</option><option value={RoomVisibility.PRIVATE}>Anyone with the room code</option>
          </select></label>
          {error && <p role="alert" className="entry-error">{error}</p>}
          <button className="entry-btn entry-primary" disabled={creating}>{creating ? 'Creating room…' : 'Create room'}<FaArrowRight /></button>
        </form>
      </EntryDialog>}
      {dialog === 'rules' && <EntryDialog title="How to play" onClose={() => setDialog(null)}>
        <ol className="entry-rules">
          <li><strong>Read your role in private.</strong><p>The town is trying to find the Mafia. The Mafia knows its teammates and wins by reaching an equal number of townspeople.</p></li>
          <li><strong>Act when night calls.</strong><p>Mafia chooses a target. If they're in play, the Detective investigates and the Doctor protects. Follow the prompt for your own role.</p></li>
          <li><strong>Discuss and vote.</strong><p>By day, share clues and listen for contradictions. Vote for a suspect, then watch the result. Eliminated players can follow the rest of the match.</p></li>
        </ol>
        <button className="entry-btn entry-primary entry-full" onClick={() => setDialog(null)}>Got it</button>
      </EntryDialog>}
    </EntryShell>
  );
}
