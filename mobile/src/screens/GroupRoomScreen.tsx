import { type FeaturedCard, RoomProfile } from '../components/RoomProfile';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  Bell,
  BellOff,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Copy,
  GalleryHorizontalEnd,
  MessageCircle,
  Pencil,
  Settings,
  Share2,
  Trash2,
  UsersRound,
  X,
} from 'lucide-react-native';
import {
  ActivityIndicator,
  Alert,
  Clipboard,
  FlatList,
  Keyboard,
  type LayoutRectangle,
  Modal,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type ViewToken,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { blockUser, reportContent } from '../api/safety';
import { DreamCard } from '../components/DreamCard';
import { DREAM_CARD_ASPECT_RATIO } from '../components/DreamCardFrame';
import {
  AvoidingPage,
  KeyboardPage,
  useKeyboardShown,
} from '../components/KeyboardPage';
import { MessageMenu } from '../components/MessageMenu';
import { PaperTextureOverlay } from '../components/PaperTextureOverlay';
import { ProfileAvatar } from '../components/ProfileAvatar';
import {
  ChatBubble,
  Composer,
  ConnectingNote,
  PendingBubble,
} from '../components/RoomChat';
import { SWITCH_MS, TodayCards } from '../components/TodayCards';
import { readCache, writeCache } from '../data/cache';
import type { Message } from '../data/chat';
import {
  getCachedRooms,
  leaveGroupRoom,
  loadRooms,
  setGroupRoomNotifications,
  updateGroupRoom,
} from '../data/dreamRepository';
import { getDisplayMember } from '../data/members';
import {
  layoutTimeline,
  mergeTimeline,
  type TimelineRow,
} from '../data/timeline';
import { useRoomChat, type Delivery } from '../data/useRoomChat';
import { useRoomDreams } from '../data/useRoomDreams';
import type { RootStackParamList } from '../navigation/types';
import { useSessionStore } from '../store/sessionStore';
import { colors } from '../theme/colors';
import { interactionStyles } from '../theme/interactions';
import { handwritingFont, fontFamily } from '../theme/typography';
import type { Dream } from '../types/dream';
import type { GroupMember } from '../types/group';
import { orderByDistance } from '../utils/dreams';
import { fitText } from '../utils/fitText';
import { buildInviteMessage } from '../utils/inviteMessage';

type Props = NativeStackScreenProps<RootStackParamList, 'GroupRoom'>;
type Row =
  | TimelineRow
  | { item: { kind: 'pending'; key: string; delivery: Delivery } };
type Sheet = 'settings' | 'members' | 'profile';
const INVITE_COLLAPSED = 'ui:group-room:invite-collapsed';
const SHOWS_CARDS = 'ui:group-room:shows-cards';

export function GroupRoomScreen({ navigation, route }: Props) {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const isFocused = useIsFocused();
  const token = useSessionStore(state => state.token);
  const sessionUserId = useSessionStore(state => state.userId);
  const listRef = useRef<FlatList<Row>>(null);
  const wantsOlderDreamsRef = useRef(false);
  const viewableIdsRef = useRef<string[]>([]);
  const isTimelineInputActiveRef = useRef(false);
  const upgradeResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  // One modal for all of them: iOS cannot open a second one over the first.
  // The last sheet is the one on screen, and it stays while the modal fades.
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const sheet = sheets[sheets.length - 1];
  const [profileId, setProfileId] = useState('');
  const pageRef = useRef<View>(null);
  const [held, setHeld] = useState<{
    message: Message;
    bubble: LayoutRectangle;
    page: { width: number; height: number };
  } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [featuredCard, setFeaturedCard] = useState<FeaturedCard | null>(null);
  const [roomNameDraft, setRoomNameDraft] = useState('');
  const [roomError, setRoomError] = useState<string | null>(null);
  const [inviteStatus, setInviteStatus] = useState<string | null>(null);
  const [isInviteCollapsed, setIsInviteCollapsed] = useState(() =>
    readRoomFlag(INVITE_COLLAPSED, route.params.groupId, sessionUserId),
  );
  const [isSavingRoom, setIsSavingRoom] = useState(false);
  const [isLeavingRoom, setIsLeavingRoom] = useState(false);
  const [isSavingBell, setIsSavingBell] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [showsCards, setShowsCards] = useState(() =>
    readRoomFlag(SHOWS_CARDS, route.params.groupId, sessionUserId),
  );
  const cardsShown = useSharedValue(showsCards ? 1 : 0);
  const chatFade = useAnimatedStyle(() => ({ opacity: 1 - cardsShown.value }));
  const cardsFade = useAnimatedStyle(() => ({ opacity: cardsShown.value }));
  const [seenKey, setSeenKey] = useState<string>();
  const [upgradeQueue, setUpgradeQueue] = useState<string[]>([]);
  const [upgradedDreamIds, setUpgradedDreamIds] = useState<Set<string>>(
    () => new Set(),
  );
  const roomsQueryKey = useMemo(
    () => ['rooms', sessionUserId, token] as const,
    [sessionUserId, token],
  );
  const { data: rooms = [], refetch: refetchRooms } = useQuery({
    queryKey: roomsQueryKey,
    queryFn: () => loadRooms(token, sessionUserId),
    initialData: () => getCachedRooms(sessionUserId),
    staleTime: 0,
    refetchOnMount: false,
  });
  const room = rooms.find(item => item.id === route.params.groupId);
  const title = room?.name ?? route.params.groupName ?? '꿈방';
  const description =
    room?.description ??
    route.params.description ??
    '오늘 꿈카드 0개';
  const chat = useRoomChat(
    route.params.groupId,
    token ?? '',
    isFocused &&
      atBottom &&
      !(isSheetOpen && sheet === 'profile') &&
      !showsCards,
  );
  const roomDreams = useRoomDreams(
    route.params.groupId,
    isFocused &&
      (atBottom || showsCards) &&
      chat.connection !== 'background',
  );
  const {
    dreams,
    isPending: areDreamsPending,
    isFetching: isFetchingDreams,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
    refetch: refetchDreams,
  } = roomDreams;
  const { needs, timeline } = useMemo(() => {
    const merged = mergeTimeline(
      { items: [...dreams].reverse(), more: hasNextPage },
      { items: chat.messages, more: chat.more },
    );
    return { needs: merged.needs, timeline: layoutTimeline(merged.items) };
  }, [chat.messages, chat.more, dreams, hasNextPage]);
  const rows = useMemo<Row[]>(
    () => [
      ...chat.outbox.map(delivery => ({
        item: { kind: 'pending' as const, key: delivery.clientId, delivery },
      })),
      ...timeline,
    ],
    [chat.outbox, timeline],
  );
  const isDenied = chat.connection === 'denied';
  // Gone as soon as the message is, wherever it was deleted.
  const editing = chat.messages.find(message => message.id === editingId);
  const isLoading = areDreamsPending || (!chat.loaded && !isDenied);
  const isLoadingOlder = chat.loadingOlder || isFetchingNextPage;
  const members = useMemo(
    () =>
      (room?.members ?? []).length > 0
        ? room?.members ?? []
        : (room?.memberIds ?? []).map(memberId =>
            getDisplayMember(memberId, sessionUserId),
          ),
    [room?.members, room?.memberIds, sessionUserId],
  );

  useFocusEffect(
    useCallback(() => {
      refetchRooms({ cancelRefetch: false }).catch(() => undefined);
      // A modal would stay on top of a card opened from a notification.
      return () => setIsSheetOpen(false);
    }, [refetchRooms]),
  );

  // A friend who writes may have sent a card just before, and a restored
  // connection may have missed some. Cards have no signal of their own.
  const latestMessage = chat.messages[0];
  const latestFriendSeq =
    latestMessage && latestMessage.senderId !== sessionUserId
      ? latestMessage.seq
      : null;
  const isLive = chat.connection === 'live';
  useEffect(() => {
    if (isLive) {
      refetchDreams({ cancelRefetch: false }).catch(() => undefined);
    }
  }, [isLive, latestFriendSeq, refetchDreams]);

  // Keeps the "오늘 꿈카드 N개" line in step with the cards on screen.
  const latestDreamId = dreams[dreams.length - 1]?.id;
  useEffect(() => {
    if (latestDreamId) {
      refetchRooms({ cancelRefetch: false }).catch(() => undefined);
    }
  }, [latestDreamId, refetchRooms]);

  const newestKey = rows[0]?.item.key;
  useEffect(() => {
    if (atBottom) {
      setSeenKey(newestKey);
    }
  }, [atBottom, newestKey]);
  const hasUnseen = !atBottom && newestKey !== seenKey;

  const loadOlder = () => {
    if (needs.chat) {
      chat.refresh.current('older');
    }
    if (needs.dreams) {
      if (isFetchingDreams) {
        wantsOlderDreamsRef.current = true;
      } else {
        fetchNextPage({ cancelRefetch: false }).catch(() => undefined);
      }
    }
  };

  // A refresh in flight swallows the request for older cards, so ask again.
  useEffect(() => {
    if (!wantsOlderDreamsRef.current || isFetchingDreams) {
      return;
    }
    wantsOlderDreamsRef.current = false;
    if (needs.dreams) {
      fetchNextPage({ cancelRefetch: false }).catch(() => undefined);
    }
  }, [fetchNextPage, isFetchingDreams, needs.dreams]);

  const updateDreamUpgradeQueue = useCallback(() => {
    if (isTimelineInputActiveRef.current) {
      return;
    }
    setUpgradeQueue(
      orderByDistance(
        dreams.map(dream => dream.id),
        viewableIdsRef.current,
      ),
    );
  }, [dreams]);

  // FlatList does not allow swapping this callback, so it reads through a ref.
  const updateDreamUpgradeQueueRef = useRef(updateDreamUpgradeQueue);
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: ViewToken<Row>[] }) => {
      viewableIdsRef.current = viewableItems.map(({ item }) => item.item.key);
      updateDreamUpgradeQueueRef.current();
    },
  ).current;

  const clearUpgradeResumeTimer = useCallback(() => {
    if (upgradeResumeTimerRef.current !== null) {
      clearTimeout(upgradeResumeTimerRef.current);
      upgradeResumeTimerRef.current = null;
    }
  }, []);

  const pauseDreamUpgradeWork = useCallback(() => {
    isTimelineInputActiveRef.current = true;
    clearUpgradeResumeTimer();
  }, [clearUpgradeResumeTimer]);

  const resumeDreamUpgradeWork = useCallback(() => {
    clearUpgradeResumeTimer();
    upgradeResumeTimerRef.current = setTimeout(() => {
      isTimelineInputActiveRef.current = false;
      upgradeResumeTimerRef.current = null;
      updateDreamUpgradeQueue();
    }, 80);
  }, [clearUpgradeResumeTimer, updateDreamUpgradeQueue]);

  useEffect(() => {
    const dreamIds = new Set(dreams.map(dream => dream.id));
    setUpgradedDreamIds(current => {
      const next = new Set<string>();
      current.forEach(id => {
        if (dreamIds.has(id)) {
          next.add(id);
        }
      });
      return next;
    });
  }, [dreams]);

  useEffect(() => {
    updateDreamUpgradeQueueRef.current = updateDreamUpgradeQueue;
    updateDreamUpgradeQueue();
  }, [updateDreamUpgradeQueue]);

  useEffect(() => {
    if (upgradeQueue.length === 0) {
      return undefined;
    }
    if (isTimelineInputActiveRef.current) {
      return undefined;
    }

    const nextId = upgradeQueue.find(id => !upgradedDreamIds.has(id));
    if (!nextId) {
      return undefined;
    }

    let isCancelled = false;
    const frameId = requestAnimationFrame(() => {
      if (isCancelled || isTimelineInputActiveRef.current) {
        return;
      }
      setUpgradedDreamIds(current => {
        if (current.has(nextId)) {
          return current;
        }
        const next = new Set(current);
        next.add(nextId);
        return next;
      });
    });

    return () => {
      isCancelled = true;
      cancelAnimationFrame(frameId);
    };
  }, [upgradedDreamIds, upgradeQueue]);

  useEffect(() => clearUpgradeResumeTimer, [clearUpgradeResumeTimer]);

  const { refresh: chatRefresh } = chat;
  const reportMessage = useCallback(
    (message: Message) => {
      async function act(block: boolean) {
        if (!token) {
          return;
        }
        try {
          if (block) {
            await blockUser(message.senderId, token);
            chatRefresh.current('reset');
            refetchDreams().catch(() => undefined);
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
          Alert.alert(
            '처리하지 못했어요',
            '이미 처리된 요청인지 확인해 주세요.',
          );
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
    },
    [chatRefresh, refetchDreams, token],
  );

  const scrollToLatest = (animated: boolean) =>
    listRef.current?.scrollToOffset({ offset: 0, animated });

  const closeSheets = () => {
    setFeaturedCard(null);
    setIsSheetOpen(false);
  };
  const closeSheet = () =>
    sheets.length > 1 ? setSheets(sheets.slice(0, -1)) : closeSheets();
  const openProfile = useCallback((id: string) => {
    setProfileId(id);
    setSheets(['profile']);
    setIsSheetOpen(true);
  }, []);

  const openMessageMenu = useCallback(
    (message: Message, bubble: View) =>
      pageRef.current?.measureInWindow((left, top, pageWidth, pageHeight) =>
        bubble.measureInWindow((x, y, width, height) =>
          setHeld({
            message,
            bubble: { x: x - left, y: y - top, width, height },
            page: { width: pageWidth, height: pageHeight },
          }),
        ),
      ),
    [],
  );
  const closeMessageMenu = useCallback(() => setHeld(null), []);

  const finishEdit = () => {
    // The box goes away, and its keyboard would stay on Android.
    Keyboard.dismiss();
    setEditingId(null);
  };

  const saveEdit = async (value: string) => {
    const content = value.trim();
    if (!editing || content === editing.content) {
      finishEdit();
      return;
    }
    setIsSavingEdit(true);
    try {
      await chat.change(editing.id, content);
      finishEdit();
    } catch {
      Alert.alert('수정하지 못했어요', '연결을 확인하고 다시 시도해 주세요.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const askToDelete = (message: Message) =>
    Alert.alert(
      '메시지를 삭제할까요?',
      '모두에게서 사라지고 되돌릴 수 없어요.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '삭제',
          style: 'destructive',
          onPress: () =>
            chat
              .change(message.id)
              .catch(() =>
                Alert.alert(
                  '삭제하지 못했어요',
                  '연결을 확인하고 다시 시도해 주세요.',
                ),
              ),
        },
      ],
    );

  const openDreamDetail = useCallback(
    (dream: Dream) => navigation.navigate('DreamDetail', { dream }),
    [navigation],
  );

  const renderRow = ({ item: row }: { item: Row }) => {
    if (!('dateKey' in row)) {
      const { delivery } = row.item;
      return (
        <PendingBubble
          delivery={delivery}
          onDiscard={() => chat.discard(delivery.clientId)}
          onRetry={() => chat.send(delivery.content, delivery.clientId)}
        />
      );
    }
    const { item, dateKey, first, last } = row;
    return (
      <View>
        {dateKey ? (
          <View style={styles.roomDateDivider}>
            <View style={styles.roomDateDividerLine} />
            <Text style={styles.roomDateDividerText}>
              {formatRoomDateLabel(dateKey)}
            </Text>
            <View style={styles.roomDateDividerLine} />
          </View>
        ) : null}
        {item.kind === 'dream' ? (
          <DreamMessage
            dream={item.dream}
            isUpgraded={upgradedDreamIds.has(item.dream.id)}
            members={members}
            onPress={openDreamDetail}
            onProfile={openProfile}
          />
        ) : (
          <ChatBubble
            message={item.message}
            mine={item.message.senderId === sessionUserId}
            first={first}
            last={last}
            onMenu={openMessageMenu}
            onProfile={openProfile}
            onReport={reportMessage}
          />
        )}
      </View>
    );
  };

  const switchView = () => {
    const next = !showsCards;
    Keyboard.dismiss();
    setShowsCards(next);
    writeRoomFlag(SHOWS_CARDS, route.params.groupId, sessionUserId, next);
    cardsShown.value = withTiming(next ? 1 : 0, { duration: SWITCH_MS });
  };

  // iOS 26 goes back on a swipe from anywhere, which is how the cards are
  // pulled. The edge swipe stays.
  useEffect(() => {
    navigation.setOptions({
      fullScreenGestureEnabled: showsCards ? false : undefined,
    });
  }, [navigation, showsCards]);

  const openSettings = () => {
    setRoomNameDraft(title);
    setRoomError(null);
    setInviteStatus(null);
    setSheets(['settings']);
    setIsSheetOpen(true);
  };

  const hasBell = room?.notificationsEnabled ?? true;
  const switchBell = async () => {
    setIsSavingBell(true);
    try {
      queryClient.setQueryData(
        roomsQueryKey,
        await setGroupRoomNotifications(
          route.params.groupId,
          !hasBell,
          token,
          sessionUserId,
        ),
      );
    } catch {
      Alert.alert(
        '알림을 바꾸지 못했어요',
        '연결을 확인하고 다시 시도해 주세요.',
      );
    } finally {
      setIsSavingBell(false);
    }
  };

  const saveRoomSettings = async () => {
    const name = roomNameDraft.trim();
    if (!name || !token) {
      setRoomError(!token ? '로그인이 필요합니다.' : '꿈방 이름을 입력하세요.');
      return;
    }

    setRoomError(null);
    setIsSavingRoom(true);
    try {
      const updatedRoom = await updateGroupRoom(
        route.params.groupId,
        name,
        token,
        sessionUserId,
      );
      queryClient.setQueryData<ReturnType<typeof getCachedRooms>>(
        roomsQueryKey,
        currentRooms =>
          currentRooms?.map(item =>
            item.id === updatedRoom.id ? updatedRoom : item,
          ) ?? [updatedRoom],
      );
      setIsSheetOpen(false);
    } catch (error) {
      setRoomError(
        error instanceof Error
          ? error.message
          : '꿈방 설정을 저장하지 못했어요.',
      );
    } finally {
      setIsSavingRoom(false);
    }
  };

  const leaveCurrentRoom = async () => {
    if (!token) {
      setRoomError('로그인이 필요합니다.');
      return;
    }

    setRoomError(null);
    setIsLeavingRoom(true);
    try {
      const nextRooms = await leaveGroupRoom(
        route.params.groupId,
        token,
        sessionUserId,
      );
      queryClient.setQueryData(roomsQueryKey, nextRooms);
      queryClient.invalidateQueries({ queryKey: ['rooms', sessionUserId] });
      setIsSheetOpen(false);
      navigation.goBack();
    } catch (error) {
      setRoomError(
        error instanceof Error ? error.message : '꿈방을 나가지 못했어요.',
      );
    } finally {
      setIsLeavingRoom(false);
    }
  };

  const copyInviteCode = () => {
    if (!room?.inviteCode) {
      setInviteStatus('복사할 초대 코드가 없어요.');
      return;
    }
    Clipboard.setString(room.inviteCode);
    setInviteStatus('초대 코드를 복사했어요.');
  };

  const shareInviteCode = async () => {
    if (!room?.inviteCode) {
      setInviteStatus('공유할 초대 코드가 없어요.');
      return;
    }

    try {
      await Share.share({
        title: `${title} 초대`,
        message: buildInviteMessage(title, room.inviteCode),
      });
    } catch (error) {
      setInviteStatus(
        error instanceof Error
          ? error.message
          : '초대 코드를 공유하지 못했어요.',
      );
    }
  };

  const updateInviteCollapsed = (nextValue: boolean) => {
    setIsInviteCollapsed(nextValue);
    writeRoomFlag(
      INVITE_COLLAPSED,
      route.params.groupId,
      sessionUserId,
      nextValue,
    );
  };

  return (
    <KeyboardPage>
    <View
      ref={pageRef}
      collapsable={false}
      style={[styles.root, { paddingTop: Math.max(insets.top + 12, 42) }]}
    >
      <PaperTextureOverlay />
      <View style={styles.header}>
        <Pressable
          accessibilityLabel="뒤로가기"
          accessibilityRole="button"
          onPress={() => navigation.goBack()}
          style={({ pressed }) => [
            styles.backButton,
            pressed && interactionStyles.pressed,
          ]}
        >
          <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.8} />
        </Pressable>
        <View style={styles.titleWrap}>
          <Text numberOfLines={1} style={styles.title}>
            {fitText(title)}
          </Text>
          <Text numberOfLines={1} style={styles.subtitle}>
            {fitText(description)}
          </Text>
        </View>
        <View style={styles.headerActions}>
          <Pressable
            accessibilityLabel={showsCards ? '채팅 보기' : '오늘의 꿈카드 보기'}
            accessibilityRole="button"
            onPress={switchView}
            style={({ pressed }) => [
              styles.headerIconButton,
              pressed && interactionStyles.pressed,
            ]}
          >
            {showsCards ? (
              <MessageCircle
                color={colors.textPrimary}
                size={21}
                strokeWidth={2.4}
              />
            ) : (
              // Mirrored, as the cards pile up on the right.
              <View style={styles.mirrored}>
                <GalleryHorizontalEnd
                  color={colors.textPrimary}
                  size={21}
                  strokeWidth={2.4}
                />
              </View>
            )}
          </Pressable>
          <Pressable
            accessibilityLabel="방 설정"
            accessibilityRole="button"
            onPress={openSettings}
            style={({ pressed }) => [
              styles.headerIconButton,
              pressed && interactionStyles.pressed,
            ]}
          >
            <Settings color={colors.textPrimary} size={21} strokeWidth={2.4} />
          </Pressable>
        </View>
      </View>

      <View style={styles.body}>
        {/* Kept mounted, so the draft and the place in the chat survive. */}
        <Animated.View
          accessibilityElementsHidden={showsCards}
          importantForAccessibility={
            showsCards ? 'no-hide-descendants' : 'auto'
          }
          pointerEvents={showsCards ? 'none' : 'auto'}
          style={[styles.body, chatFade]}
        >
          <View style={styles.timelineContainer}>
            <FlatList
              ref={listRef}
              data={rows}
              keyExtractor={row => row.item.key}
              renderItem={renderRow}
              inverted
              maintainVisibleContentPosition={{
                minIndexForVisible: 0,
                autoscrollToTopThreshold: 48,
              }}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={styles.timelineList}
              onViewableItemsChanged={onViewableItemsChanged}
              onScrollBeginDrag={pauseDreamUpgradeWork}
              onScrollEndDrag={resumeDreamUpgradeWork}
              onMomentumScrollBegin={pauseDreamUpgradeWork}
              onMomentumScrollEnd={resumeDreamUpgradeWork}
              onScroll={event =>
                setAtBottom(event.nativeEvent.contentOffset.y < 50)
              }
              scrollEventThrottle={100}
              onTouchStart={pauseDreamUpgradeWork}
              onTouchEnd={resumeDreamUpgradeWork}
              onTouchCancel={resumeDreamUpgradeWork}
              onEndReached={loadOlder}
              onEndReachedThreshold={0.6}
              contentContainerStyle={[
                styles.messages,
                // Inverted: the end of the list is the top of the screen, where the
                // invite code floats over it.
                isInviteCollapsed ? styles.belowInviteButton : styles.belowInvite,
                rows.length === 0 && styles.emptyMessages,
              ]}
              ListEmptyComponent={
                isLoading ? (
                  <DreamRoomLoadingState />
                ) : (
                  <View style={styles.emptyBox}>
                    <Text style={styles.emptyTitle}>첫 이야기를 기다리는 중</Text>
                    <Text style={styles.emptyText}>
                      초대 코드를 공유해 친구를 초대하고, 꿈카드나 메시지를 건네보세요.
                    </Text>
                  </View>
                )
              }
              ListFooterComponent={
                isLoadingOlder ? (
                  <ActivityIndicator
                    color={colors.primary}
                    style={styles.olderButton}
                  />
                ) : needs.chat || needs.dreams ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={loadOlder}
                    style={styles.olderButton}
                  >
                    <Text style={styles.historyLoadingText}>이전 대화 보기</Text>
                  </Pressable>
                ) : null
              }
            />
            {atBottom ? null : (
              <Pressable
                accessibilityLabel={
                  hasUnseen ? '새 메시지 보기' : '최신 메시지로 이동'
                }
                accessibilityRole="button"
                onPress={() => scrollToLatest(true)}
                style={({ pressed }) => [
                  styles.latestButton,
                  pressed && interactionStyles.pressed,
                ]}
              >
                {hasUnseen ? (
                  <Text style={styles.latestText}>새 메시지</Text>
                ) : null}
                <ArrowDown color={colors.textPrimary} size={19} strokeWidth={2.4} />
              </Pressable>
            )}
          </View>
          {isDenied ? (
            <Text
              style={[styles.deniedNote, { marginBottom: insets.bottom + 12 }]}
            >
              이 꿈방에 접근할 수 없어요.
            </Text>
          ) : (
            <>
              {chat.failure ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => chat.refresh.current(chat.failure ?? 'reset')}
                  style={styles.retryButton}
                >
                  <Text style={styles.retryText}>
                    연결을 확인하고 다시 불러오기
                  </Text>
                </Pressable>
              ) : chat.connection === 'connecting' ? (
                <ConnectingNote />
              ) : null}
              {/* Only hidden, so a half-written message is still there after. */}
              <View style={editing && styles.hidden}>
                <Composer
                  submit={content => {
                    chat.send(content);
                    scrollToLatest(false);
                  }}
                />
              </View>
              {editing ? (
                <Composer
                  key={editing.id}
                  submit={saveEdit}
                  editing={{
                    content: editing.content,
                    saving: isSavingEdit,
                    onCancel: finishEdit,
                  }}
                />
              ) : null}
            </>
          )}
        </Animated.View>
        {showsCards ? (
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              { paddingBottom: insets.bottom },
              cardsFade,
            ]}
          >
            <TodayCards
              members={members}
              onOpen={openDreamDetail}
              room={roomDreams}
            />
          </Animated.View>
        ) : null}
      </View>

      {showsCards ? null : (
        <View
          pointerEvents="box-none"
          style={[
            styles.inviteOverlay,
            { top: Math.max(insets.top + 12, 42) + 74 },
          ]}
        >
          {isInviteCollapsed ? (
            <View style={styles.collapsedInviteWrap}>
              <Pressable
                accessibilityLabel="초대 코드 펼치기"
                accessibilityRole="button"
                onPress={() => updateInviteCollapsed(false)}
                style={({ pressed }) => [
                  styles.collapsedInviteButton,
                  pressed && interactionStyles.pressed,
                ]}
              >
                <ChevronDown
                  color={colors.primary}
                  size={20}
                  strokeWidth={2.5}
                />
              </Pressable>
            </View>
          ) : (
            <InviteCodeCard
              inviteCode={room?.inviteCode}
              onCollapse={() => updateInviteCollapsed(true)}
              onCopy={copyInviteCode}
              onShare={shareInviteCode}
            />
          )}
          {inviteStatus && !isInviteCollapsed ? (
            <Text style={styles.inviteStatus}>{inviteStatus}</Text>
          ) : null}
        </View>
      )}

      {held ? (
        <MessageMenu
          key={held.message.id}
          bubble={held.bubble}
          page={{
            ...held.page,
            top: Math.max(insets.top + 12, 42) + 74,
            bottom: insets.bottom + 16,
          }}
          onClose={closeMessageMenu}
          actions={[
            {
              label: '복사',
              Icon: Copy,
              run: () => Clipboard.setString(held.message.content),
            },
            {
              label: '수정',
              Icon: Pencil,
              run: () => setEditingId(held.message.id),
            },
            {
              label: '삭제',
              Icon: Trash2,
              danger: true,
              run: () => askToDelete(held.message),
            },
          ]}
        />
      ) : null}

      <Modal
        animationType="fade"
        transparent
        statusBarTranslucent
        navigationBarTranslucent
        visible={isSheetOpen}
        onRequestClose={() =>
          featuredCard ? setFeaturedCard(null) : closeSheet()
        }
      >
        {sheet === 'profile' ? (
          <RoomProfile
            roomId={route.params.groupId}
            target={profileId}
            close={closeSheet}
            card={featuredCard}
            setCard={setFeaturedCard}
            openDream={dream => {
              closeSheets();
              openDreamDetail(dream);
            }}
          />
        ) : sheet === 'members' ? (
          <RoomSheet
            title="멤버"
            subtitle={`${members.length}명`}
            onClose={closeSheet}
            onLeave={closeSheets}
          >
            <View style={styles.memberList}>
              {members.map(member => (
                <Pressable
                  key={member.id}
                  accessibilityRole="button"
                  onPress={() => {
                    setProfileId(member.id);
                    setSheets([...sheets, 'profile']);
                  }}
                  style={styles.memberItem}
                >
                  <ProfileAvatar
                    value={member.profileImageUrl}
                    name={member.name}
                    size={42}
                    fallbackColor={member.avatarColor}
                  />
                  <View style={styles.memberText}>
                    <Text style={styles.memberName}>
                      {member.id === sessionUserId ? '나' : member.name}
                    </Text>
                    <Text style={styles.memberRole}>
                      {member.role === 'owner' ? '방장' : '멤버'}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </View>
          </RoomSheet>
        ) : (
          <RoomSheet
            title="방 설정"
            onClose={closeSheet}
            onLeave={closeSheets}
            actions={
              <>
                <Pressable
                  accessibilityLabel="멤버 보기"
                  accessibilityRole="button"
                  hitSlop={4}
                  onPress={() => setSheets([...sheets, 'members'])}
                  style={({ pressed }) => [
                    styles.closeButton,
                    pressed && interactionStyles.pressed,
                  ]}
                >
                  <UsersRound color={colors.textSecondary} size={19} />
                </Pressable>
                <Pressable
                  accessibilityLabel="이 꿈방 알림"
                  accessibilityRole="switch"
                  accessibilityState={{ checked: hasBell, busy: isSavingBell }}
                  disabled={isSavingBell}
                  hitSlop={4}
                  onPress={switchBell}
                  style={({ pressed }) => [
                    styles.closeButton,
                    isSavingBell && styles.disabledAction,
                    pressed && interactionStyles.pressed,
                  ]}
                >
                  {hasBell ? (
                    <Bell
                      color={colors.textSecondary}
                      fill={colors.textSecondary}
                      size={19}
                    />
                  ) : (
                    <BellOff color={colors.textSecondary} size={19} />
                  )}
                </Pressable>
              </>
            }
          >
            <InviteCodeCard
              inSheet
              inviteCode={room?.inviteCode}
              onCopy={copyInviteCode}
              onShare={shareInviteCode}
            />
            {inviteStatus ? (
              <Text style={styles.sheetInviteStatus}>{inviteStatus}</Text>
            ) : null}
            <Text style={styles.inputLabel}>꿈방 이름</Text>
            <TextInput
              autoCorrect={false}
              spellCheck={false}
              defaultValue={roomNameDraft}
              onChangeText={setRoomNameDraft}
              placeholder="꿈방 이름"
              placeholderTextColor={colors.textMuted}
              style={styles.sheetInput}
            />
            {roomError ? (
              <Text style={styles.errorText}>{roomError}</Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={isSavingRoom}
              onPress={saveRoomSettings}
              style={({ pressed }) => [
                styles.primaryAction,
                isSavingRoom && styles.disabledAction,
                pressed && !isSavingRoom && interactionStyles.pressed,
              ]}
            >
              <Text style={styles.primaryActionText}>
                {isSavingRoom ? '저장 중...' : '저장'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={isLeavingRoom}
              onPress={leaveCurrentRoom}
              style={({ pressed }) => [
                styles.dangerAction,
                isLeavingRoom && styles.disabledAction,
                pressed && !isLeavingRoom && interactionStyles.pressed,
              ]}
            >
              <Text style={styles.dangerActionText}>
                {isLeavingRoom ? '나가는 중...' : '꿈방 나가기'}
              </Text>
            </Pressable>
          </RoomSheet>
        )}
      </Modal>
    </View>
    </KeyboardPage>
  );
}

/** The sheet's own color goes on behind the keyboard, hiding the page there. */
const BELOW_SHEET = 400;

/** Rises from the bottom edge, clear of the navigation bar and the keyboard. */
function RoomSheet({
  actions,
  children,
  onClose,
  onLeave,
  subtitle,
  title,
}: {
  actions?: ReactNode;
  children: ReactNode;
  onClose: () => void;
  onLeave: () => void;
  subtitle?: string;
  title: string;
}) {
  const insets = useSafeAreaInsets();
  const keyboardShown = useKeyboardShown();
  return (
    <AvoidingPage style={styles.sheetPage}>
      <Pressable style={styles.modalBackdrop} onPress={onLeave}>
        <Pressable
          style={[
            styles.sheet,
            {
              paddingBottom:
                BELOW_SHEET +
                (keyboardShown ? 22 : Math.max(insets.bottom + 14, 34)),
            },
          ]}
          onPress={event => event.stopPropagation()}
        >
          <View style={styles.sheetHeader}>
            <View style={styles.sheetHeading}>
              <Text style={styles.sheetTitle}>{title}</Text>
              {subtitle ? (
                <Text style={styles.sheetSubtitle}>{subtitle}</Text>
              ) : null}
            </View>
            {actions}
            <Pressable
              accessibilityLabel="닫기"
              accessibilityRole="button"
              hitSlop={4}
              onPress={onClose}
              style={({ pressed }) => [
                styles.closeButton,
                pressed && interactionStyles.pressed,
              ]}
            >
              <X color={colors.textSecondary} size={20} />
            </Pressable>
          </View>
          {children}
        </Pressable>
      </Pressable>
    </AvoidingPage>
  );
}

function DreamRoomLoadingState() {
  return (
    <View style={styles.loadingConversation}>
      <Text style={styles.loadingConversationText}>
        꿈방 대화를 불러오고 있어요.
      </Text>
    </View>
  );
}

const DreamMessage = memo(function DreamMessage({
  dream,
  isUpgraded,
  members,
  onPress,
  onProfile,
}: {
  onProfile: (id: string) => void;
  dream: Dream;
  isUpgraded: boolean;
  members: GroupMember[];
  onPress: (dream: Dream) => void;
}) {
  const sessionUserId = useSessionStore(state => state.userId);
  const { width: windowWidth } = useWindowDimensions();
  const sender =
    members.find(member => member.id === dream.giverId) ??
    getDisplayMember(dream.giverId, sessionUserId);
  const receiver = dream.receiverId
    ? members.find(member => member.id === dream.receiverId) ??
      getDisplayMember(dream.receiverId, sessionUserId)
    : null;
  const isMine = dream.giverId === sessionUserId;
  const senderName = isMine ? '나' : sender.name;
  const cardWidth = Math.min(Math.floor(windowWidth * 0.56), 260);
  const cardHeight = Math.round(cardWidth / DREAM_CARD_ASPECT_RATIO);

  const handlePress = useCallback(() => onPress(dream), [onPress, dream]);

  return (
      <View style={[styles.messageRow, isMine && styles.myMessageRow]}>
        {!isMine ? (
          <Pressable accessibilityRole="button" accessibilityLabel={senderName + ' 프로필'} hitSlop={4} onPress={() => onProfile(dream.giverId)}>
            <Avatar member={sender} />
          </Pressable>
        ) : null}
        <View style={[styles.messageBody, isMine && styles.myMessageBody]}>
          <Text accessibilityRole="button" onPress={() => onProfile(dream.giverId)} style={[styles.senderName, isMine && styles.mySenderName]}>
            {senderName}
          </Text>
          <View
            style={[
              styles.dreamBubble,
              {
                width: cardWidth,
                height: cardHeight,
              },
            ]}
          >
            {isUpgraded ? (
              <DreamCard
                disableFlip
                dream={dream}
                giverName={sender.name}
                onPress={handlePress}
                preferThumbnail
                receiverName={receiver?.name}
                showImageActions={false}
                width={cardWidth}
              />
            ) : (
              <DreamCard
                variant="lite"
                dream={dream}
                giverName={sender.name}
                onPress={handlePress}
                receiverName={receiver?.name}
                width={cardWidth}
              />
            )}
          </View>
        </View>
      </View>
  );
});

function InviteCodeCard({
  inSheet = false,
  inviteCode,
  onCollapse,
  onCopy,
  onShare,
}: {
  inSheet?: boolean;
  inviteCode?: string | null;
  onCollapse?: () => void;
  onCopy: () => void;
  onShare: () => void;
}) {
  return (
    <View style={[styles.roomInfo, inSheet && styles.sheetInviteCard]}>
      <View style={styles.inviteTextWrap}>
        <Text style={styles.infoLabel}>초대 코드</Text>
        <Text selectable style={styles.inviteCode}>
          {inviteCode ?? '초대 코드 없음'}
        </Text>
      </View>
      <View style={styles.inviteActions}>
        <Pressable
          accessibilityLabel="초대 코드 복사"
          accessibilityRole="button"
          onPress={onCopy}
          style={({ pressed }) => [
            styles.inviteActionButton,
            pressed && interactionStyles.pressed,
          ]}
        >
          <Copy color={colors.primary} size={19} />
        </Pressable>
        <Pressable
          accessibilityLabel="초대 코드 공유"
          accessibilityRole="button"
          onPress={onShare}
          style={({ pressed }) => [
            styles.inviteActionButton,
            pressed && interactionStyles.pressed,
          ]}
        >
          <Share2 color={colors.primary} size={19} />
        </Pressable>
        {onCollapse ? (
          <Pressable
            accessibilityLabel="초대 코드 접기"
            accessibilityRole="button"
            onPress={onCollapse}
            style={({ pressed }) => [
              styles.inviteActionButton,
              styles.inviteCollapseButton,
              pressed && interactionStyles.pressed,
            ]}
          >
            <ChevronUp color={colors.textMuted} size={18} strokeWidth={2.5} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function formatRoomDateLabel(dateKey: string) {
  if (dateKey === 'unknown') {
    return '날짜 없음';
  }
  const [year, month, day] = dateKey.split('-');
  return `${year}.${month}.${day}`;
}

function Avatar({
  member,
}: {
  member: Pick<GroupMember, 'avatarColor' | 'name' | 'profileImageUrl'>;
}) {
  return (
    <View style={styles.avatar}>
      <ProfileAvatar
        fallbackColor={member.avatarColor}
        name={member.name}
        size={42}
        value={member.profileImageUrl}
      />
    </View>
  );
}

/** How this user left a room, kept on the device for each room. */
const roomFlagKey = (flag: string, roomId: string, userId?: string | null) =>
  `${flag}:${userId ?? 'local'}:${roomId}`;

function readRoomFlag(flag: string, roomId: string, userId?: string | null) {
  return readCache<boolean>(roomFlagKey(flag, roomId, userId)) ?? false;
}

function writeRoomFlag(
  flag: string,
  roomId: string,
  userId: string | null | undefined,
  value: boolean,
) {
  writeCache(roomFlagKey(flag, roomId, userId), value);
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
    paddingTop: 42,
  },
  header: {
    minHeight: 78,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardBase,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  titleWrap: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  title: {
    color: colors.textPrimary,
    ...handwritingFont('700'),
    fontSize: 22,
    includeFontPadding: false,
  },
  subtitle: {
    marginTop: 4,
    color: colors.textMuted,
    ...handwritingFont('700'),
    fontSize: 12,
  },
  headerActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  headerIconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardBase,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  roomInfo: {
    minHeight: 64,
    marginHorizontal: 20,
    marginTop: 4,
    marginBottom: 2,
    borderRadius: 18,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.lavenderMist,
  },
  sheetInviteCard: {
    marginHorizontal: 0,
    marginTop: 0,
    marginBottom: 0,
  },
  inviteOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 20,
    elevation: 12,
  },
  collapsedInviteWrap: {
    minHeight: 44,
    marginHorizontal: 20,
    marginTop: 4,
    marginBottom: 2,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  collapsedInviteButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.lavenderMist,
    borderWidth: 1,
    borderColor: 'rgba(110, 91, 198, 0.16)',
  },
  inviteTextWrap: {
    flex: 1,
    paddingRight: 12,
  },
  inviteActions: {
    flexDirection: 'row',
    gap: 8,
  },
  inviteActionButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardBase,
  },
  inviteCollapseButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 253, 247, 0.72)',
  },
  inviteStatus: {
    marginHorizontal: 24,
    marginTop: 8,
    color: colors.primaryDark,
    ...handwritingFont('700'),
    fontSize: 12,
    includeFontPadding: false,
  },
  sheetInviteStatus: {
    marginTop: -4,
    color: colors.primaryDark,
    fontFamily: fontFamily.handwritten,
    fontSize: 12,
    includeFontPadding: false,
  },
  body: { flex: 1 },
  mirrored: { transform: [{ scaleX: -1 }] },
  timelineContainer: {
    flex: 1,
    position: 'relative',
  },
  timelineList: {
    flex: 1,
  },
  infoLabel: {
    color: colors.textMuted,
    ...handwritingFont('700'),
    fontSize: 12,
    includeFontPadding: false,
  },
  inviteCode: {
    marginTop: 5,
    color: colors.primaryDark,
    ...handwritingFont('700'),
    fontSize: 17,
    includeFontPadding: false,
  },
  messages: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    // Inverted, so this puts a short conversation at the top.
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  belowInviteButton: { paddingBottom: 58 },
  belowInvite: { paddingBottom: 84 },
  emptyMessages: {
    justifyContent: 'center',
  },
  olderButton: {
    minHeight: 48,
    justifyContent: 'center',
  },
  latestButton: {
    position: 'absolute',
    right: 16,
    bottom: 12,
    minWidth: 44,
    height: 44,
    borderRadius: 22,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.cardBase,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  latestText: {
    color: colors.textPrimary,
    ...handwritingFont('700'),
    fontSize: 14,
    includeFontPadding: false,
  },
  retryButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    color: colors.textPrimary,
    ...handwritingFont('700'),
    fontSize: 14,
  },
  deniedNote: {
    paddingVertical: 14,
    textAlign: 'center',
    color: colors.textSecondary,
    ...handwritingFont('700'),
    fontSize: 14,
  },
  historyLoadingText: {
    textAlign: 'center',
    color: colors.textMuted,
    ...handwritingFont('700'),
    fontSize: 12,
    includeFontPadding: false,
  },
  roomDateDivider: {
    marginTop: 26,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  roomDateDividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(154, 139, 120, 0.34)',
  },
  roomDateDividerText: {
    color: colors.textMuted,
    ...handwritingFont('700'),
    fontSize: 12,
    includeFontPadding: false,
  },
  messageRow: {
    paddingTop: 18,
    paddingBottom: 6,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  myMessageRow: {
    justifyContent: 'flex-end',
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  messageBody: {
    flex: 1,
    maxWidth: '82%',
  },
  myMessageBody: {
    alignItems: 'flex-end',
  },
  senderName: {
    marginBottom: 8,
    marginLeft: 2,
    color: colors.textSecondary,
    ...handwritingFont('700'),
    fontSize: 13,
    includeFontPadding: false,
  },
  mySenderName: {
    marginRight: 2,
  },
  dreamBubble: {
    backgroundColor: 'transparent',
  },
  emptyBox: {
    borderRadius: 24,
    padding: 22,
    backgroundColor: colors.lavenderMist,
  },
  emptyTitle: {
    color: colors.textPrimary,
    ...handwritingFont('700'),
    fontSize: 20,
    includeFontPadding: false,
  },
  emptyText: {
    marginTop: 8,
    color: colors.textSecondary,
    fontFamily: fontFamily.handwritten,
    fontSize: 14,
    lineHeight: 21,
  },
  loadingConversation: {
    flex: 1,
    minHeight: 280,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingConversationText: {
    color: colors.textMuted,
    ...handwritingFont('700'),
    fontSize: 14,
    includeFontPadding: false,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(40, 35, 63, 0.28)',
  },
  sheetPage: { backgroundColor: 'transparent' },
  sheet: {
    marginBottom: -BELOW_SHEET,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 22,
    gap: 14,
    backgroundColor: colors.cardBase,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sheetHeading: { flex: 1 },
  sheetTitle: {
    color: colors.textPrimary,
    ...handwritingFont('700'),
    fontSize: 22,
    includeFontPadding: false,
  },
  sheetSubtitle: {
    marginTop: 5,
    color: colors.textMuted,
    ...handwritingFont('600'),
    fontSize: 13,
    includeFontPadding: false,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.lavenderMist,
  },
  inputLabel: {
    color: colors.textPrimary,
    ...handwritingFont('700'),
    fontSize: 14,
    includeFontPadding: false,
  },
  sheetInput: {
    minHeight: 56,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.background,
    color: colors.textPrimary,
    ...handwritingFont('700'),
    paddingHorizontal: 16,
    fontSize: 17,
  },
  primaryAction: {
    minHeight: 54,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  disabledAction: {
    opacity: 0.45,
  },
  hidden: { display: 'none' },
  primaryActionText: {
    color: '#FFFFFF',
    ...handwritingFont('700'),
    fontSize: 16,
    includeFontPadding: false,
  },
  dangerAction: {
    minHeight: 52,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF0F4',
    borderWidth: 1,
    borderColor: '#F3C2D0',
  },
  dangerActionText: {
    color: '#B84A68',
    ...handwritingFont('700'),
    fontSize: 15,
    includeFontPadding: false,
  },
  errorText: {
    color: colors.error,
    ...handwritingFont('700'),
    fontSize: 13,
    lineHeight: 19,
  },
  memberList: {
    gap: 10,
  },
  memberItem: {
    minHeight: 62,
    borderRadius: 18,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.lavenderMist,
  },
  memberText: {
    flex: 1,
  },
  memberName: {
    color: colors.textPrimary,
    ...handwritingFont('700'),
    fontSize: 16,
    includeFontPadding: false,
  },
  memberRole: {
    marginTop: 4,
    color: colors.textMuted,
    ...handwritingFont('700'),
    fontSize: 12,
    includeFontPadding: false,
  },
});
