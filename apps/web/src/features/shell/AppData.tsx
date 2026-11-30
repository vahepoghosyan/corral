import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  ChatMembershipChange,
  ChatSummaryDto,
  ContactDto,
  FriendRequestsDto,
  MeDto,
  MessageDto,
  PresenceStatus,
  PresenceUpdate,
  RoomInvitationDto,
  UnreadUpdate, UserDto } from '@corral/shared';
import { api } from '../../lib/http';
import { navigate } from '../../lib/router';
import { socket } from '../../lib/socket';

export type PresenceMap = ReadonlyMap<string, PresenceStatus>;

interface AppData {
  me: MeDto;
  chats: ChatSummaryDto[] | null;
  contacts: ContactDto[] | null;
  requests: FriendRequestsDto | null;
  invitations: RoomInvitationDto[];
  presence: PresenceMap;
  connected: boolean;
  /** Bumped on every reconnect: open views reload so nothing sent while offline is missed. */
  epoch: number;
  /** A one-line message for the user (e.g. "You were removed from #x"). */
  notice: string | null;
  setNotice: (n: string | null) => void;
  /** The chat shown in this tab (it marks itself read; others count unread). */
  setActiveChat: (chatId: string | null) => void;
  /** Resolves once the new list is in state: await it before navigating to a chat it adds. */
  reloadChats: () => Promise<void>;
  reloadContacts: () => void;
  reloadInvitations: () => void;
  mergePresence: (updates: PresenceUpdate[]) => void;
  /** Newest known profile-picture version per user (live `user:updated`), over what lists carried. */
  avatars: Map<string, string | null>;
  setAvatar: (userId: string, version: string | null) => void;
  /** Opens (creating on first use) the dialog with a friend and shows it. */
  openDirect: (userId: string) => Promise<void>;
}

const Ctx = createContext<AppData | null>(null);

/** For components that may render outside the signed-in shell. */
export function useOptionalAppData(): AppData | null {
  return useContext(Ctx);
}

export function useAppData(): AppData {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppData outside AppDataProvider');
  return v;
}

/**
 * Signed-in app state shared by every page: chat list with unread counters, contacts,
 * friend requests, invitations and live presence, kept current from socket events.
 */
export function AppDataProvider({ me, children }: { me: MeDto; children: ReactNode }) {
  const [chats, setChats] = useState<ChatSummaryDto[] | null>(null);
  const [contacts, setContacts] = useState<ContactDto[] | null>(null);
  const [requests, setRequests] = useState<FriendRequestsDto | null>(null);
  const [invitations, setInvitations] = useState<RoomInvitationDto[]>([]);
  const [presence, setPresence] = useState<PresenceMap>(new Map());
  const [avatars, setAvatars] = useState<Map<string, string | null>>(new Map());
  const setAvatar = useCallback((userId: string, version: string | null) => {
    setAvatars((prev) => new Map(prev).set(userId, version));
  }, []);
  const [connected, setConnected] = useState(socket.connected);
  const [epoch, setEpoch] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const activeChat = useRef<string | null>(null);
  const chatsRef = useRef<ChatSummaryDto[] | null>(null);
  chatsRef.current = chats;

  const mergePresence = useCallback((updates: PresenceUpdate[]) => {
    setPresence((prev) => {
      const next = new Map(prev);
      for (const u of updates) next.set(u.userId, u.status);
      return next;
    });
  }, []);

  // Presence in fetched lists is a snapshot: merge it only when the list is fetched
  // (merging on every state change overwrote newer live statuses).
  // Several events can start a reload at once; only the newest request's answer is applied,
  // so an older snapshot that arrives late never overwrites a newer one.
  const chatsRequest = useRef(0);
  const reloadChats = useCallback(() => {
    const request = ++chatsRequest.current;
    return api<ChatSummaryDto[]>('/chats').then((list) => {
      if (request !== chatsRequest.current) return;
      setChats(list);
      mergePresence(list.flatMap((c) => (c.peer ? [{ userId: c.peer.id, status: c.peer.presence }] : [])));
    }, () => undefined);
  }, [mergePresence]);

  const reloadContacts = useCallback(() => {
    api<ContactDto[]>('/contacts').then((list) => {
      setContacts(list);
      mergePresence(list.map((c) => ({ userId: c.user.id, status: c.presence })));
    }, () => undefined);
    api<FriendRequestsDto>('/contacts/requests').then(setRequests, () => undefined);
  }, [mergePresence]);

  const reloadInvitations = useCallback(() => {
    api<RoomInvitationDto[]>('/invitations').then(setInvitations, () => undefined);
  }, []);

  useEffect(() => {
    reloadChats();
    reloadContacts();
    reloadInvitations();
  }, [reloadChats, reloadContacts, reloadInvitations]);

  useEffect(() => {
    let wasConnected = socket.connected;
    const onConnect = () => {
      setConnected(true);
      if (wasConnected) return;
      wasConnected = true;
      reloadChats();
      reloadContacts();
      reloadInvitations();
      setEpoch((e) => e + 1);
    };
    const onDisconnect = () => {
      setConnected(false);
      wasConnected = false;
    };
    const onMessage = (m: MessageDto) => {
      if (m.author?.id === me.id || m.chatId === activeChat.current) return;
      // A chat we don't have yet (a dialog that was just created, a room just joined): the
      // message can arrive before the reload started by `chat:membership` returns, and that
      // reload may predate it. Fetch again so the counter comes from the server.
      if (chatsRef.current && !chatsRef.current.some((c) => c.id === m.chatId)) {
        void reloadChats();
        return;
      }
      setChats((list) => list?.map((c) => (c.id === m.chatId ? { ...c, unreadCount: c.unreadCount + 1 } : c)) ?? list);
    };
    const onDeleted = (p: { chatId: string }) => {
      // The server gave unread counters back; refetch for chats not on screen.
      if (p.chatId !== activeChat.current) reloadChats();
    };
    const onUnread = (u: UnreadUpdate) =>
      setChats((list) => list?.map((c) => (c.id === u.chatId ? { ...c, unreadCount: u.unreadCount } : c)) ?? list);
    const onMembership = (c: ChatMembershipChange) => {
      const lostAccess = c.change === 'deleted' || ((c.change === 'removed' || c.change === 'left') && c.userId === me.id);
      if (lostAccess && c.change !== 'left') {
        const title = chatsRef.current?.find((x) => x.id === c.chatId)?.title;
        setNotice(c.change === 'deleted' ? `Room #${title ?? ''} was deleted.` : `You were removed from #${title ?? 'a room'}.`);
      }
      if (lostAccess && activeChat.current === c.chatId) navigate('/', { replace: true });
      if (c.change !== 'role' || c.userId === me.id) reloadChats();
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('message:new', onMessage);
    socket.on('message:deleted', onDeleted);
    socket.on('unread:update', onUnread);
    socket.on('presence:update', mergePresence);
    const onUser = (u: UserDto) => setAvatar(u.id, u.avatar ?? null);
    socket.on('user:updated', onUser);
    socket.on('chat:membership', onMembership);
    socket.on('contacts:changed', reloadContacts);
    socket.on('contacts:changed', reloadChats);
    socket.on('invitations:changed', reloadInvitations);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('message:new', onMessage);
      socket.off('message:deleted', onDeleted);
      socket.off('unread:update', onUnread);
      socket.off('presence:update', mergePresence);
      socket.off('user:updated', onUser);
      socket.off('chat:membership', onMembership);
      socket.off('contacts:changed', reloadContacts);
      socket.off('contacts:changed', reloadChats);
      socket.off('invitations:changed', reloadInvitations);
    };
  }, [me.id, mergePresence, reloadChats, reloadContacts, reloadInvitations]);

  const openDirect = useCallback(
    async (userId: string) => {
      const { chatId } = await api<{ chatId: string }>(`/contacts/${userId}/chat`, { method: 'POST' });
      await reloadChats();
      navigate(`/?chat=${chatId}`);
    },
    [reloadChats],
  );

  const value = useMemo<AppData>(
    () => ({
      me,
      chats,
      contacts,
      requests,
      invitations,
      presence,
      avatars,
      setAvatar,
      connected,
      epoch,
      notice,
      setNotice,
      setActiveChat: (id) => {
        activeChat.current = id;
      },
      reloadChats,
      reloadContacts,
      reloadInvitations,
      mergePresence,
      openDirect,
    }),
    [me, chats, contacts, requests, invitations, presence, avatars, setAvatar, connected, epoch, notice, reloadChats, reloadContacts, reloadInvitations, mergePresence, openDirect],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
