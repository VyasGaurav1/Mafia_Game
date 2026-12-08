import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FaCheck, FaCog, FaCopy, FaCrown, FaDoorOpen, FaGlobeAmericas, FaLink, FaLock, FaPlay, FaRobot, FaUserMinus, FaUsers } from 'react-icons/fa';
import SettingsPanel from '@/components/game/SettingsPanel';
import { useGameStore } from '@/store/gameStore';
import { socketService } from '@/services/socketService';
import { GamePhase, RoomVisibility } from '@/types';
import { calculateRoleDistribution, type RoleCount } from '@/utils/roleDistribution';
import { EntryDialog, EntryShell, errorMessage } from './EntryShell';

const roleNames: Record<keyof RoleCount, string> = {
  mafia: 'Mafia', don: 'Don Mafia', godfather: 'Godfather', detective: 'Detective', deputyDetective: 'Deputy Detective',
  doctor: 'Doctor', nurse: 'Nurse', vigilante: 'Vigilante', bodyguard: 'Bodyguard', mayor: 'Mayor', jester: 'Jester',
  serialKiller: 'Serial Killer', villagers: 'Villager'
};

export default function Lobby() {
  const navigate = useNavigate();
  const user = useGameStore(state => state.user);
  const room = useGameStore(state => state.room);
  const phase = useGameStore(state => state.currentPhase);
  const connection = useGameStore(state => state.connectionStatus);
  const [dialog, setDialog] = useState<'settings' | 'leave' | null>(null);
  const [kick, setKick] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const [copyText, setCopyText] = useState('');
  const resetCopy = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => () => clearTimeout(resetCopy.current), []);
  useEffect(() => {
    if (room && phase !== GamePhase.LOBBY) navigate(`/game/${room.code}`, { replace: true });
  }, [room, phase, navigate]);
  if (!room) return null;
  const currentRoom = room;
  const host = room.hostId === user?.oderId;
  const connected = room.players.filter(player => player.isConnected).length;
  const needed = Math.max(0, room.minPlayers - connected);
  const canFill = connected < Math.min(room.maxPlayers, Math.max(room.minPlayers, 5)) && room.players.length < room.maxPlayers;
  const ready = !needed && connection === 'connected';
  const soloPractice = ready && host && room.players.every(player =>
    player.oderId === user?.oderId || player.oderId.startsWith('bot_')
  );
  const invite = `${window.location.origin}/join/${room.code}`;
  const roles = calculateRoleDistribution(connected, room.settings);
  const target = room.players.find(player => player.oderId === kick);

  async function copy(which: 'code' | 'link') {
    const text = which === 'code' ? currentRoom.code : invite;
    try {
      await navigator.clipboard.writeText(text);
      clearTimeout(resetCopy.current);
      setCopied(which);
      resetCopy.current = setTimeout(() => setCopied(null), 2200);
    } catch { setCopyText(text); }
  }

  async function run(action: string, operation: () => Promise<unknown>) {
    if (busy) return;
    setBusy(action);
    setError('');
    try { await operation(); }
    catch (reason) { setError(errorMessage(reason, 'The request failed. Try again.')); }
    finally { setBusy(''); }
  }

  return <EntryShell home={false} room tools={<>
    {host && <button className="entry-nav-action" onClick={() => setDialog('settings')}><FaCog /><span>Settings</span></button>}
    <button className="entry-nav-action" onClick={() => setDialog('leave')}><FaDoorOpen /><span>Leave</span></button>
  </>}>
    <section className="entry-lobby-title">
      <p className="entry-kicker">{room.visibility === RoomVisibility.PRIVATE ? <FaLock /> : <FaGlobeAmericas />}
        {room.visibility === RoomVisibility.PRIVATE ? 'Private room' : 'Public room'}</p>
      <h1>{room.name}</h1>
      <div className="entry-invite">
        <button className="entry-room-code" aria-label="Copy room code" onClick={() => copy('code')}>
          <span>Room code</span><b data-testid="room-code">{room.code}</b>{copied === 'code' ? <FaCheck /> : <FaCopy />}
        </button>
        <button className="entry-btn entry-secondary" onClick={() => copy('link')}>{copied === 'link' ? <FaCheck /> : <FaLink />}{copied === 'link' ? 'Link copied' : 'Copy invite link'}</button>
        <span className="sr-only" role="status">{copied === 'code' ? 'Room code copied' : ''}</span>
      </div>
    </section>

    <div className="entry-lobby-grid">
      <section className="entry-panel entry-roster"><div className="entry-section-head"><h2><FaUsers className="entry-heading-icon" />At the table</h2>
        <span className="entry-count">{room.players.length} / {room.maxPlayers}</span></div>
        <ul className="entry-players">{room.players.map((player, i) => <li key={player.oderId}>
          <span className={`entry-avatar entry-avatar-${i % 4}`} aria-hidden="true">{player.username.slice(0, 2).toUpperCase()}</span>
          <div className="entry-seat"><strong>{player.username}{player.oderId === user?.oderId && <small> (you)</small>}</strong>
            <span>{player.isConnected ? player.isHost ? <><FaCrown /> Host</> : player.oderId.startsWith('bot_') ? 'Bot' : 'Player' : 'Reconnecting'}</span>
          </div>
          {host && player.oderId !== user?.oderId && <button className="entry-icon" aria-label={`Remove ${player.username}`} onClick={() => setKick(player.oderId)}><FaUserMinus /></button>}
        </li>)}</ul>
      </section>
      <section className="entry-panel entry-start">
        <p className="entry-kicker">Game status</p>
        <h2 role="status">{connection !== 'connected' ? 'Reconnecting…' : needed ? `Waiting for ${needed} more` : 'Ready to play'}</h2>
        <p className="entry-muted">{needed ? `At least ${room.minPlayers} connected players are needed. Invite friends${host && canFill ? ' or fill seats with bots' : ''}.` :
          host ? 'Start when everyone is ready to see their secret role.' : 'The host will start the game when everyone is ready.'}</p>
        {soloPractice && <p className="entry-muted">In solo practice, bots won’t target you on the first night or first ballot.</p>}
        {host && <div className="entry-stack">
          <button className="entry-btn entry-primary" disabled={!ready || !!busy} onClick={() => run('start', () => socketService.startGame(room.code))}><FaPlay />{busy === 'start' ? 'Starting…' : 'Start game'}</button>
          {canFill && <button className="entry-btn entry-secondary" disabled={connection !== 'connected' || !!busy} onClick={() => run('bots', () => socketService.addBots(room.code))}><FaRobot />{busy === 'bots' ? 'Adding bots…' : 'Fill seats with bots'}</button>}
        </div>}
        {error && <p role="alert" className="entry-error">{error}</p>}
      </section>
      {connected >= 3 && <section className="entry-panel entry-roles"><h2>Roles in this game</h2>
        <ul>{(Object.keys(roles) as (keyof RoleCount)[]).filter(role => roles[role] > 0).map(role => <li key={role}>{roleNames[role]} <b>×{roles[role]}</b></li>)}</ul>
      </section>}
    </div>

    {copyText && <EntryDialog title="Copy invitation" onClose={() => setCopyText('')}><label className="entry-form">Select and copy this text
      <input className="entry-input" value={copyText} readOnly onFocus={event => event.currentTarget.select()} autoFocus /></label></EntryDialog>}
    {dialog === 'settings' && host && <EntryDialog title="Room settings" onClose={() => setDialog(null)}>
      <SettingsPanel settings={room.settings} isHost={host} onUpdateSettings={async settings => {
        await socketService.updateSettings(room.code, settings);
        setDialog(null);
      }} playerCount={connected} roomCode={room.code} roomVisibility={room.visibility} />
    </EntryDialog>}
    {dialog === 'leave' && <EntryDialog title="Leave this room?" onClose={() => setDialog(null)}>
      <p className="entry-muted">Your seat in {room.name} will be released.</p>
      <div className="entry-actions"><button className="entry-btn entry-secondary" onClick={() => setDialog(null)}>Stay here</button>
        <button className="entry-btn entry-primary" onClick={() => { socketService.leaveRoom(room.code); navigate('/', { replace: true }); }}>Leave room</button></div>
    </EntryDialog>}
    {target && <EntryDialog title={`Remove ${target.username}?`} onClose={() => setKick('')}>
      <p className="entry-muted">This frees their seat at the table.</p><div className="entry-actions">
        <button className="entry-btn entry-secondary" onClick={() => setKick('')}>Cancel</button>
        <button className="entry-btn entry-primary" onClick={() => { socketService.kickPlayer(room.code, target.oderId); setKick(''); }}>Remove player</button>
      </div></EntryDialog>}
  </EntryShell>;
}
