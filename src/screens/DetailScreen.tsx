import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  TouchableOpacity,
  Animated,
  FlatList,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { colors } from '../theme';
import { MediaFile } from '../types';
import { MediaRepository } from '../database/repositories/mediaRepository';
import { parseFilename } from '../services/recognition/RulesEngine';
import { syncMetadata } from '../services/metadata/MetadataSync';
import { applyManualMatch } from '../services/metadata/ManualMatch';
import { confirmDeleteMedia } from '../services/library/deleteMedia';
import {
  displayTitle,
  episodeTag,
  getPosterUrl,
  getThumbUri,
  getOverview,
  getEpisodeTitle,
  getEpisodeOverview,
  getRating,
  isShow as isShowItem,
  titleKey,
} from '../utils/media';
import { Icon } from '../components/Icon';
import { FilmLoader } from '../components/FilmLoader';
import { FadeInUp, PressableScale } from '../components/Motion';
import { MatchFixer } from '../components/MatchFixer';

const CATEGORIES = ['Movie', 'Series', 'Anime', 'Documentary'];

const formatRuntime = (ms: number | null | undefined): string => {
  if (!ms || ms <= 0) {
    return '';
  }
  const totalMinutes = Math.round(ms / 60000);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
};

const seasonOf = (f: any) => parseFilename(f.filename).seasonNumber;

export const DetailScreen = ({ route, navigation }: any) => {
  const initialFile: any = route.params.file;
  const { width } = useWindowDimensions();
  const isWide = width >= 900;
  const heroHeight = isWide ? 300 : 400;

  // `row` is the freshest copy of this file from the database
  // (posters, descriptions and screenshots arrive in the background)
  const [row, setRow] = useState<any>(initialFile);
  const [episodes, setEpisodes] = useState<any[]>([]);
  const [progressList, setProgressList] = useState<any[]>([]);
  const [watchedIds, setWatchedIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [isFav, setIsFav] = useState(false);
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);
  const [matchOpen, setMatchOpen] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState<number | null>(null);

  const scrollY = useRef(new Animated.Value(0)).current;
  const heartScale = useRef(new Animated.Value(1)).current;

  const parsed = parseFilename(row.filename);
  const cleanTitle = displayTitle(row);
  const isShow = isShowItem(row);

  const load = useCallback(async () => {
    try {
      const fresh = await MediaRepository.getFileById(initialFile.id);
      if (!fresh) {
        navigation.goBack();
        return;
      }
      setRow(fresh);

      setProgressList(await MediaRepository.getAllProgress());
      const watchedRows = await MediaRepository.getWatchedRows();
      setWatchedIds(new Set(watchedRows.map((r) => r.file_id)));
      const favKeys = await MediaRepository.getFavouriteKeys();
      setIsFav(favKeys.includes(titleKey(fresh)));

      if (isShowItem(fresh)) {
        const title = displayTitle(fresh).toLowerCase();
        const all = await MediaRepository.getAllFiles();
        const related = all
          .filter((f: any) => f.category === fresh.category && displayTitle(f).toLowerCase() === title)
          .sort((a: any, b: any) => {
            const pA = parseFilename(a.filename);
            const pB = parseFilename(b.filename);
            if (pA.seasonNumber !== pB.seasonNumber) {
              return pA.seasonNumber - pB.seasonNumber;
            }
            return pA.episodeNumber - pB.episodeNumber;
          });
        setEpisodes(related);

        if (related.length === 0) {
          navigation.goBack();
        }
      } else {
        setEpisodes([]);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [initialFile.id, navigation]);

  // Reload every time we come back to this screen (e.g. after watching)
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Make sure poster + description + episode names exist, then refresh
  useEffect(() => {
    syncMetadata().then(load);
  }, [load]);

  const toggleFavourite = async () => {
    const next = !isFav;
    setIsFav(next);
    Animated.sequence([
      Animated.timing(heartScale, { toValue: 1.4, duration: 120, useNativeDriver: true }),
      Animated.spring(heartScale, { toValue: 1, useNativeDriver: true, bounciness: 12 }),
    ]).start();
    try {
      await MediaRepository.setFavourite(titleKey(row), next);
    } catch (e) {
      console.error(e);
      setIsFav(!next);
    }
  };

  const toggleWatched = async (fileId: number) => {
    const next = !watchedIds.has(fileId);
    const copy = new Set(watchedIds);
    if (next) {
      copy.add(fileId);
    } else {
      copy.delete(fileId);
    }
    setWatchedIds(copy);
    try {
      await MediaRepository.setWatched(fileId, next);
    } catch (e) {
      console.error(e);
      load();
    }
  };

  const changeCategory = async (category: string) => {
    const targets = isShow ? episodes : [row];
    try {
      await Promise.all(targets.map((f: any) => MediaRepository.setCategory(f.id, category)));
    } catch (e) {
      console.error(e);
    }
    setShowCategoryPicker(false);
    load();
  };

  const pool: any[] = isShow ? episodes : [row];

  const pickMatch = async (result: any) => {
    setMatchOpen(false);
    setLoading(true);
    try {
      await applyManualMatch(pool, result);
      await load();
      syncMetadata().then(load);
    } catch (e) {
      console.error(e);
      setLoading(false);
    }
  };

  const playFile = (target: any) => {
    navigation.navigate('Player', { file: target });
  };

  // Which file does the big Play button start?
  // 1. the most recently watched unfinished one, 2. the first unwatched episode, 3. the first one
  let playTarget: any = pool.find((e) => !watchedIds.has(e.id)) || pool[0] || row;
  let hasProgress = false;

  const candidates = progressList
    .filter((p) => pool.some((e) => e.id === p.file_id))
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));

  if (candidates.length > 0) {
    const found = pool.find((e) => e.id === candidates[0].file_id);
    if (found) {
      playTarget = found;
      hasProgress = true;
    }
  }

  const playLabel = `${hasProgress ? 'Resume' : 'Play'}${isShow ? ' ' + episodeTag(playTarget.filename) : ''}`;

  // Season tabs
  const seasons: number[] = Array.from(new Set<number>(episodes.map(seasonOf))).sort((a: number, b: number) => a - b);
  const activeSeason = selectedSeason !== null && seasons.includes(selectedSeason) ? selectedSeason : seasonOf(playTarget);
  const visibleEpisodes = seasons.length > 1 ? episodes.filter((e) => seasonOf(e) === activeSeason) : episodes;
  const watchedCount = episodes.filter((e) => watchedIds.has(e.id)).length;

  const poster = getPosterUrl(row);
  const heroThumb = getThumbUri(row);
  const overview = getOverview(row);
  const rating = getRating(row);
  const runtime = formatRuntime(row.durationMs ?? row.duration_ms);
  const movieWatched = watchedIds.has(row.id);

  const deleteMovie = () => {
    confirmDeleteMedia(row, cleanTitle, () => navigation.goBack());
  };

  const deleteEpisode = (ep: any) => {
    confirmDeleteMedia(ep, `${episodeTag(ep.filename)}`, () => load());
  };

  const renderEpisode = ({ item, index }: { item: MediaFile; index: number }) => {
    const prog = progressList.find((p) => p.file_id === item.id);
    const progPercent =
      prog && prog.duration_ms > 0 ? Math.min(100, (prog.position_ms / prog.duration_ms) * 100) : 0;
    const thumb = getThumbUri(item);
    const epTitle = getEpisodeTitle(item);
    const epOverview = getEpisodeOverview(item);
    const watched = watchedIds.has(item.id);

    return (
      <FadeInUp delay={Math.min(index, 8) * 50} style={styles.episodeRow}>
        <TouchableOpacity style={styles.episodeMain} onPress={() => playFile(item)} activeOpacity={0.7}>
          <View style={styles.episodeThumb}>
            {thumb ? (
              <Image
                source={{ uri: thumb }}
                style={[StyleSheet.absoluteFill, watched && { opacity: 0.45 }]}
                resizeMode="cover"
              />
            ) : null}
            <View style={styles.playDot}>
              <Icon name={watched ? 'check' : 'play'} size={16} />
            </View>
            {progPercent > 0 && (
              <View
                style={{
                  position: 'absolute',
                  bottom: 0,
                  left: 0,
                  height: 4,
                  width: `${progPercent}%`,
                  backgroundColor: colors.accent,
                }}
              />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.episodeTitle, watched && { color: colors.textMuted }]} numberOfLines={1}>
              {episodeTag(item.filename)}
              {epTitle ? ` • ${epTitle}` : ''}
            </Text>
            <Text style={styles.episodeOverview} numberOfLines={2}>
              {epOverview || item.filename}
            </Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity style={styles.iconSide} onPress={() => toggleWatched(item.id)}>
          <Icon name={watched ? 'checkCircle' : 'check'} size={22} color={watched ? colors.accent : colors.textMuted} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.iconSide} onPress={() => deleteEpisode(item)}>
          <Icon name="trash" size={20} color={colors.textSecondary} />
        </TouchableOpacity>
      </FadeInUp>
    );
  };

  // The picture moves slower than the page (parallax) and grows when you pull down
  const heroTranslate = scrollY.interpolate({
    inputRange: [-heroHeight, 0, heroHeight],
    outputRange: [-heroHeight / 2, 0, heroHeight * 0.4],
    extrapolate: 'clamp',
  });
  const heroScale = scrollY.interpolate({
    inputRange: [-heroHeight, 0],
    outputRange: [2, 1],
    extrapolate: 'clamp',
  });

  const heroUri = poster || heroThumb;

  return (
    <Animated.ScrollView
      style={styles.container}
      scrollEventThrottle={16}
      onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
    >
      <View style={[styles.heroSection, { height: heroHeight }]}>
        {loading ? (
          <FilmLoader size={44} />
        ) : heroUri ? (
          <Animated.Image
            source={{ uri: heroUri }}
            style={[styles.posterImage, { transform: [{ translateY: heroTranslate }, { scale: heroScale }] }]}
          />
        ) : (
          <View style={styles.fallbackPoster}>
            <Text style={styles.fallbackText}>{row.category?.substring(0, 1)}</Text>
          </View>
        )}

        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Icon name="back" size={24} />
        </TouchableOpacity>

        <Animated.View style={[styles.heartWrap, { transform: [{ scale: heartScale }] }]}>
          <TouchableOpacity style={styles.heartBtn} onPress={toggleFavourite}>
            <Icon name={isFav ? 'heart' : 'heartOutline'} size={24} color={isFav ? '#E5484D' : '#FFFFFF'} />
          </TouchableOpacity>
        </Animated.View>
      </View>

      <View style={[styles.content, isWide && styles.contentWide]}>
        <FadeInUp>
          <Text style={styles.title}>{cleanTitle}</Text>
          <View style={styles.metaRow}>
            <Text style={styles.metaText}>{row.category}</Text>
            {parsed.year ? <Text style={styles.metaText}> • {parsed.year}</Text> : null}
            {runtime && !isShow ? <Text style={styles.metaText}> • {runtime}</Text> : null}
            {isShow && episodes.length > 0 ? (
              <Text style={styles.metaText}>
                {' '}• {watchedCount}/{episodes.length} watched
              </Text>
            ) : null}
            {rating ? <Text style={[styles.metaText, { color: colors.accent }]}> • ★ {rating.toFixed(1)}</Text> : null}
          </View>

          <View style={styles.fixRow}>
            <TouchableOpacity style={styles.fixBtn} onPress={() => setMatchOpen(true)}>
              <Icon name="edit" size={14} color={colors.textMuted} />
              <Text style={styles.fixText}>Wrong match?</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.fixBtn} onPress={() => setShowCategoryPicker(!showCategoryPicker)}>
              <Text style={styles.fixText}>Wrong category?</Text>
            </TouchableOpacity>
          </View>
          {showCategoryPicker && (
            <View style={styles.categoryRow}>
              {CATEGORIES.map((c) => (
                <TouchableOpacity
                  key={c}
                  style={[styles.categoryChip, row.category === c && styles.categoryChipActive]}
                  onPress={() => changeCategory(c)}
                >
                  <Text style={{ color: row.category === c ? colors.background : colors.textPrimary, fontSize: 12 }}>{c}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </FadeInUp>

        <FadeInUp delay={100}>
          <PressableScale onPress={() => playFile(playTarget)} style={styles.playButton} scaleTo={0.97}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Icon name="play" size={22} color={colors.background} />
              <Text style={styles.playButtonText}>{playLabel}</Text>
            </View>
          </PressableScale>
        </FadeInUp>

        <FadeInUp delay={180}>
          {overview ? (
            <TouchableOpacity activeOpacity={0.8} onPress={() => setExpanded(!expanded)}>
              <Text style={styles.description} numberOfLines={expanded ? undefined : 4}>
                {overview}
              </Text>
              <Text style={styles.moreText}>{expanded ? 'Show less' : 'Show more'}</Text>
            </TouchableOpacity>
          ) : (
            !isShow && (
              <Text style={styles.fileName} numberOfLines={2}>
                {row.filename}
              </Text>
            )
          )}

          {!isShow && (
            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 24 }}>
              <TouchableOpacity style={styles.actionButton} onPress={() => toggleWatched(row.id)}>
                <Icon name={movieWatched ? 'checkCircle' : 'check'} size={20} color={movieWatched ? colors.accent : colors.textSecondary} />
                <Text style={styles.actionText}>{movieWatched ? 'Watched' : 'Mark watched'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.actionButton, { borderColor: colors.danger }]} onPress={deleteMovie}>
                <Icon name="trash" size={20} color={colors.danger} />
              </TouchableOpacity>
            </View>
          )}
        </FadeInUp>

        {isShow && (
          <View style={styles.episodeSection}>
            <Text style={styles.sectionTitle}>Episodes ({episodes.length})</Text>

            {seasons.length > 1 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
                {seasons.map((s) => (
                  <TouchableOpacity
                    key={s}
                    style={[styles.seasonChip, s === activeSeason && styles.seasonChipActive]}
                    onPress={() => setSelectedSeason(s)}
                  >
                    <Text style={{ color: s === activeSeason ? colors.background : colors.textPrimary, fontWeight: 'bold', fontSize: 13 }}>
                      Season {s}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            {loading ? (
              <FilmLoader size={36} />
            ) : (
              <FlatList
                data={visibleEpisodes}
                keyExtractor={(item) => item.id.toString()}
                renderItem={renderEpisode}
                scrollEnabled={false}
              />
            )}
          </View>
        )}
      </View>

      <MatchFixer
        visible={matchOpen}
        initialQuery={cleanTitle}
        onClose={() => setMatchOpen(false)}
        onPick={pickMatch}
      />
    </Animated.ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  heroSection: { width: '100%', backgroundColor: '#1a1a1f', justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  posterImage: { width: '100%', height: '100%', resizeMode: 'cover' },
  fallbackPoster: { width: '100%', height: '100%', justifyContent: 'center', alignItems: 'center', backgroundColor: '#2b2b36' },
  fallbackText: { fontSize: 100, color: colors.textMuted, fontWeight: '900' },
  backBtn: { position: 'absolute', top: 50, left: 20, width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center' },
  heartWrap: { position: 'absolute', top: 50, right: 20 },
  heartBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center' },
  content: { padding: 20 },
  contentWide: { maxWidth: 900, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 32, fontWeight: '900', marginBottom: 8 },
  metaRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' },
  metaText: { color: colors.textSecondary, fontSize: 14 },
  fixRow: { flexDirection: 'row', gap: 18, marginBottom: 12 },
  fixBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  fixText: { color: colors.textMuted, fontSize: 12, textDecorationLine: 'underline' },
  categoryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  categoryChip: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  categoryChipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  playButton: { backgroundColor: colors.accent, paddingVertical: 16, borderRadius: 8, alignItems: 'center', marginTop: 8, marginBottom: 20 },
  playButtonText: { color: colors.background, fontSize: 18, fontWeight: 'bold', marginLeft: 8 },
  description: { color: colors.textSecondary, fontSize: 14, lineHeight: 21 },
  moreText: { color: colors.accent, fontSize: 13, marginTop: 6, marginBottom: 20 },
  fileName: { color: colors.textMuted, fontSize: 13, lineHeight: 20, marginBottom: 20 },
  actionButton: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.border, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 8 },
  actionText: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },

  episodeSection: { marginTop: 8 },
  sectionTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: 'bold', marginBottom: 14 },
  seasonChip: { borderWidth: 1, borderColor: colors.border, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 8, marginRight: 8 },
  seasonChipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  episodeRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14, backgroundColor: colors.surface, borderRadius: 8 },
  episodeMain: { flex: 1, flexDirection: 'row', alignItems: 'center', padding: 10 },
  episodeThumb: { width: 128, height: 72, backgroundColor: '#2b2b36', borderRadius: 6, marginRight: 12, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  playDot: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', alignItems: 'center' },
  episodeTitle: { color: colors.textPrimary, fontWeight: 'bold', fontSize: 15 },
  episodeOverview: { color: colors.textSecondary, marginTop: 4, fontSize: 12, lineHeight: 17 },
  iconSide: { paddingHorizontal: 10, paddingVertical: 20 },
});
