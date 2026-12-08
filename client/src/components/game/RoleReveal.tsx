import { useRef } from 'react';
import { FiEye, FiKey, FiLock, FiX } from 'react-icons/fi';
import { Role, ROLE_DISPLAY, Team } from '@/types';

interface RoleRevealProps {
  role: Role;
  team: Team | null;
  teammates: string[];
  opening: boolean;
}

export default function RoleReveal({ role, team, teammates, opening }: RoleRevealProps) {
  const card = useRef<HTMLDialogElement>(null);
  const info = ROLE_DISPLAY[role];
  if (!info) return null;
  return (
    <div className={opening ? 'match-role-intro match-panel' : 'match-role-control'}>
      {opening && <div><p className="match-kicker"><FiLock aria-hidden="true" /> Private</p><h2>Your role card</h2></div>}
      <button className={opening ? 'match-primary' : 'match-tool'} onClick={() => card.current?.showModal()}>
        <FiEye aria-hidden="true" />{opening ? 'Reveal my role' : 'My role'}
      </button>
      <dialog ref={card} className="match-dialog" aria-label="Your private role card"
        onClick={e => { if (e.target === card.current) card.current?.close(); }}>
        <article className="match-role-card">
          <button className="match-dialog-close match-tool" aria-label="Close role card" onClick={() => card.current?.close()}><FiX /></button>
          <p className="match-kicker"><FiLock aria-hidden="true" /> Your private role</p>
          <div className="match-role-emblem"><FiKey aria-hidden="true" /></div>
          <h2>{info.name}</h2>
          <p className="match-role-team">{team === Team.NEUTRAL ? 'Neutral' : team === Team.MAFIA ? 'Mafia team' : 'Town team'}</p>
          <p>{role === Role.DOCTOR ? 'Protect one player from an attack each night. You can protect yourself on alternate nights.' : info.description}</p>
          {teammates.length > 0 && <p className="match-allies"><strong>Your Mafia allies</strong> {teammates.join(', ')}</p>}
          <button autoFocus className="match-primary" onClick={() => card.current?.close()}>Hide my card</button>
        </article>
      </dialog>
    </div>
  );
}
