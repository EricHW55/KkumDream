import { useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchDream } from '../api/dreams';
import { requestJson } from '../api/httpClient';
import { useSessionStore } from '../store/sessionStore';
import { colors } from '../theme/colors';
import { CARD_COLOR_THEMES } from '../theme/dreamDesigns';
import { interactionStyles } from '../theme/interactions';
import { handwritingFont } from '../theme/typography';
import type { Dream, DreamDesign } from '../types/dream';
import { archiveGridStyles, useArchiveGrid } from './archiveGrid';
import { DreamCard } from './DreamCard';
import { DreamCardFrame, DREAM_CARD_ASPECT_RATIO } from './DreamCardFrame';
import { DreamArchivePreview } from './DreamFrontPreview';
import { useCollection } from './Favorites';
import { PassBadge } from './PassBadge';
import { fitText } from '../utils/fitText';
import { KeyboardPage } from './KeyboardPage';
import { LoadingDreamCard } from './LoadingDreamCard';
import { ProfileAvatar } from './ProfileAvatar';
import { useCardSlide } from './useCardSlide';

export type FeaturedCard = {
  id: string;
  title: string | null;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  design: DreamDesign;
};
type Profile = {
  nickname: string;
  profileImageUrl: string | null;
  bio: string;
  hasPass: boolean;
  cards: FeaturedCard[];
};
// The room screen owns the enlarged card, so its back button can close it.
type Enlarged = {
  card?: FeaturedCard | null;
  setCard?: (card: FeaturedCard | null) => void;
  openDream?: (dream: Dream) => void;
};
type Props = {
  roomId?: string;
  target?: string;
  close: () => void;
} & Enlarged;

export function ShowcaseButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        style={styles.action}
        onPress={() => setOpen(true)}
      >
        <Text style={styles.label}>한 줄 소개 · 대표 꿈카드 관리</Text>
      </Pressable>
      {open ? (
        <Modal
          statusBarTranslucent
          navigationBarTranslucent
          onRequestClose={() => setOpen(false)}
        >
          <RoomProfile close={() => setOpen(false)} />
        </Modal>
      ) : null}
    </>
  );
}

export function RoomProfile({
  roomId,
  target,
  close,
  card = null,
  setCard = ignorePress,
  openDream = ignorePress,
}: Props) {
  const token = useSessionStore(s => s.token);
  const uid = useSessionStore(s => s.userId);
  const insets = useSafeAreaInsets();
  const profile = useQuery({
    queryKey: ['roomProfile', uid, roomId, target],
    queryFn: () =>
      requestJson<Profile>(
        roomId
          ? '/rooms/' + encodeURIComponent(roomId) + '/profiles/' + target
          : '/profiles/me',
        { token },
      ),
    retry: false,
    gcTime: 0,
  });
  return (
    <KeyboardPage>
      <View
        style={[
          styles.page,
          { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 },
        ]}
      >
        <View style={styles.row}>
          <Text style={styles.heading}>
            {fitText(roomId ? '꿈방 프로필' : '내 꿈방 프로필')}
          </Text>
          <Pressable
            accessibilityRole="button"
            style={styles.close}
            onPress={close}
          >
            <Text style={styles.label}>닫기</Text>
          </Pressable>
        </View>
        {profile.isError ? (
          <Pressable style={styles.action} onPress={() => profile.refetch()}>
            <Text style={styles.label}>프로필을 볼 수 없어요. 다시 시도</Text>
          </Pressable>
        ) : !profile.data ? (
          <ActivityIndicator color={colors.primary} />
        ) : roomId ? (
          <PublicProfile profile={profile.data} setCard={setCard} />
        ) : (
          <Editor profile={profile.data} close={close} />
        )}
      </View>
      {roomId ? (
        <EnlargedCard card={card} setCard={setCard} openDream={openDream} />
      ) : null}
    </KeyboardPage>
  );
}

function EnlargedCard({ card, setCard, openDream }: Required<Enlarged>) {
  const token = useSessionStore(s => s.token);
  const uid = useSessionStore(s => s.userId);
  const { width } = useWindowDimensions();
  const size = Math.min(340, width - 32);
  const clear = useCallback(() => setCard(null), [setCard]);
  const slide = useCardSlide(card, clear);
  // Featured cards are public only as a front. The rest arrives if this person
  // may open the card anyway: they gave it, received it or share its room.
  const dream = useQuery({
    queryKey: ['dreams', card?.id, 'featured', uid],
    queryFn: () => fetchDream(card!.id, token),
    enabled: Boolean(card),
    retry: false,
  });
  if (!card) return null;
  return (
    <Pressable
      accessibilityLabel="카드 닫기"
      style={styles.backdrop}
      onPress={slide.dismiss}
    >
      <Animated.View
        style={[styles.enlarged, slide.style]}
        {...slide.panHandlers}
      >
        {dream.data ? (
          <DreamCard
            disableFlip
            dream={dream.data}
            loadFullImageProgressively
            onPress={() => slide.leave(() => openDream(dream.data))}
            width={size}
          />
        ) : dream.isPending ? (
          <LoadingDreamCard width={size} />
        ) : (
          <>
            <Front card={card} width={size} large />
            <Text style={styles.hint}>
              {fitText('편지는 함께 받은 사람만 볼 수 있어요')}
            </Text>
          </>
        )}
      </Animated.View>
    </Pressable>
  );
}

function PublicProfile({
  profile,
  setCard,
}: {
  profile: Profile;
  setCard: (card: FeaturedCard) => void;
}) {
  const { width } = useWindowDimensions();
  return (
    <ScrollView contentContainerStyle={styles.stack}>
      <ProfileAvatar
        value={profile.profileImageUrl}
        name={profile.nickname}
        size={72}
      />
      <View style={styles.row}>
        <Text style={styles.heading}>{fitText(profile.nickname)}</Text>
        {profile.hasPass ? <PassBadge compact /> : null}
      </View>
      {profile.bio ? (
        <Text style={styles.body}>{fitText(profile.bio)}</Text>
      ) : null}
      <Text style={styles.label}>{fitText('대표 꿈카드')}</Text>
      {!profile.cards.length ? (
        <Text style={styles.body}>
          {fitText('아직 전시한 꿈카드가 없어요.')}
        </Text>
      ) : null}
      <View style={styles.row}>
        {profile.cards.map(card => (
          <Pressable
            key={card.id}
            accessibilityRole="button"
            accessibilityLabel={(card.title || '꿈카드') + ' 크게 보기'}
            onPress={() => setCard(card)}
          >
            <Front card={card} width={Math.min(116, (width - 80) / 3)} />
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

function Front({
  card,
  width,
  large,
}: {
  card: FeaturedCard;
  width: number;
  large?: boolean;
}) {
  const theme = CARD_COLOR_THEMES[card.design.cardColor];
  const uri = card.thumbnailUrl ?? card.imageUrl;
  return (
    <DreamCardFrame
      lite
      compact
      frame={card.design.cardFrame}
      style={{ width }}
      height={Math.round(width / DREAM_CARD_ASPECT_RATIO)}
      backgroundColor={theme.card}
      textureColor={theme.image}
      borderColor={theme.line}
    >
      {uri ? (
        <View style={styles.image}>
          <Image style={styles.fill} source={{ uri }} />
          {/* Covers the small picture once the full one has downloaded. */}
          {large && card.imageUrl ? (
            <Image style={styles.fill} source={{ uri: card.imageUrl }} />
          ) : null}
        </View>
      ) : null}
      <Text numberOfLines={2} style={[styles.cardTitle, { color: theme.text }]}>
        {card.title || '꿈카드'}
      </Text>
    </DreamCardFrame>
  );
}

const ignorePress = () => {};

function Editor({ profile, close }: { profile: Profile; close: () => void }) {
  const token = useSessionStore(s => s.token);
  const [bio, setBio] = useState(profile.bio);
  const [ids, setIds] = useState(profile.cards.map(card => card.id));
  const [saving, setSaving] = useState(false);
  const choices = useCollection('showcase', true);
  const cards = choices.data?.pages.flat() ?? [];
  // Older picks have no card to tap until their page loads.
  const unlisted = choices.data
    ? ids.filter(id => !cards.some(card => card.id === id))
    : [];
  const { columns, cardWidth } = useArchiveGrid();
  function toggle(id: string) {
    if (ids.includes(id)) setIds(ids.filter(x => x !== id));
    else if (ids.length < 3) setIds([...ids, id]);
    else
      Alert.alert(
        '최대 3장까지 전시할 수 있어요',
        '선택한 카드를 한 장 해제해 주세요.',
      );
  }
  async function save() {
    setSaving(true);
    try {
      await requestJson('/profiles/me', {
        method: 'PUT',
        token,
        timeoutMs: 15000,
        body: JSON.stringify({ bio, dreamIds: ids }),
      });
      close();
    } catch {
      Alert.alert(
        '저장하지 못했어요',
        '연결과 선택한 카드의 공개 가능 여부를 확인해 주세요.',
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <FlatList
        key={columns}
        numColumns={columns}
        columnWrapperStyle={archiveGridStyles.row}
        style={styles.grid}
        contentContainerStyle={archiveGridStyles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        data={cards}
        extraData={ids}
        keyExtractor={item => item.id}
        ListHeaderComponent={
          <View style={styles.form}>
            <Text style={styles.body}>
              같은 꿈방 멤버에게 한 줄 소개와 선택한 카드의 그림, 공개 제목이
              보여요. 편지와 받는 사람 정보는 제외돼요.
            </Text>
            <TextInput
              editable={!saving}
              style={styles.input}
              value={bio}
              accessibilityLabel="한 줄 소개"
              placeholder="한 줄 소개 (60자)"
              maxLength={60}
              onChangeText={setBio}
            />
            <Text style={styles.label}>대표 꿈카드 {ids.length} / 3</Text>
            {unlisted.map(id => (
              <Pressable
                key={id}
                accessibilityRole="button"
                style={styles.action}
                onPress={() => toggle(id)}
              >
                <Text style={styles.label}>
                  {(profile.cards.find(c => c.id === id)?.title || '꿈카드') +
                    ' · 해제'}
                </Text>
              </Pressable>
            ))}
            <Text style={styles.label}>보낸 꿈에서 선택</Text>
          </View>
        }
        ListEmptyComponent={
          choices.isLoading ? (
            <ActivityIndicator />
          ) : choices.isError ? null : (
            <Text style={styles.body}>전시할 수 있는 카드가 없어요.</Text>
          )
        }
        ListFooterComponent={
          choices.isError ? (
            <Pressable style={styles.action} onPress={() => choices.refetch()}>
              <Text style={styles.label}>다시 불러오기</Text>
            </Pressable>
          ) : null
        }
        onEndReached={() => {
          if (choices.hasNextPage && !choices.isFetching)
            choices.fetchNextPage({ cancelRefetch: false });
        }}
        renderItem={({ item }) => {
          const checked = ids.includes(item.id);
          return (
            <Pressable
              disabled={saving}
              accessibilityRole="checkbox"
              accessibilityLabel={item.title || '꿈카드'}
              accessibilityState={{ checked, disabled: saving }}
              style={({ pressed }) => pressed && interactionStyles.pressedSoft}
              onPress={() => toggle(item.id)}
            >
              {/* The whole cell is the checkbox, so the card takes no touches. */}
              <View
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <DreamArchivePreview
                  dream={item}
                  width={cardWidth}
                  onPress={ignorePress}
                />
              </View>
              {checked ? (
                <View pointerEvents="none" style={styles.picked} />
              ) : null}
            </Pressable>
          );
        }}
      />
      <Pressable
        disabled={saving}
        style={styles.action}
        accessibilityRole="button"
        onPress={save}
      >
        <Text style={styles.label}>
          {saving
            ? '저장 중…'
            : ids.length || bio.trim()
            ? '선택한 내용 공개하기'
            : '비공개로 저장'}
        </Text>
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: 20,
    gap: 14,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stack: { alignItems: 'center', gap: 16, paddingVertical: 12 },
  form: { gap: 12, paddingBottom: 12 },
  close: {
    minHeight: 48,
    minWidth: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  heading: {
    ...handwritingFont('700'),
    fontSize: 21,
    color: colors.textPrimary,
    flexShrink: 1,
  },
  label: {
    ...handwritingFont('700'),
    fontSize: 16,
    color: colors.textPrimary,
  },
  body: {
    ...handwritingFont('600'),
    fontSize: 15,
    lineHeight: 23,
    color: colors.textSecondary,
  },
  cardTitle: handwritingFont('700'),
  input: {
    ...handwritingFont('600'),
    fontSize: 15,
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: 14,
    paddingHorizontal: 12,
    minHeight: 48,
    color: colors.textPrimary,
  },
  action: {
    padding: 13,
    minHeight: 48,
    borderRadius: 16,
    backgroundColor: colors.lavenderTint,
    justifyContent: 'center',
    alignItems: 'center',
  },
  grid: { ...archiveGridStyles.list, flex: 1 },
  picked: {
    position: 'absolute',
    top: -3,
    right: -3,
    bottom: -3,
    left: -3,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: 11,
    boxShadow: '0 2px 18px 3px rgba(139, 123, 200, 0.5)',
  },
  image: { flex: 1, width: '100%', borderRadius: 8, overflow: 'hidden' },
  fill: StyleSheet.absoluteFill,
  backdrop: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(40, 35, 63, 0.38)',
  },
  enlarged: { alignItems: 'center', gap: 14 },
  hint: { ...handwritingFont('700'), fontSize: 16, color: '#FFFFFF' },
});
