import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  FlatList,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { colors } from '../theme';
import { MediaFile } from '../types';
import { MediaRepository } from '../database/repositories/mediaRepository';
import { parseFilename } from '../services/recognition/RulesEngine';
import { syncMetadata } from '../services/metadata/MetadataSync';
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
} from '../utils/media';

const formatRuntime = (ms: number | null | undefined): string => {
  if (!ms || ms <= 0) {
    return '';
  }
  const totalMinutes = Math.round(ms / 60000);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
};

export const DetailScreen = ({ route, navigation }: any) => {
  const initialFile: any = route.params.file;

  // `row` is the freshest copy of this file from the database
  // (posters, descriptions and screenshots arrive in the background)
  const [row, setRow] = useState<any>(initialFile);
  const [episodes, setEpisodes] = useState<any[]>([]);
  const [progressList, setProgressList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);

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

  const playFile = (target: any) => {
    navigation.navigate('Player', { file: target });
  };

  // Which file does the big Play button start?
  // The most recently watched unfinished one, otherwise the first episode.
  const pool: any[] = isShow ? episodes : [row];
  let playTarget: any = pool[0] || row;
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

  const playLabel = `▶ ${hasProgress ? 'Resume' : 'Play'}${isShow ? ' ' + episodeTag(playTarget.filename) : ''}`;

  const poster = getPosterUrl(row);
  const heroThumb = getThumbUri(row);
  const overview = getOverview(row);
  const rating = getRating(row);
  const runtime = formatRuntime(row.durationMs ?? row.duration_ms);

  const deleteMovie = () => {
    confirmDeleteMedia(row, cleanTitle, () => navigation.goBack());
  };

  const deleteEpisode = (ep: any) => {
    confirmDeleteMedia(ep, `${episodeTag(ep.filename)}`, () => load());
  };

  const renderEpisode = ({ item }: { item: MediaFile }) => {
    const prog = progressList.find((p) => p.file_id === item.id);
    const progPercent =
      prog && prog.duration_ms > 0 ? Math.min(100, (prog.position_ms / prog.duration_ms) * 100) : 0;
    const thumb = getThumbUri(item);
    const epTitle = getEpisodeTitle(item);
    const epOverview = getEpisodeOverview(item);

    return (
      <View style={styles.episodeRow}>
        <TouchableOpacity style={styles.episodeMain} onPress={() => playFile(item)} activeOpacity={0.7}>
          <View style={styles.episodeThumb}>
            {thumb ? (
              <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} resizeMode="cover" />
            ) : null}
            <View style={styles.playDot}>
              <Text style={{ color: '#fff', fontSize: 14 }}>▶</Text>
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
            <Text style={styles.episodeTitle} numberOfLines={1}>
              {episodeTag(item.filename)}
              {epTitle ? ` • ${epTitle}` : ''}
            </Text>
            <Text style={styles.episodeOverview} numberOfLines={2}>
              {epOverview || item.filename}
            </Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity style={styles.trashBtn} onPress={() => deleteEpisode(item)}>
          <Text style={{ fontSize: 18 }}>🗑</Text>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.heroSection}>
        {loading ? (
          <ActivityIndicator size="large" color={colors.accent} />
        ) : poster ? (
          <Image source={{ uri: poster }} style={styles.posterImage} />
        ) : heroThumb ? (
          <Image source={{ uri: heroThumb }} style={styles.posterImage} />
        ) : (
          <View style={styles.fallbackPoster}>
            <Text style={styles.fallbackText}>{row.category?.substring(0, 1)}</Text>
          </View>
        )}

        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Text style={{ color: '#fff', fontSize: 24 }}>←</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.content}>
        <Text style={styles.title}>{cleanTitle}</Text>
        <View style={styles.metaRow}>
          <Text style={styles.metaText}>{row.category}</Text>
          {parsed.year ? <Text style={styles.metaText}> • {parsed.year}</Text> : null}
          {runtime && !isShow ? <Text style={styles.metaText}> • {runtime}</Text> : null}
          {isShow && episodes.length > 0 ? (
            <Text style={styles.metaText}> • {episodes.length} episode{episodes.length === 1 ? '' : 's'}</Text>
          ) : null}
          {rating ? <Text style={[styles.metaText, { color: colors.accent }]}> • ★ {rating.toFixed(1)}</Text> : null}
        </View>

        <TouchableOpacity style={styles.playButton} onPress={() => playFile(playTarget)}>
          <Text style={styles.playButtonText}>{playLabel}</Text>
        </TouchableOpacity>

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
          <TouchableOpacity style={styles.deleteButton} onPress={deleteMovie}>
            <Text style={{ color: colors.danger, fontWeight: 'bold' }}>🗑  Delete</Text>
          </TouchableOpacity>
        )}

        {isShow && (
          <View style={styles.episodeSection}>
            <Text style={styles.sectionTitle}>Episodes ({episodes.length})</Text>
            {loading ? (
              <ActivityIndicator color={colors.accent} />
            ) : (
              <FlatList
                data={episodes}
                keyExtractor={(item) => item.id.toString()}
                renderItem={renderEpisode}
                scrollEnabled={false}
              />
            )}
          </View>
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  heroSection: { width: '100%', height: 400, backgroundColor: '#1a1a1f', justifyContent: 'center', alignItems: 'center' },
  posterImage: { width: '100%', height: '100%', resizeMode: 'cover' },
  fallbackPoster: { width: '100%', height: '100%', justifyContent: 'center', alignItems: 'center', backgroundColor: '#2b2b36' },
  fallbackText: { fontSize: 100, color: colors.textMuted, fontWeight: '900' },
  backBtn: { position: 'absolute', top: 50, left: 20, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center' },
  content: { padding: 20 },
  title: { color: colors.textPrimary, fontSize: 32, fontWeight: '900', marginBottom: 8 },
  metaRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap' },
  metaText: { color: colors.textSecondary, fontSize: 14 },
  playButton: { backgroundColor: colors.accent, paddingVertical: 16, borderRadius: 8, alignItems: 'center', marginBottom: 20 },
  playButtonText: { color: colors.background, fontSize: 18, fontWeight: 'bold' },
  description: { color: colors.textSecondary, fontSize: 14, lineHeight: 21 },
  moreText: { color: colors.accent, fontSize: 13, marginTop: 6, marginBottom: 20 },
  fileName: { color: colors.textMuted, fontSize: 13, lineHeight: 20, marginBottom: 20 },
  deleteButton: { borderWidth: 1, borderColor: colors.danger, paddingVertical: 12, borderRadius: 8, alignItems: 'center', marginBottom: 24 },

  episodeSection: { marginTop: 8 },
  sectionTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: 'bold', marginBottom: 16 },
  episodeRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14, backgroundColor: colors.surface, borderRadius: 8 },
  episodeMain: { flex: 1, flexDirection: 'row', alignItems: 'center', padding: 10 },
  episodeThumb: { width: 128, height: 72, backgroundColor: '#2b2b36', borderRadius: 6, marginRight: 12, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  playDot: { width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', alignItems: 'center' },
  episodeTitle: { color: colors.textPrimary, fontWeight: 'bold', fontSize: 15 },
  episodeOverview: { color: colors.textSecondary, marginTop: 4, fontSize: 12, lineHeight: 17 },
  trashBtn: { paddingHorizontal: 14, paddingVertical: 20 },
});
