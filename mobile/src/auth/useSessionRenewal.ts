import { useEffect } from 'react';
import { AppState } from 'react-native';

import { renewAccessToken } from '../api/auth';
import { useSessionStore } from '../store/sessionStore';

const RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

async function renewSession() {
  const { token, renewedAt, keepRenewedToken } = useSessionStore.getState();
  // Math.abs: a clock that was set back must not put this off.
  if (!token || Math.abs(Date.now() - renewedAt) < RENEW_AFTER_MS) {
    return;
  }
  const { accessToken } = await renewAccessToken(token);
  keepRenewedToken(token, accessToken);
}

/**
 * Tokens run out 30 days after they are made. Renewing once a day keeps people
 * signed in for as long as they keep opening the app. A failed try costs
 * nothing: the token still works, and the next time the app opens tries again.
 */
export function useSessionRenewal() {
  const token = useSessionStore(state => state.token);

  useEffect(() => {
    if (!token) {
      return undefined;
    }
    const renew = () => {
      renewSession().catch(() => undefined);
    };
    renew();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        renew();
      }
    });
    return () => subscription.remove();
  }, [token]);
}
