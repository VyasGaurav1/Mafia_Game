import { FiLogOut } from 'react-icons/fi';
import { FaHatCowboy } from 'react-icons/fa';
import FullscreenButton from '@/components/ui/FullscreenButton';

interface GameHeaderProps {
  roomCode: string;
  onLeave: () => void;
}

export default function GameHeader({ roomCode, onLeave }: GameHeaderProps) {
  return (
    <header className="match-masthead">
      <div className="match-wordmark"><FaHatCowboy aria-hidden="true" /> Mafia</div>
      <div className="match-table-code"><span>Room</span> <strong>{roomCode}</strong></div>
      <nav aria-label="Table controls" className="match-controls">
        <FullscreenButton />
        <button className="match-tool" onClick={onLeave}><FiLogOut aria-hidden="true" /><span>Leave</span></button>
      </nav>
    </header>
  );
}
