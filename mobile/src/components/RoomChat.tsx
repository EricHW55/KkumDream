import { memo, useEffect, useState } from 'react';
import { SendHorizontal } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Message } from '../data/chat';
import type { Delivery } from '../data/useRoomChat';
import { colors } from '../theme/colors';
import { interactionStyles } from '../theme/interactions';
import { handwritingFont } from '../theme/typography';
import { fitText } from '../utils/fitText';
import { followsKeyboard, useKeyboardShown } from './KeyboardPage';
import { ProfileAvatar } from './ProfileAvatar';

const AVATAR_SIZE = 42;

type BubbleProps = {
  message: Message;
  mine: boolean;
  /** Opens or closes a run of messages by one person in the same minute. */
  first: boolean;
  last: boolean;
  onProfile: (userId: string) => void;
  onReport: (message: Message) => void;
};

export const ChatBubble = memo(function ChatBubble({
  message,
  mine,
  first,
  last,
  onProfile,
  onReport,
}: BubbleProps) {
  const openProfile = () => onProfile(message.senderId);
  const time = last ? (
    <Text style={styles.meta}>
      {fitText(
        new Date(message.createdAt).toLocaleTimeString('ko-KR', {
          hour: 'numeric',
          minute: '2-digit',
        }),
      )}
    </Text>
  ) : null;
  if (mine) {
    return (
      <View style={[styles.row, styles.mine, first && styles.firstRow]}>
        {time}
        <View style={[styles.bubble, styles.myBubble]}>
          <Text style={styles.text}>{fitText(message.content)}</Text>
        </View>
      </View>
    );
  }
  return (
    <View style={[styles.row, first && styles.firstRow]}>
      {last ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={message.nickname + ' 프로필'}
          hitSlop={4}
          onPress={openProfile}
        >
          <ProfileAvatar
            value={message.profileImageUrl}
            name={message.nickname}
            size={AVATAR_SIZE}
          />
        </Pressable>
      ) : (
        <View style={styles.avatarSpace} />
      )}
      <View style={styles.body}>
        {first ? (
          <Text
            accessibilityRole="button"
            onPress={openProfile}
            style={styles.name}
          >
            {fitText(message.nickname)}
          </Text>
        ) : null}
        <View style={styles.line}>
          <Pressable
            accessibilityHint="길게 눌러 신고 또는 차단"
            onLongPress={() => onReport(message)}
            style={styles.bubble}
          >
            <Text style={styles.text}>{fitText(message.content)}</Text>
          </Pressable>
          {time}
        </View>
      </View>
    </View>
  );
});

export function PendingBubble({
  delivery,
  onDiscard,
  onRetry,
}: {
  delivery: Delivery;
  onDiscard: () => void;
  onRetry: () => void;
}) {
  return (
    <View style={[styles.row, styles.mine, styles.firstRow]}>
      {delivery.error ? (
        <View style={styles.failed}>
          <Pressable
            accessibilityRole="button"
            onPress={onDiscard}
            style={styles.failedButton}
          >
            <Text style={styles.meta}>삭제</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onRetry}
            style={styles.failedButton}
          >
            <Text style={[styles.meta, styles.error]}>
              {fitText(delivery.error)}
            </Text>
          </Pressable>
        </View>
      ) : (
        <Text style={styles.meta}>보내는 중…</Text>
      )}
      <View style={[styles.bubble, styles.myBubble, styles.unsent]}>
        <Text style={styles.text}>{fitText(delivery.content)}</Text>
      </View>
    </View>
  );
}

/** Shown only when the connection takes a while, so opening a room is calm. */
export function ConnectingNote() {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 2500);
    return () => clearTimeout(timer);
  }, []);
  return late ? <Text style={styles.note}>실시간 연결 중…</Text> : null;
}

export function Composer({ submit }: { submit: (value: string) => void }) {
  const insets = useSafeAreaInsets();
  const keyboardShown = useKeyboardShown();
  const [text, setText] = useState('');
  const ready = !!text.trim() && text.trim().split('\n').length <= 9;
  return (
    <View
      style={[
        styles.composer,
        keyboardShown && !followsKeyboard
          ? styles.overKeyboard
          : // Clear of the navigation bar, or of the edge where there is none.
            { paddingBottom: insets.bottom ? insets.bottom + 10 : 16 },
      ]}
    >
      <TextInput
        multiline
        maxLength={300}
        value={text}
        onChangeText={setText}
        placeholder="메시지 남기기"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel="메시지, 최대 300자"
        style={styles.input}
      />
      <Pressable
        disabled={!ready}
        accessibilityLabel="보내기"
        accessibilityRole="button"
        accessibilityState={{ disabled: !ready }}
        style={({ pressed }) => [
          styles.send,
          !ready && styles.sendDisabled,
          pressed && interactionStyles.pressed,
        ]}
        onPress={() => {
          submit(text);
          setText('');
        }}
      >
        <SendHorizontal
          color={ready ? '#FFFFFF' : colors.textMuted}
          size={21}
          strokeWidth={2.4}
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingTop: 4,
  },
  firstRow: { paddingTop: 14 },
  mine: { justifyContent: 'flex-end' },
  avatarSpace: { width: AVATAR_SIZE },
  body: { flex: 1 },
  line: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  name: {
    alignSelf: 'flex-start',
    marginBottom: 6,
    marginLeft: 2,
    color: colors.textSecondary,
    ...handwritingFont('700'),
    fontSize: 13,
    includeFontPadding: false,
  },
  bubble: {
    // Long messages wrap here and still leave room for the time.
    flexShrink: 1,
    maxWidth: '76%',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: 18,
    backgroundColor: colors.cardBase,
  },
  myBubble: {
    backgroundColor: colors.lavenderTint,
    borderColor: colors.lavenderTint,
  },
  unsent: { opacity: 0.6 },
  text: {
    color: colors.textPrimary,
    ...handwritingFont('500'),
    fontSize: 17,
    lineHeight: 24,
  },
  meta: {
    marginBottom: 2,
    color: colors.textSecondary,
    ...handwritingFont('500'),
    fontSize: 12,
  },
  failed: { flexDirection: 'row' },
  failedButton: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  error: { color: '#B84A68' },
  note: {
    paddingVertical: 6,
    textAlign: 'center',
    color: colors.textSecondary,
    ...handwritingFont('500'),
    fontSize: 13,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingTop: 8,
    paddingHorizontal: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.divider,
    backgroundColor: colors.background,
  },
  overKeyboard: { paddingBottom: 8 },
  input: {
    flex: 1,
    minHeight: 46,
    maxHeight: 118,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: 23,
    backgroundColor: colors.cardBase,
    color: colors.textPrimary,
    ...handwritingFont('500'),
    fontSize: 17,
  },
  send: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  sendDisabled: { backgroundColor: colors.lavenderMist },
});
