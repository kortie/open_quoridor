import { useState, useEffect } from 'react';
import { useGameStore } from './store/gameStore';
import { useAuthStore } from './store/authStore';
import { GameBoard } from './components/GameBoard';
import { Home } from './pages/Home';
import { About } from './pages/About';
import { NearbyLobby } from './pages/NearbyLobby';
import { Leaderboard } from './components/Leaderboard';
import { UserProfile } from './components/UserProfile';
import { saveGameRecord } from './services/gameService';
import { OFFLINE } from './config';
import { useT } from './i18n';

type Page = 'home' | 'game' | 'nearby' | 'about' | 'leaderboard' | 'profile';

function App() {
  const t = useT();
  const [currentPage, setCurrentPage] = useState<Page>('home');
  const gameStatus = useGameStore((state) => state.gameStatus);
  const gameState = useGameStore();
  const user = useAuthStore((state) => state.user);

  useEffect(() => {
    // Fetch user on mount
    const token = localStorage.getItem('accessToken');
    if (!OFFLINE && token && !user) {
      useAuthStore.getState().fetchUser();
    }
  }, [user]);

  const handleGameEnd = async () => {
    if (!OFFLINE && user && gameStatus !== 'playing') {
      try {
        const gameDuration = (gameState.gameEndTime - gameState.gameStartTime) / 1000;
        const playerWallsUsed = 10 - gameState.playerWallsLeft;
        const aiWallsUsed = 10 - gameState.aiWallsLeft;

        await saveGameRecord({
          aiLevel: gameState.aiLevel,
          winner: gameStatus === 'won' ? 'player' : 'ai',
          playerWallsUsed,
          aiWallsUsed,
          totalMoves: gameState.moveHistory.length,
          gameDuration,
        });

        // Refresh user stats
        await useAuthStore.getState().fetchUser();
      } catch (error) {
        console.error('Failed to save game record:', error);
      }
    }
  };

  useEffect(() => {
    if (gameStatus !== 'playing') {
      handleGameEnd();
    }
  }, [gameStatus]);

  const renderContent = () => {
    switch (currentPage) {
      case 'home':
        return (
          <Home
            onGameStart={() => setCurrentPage('game')}
            onNearby={() => setCurrentPage('nearby')}
            onAbout={() => setCurrentPage('about')}
          />
        );
      case 'nearby':
        return <NearbyLobby onBack={() => setCurrentPage('home')} />;
      case 'about':
        return <About onBack={() => setCurrentPage('home')} />;
      case 'game':
        return (
          <GameBoard
            onHome={() => {
              useGameStore.getState().leaveGame();
              setCurrentPage('home');
            }}
          />
        );
      case 'leaderboard':
        return <Leaderboard />;
      case 'profile':
        return (
          <div className="min-h-screen p-8">
            <div className="max-w-4xl mx-auto">
              <button
                onClick={() => setCurrentPage('home')}
                className="mb-8 px-4 py-2 rounded-2xl bg-bark border border-clay/50 text-oat font-bold"
              >
                {t.back}
              </button>
              <UserProfile />
            </div>
          </div>
        );
    }
  };

  return (
    <div>
      {/* Navigation Bar */}
      {!OFFLINE && currentPage !== 'game' && currentPage !== 'nearby' && (
        <nav className="bg-bark border-b border-clay/40 px-4 py-4">
          <div className="max-w-6xl mx-auto flex justify-between items-center">
            <h1
              onClick={() => setCurrentPage('home')}
              className="font-display text-3xl tracking-[0.02em] text-sand cursor-pointer"
            >
              Quoridor
            </h1>
            <div className="flex gap-4">
              <button
                onClick={() => setCurrentPage('home')}
                className={`px-4 py-2 rounded-2xl font-bold ${
                  currentPage === 'home'
                    ? 'bg-ochre text-ground'
                    : 'text-oat hover:text-sand'
                }`}
              >
                {t.nav.home}
              </button>
              <button
                onClick={() => setCurrentPage('leaderboard')}
                className={`px-4 py-2 rounded-2xl font-bold ${
                  currentPage === 'leaderboard'
                    ? 'bg-ochre text-ground'
                    : 'text-oat hover:text-sand'
                }`}
              >
                {t.nav.leaderboard}
              </button>
              {user && (
                <button
                  onClick={() => setCurrentPage('profile')}
                  className={`px-4 py-2 rounded-2xl font-bold ${
                    currentPage === 'profile'
                      ? 'bg-ochre text-ground'
                      : 'text-oat hover:text-sand'
                  }`}
                >
                  {t.nav.profile}
                </button>
              )}
            </div>
          </div>
        </nav>
      )}

      {renderContent()}
    </div>
  );
}

export default App;
