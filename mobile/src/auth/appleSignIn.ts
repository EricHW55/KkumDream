import { appleAuth } from '@invertase/react-native-apple-authentication';

import type { AppleCredential } from '../api/auth';

/** Resolves to null when the person closes the Apple window. */
export async function getAppleCredential(): Promise<AppleCredential | null> {
  try {
    const result = await appleAuth.performRequest({
      requestedOperation: appleAuth.Operation.LOGIN,
      // FULL_NAME has to come first (react-native-apple-authentication#293).
      requestedScopes: [appleAuth.Scope.FULL_NAME, appleAuth.Scope.EMAIL],
    });
    if (!result.identityToken) {
      throw new Error('Apple sign-in returned no identity token');
    }
    return {
      identityToken: result.identityToken,
      authorizationCode: result.authorizationCode,
      nonce: result.nonce,
      fullName: formatName(result.fullName),
    };
  } catch (error) {
    if ((error as { code?: string }).code === appleAuth.Error.CANCELED) {
      return null;
    }
    throw error;
  }
}

function formatName(
  name: { familyName: string | null; givenName: string | null } | null,
) {
  const family = name?.familyName ?? '';
  const given = name?.givenName ?? '';
  const fullName = /[가-힣]/.test(family + given)
    ? family + given
    : `${given} ${family}`.trim();
  return fullName || null;
}
