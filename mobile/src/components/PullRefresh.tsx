import { type ReactNode, useRef, useState } from 'react';
import { Alert, RefreshControl, type RefreshControlProps } from 'react-native';
import { colors } from '../theme/colors';

type Props = Pick<RefreshControlProps, 'style'> & {
  reload: () => Promise<unknown>;
  children?: ReactNode;
  busy?: boolean;
};

export function PullRefresh({ reload, busy, style, children }: Props) {
  const locked = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  async function refresh() {
    if (locked.current || busy) return;
    locked.current = true;
    setRefreshing(true);
    try {
      await reload();
    } catch {
      Alert.alert(
        '새로고침하지 못했어요',
        '연결을 확인한 뒤 다시 당겨 주세요.',
      );
    } finally {
      locked.current = false;
      setRefreshing(false);
    }
  }
  return (
    <RefreshControl
      style={style}
      refreshing={refreshing}
      onRefresh={refresh}
      colors={[colors.primary]}
      tintColor={colors.primary}
      progressBackgroundColor={colors.cardBase}
    >
      {children}
    </RefreshControl>
  );
}

export const refreshOptions = {
  cancelRefetch: false,
  throwOnError: true,
} as const;
