import { requestJson, requestVoid, retryTransient } from './httpClient';

// Covers a server that is still waking up from idle.
const LOGIN_RETRY_DELAYS_MS = [900, 1800, 3200];

export type AuthUser = {
  id: string;
  nickname: string;
  email: string | null;
  profileImageUrl: string | null;
  provider: string;
  createdAt: string;
};

export type AuthSession = {
  accessToken: string;
  tokenType: string;
  user: AuthUser;
};

export type AppleCredential = {
  identityToken: string;
  authorizationCode: string | null;
  nonce: string;
  fullName: string | null;
};

export function loginWithGoogleIdToken(idToken: string) {
  return postLogin('/auth/google', { idToken });
}

export function loginWithAppleCredential(credential: AppleCredential) {
  return postLogin('/auth/apple', credential);
}

function postLogin(path: string, payload: object) {
  return retryTransient(
    () =>
      requestJson<AuthSession>(path, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    LOGIN_RETRY_DELAYS_MS,
  );
}

/** A new token for a sign-in that still works. */
export function renewAccessToken(token: string) {
  return requestJson<AuthSession>('/auth/refresh', {
    method: 'POST',
    token,
    timeoutMs: 15000,
  });
}

export function deleteAccount(token: string) {
  return requestVoid('/auth/me', { method: 'DELETE', token });
}

export function updateProfile(
  payload: { nickname: string; profileImageUrl: string | null },
  token: string,
) {
  return requestJson<AuthUser>('/auth/me', {
    method: 'PATCH',
    token,
    body: JSON.stringify(payload),
  });
}

export function uploadProfileImage(
  asset: { uri: string; fileName?: string | null; type?: string | null },
  token: string,
) {
  const form = new FormData();
  form.append('file', {
    uri: asset.uri,
    name: asset.fileName ?? 'profile-image.jpg',
    type: asset.type ?? 'image/jpeg',
  } as unknown as Blob);

  return requestJson<AuthUser>('/auth/me/profile-image', {
    method: 'POST',
    token,
    body: form,
  });
}
