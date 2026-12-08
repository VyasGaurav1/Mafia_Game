import { FiAward, FiArrowRight, FiUsers } from 'react-icons/fi';
import { IPlayer, ROLE_DISPLAY, WinCondition, PlayerStatus } from '@/types';

const titles: Record<WinCondition, string> = {
  [WinCondition.MAFIA_WINS]: 'The Mafia win',
  [WinCondition.TOWN_WINS]: 'The town wins',
  [WinCondition.JESTER_WINS]: 'The Jester wins',
  [WinCondition.SERIAL_KILLER_WINS]: 'The serial killer wins',
  [WinCondition.DRAW]: 'The game ends in a draw',
};

interface GameEndScreenProps {
  winner: WinCondition;
  players: IPlayer[];
  won: boolean;
  observing: boolean;
  host: boolean;
  connected: boolean;
  onRematch: () => void;
}

export default function GameEndScreen({ winner, players, won, observing, host, connected, onRematch }: GameEndScreenProps) {
  return (
    <main className="match-end">
      <section className="match-phase match-finale">
        <div className="match-scene-art" aria-hidden="true" />
        <div className="match-phase-content">
          <span className="match-verdict-mark" aria-hidden="true"><FiAward /></span>
          <p className="match-kicker">Game over</p>
          <h1>{titles[winner]}</h1>
          <p>{winner === WinCondition.DRAW ? 'The round has ended.' : observing ? 'The table’s roles are now public.' : won ? 'You won this round.' : 'Your side lost this round.'}</p>
        </div>
      </section>
      <section className="match-panel">
        <div className="match-panel-heading"><h2><FiUsers aria-hidden="true" /> The role reveal</h2></div>
        <ul className="match-people">{players.filter(p => p.status !== PlayerStatus.SPECTATING).map(p =>
          <li key={p.oderId}><span className="match-avatar">{p.username.trim().charAt(0).toLocaleUpperCase()}</span>
            <div><strong>{p.username}</strong><span>{p.role ? ROLE_DISPLAY[p.role]?.name : 'Unrevealed'} · {p.status === PlayerStatus.ALIVE ? 'Survived' : 'Eliminated'}</span></div>
          </li>)}</ul>
      </section>
      <div className="match-rematch">{host
        ? <button className="match-primary" onClick={onRematch} disabled={!connected}>Return table to lobby <FiArrowRight /></button>
        : <p className="match-muted" role="status">The host can return everyone to the lobby for another game.</p>}</div>
    </main>
  );
}
