import { useState } from 'react';
import type { ChatMemberDto, ChatSummaryDto } from '@corral/shared';
import { Icon } from '../../components/Icon';
import { useAction, useConfirm } from '../../components/Modal';
import { Avatar } from '../../components/Avatar';
import { api } from '../../lib/http';
import { navigate } from '../../lib/router';
import { InviteDialog } from '../rooms/InviteDialog';
import { ManageRoomDialog } from '../rooms/ManageRoomDialog';
import { useAppData } from '../shell/AppData';
import type { ChatInfo } from './useChatInfo';
import { Loader } from '../../components/Loader';

const section = 'border-b border-line px-4 py-3';
const STATUS_TEXT = { online: 'online', afk: 'AFK', offline: 'offline' } as const;

/** (4.1.1) Room info and members with their presence, or the dialog partner. */
export function ContextPanel({ chat, info }: { chat: ChatSummaryDto; info: ChatInfo }) {
  return <aside aria-label="Chat details">{chat.type === 'room' ? <RoomPanel info={info} /> : <DialogPanel chat={chat} />}</aside>;
}

function RoomPanel({ info }: { info: ChatInfo }) {
  const { me, presence, reloadChats } = useAppData();
  const confirm = useConfirm();
  const [dialog, setDialog] = useState<'invite' | 'manage' | null>(null);
  const { error, run } = useAction();
  const { room, members } = info;
  if (!room) return <div className={section}><Loader /></div>;
  const isAdmin = room.myRole === 'owner' || room.myRole === 'admin';
  const order = { owner: 0, admin: 1, member: 2 } as const;
  const sorted = [...members].sort((a, b) => order[a.role] - order[b.role]);

  const leave = async () => {
    if (!(await confirm('Leave room', `Leave #${room.name}? You can rejoin a public room later; a private one needs a new invitation.`, 'Leave'))) return;
    await run(async () => {
      await api(`/rooms/${room.id}/leave`, { method: 'POST' });
      reloadChats();
      navigate('/', { replace: true });
    });
  };

  return (
    <>
      <section className={section}>
        <h3 className="label mb-2">Room info</h3>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted">Visibility</dt>
          <dd>{room.visibility === 'public' ? 'Public room' : 'Private room'}</dd>
          <dt className="text-muted">Owner</dt>
          <dd>{room.owner.username}</dd>
          <dt className="text-muted">Admins</dt>
          <dd>{room.admins.map((a) => a.username).join(', ')}</dd>
        </dl>
        {error && <p role="alert" className="mt-2 text-sm">{error}</p>}
        <div className="mt-2.5 flex flex-wrap gap-2">
          {room.visibility === 'private' && (
            <button type="button" className="btn-sm" onClick={() => setDialog('invite')}>
              Invite user
            </button>
          )}
          {isAdmin && (
            <button type="button" className="btn-sm" onClick={() => setDialog('manage')}>
              Manage room
            </button>
          )}
          {room.myRole !== 'owner' && (
            <button type="button" className="btn-sm btn-quiet inline-flex items-center gap-1.5" onClick={() => void leave()}>
              <Icon name="door" size={14} />
              Leave room
            </button>
          )}
        </div>
      </section>

      <section className="px-4 py-3">
        <h3 className="label mb-1">On the rail · Members ({members.length})</h3>
        <ul aria-label="Members">
          {sorted.map((m) => (
            <MemberItem key={m.user.id} member={m} isMe={m.user.id === me.id} status={presence.get(m.user.id) ?? m.presence} />
          ))}
        </ul>
      </section>
      {dialog === 'invite' && <InviteDialog room={room} memberIds={new Set(members.map((m) => m.user.id))} onClose={() => setDialog(null)} />}
      {dialog === 'manage' && <ManageRoomDialog room={room} members={members} onClose={() => setDialog(null)} onChanged={info.reload} />}
    </>
  );
}

/** A member with quick contact actions (2.3.2: friend request from the room's user list). */
function MemberItem({ member, isMe, status }: { member: ChatMemberDto; isMe: boolean; status: ChatMemberDto['presence'] }) {
  const { contacts, requests, openDirect, reloadContacts } = useAppData();
  const { error, run } = useAction();
  const [sent, setSent] = useState(false);
  const isFriend = contacts?.some((c) => c.user.id === member.user.id);
  const pending = sent || requests?.outgoing.some((r) => r.to.id === member.user.id);
  const role = member.role === 'member' ? '' : member.role;

  return (
    <li className="member flex min-h-11 items-center gap-2.5">
      <Avatar user={member.user} status={status} className="[--ring:var(--panel)]" />
      <span className="grid leading-tight">
        <span className="font-medium"> {member.user.username} </span>
        <small className="text-muted">{[role, STATUS_TEXT[status]].filter(Boolean).join(' · ')}</small>
      </span>
      {!isMe && (
        <span className="ml-auto">
          {isFriend ? (
            <button type="button" className="member-action btn-sm btn-quiet" onClick={() => void run(() => openDirect(member.user.id))}>
              Message
            </button>
          ) : pending ? (
            <small className="text-muted">request sent</small>
          ) : (
            <button
              type="button"
              className="member-action btn-sm btn-quiet"
              onClick={() =>
                void run(async () => {
                  await api('/contacts/requests', { method: 'POST', body: JSON.stringify({ userId: member.user.id }) });
                  setSent(true);
                  reloadContacts();
                })
              }
            >
              Add friend
            </button>
          )}
        </span>
      )}
      {error && <small role="alert"> {error}</small>}
    </li>
  );
}

function DialogPanel({ chat }: { chat: ChatSummaryDto }) {
  const { presence, contacts, reloadContacts, reloadChats } = useAppData();
  const confirm = useConfirm();
  const { error, run } = useAction();
  const peer = chat.peer;
  if (!peer) return <p className={`${section} text-muted`}>This user deleted their account.</p>;
  const isFriend = contacts?.some((c) => c.user.id === peer.id);
  const status = presence.get(peer.id) ?? peer.presence;
  const refresh = () => {
    reloadContacts();
    reloadChats();
  };

  return (
    <section className={section}>
      <h3 className="label mb-2">Personal chat</h3>
      <p className="flex items-center gap-2.5">
        <Avatar user={peer} status={status} size="lg" className="[--ring:var(--panel)]" />
        <span className="grid leading-tight">
          <span className="font-medium">{peer.username}</span>
          <small className="text-muted">{STATUS_TEXT[status]}</small>
        </span>
      </p>
      {error && <p role="alert" className="mt-2 text-sm">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {isFriend && (
          <button
            type="button"
            className="btn-sm"
            onClick={() =>
              void (async () => {
                if (await confirm('Remove friend', `Remove ${peer.username} from your friends? This chat becomes read-only.`, 'Remove'))
                  await run(() => api(`/contacts/${peer.id}`, { method: 'DELETE' }).then(refresh));
              })()
            }
          >
            Remove friend
          </button>
        )}
        {chat.frozen !== 'banned' && (
          <button
            type="button"
            className="btn-sm btn-danger"
            onClick={() =>
              void (async () => {
                if (await confirm('Ban user', `Ban ${peer.username}? They will not be able to contact you, your friendship ends and this chat becomes read-only.`, 'Ban'))
                  await run(() => api('/contacts/bans', { method: 'POST', body: JSON.stringify({ userId: peer.id }) }).then(refresh));
              })()
            }
          >
            Ban user
          </button>
        )}
      </div>
    </section>
  );
}
