import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { blockUser, reportContent } from '../api/safety';
import type { Message } from '../data/chat';
import { useRoomChat } from '../data/useRoomChat';
import { colors } from '../theme/colors';
import { fitText } from '../utils/fitText';
import { KeyboardPage } from './KeyboardPage';
import { ProfileAvatar } from './ProfileAvatar';
import { RoomProfile } from './RoomProfile';

type Props = { room: string; token: string; uid: string; close: () => void };

export function RoomChat({ room, token, uid, close }: Props) {
  const insets = useSafeAreaInsets();
  const [profile, setProfile] = useState<string | null>(null);
  const chat = useRoomChat(room, token, !profile);
  const list = useRef<FlatList<Message>>(null);

  function safety(message: Message) {
    async function act(block: boolean) {
      try {
        if (block) {
          await blockUser(message.senderId, token);
          chat.refresh.current('reset');
        } else {
          await reportContent(
            {
              targetType: 'chat',
              targetId: message.id,
              reason: 'inappropriate',
            },
            token,
          );
        }
        Alert.alert(block ? '차단했어요' : '신고를 접수했어요');
      } catch {
        Alert.alert('처리하지 못했어요', '이미 처리된 요청인지 확인해 주세요.');
      }
    }
    Alert.alert(
      message.nickname,
      '이 메시지를 신고하거나 사용자를 차단할 수 있어요.',
      [
        { text: '취소', style: 'cancel' },
        { text: '메시지 신고', onPress: () => act(false) },
        { text: '차단', style: 'destructive', onPress: () => act(true) },
      ],
    );
  }
  const denied = chat.connection === 'denied';
  if (profile && !denied)
    return (
      <RoomProfile
        roomId={room}
        target={profile}
        close={() => setProfile(null)}
      />
    );
  return (
    <KeyboardPage>
      <View
        style={[
          styles.root,
          {
            paddingTop: insets.top + 6,
            paddingBottom: Math.max(insets.bottom, 10),
          },
        ]}
      >
        <View style={styles.header}>
          <Text style={styles.title}>꿈방 대화</Text>
          <Pressable
            accessibilityRole="button"
            onPress={close}
            style={styles.button}
          >
            <Text style={styles.label}>닫기</Text>
          </Pressable>
        </View>
        {denied ? (
          <Text style={styles.note}>이 꿈방에 접근할 수 없어요.</Text>
        ) : (
          <>
            {chat.connection === 'connecting' ? (
              <Text style={styles.note}>실시간 연결 중…</Text>
            ) : null}
            {chat.failure ? (
              <Pressable
                onPress={() => chat.refresh.current(chat.failure ?? 'reset')}
                style={styles.button}
              >
                <Text style={styles.label}>연결을 확인하고 다시 불러오기</Text>
              </Pressable>
            ) : null}
            <FlatList
              ref={list}
              data={chat.messages}
              keyExtractor={item => item.id}
              inverted
              maintainVisibleContentPosition={{
                minIndexForVisible: 0,
                autoscrollToTopThreshold: 48,
              }}
              keyboardShouldPersistTaps="handled"
              onScroll={e =>
                chat.setAtBottom(e.nativeEvent.contentOffset.y < 50)
              }
              scrollEventThrottle={100}
              contentContainerStyle={styles.list}
              ListHeaderComponent={
                <>
                  {chat.outbox.map(item => (
                    <View key={item.clientId} style={styles.pending}>
                      <Text style={styles.text}>{fitText(item.content)}</Text>
                      {item.error ? (
                        <View style={styles.header}>
                          <Pressable
                            style={styles.button}
                            onPress={() => chat.discard(item.clientId)}
                          >
                            <Text style={styles.note}>삭제</Text>
                          </Pressable>
                          <Pressable
                            style={styles.button}
                            onPress={() =>
                              chat.send(item.content, item.clientId)
                            }
                          >
                            <Text style={styles.label}>{item.error}</Text>
                          </Pressable>
                        </View>
                      ) : (
                        <Text style={styles.note}>보내는 중…</Text>
                      )}
                    </View>
                  ))}
                </>
              }
              ListEmptyComponent={
                !chat.busy && !chat.failure ? (
                  <Text style={styles.note}>
                    꿈카드에 담지 못한 이야기를 나눠 보세요.
                  </Text>
                ) : null
              }
              ListFooterComponent={
                chat.busy ? (
                  <ActivityIndicator color={colors.primary} />
                ) : chat.more ? (
                  <Pressable
                    style={styles.button}
                    onPress={() => chat.refresh.current('older')}
                  >
                    <Text style={styles.label}>이전 대화 보기</Text>
                  </Pressable>
                ) : null
              }
              renderItem={({ item, index }) => {
                const mine = item.senderId === uid;
                const date = new Date(item.createdAt);
                const previous = chat.messages[index + 1];
                const divider =
                  !previous ||
                  date.toDateString() !==
                    new Date(previous.createdAt).toDateString();
                return (
                  <View>
                    {divider ? (
                      <Text style={styles.note}>
                        {date.toLocaleDateString('ko-KR')}
                      </Text>
                    ) : null}
                    <View style={[styles.row, mine && styles.mine]}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={item.nickname + ' 프로필'}
                        style={styles.avatar}
                        onPress={() => setProfile(item.senderId)}
                      >
                        <ProfileAvatar
                          value={item.profileImageUrl}
                          name={item.nickname}
                          size={38}
                        />
                      </Pressable>
                      <View style={[styles.body, mine && styles.right]}>
                        <Pressable
                          accessibilityRole="button"
                          hitSlop={6}
                          onPress={() => setProfile(item.senderId)}
                        >
                          <Text style={styles.label}>
                            {fitText(item.nickname)}
                          </Text>
                        </Pressable>
                        <Pressable
                          disabled={mine}
                          accessibilityHint={
                            mine ? undefined : '길게 눌러 신고 또는 차단'
                          }
                          onLongPress={() => safety(item)}
                          style={[styles.bubble, mine && styles.myBubble]}
                        >
                          <Text style={styles.text}>
                            {fitText(item.content)}
                          </Text>
                        </Pressable>
                        <Text style={styles.meta}>
                          {fitText(
                            date.toLocaleTimeString('ko-KR', {
                              hour: '2-digit',
                              minute: '2-digit',
                            }) + (mine ? ' · 전송됨' : ''),
                          )}
                        </Text>
                      </View>
                    </View>
                  </View>
                );
              }}
            />
            <Composer
              submit={s => {
                chat.send(s);
                list.current?.scrollToOffset({ offset: 0, animated: false });
              }}
            />
          </>
        )}
      </View>
    </KeyboardPage>
  );
}

function Composer({ submit }: { submit: (value: string) => void }) {
  const [text, setText] = useState('');
  const ready = !!text.trim() && text.trim().split('\n').length <= 9;
  return (
    <View style={styles.composer}>
      <TextInput
        multiline
        maxLength={300}
        value={text}
        onChangeText={setText}
        placeholder="메시지 남기기"
        accessibilityLabel="메시지, 최대 300자"
        style={styles.input}
      />
      <Pressable
        disabled={!ready}
        accessibilityRole="button"
        accessibilityState={{ disabled: !ready }}
        style={[styles.button, ready && styles.myBubble]}
        onPress={() => {
          submit(text);
          setText('');
        }}
      >
        <Text style={styles.label}>전송</Text>
      </Pressable>
    </View>
  );
}
const styles = StyleSheet.create({
  root: { backgroundColor: colors.background, flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  title: { fontSize: 21, fontWeight: '700', color: colors.textPrimary },
  button: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  note: {
    color: colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginVertical: 10,
  },
  list: { paddingVertical: 12, paddingHorizontal: 14 },
  row: { flexDirection: 'row', gap: 6, marginVertical: 7 },
  mine: { flexDirection: 'row-reverse' },
  avatar: {
    width: 48,
    height: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  body: { maxWidth: '78%', alignItems: 'flex-start', gap: 5 },
  right: { alignItems: 'flex-end' },
  label: { fontWeight: '600', fontSize: 15, color: colors.textPrimary },
  text: { fontSize: 16, lineHeight: 23, color: colors.textPrimary },
  meta: { fontSize: 12, color: colors.textSecondary },
  bubble: {
    backgroundColor: colors.cardBase,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: 18,
  },
  myBubble: {
    backgroundColor: colors.lavenderTint,
    borderColor: colors.lavenderTint,
  },
  pending: {
    backgroundColor: colors.lavenderMist,
    alignSelf: 'flex-end',
    marginVertical: 6,
    padding: 10,
    borderRadius: 16,
    maxWidth: '85%',
  },
  composer: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 8 },
  input: {
    minHeight: 48,
    maxHeight: 118,
    flex: 1,
    fontSize: 16,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: colors.cardBase,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.divider,
  },
});
