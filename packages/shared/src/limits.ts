/** Limits from the requirements (sections 2.5.2, 2.2.2, 3.4). Used by both API and web. */
export const LIMITS = {
  /** Max message text size in bytes (UTF-8). */
  MESSAGE_MAX_BYTES: 3 * 1024,
  /** Max size for arbitrary file attachments. */
  FILE_MAX_BYTES: 20 * 1024 * 1024,
  /** Max size for image attachments. */
  IMAGE_MAX_BYTES: 3 * 1024 * 1024,
  /** A tab is idle after this long without user interaction. */
  AFK_AFTER_MS: 60_000,
  /** Profile pictures: the client crops/resizes to a small square first; this is the server cap. */
  AVATAR_MAX_BYTES: 1024 * 1024,
  /** Page size for history loading (infinite scroll). */
  HISTORY_PAGE_SIZE: 50,
  /** Attachments per message. */
  ATTACHMENTS_PER_MESSAGE: 10,
  /** (2.6.3) Optional comment on an attachment. */
  ATTACHMENT_COMMENT_MAX: 500,
  /** Max room members. */
  ROOM_MAX_MEMBERS: 1000,
  USERNAME_MIN: 3,
  USERNAME_MAX: 32,
  PASSWORD_MIN: 8,
  PASSWORD_MAX: 256,
  ROOM_NAME_MIN: 2,
  ROOM_NAME_MAX: 64,
  ROOM_DESCRIPTION_MAX: 500,
  FRIEND_REQUEST_MESSAGE_MAX: 300,
  /** Presence changes are coalesced and pushed at most this often. */
  PRESENCE_BATCH_MS: 500,
} as const;

/** Allowed room name characters; names are unique case-insensitively (2.4.2). */
export const ROOM_NAME_PATTERN = /^[A-Za-z0-9_.-]+$/;

/** Allowed username characters (immutable after registration). */
export const USERNAME_PATTERN = /^[A-Za-z0-9_.-]+$/;

