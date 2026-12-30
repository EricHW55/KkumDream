import { create } from 'zustand';
import { createMMKV } from 'react-native-mmkv';

import type { AuthUser } from '../api/auth';

const storage = createMMKV({ id: 'kkumdream-auth' });
const SESSION_KEY = 'session';

type PersistedSession = {
  token: string;
  userId: string;
  user: AuthUser;
  /** Missing in sessions saved before tokens were renewed. */
  renewedAt?: number;
};

function readPersistedSession(): PersistedSession | null {
  const raw = storage.getString(SESSION_KEY);
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw) as PersistedSession;
  } catch {
    storage.remove(SESSION_KEY);
    return null;
  }
}

function writePersistedSession(session: PersistedSession) {
  storage.set(SESSION_KEY, JSON.stringify(session));
}

const persistedSession = readPersistedSession();

type SessionState = {
  /** Identifies the sign-in. Stays the same when it is renewed, see below. */
  token: string | null;
  userId: string | null;
  user: AuthUser | null;
  isAuthenticated: boolean;
  /**
   * What requests send once the sign-in was renewed. Kept apart from `token`,
   * so that screens keyed by it do not reload while someone is using them.
   */
  renewedToken: string | null;
  renewedAt: number;
  /** The server turned the last sign-in down; the login screen says so. */
  isExpired: boolean;
  setSession: (token: string, user: AuthUser) => void;
  updateUser: (user: AuthUser) => void;
  keepRenewedToken: (token: string, renewedToken: string) => void;
  clearSession: () => void;
  expireSession: (token: string) => void;
};

const SIGNED_OUT = {
  token: null,
  userId: null,
  user: null,
  isAuthenticated: false,
  renewedToken: null,
  renewedAt: 0,
};

export const useSessionStore = create<SessionState>(set => ({
  token: persistedSession?.token ?? null,
  userId: persistedSession?.userId ?? null,
  user: persistedSession?.user ?? null,
  isAuthenticated: persistedSession !== null,
  renewedToken: null,
  renewedAt: persistedSession?.renewedAt ?? 0,
  isExpired: false,
  setSession: (token, user) => {
    const renewedAt = Date.now();
    writePersistedSession({ token, userId: user.id, user, renewedAt });
    set({
      token,
      userId: user.id,
      user,
      isAuthenticated: true,
      renewedToken: null,
      renewedAt,
      isExpired: false,
    });
  },
  updateUser: user =>
    set(state => {
      if (!state.token) {
        return { user };
      }
      writePersistedSession({
        token: state.renewedToken ?? state.token,
        userId: user.id,
        user,
        renewedAt: state.renewedAt,
      });
      return { token: state.token, userId: user.id, user, isAuthenticated: true };
    }),
  keepRenewedToken: (token, renewedToken) =>
    set(state => {
      // Signed out, or in as someone else, while the answer was on its way.
      if (state.token !== token || !state.user) {
        return state;
      }
      const renewedAt = Date.now();
      writePersistedSession({
        token: renewedToken,
        userId: state.user.id,
        user: state.user,
        renewedAt,
      });
      return { renewedToken, renewedAt };
    }),
  clearSession: () => {
    storage.remove(SESSION_KEY);
    set({ ...SIGNED_OUT, isExpired: false });
  },
  expireSession: token =>
    set(state => {
      // A late answer to an earlier sign-in says nothing about this one.
      if (state.token !== token) {
        return state;
      }
      storage.remove(SESSION_KEY);
      return { ...SIGNED_OUT, isExpired: true };
    }),
}));

/** What to send for the sign-in that `token` identifies. */
export function latestToken(token: string) {
  const { token: current, renewedToken } = useSessionStore.getState();
  return current === token ? renewedToken ?? token : token;
}
