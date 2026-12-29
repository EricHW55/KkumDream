import { useState } from 'react';

import {
  loginWithAppleCredential,
  loginWithGoogleIdToken,
  type AuthSession,
} from '../api/auth';
import { ApiError } from '../api/httpClient';
import { useSessionStore } from '../store/sessionStore';
import { getAppleCredential } from './appleSignIn';
import { getGoogleIdToken } from './googleSignIn';

const LOGIN_FAILED = '로그인하지 못했어요. 잠시 후 다시 시도해 주세요.';
const ACCOUNT_SUSPENDED = '이용이 제한된 계정이에요. 고객 지원으로 문의해 주세요.';

async function authenticateWithGoogle(): Promise<AuthSession | null> {
  const idToken = await getGoogleIdToken();
  return idToken ? loginWithGoogleIdToken(idToken) : null;
}

async function authenticateWithApple(): Promise<AuthSession | null> {
  const credential = await getAppleCredential();
  return credential ? loginWithAppleCredential(credential) : null;
}

export function useSocialLogin() {
  const setSession = useSessionStore(state => state.setSession);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const login = async (authenticate: () => Promise<AuthSession | null>) => {
    setError(null);
    setIsSubmitting(true);
    try {
      const session = await authenticate();
      // null: the person closed the sign-in window, which is not an error.
      if (session) {
        setSession(session.accessToken, session.user);
      }
    } catch (nextError) {
      const isSuspended =
        nextError instanceof ApiError && nextError.status === 403;
      setError(isSuspended ? ACCOUNT_SUSPENDED : LOGIN_FAILED);
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    loginWithGoogle: () => login(authenticateWithGoogle),
    loginWithApple: () => login(authenticateWithApple),
    error,
    isSubmitting,
  };
}
