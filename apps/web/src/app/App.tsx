import { useCallback, useEffect, useState } from 'react';
import type { MeDto } from '@corral/shared';
import { ConfirmProvider } from '../components/Modal';
import { AccountPage } from '../features/account/AccountPage';
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage } from '../features/auth/AuthPages';
import { ChatPage } from '../features/chat/ChatPage';
import { ContactsPage } from '../features/contacts/ContactsPage';
import { PrivateRoomsPage } from '../features/rooms/PrivateRoomsPage';
import { PublicRoomsPage } from '../features/rooms/PublicRoomsPage';
import { AppDataProvider } from '../features/shell/AppData';
import { Shell } from '../features/shell/Shell';
import { startActivityTracking } from '../lib/activity';
import { api } from '../lib/http';
import { navigate, useLocation } from '../lib/router';
import { socket } from '../lib/socket';
import { Loader } from '../components/Loader';

const PUBLIC_PATHS = ['/login', '/register', '/forgot-password', '/reset-password'];

/** Session bootstrap and routing. Signed in = valid session cookie (checked via /auth/me). */
export function App() {
  const { pathname, params } = useLocation();
  const [me, setMe] = useState<MeDto | null | undefined>(undefined);

  useEffect(() => {
    api<MeDto>('/auth/me').then(setMe, () => setMe(null));
  }, []);

  const signedOut = useCallback(() => {
    socket.disconnect();
    setMe(null);
    navigate('/login', { replace: true });
  }, []);

  const signOut = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    signedOut();
  }, [signedOut]);

  // Realtime connection lives exactly as long as the session.
  useEffect(() => {
    if (!me) return;
    const stopTracking = startActivityTracking();
    const onRevoked = () => signedOut();
    const onConnectError = (err: Error) => {
      // The handshake rejects a dead session; confirm before showing the sign-in page.
      if (err.message === 'unauthorized') api('/auth/me').catch(() => signedOut());
    };
    socket.on('session:revoked', onRevoked);
    socket.on('connect_error', onConnectError);
    socket.connect();
    return () => {
      stopTracking();
      socket.off('session:revoked', onRevoked);
      socket.off('connect_error', onConnectError);
      socket.disconnect();
    };
  }, [me, signedOut]);

  // Route guards.
  const isPublic = PUBLIC_PATHS.includes(pathname);
  useEffect(() => {
    if (me === null && !isPublic) navigate('/login', { replace: true });
    if (me && isPublic && pathname !== '/reset-password') navigate('/', { replace: true });
  }, [me, isPublic, pathname]);

  if (me === undefined) return <Loader fullscreen />;

  const signedIn = (user: MeDto) => {
    setMe(user);
    navigate('/', { replace: true });
  };

  switch (pathname) {
    case '/login':
      return <LoginPage onSignedIn={signedIn} />;
    case '/register':
      return <RegisterPage onSignedIn={signedIn} />;
    case '/forgot-password':
      return <ForgotPasswordPage />;
    case '/reset-password':
      return <ResetPasswordPage token={params.get('token')} />;
  }
  if (!me) return null;
  const page =
    pathname === '/account' ? (
      <AccountPage me={me} onDeleted={signedOut} />
    ) : pathname === '/rooms' ? (
      <PublicRoomsPage />
    ) : pathname === '/rooms/private' ? (
      <PrivateRoomsPage />
    ) : pathname === '/contacts' ? (
      <ContactsPage />
    ) : (
      <ChatPage />
    );
  return (
    <AppDataProvider me={me}>
      <ConfirmProvider>
        <Shell onSignOut={() => void signOut()}>{page}</Shell>
      </ConfirmProvider>
    </AppDataProvider>
  );
}
