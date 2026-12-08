import { BrowserRouter, Routes, Route, Navigate, useParams, Link } from 'react-router-dom';
import toast, { Toaster } from 'react-hot-toast';
import { useEffect, useRef, useState } from 'react';
import { useGameStore } from '@/store/gameStore';
import { initializeAuth } from '@/store/authStore';
import { socketService } from '@/services/socketService';
import Landing from '@/pages/Landing';
import Lobby from '@/pages/Lobby';
import Game from '@/pages/Game';
import JoinRoom from '@/pages/JoinRoom';
import Login from '@/pages/Login';
import Matchmaking from '@/pages/Matchmaking';

// Wait for the authoritative room snapshot before choosing the lobby or game.
function RoomRoute({ playing }: { playing: boolean }) {
  const code = (useParams().roomCode || '').toUpperCase();
  const user = useGameStore(state => state.user);
  const room = useGameStore(state => state.room);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const savedSeat = !!user && socketService.hasSeat(code, user.oderId);
  const needsRoom = room?.code !== code;
  const visited = useRef('');
  if (!needsRoom) visited.current = code;
  useEffect(() => {
    if (!needsRoom || !user || !savedSeat) return;
    let active = true;
    setError('');
    (async () => {
      await socketService.connect(user.oderId, user.username);
      if (active) await socketService.joinRoom(code, user.oderId, user.username);
    })().catch(reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [needsRoom, user, code, savedSeat, attempt]);
  if (needsRoom) {
    if (!savedSeat && visited.current === code) return <Navigate to="/" replace />;
    if (!savedSeat) return <Navigate to={room ? `/lobby/${room.code}` : `/join/${code}`} replace />;
    return <main className="m-auto p-6 text-center" aria-live="polite"><h1>{error || 'Rejoining your table…'}</h1>
      {error && <p className="mt-4 flex gap-4 justify-center"><button onClick={() => setAttempt(n => n + 1)}>Try again</button><Link to="/">Go home</Link></p>}</main>;
  }
  if (room.isGameActive !== playing) return <Navigate to={`/${room.isGameActive ? 'game' : 'lobby'}/${code}`} replace />;
  return playing ? <Game /> : <Lobby />;
}

function App() {
  const error = useGameStore(state => state.error);
  useEffect(() => { initializeAuth(); }, []);
  useEffect(() => {
    if (error) { toast.error(error); useGameStore.getState().setError(null); }
  }, [error]);
  return <BrowserRouter>
    <Toaster position="top-center" toastOptions={{ style: { background:'#251f21', color:'#fff4e5', border:'1px solid #665041' } }} />
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/matchmaking" element={<Matchmaking />} />
      <Route path="/join/:roomCode" element={<JoinRoom />} />
      <Route path="/lobby/:roomCode" element={<RoomRoute playing={false} />} />
      <Route path="/game/:roomCode" element={<RoomRoute playing />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </BrowserRouter>;
}
export default App;
