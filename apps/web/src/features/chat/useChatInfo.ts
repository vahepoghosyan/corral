import { useCallback, useEffect, useState } from 'react';
import type { ChatMemberDto, ChatMembershipChange, ChatSummaryDto, RoomDetailsDto } from '@corral/shared';
import { api } from '../../lib/http';
import { socket } from '../../lib/socket';
import { useAppData } from '../shell/AppData';

export interface ChatInfo {
  room: RoomDetailsDto | null;
  members: ChatMemberDto[];
  reload: () => void;
}

/** Room details and members of the open chat, refreshed on membership changes in it. */
export function useChatInfo(chat: ChatSummaryDto): ChatInfo {
  const { mergePresence } = useAppData();
  const [room, setRoom] = useState<RoomDetailsDto | null>(null);
  const [members, setMembers] = useState<ChatMemberDto[]>([]);

  const reload = useCallback(() => {
    if (chat.type === 'room') api<RoomDetailsDto>(`/rooms/${chat.id}`).then(setRoom, () => undefined);
    api<ChatMemberDto[]>(`/chats/${chat.id}/members`).then((list) => {
      setMembers(list);
      mergePresence(list.map((m) => ({ userId: m.user.id, status: m.presence })));
    }, () => undefined);
  }, [chat.id, chat.type, mergePresence]);

  useEffect(() => {
    reload();
    const onMembership = (c: ChatMembershipChange) => {
      if (c.chatId === chat.id && c.change !== 'deleted') reload();
    };
    socket.on('chat:membership', onMembership);
    return () => {
      socket.off('chat:membership', onMembership);
    };
  }, [chat.id, reload]);

  return { room, members, reload };
}
