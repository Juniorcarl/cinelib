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
import { fetchMoviePoster } from '../services/metadata/TMDBService';
import { MediaRepository } from '../database/repositories/mediaRepository';
import { parseFilename } from '../services/recognition/RulesEngine';
import { db } from '../database';

const formatRuntime = (ms: number | null | undefined): string => {
  if (!ms || ms <= 0) {
    return '';
  }
  const totalMinutes = Math.round(ms / 60000);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
};

const episodeTag = (filename: string): string => {
  const p = parseFilename(filename);
  return `S${p.seasonNumber.toString().padStart(2, '0')}E${p.episodeNumber.toString().padStart(2, '0')}`;
};

export const DetailScreen = ({ route, navigation }: any) => {
  const file: any = route.params.file;

  const parsed = parseFilename(file.filename);
  const cleanTitle = parsed.title || file.filename.replace(/\.[^/.]+$/, '');
  const isShow = file.category === 'Series' || file.category === 'Anime';

  // The database returns snake_case columns, so check both spellings
  const initialPoster: string | null = file.posterUrl || file.poster_url || null;
  const [poster, setPoster] = useState<string | null>(initialPoster);
  const [loadingPoster, setLoadingPoster] = useState(!initialPoster);
  const [episodes, setEpisodes] = useState<MediaFile[]>([]);
  const [loadingEpisodes, setLoadingEpisodes] = useState(isShow);
  const [progressList, setProgressList] = useState<any[]>([]);

  // 1. Poster (only if we don't have one yet). Never leaves the spinner hanging.
  useEffect(() => {
    if (initialPoster || !cleanTitle) {
      setLoadingPoster(false);
      return;
    }

    let cancelled = false;
    fetchMoviePoster(cleanTitle, parsed.year)
      .then(async (url) => {
        if (cancelled || !url) {
          return;
        }
        setPoster(url);
        await MediaRepository.updatePoster(file.id, url);
      })
      .catch((e) => console.warn('Poster fetch failed', e))
      .finally(() => {
        if (!cancelled) {
          setLoadingPoster(false);
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id]);

  // 2. Episodes + progress, reloaded every time this screen comes back into focus
  //    (so progress updates after you watch something)
  useFocusEffect(
    useCallback(() => {
      let active = true;

      (async () => {
        try {
          const res = await db.execute(
            'SELECT file_id, position_ms, duration_ms, updated_at FROM progress WHERE position_ms > 0',
          );
          if (active) {
            setProgressList((res.rows as any) || []);
          }

          if (isShow) {
            const allFiles = await MediaRepository.getAllFiles();
            const related = allFiles.filter((f) => {
              if (f.category !== file.category) {
                return false;
              }
              return parseFilename(f.filename).title.toLowerCase() === cleanTitle.toLowerCase();
            });

            related.sort((a, b) => {
              const pA = parseFilename(a.filename);
              const pB = parseFilename(b.filename);
              if (pA.seasonNumber !== pB.seasonNumber) {
                return pA.seasonNumber - pB.seasonNumber;
              }
              return pA.episodeNumber - pB.episodeNumber;
            });

            if (active) {
              setEpisodes(related);
            }
          }
        } catch (e) {
          console.error(e);
        } finally {
          if (active) {
            setLoadingEpisodes(false);
          }
        }
      })();

      return () => {
        active = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [file.id]),
  );

  const playFile = (target: any) => {
    navigation.navigate('Player', { file: target });
  };

  // Which file does the big Play button start?
  // The most recently watched unfinished one, otherwise the first episode.
  const pool: any[] = isShow ? episodes : [file];
  let playTarget: any = pool[0] || file;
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

  const runtime = formatRuntime(file.durationMs ?? file.duration_ms);

  const renderEpisode = ({ item }: { item: MediaFile }) => {
    const prog = progressList.find((p) => p.file_id === item.id);
    const progPercent =
      prog && prog.duration_ms > 0 ? Math.min(100, (prog.position_ms / prog.duration_ms) * 100) : 0;

    return (
      <TouchableOpacity style={styles.episodeRow} onPress={() => playFile(item)}>
        <View style={styles.episodeThumb}>
          <Text style={{ color: '#fff', fontSize: 20 }}>▶</Text>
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
          <Text style={{ color: colors.textPrimary, fontWeight: 'bold', fontSize: 16 }}>
            {episodeTag(item.filename)}
          </Text>
          <Text style={{ color: colors.textSecondary, marginTop: 4 }} numberOfLines={1}>
            {item.filename}
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.heroSection}>
        {loadingPoster ? (
          <ActivityIndicator size="large" color={colors.accent} />
        ) : poster ? (
          <Image source={{ uri: poster }} style={styles.posterImage} />
        ) : (
          <View style={styles.fallbackPoster}>
            <Text style={styles.fallbackText}>{file.category?.substring(0, 1)}</Text>
          </View>
        )}

        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Text style={{ color: '#fff', fontSize: 24 }}>←</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.content}>
        <Text style={styles.title}>{cleanTitle}</Text>
        <View style={styles.metaRow}>
          <Text style={styles.metaText}>{file.category}</Text>
          {parsed.year ? <Text style={styles.metaText}> • {parsed.year}</Text> : null}
          {runtime && !isShow ? <Text style={styles.metaText}> • {runtime}</Text> : null}
          {isShow && episodes.length > 0 ? (
            <Text style={styles.metaText}> • {episodes.length} episode{episodes.length === 1 ? '' : 's'}</Text>
          ) : null}
        </View>

        <TouchableOpacity style={styles.playButton} onPress={() => playFile(playTarget)}>
          <Text style={styles.playButtonText}>{playLabel}</Text>
        </TouchableOpacity>

        {!isShow && (
          <Text style={styles.description} numberOfLines={2}>
            {file.filename}
          </Text>
        )}

        {isShow && (
          <View style={styles.episodeSection}>
            <Text style={styles.sectionTitle}>Episodes ({episodes.length})</Text>
            {loadingEpisodes ? (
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
  playButton: { backgroundColor: colors.accent, paddingVertical: 16, borderRadius: 8, alignItems: 'center', marginBottom: 24 },
  playButtonText: { color: colors.background, fontSize: 18, fontWeight: 'bold' },
  description: { color: colors.textMuted, fontSize: 13, lineHeight: 20, marginBottom: 32 },

  episodeSection: { marginTop: 16 },
  sectionTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: 'bold', marginBottom: 16 },
  episodeRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 16, backgroundColor: colors.surface, padding: 12, borderRadius: 8 },
  episodeThumb: { width: 120, height: 70, backgroundColor: '#2b2b36', borderRadius: 8, marginRight: 16, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
});