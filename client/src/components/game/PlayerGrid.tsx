import { FiUser, FiUsers } from 'react-icons/fi';
import { IPlayer, PlayerStatus, ROLE_DISPLAY } from '@/types';

interface PlayerGridProps {
  players: IPlayer[];
  me: string;
  teammates: string[];
}

export default function PlayerGrid({ players, me, teammates }: PlayerGridProps) {
  const alive = players.filter(p => p.status === PlayerStatus.ALIVE).length;
  return (
    <section className="match-panel match-roster">
      <div className="match-panel-heading">
        <h2><FiUsers aria-hidden="true" /> At the table</h2>
        <span className="match-count">{alive} alive</span>
      </div>
      <ul className="match-people">
        {players.map(player => {
          const dead = player.status === PlayerStatus.DEAD;
          const watching = player.status === PlayerStatus.SPECTATING;
          const revealed = dead && player.role ? ROLE_DISPLAY[player.role]?.name : null;
          return <li key={player.oderId} className={dead || watching ? 'match-inactive-player' : ''}>
            <span className="match-avatar" aria-hidden="true">{player.username.trim().charAt(0).toLocaleUpperCase() || <FiUser />}</span>
            <div><strong>{player.username} {player.oderId === me && <small>· You</small>}</strong>
              <span>{[
                dead ? 'Eliminated' : watching ? 'Spectator' : 'Alive',
                revealed || (teammates.includes(player.oderId) ? 'Mafia ally' : ''),
                player.oderId.startsWith('bot_') ? 'Bot' : '',
                !player.isConnected ? 'Offline' : ''
              ].filter(Boolean).join(' · ')}</span>
            </div>
          </li>;
        })}
      </ul>
    </section>
  );
}
