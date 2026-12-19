import { TooltipProvider } from '@/components/ui/tooltip';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Route, BrowserRouter as Router, Routes } from 'react-router-dom';
import './App.css';
import { Toaster } from './components/ui/sonner';
import { ChatProvider } from './Context/ChatContext';
import SendSongToChat from './components/Chat/SendSongToChat';
import { ContextProvider } from './Context/Context';
import { GroupMusicProvider } from './Context/GroupMusicContext';
import { PlayerProvider } from './Context/PlayerContext';
import { ThemeProvider } from './Context/ThemeProvider';
import { ProtectedRoutes, PublicRoutes, privateRoutes, publicRoutes } from './Routes';
import SeoManager from './components/SeoManager';
import { setQueryClient } from './stores/uploadStore';

const queryClient = new QueryClient();
setQueryClient(queryClient);

function AppRoutes() {
  return (
    <Routes>
      <Route element={<ProtectedRoutes />}>
        {privateRoutes.map((route) => (
          <Route key={route.path} path={route.path} element={route.element} />
        ))}
      </Route>

      <Route element={<PublicRoutes />}>
        {publicRoutes.map((route) => (
          <Route key={route.path} path={route.path} element={route.element} />
        ))}
      </Route>
    </Routes>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Router>
        <SeoManager />
        <ThemeProvider defaultTheme='dark' storageKey='vite-ui-theme'>
          <TooltipProvider delayDuration={200}>
            <ContextProvider>
              <PlayerProvider>
                <ChatProvider>
                  <GroupMusicProvider>
                    <Toaster position='bottom-right' />
                    <AppRoutes />
                    <SendSongToChat />
                  </GroupMusicProvider>
                </ChatProvider>
              </PlayerProvider>
            </ContextProvider>
          </TooltipProvider>
        </ThemeProvider>
      </Router>
    </QueryClientProvider>
  );
}

export default App;
