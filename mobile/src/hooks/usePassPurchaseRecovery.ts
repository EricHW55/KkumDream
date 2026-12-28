import { useCallback, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useEntitlement, usePassInfo } from './usePass';
import { getPlatformPassProductId } from '../api/billing';
import { recoverPassPurchases } from '../services/passPurchases';
import { useSessionStore } from '../store/sessionStore';

// Leaves app startup alone before talking to the store.
const AUTO_RECOVERY_DELAY_MS = 2500;

export function usePassPurchaseRecovery({ auto = false } = {}) {
  const { data: passInfo } = usePassInfo();
  const { data: entitlement } = useEntitlement();
  const productId = getPlatformPassProductId(passInfo);
  const token = useSessionStore(state => state.token);
  const userId = useSessionStore(state => state.userId);
  const queryClient = useQueryClient();
  const isRecovering = useRef(false);
  const autoRecoveredUserId = useRef<string | null>(null);

  const recover = useCallback(async (): Promise<number> => {
    if (!productId || !token || !userId || isRecovering.current) {
      return 0;
    }
    isRecovering.current = true;
    try {
      const recovered = await recoverPassPurchases({
        productId,
        token,
        userId,
      });
      await queryClient.invalidateQueries({ queryKey: ['entitlement'] });
      return recovered;
    } finally {
      isRecovering.current = false;
    }
  }, [productId, queryClient, token, userId]);

  useEffect(() => {
    if (
      !auto ||
      !productId ||
      !token ||
      !userId ||
      autoRecoveredUserId.current === userId ||
      entitlement?.active !== false
    ) {
      return undefined;
    }

    const timer = setTimeout(() => {
      autoRecoveredUserId.current = userId;
      recover().catch(() => undefined);
    }, AUTO_RECOVERY_DELAY_MS);

    return () => clearTimeout(timer);
  }, [auto, entitlement?.active, productId, recover, token, userId]);

  return recover;
}
