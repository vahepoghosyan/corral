/** BullMQ queues. Slow or bulk work goes here instead of running inside a request. */
export const QUEUES = {
  /** Deleting files of removed rooms/accounts, cleanup of orphaned uploads, expired sessions. */
  maintenance: 'maintenance',
  /** Outgoing email (password reset). */
  mail: 'mail',
} as const;

export const MAINTENANCE_JOBS = {
  deleteFiles: 'delete-files',
  /** Repeating: drop expired sessions, used/expired reset tokens and day-old unsent uploads. */
  purgeExpired: 'purge-expired',
} as const;

export interface DeleteFilesJob {
  storageKeys: string[];
}

export const MAIL_JOBS = {
  send: 'send',
} as const;

export interface SendMailJob {
  to: string;
  subject: string;
  text: string;
}
