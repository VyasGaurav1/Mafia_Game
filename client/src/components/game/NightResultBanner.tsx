import { FiSunrise } from 'react-icons/fi';
import { INightResult, IPlayer, ROLE_DISPLAY } from '@/types';

export default function NightResultBanner({ result, players }: { result: INightResult; players: IPlayer[] }) {
  const deaths = result.deaths?.length ? result.deaths : result.killedPlayerId ? [{ playerId: result.killedPlayerId, role: result.killedPlayerRole }] : [];
  const saved = result.wasSaved || Boolean(result.saves?.length);
  return (
    <section className="match-panel match-report" aria-live="polite">
      <p className="match-kicker"><FiSunrise aria-hidden="true" /> Dawn report</p>
      {deaths.length ? <ul>{deaths.map(({ playerId, role }) => <li key={playerId}>
        <strong>{players.find(p => p.oderId === playerId)?.username ?? 'A player'}</strong> was lost in the night{role ? ` (${ROLE_DISPLAY[role]?.name})` : ''}.
      </li>)}</ul> : <h2>Everyone survived the night.</h2>}
      {saved && <p>A player survived an attack.</p>}
    </section>
  );
}
