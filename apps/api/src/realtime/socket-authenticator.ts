import type { SocketData } from './realtime.types';

/**
 * Resolves the handshake's Cookie header to a user. Implemented by the auth
 * module (`SessionsService`), consumed by the gateway's handshake middleware,
 * so realtime does not depend on feature modules.
 */
export abstract class SocketAuthenticator {
  abstract authenticate(cookieHeader: string | undefined): Promise<SocketData | null>;
}
