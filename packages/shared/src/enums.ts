export const PresenceStatus = {
  Online: 'online',
  Afk: 'afk',
  Offline: 'offline',
} as const;
export type PresenceStatus = (typeof PresenceStatus)[keyof typeof PresenceStatus];

/** Per-tab activity state reported by the client. */
export const TabActivity = {
  Active: 'active',
  Idle: 'idle',
} as const;
export type TabActivity = (typeof TabActivity)[keyof typeof TabActivity];

/** Rooms and personal dialogs share one chat model (requirements 2.5.1). */
export const ChatType = {
  Room: 'room',
  Direct: 'direct',
} as const;
export type ChatType = (typeof ChatType)[keyof typeof ChatType];

export const RoomVisibility = {
  Public: 'public',
  Private: 'private',
} as const;
export type RoomVisibility = (typeof RoomVisibility)[keyof typeof RoomVisibility];

export const MemberRole = {
  Owner: 'owner',
  Admin: 'admin',
  Member: 'member',
} as const;
export type MemberRole = (typeof MemberRole)[keyof typeof MemberRole];
