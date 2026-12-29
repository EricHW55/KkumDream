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

export function loginWithGoogleIdToken(idToken: string) {
  return retryTransient(
    () =>
      requestJson<AuthSession>('/auth/google', {
        method: 'POST',
        body: JSON.stringify({ idToken }),
      }),
    LOGIN_RETRY_DELAYS_MS,
  );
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
