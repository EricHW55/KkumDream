import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { fetchEntitlement, fetchPassInfo } from '../api/billing';
import { useSessionStore } from '../store/sessionStore';

export function usePassInfo() {
  return useQuery({
    queryKey: ['passInfo'],
    queryFn: fetchPassInfo,
    staleTime: 1000 * 60 * 60,
  });
}

export function useEntitlement() {
  const token = useSessionStore(state => state.token);
  const userId = useSessionStore(state => state.userId);
  return useQuery({
    queryKey: ['entitlement', userId],
    queryFn: () => fetchEntitlement(token),
    enabled: !!token,
    staleTime: 1000 * 60 * 5,
  });
}

/**
 * Lock helpers derived from the server-owned catalog. While the catalog is
 * still loading we treat everything as unlocked so the UI never flickers locks
 * the server would not actually enforce.
 */
export function useDesignLock() {
  const { data: passInfo } = usePassInfo();
  const { data: entitlement } = useEntitlement();
  const hasPass = entitlement?.active ?? false;

  return useMemo(() => {
    const free = passInfo?.freeDesign;
    const locked = (freeValues: string[] | undefined, value: string) =>
      !hasPass && freeValues !== undefined && !freeValues.includes(value);

    return {
      isColorLocked: (value: string) => locked(free?.cardColors, value),
      isFrameLocked: (value: string) => locked(free?.cardFrames, value),
      isFontLocked: (value: string) => locked(free?.fontStyles, value),
      isImageTextureLocked: (value: string) =>
        locked(free?.imageTextures, value),
      isLetterPaperLocked: (value: string) => locked(free?.letterPapers, value),
      isToneLocked: (value: string) => locked(passInfo?.freeTones, value),
      isStoryLengthLocked: (value: string) =>
        locked(passInfo?.freeStoryLengths, value),
      isPrivatePostscriptLocked: () =>
        !hasPass && (passInfo?.privatePostscriptRequiresPass ?? false),
    };
  }, [passInfo, hasPass]);
}
