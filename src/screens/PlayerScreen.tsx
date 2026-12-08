import React, { useState, useRef, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Video, { VideoRef } from 'react-native-video';
import { colors } from '../theme';
import { MediaRepository } from '../database/repositories/mediaRepository';
import { MediaFile } from '../types';
import { parseFilename } from '../services/recognition/RulesEngine';

const MIN_SAVE_MS = 5000; // don't save progress for the first 5 seconds

// Encode each path part so spaces, # and ? in file names don't break the URI
const toFileUri = (path: string) =>
  'file://' + path.split('/').map(encodeURIComponent).join('/');

export const PlayerScreen = ({ route, navigation }: any) => {
  const file: any = route.params.file;
  const videoRef = useRef<VideoRef>(null);
  const [resizeMode, setResizeMode] = useState<'contain' | 'cover' | 'stretch'>('contain');

  // Progress bookkeeping (refs so they never cause re-renders)
  const lastPositionMs = useRef(0);
  const durationMs = useRef<number>(file.durationMs ?? file.duration_ms ?? 0);
  const lastSavedAt = useRef(Date.now());
  const seeked = useRef(false);
  const finished = useRef(false);

  // Resume state: null = still reading the saved position from the database
  const [resumeMs, setResumeMs] = useState<number | null>(null);
  const [videoLoaded, setVideoLoaded] = useState(false);

  // Next episode state
  const [nextEpisode, setNextEpisode] = useState<MediaFile | null>(null);
  const [showEndCard, setShowEndCard] = useState(false);
  const [countdown, setCountdown] = useState(5);

  const parsed = parseFilename(file.filename);
  const isShow = file.category === 'Series' || file.category === 'Anime';
  const headerTitle = isShow
    ? `${parsed.title} • S${parsed.seasonNumber.toString().padStart(2, '0')}E${parsed.episodeNumber.toString().padStart(2, '0')}`
    : parsed.title || file.filename;

  const saveNow = () => {
    MediaRepository.saveProgress(
      file.id,
      Math.floor(lastPositionMs.current),
      Math.floor(durationMs.current),
    ).catch(console.error);
  };

  // 1. Read the saved position
  useEffect(() => {
    MediaRepository.getProgress(file.id)
      .then((p: any) => setResumeMs(p && p.position_ms > MIN_SAVE_MS ? p.position_ms : 0))
      .catch(() => setResumeMs(0));
  }, [file.id]);

  // 2. Jump to it once both the video and the saved position are ready
  useEffect(() => {
    if (videoLoaded && resumeMs !== null && !seeked.current) {
      seeked.current = true;
      if (resumeMs > 0) {
        lastPositionMs.current = resumeMs;
        videoRef.current?.seek(resumeMs / 1000);
      }
    }
  }, [videoLoaded, resumeMs]);

  // 3. Save where we stopped when leaving the screen
  useEffect(() => {
    return () => {
      if (!finished.current && lastPositionMs.current > MIN_SAVE_MS) {
        saveNow();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When the video ends: clear progress, then find the next episode
  const handleVideoEnd = async () => {
    finished.current = true;
    await MediaRepository.saveProgress(file.id, 0, Math.floor(durationMs.current)).catch(console.error);

    if (!isShow) {
      navigation.goBack();
      return;
    }

    const allFiles = await MediaRepository.getAllFiles();
    const related = allFiles
      .filter((f) => f.category === file.category && parseFilename(f.filename).title.toLowerCase() === parsed.title.toLowerCase())
      .sort((a, b) => {
        const pA = parseFilename(a.filename);
        const pB = parseFilename(b.filename);
        if (pA.seasonNumber !== pB.seasonNumber) {
          return pA.seasonNumber - pB.seasonNumber;
        }
        return pA.episodeNumber - pB.episodeNumber;
      });

    const currentIndex = related.findIndex((f) => f.id === file.id);
    if (currentIndex >= 0 && currentIndex < related.length - 1) {
      setNextEpisode(related[currentIndex + 1]);
      setCountdown(5);
      setShowEndCard(true);
    } else {
      navigation.goBack();
    }
  };

  // Countdown for "Up Next"
  useEffect(() => {
    if (!showEndCard || !nextEpisode) {
      return;
    }
    if (countdown <= 0) {
      navigation.replace('Player', { file: nextEpisode });
      return;
    }
    const timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [showEndCard, nextEpisode, countdown, navigation]);

  return (
    <View style={styles.container}>
      <StatusBar hidden />
      <Video
        ref={videoRef}
        source={{ uri: toFileUri(file.path) }}
        style={StyleSheet.absoluteFill}
        resizeMode={resizeMode}
        controls={!showEndCard}
        onLoad={(data) => {
          if (data.duration) {
            durationMs.current = data.duration * 1000;
          }
          setVideoLoaded(true);
        }}
        onEnd={handleVideoEnd}
        onError={(e) => console.warn('Video error', e)}
        onProgress={(data) => {
          // Don't record anything until the resume jump has happened,
          // otherwise we would overwrite the saved position with 0
          if (!seeked.current) {
            return;
          }
          lastPositionMs.current = data.currentTime * 1000;

          const now = Date.now();
          if (now - lastSavedAt.current >= 10000 && lastPositionMs.current > MIN_SAVE_MS) {
            lastSavedAt.current = now;
            saveNow();
          }
        }}
      />

      {!showEndCard && (
        <SafeAreaView edges={['top']} style={styles.topOverlay}>
          <View style={styles.topBar}>
            <TouchableOpacity onPress={() => navigation.goBack()}>
              <Text style={{ color: '#fff', fontSize: 24 }}>←</Text>
            </TouchableOpacity>
            <Text style={{ color: '#fff', marginLeft: 16, fontSize: 16, flex: 1 }} numberOfLines={1}>
              {headerTitle}
            </Text>
            <TouchableOpacity onPress={() => setResizeMode(resizeMode === 'contain' ? 'cover' : 'contain')}>
              <Text style={{ color: '#fff', fontWeight: 'bold' }}>{resizeMode.toUpperCase()}</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      )}

      {showEndCard && nextEpisode && (
        <View style={styles.endCardOverlay}>
          <Text style={styles.endCardTitle}>Up Next</Text>
          <Text style={styles.endCardSubtitle}>{nextEpisode.filename.replace(/\.[^/.]+$/, '')}</Text>
          <Text style={{ color: colors.textSecondary, marginTop: 8, fontSize: 16 }}>
            Playing in {countdown} seconds...
          </Text>

          <View style={{ flexDirection: 'row', marginTop: 24, gap: 16 }}>
            <TouchableOpacity
              style={styles.playNowBtn}
              onPress={() => navigation.replace('Player', { file: nextEpisode })}
            >
              <Text style={{ color: colors.background, fontWeight: 'bold', fontSize: 16 }}>▶ Play Now</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.cancelBtn} onPress={() => navigation.goBack()}>
              <Text style={{ color: colors.textPrimary, fontWeight: 'bold', fontSize: 16 }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  topOverlay: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.5)' },
  topBar: { flexDirection: 'row', padding: 16, alignItems: 'center' },
  endCardOverlay: {
    position: 'absolute', top: 0, bottom: 0, left: 0, right: 0,
    backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center', alignItems: 'center',
  },
  endCardTitle: { color: colors.accent, fontSize: 18, fontWeight: 'bold', marginBottom: 8 },
  endCardSubtitle: { color: '#fff', fontSize: 24, fontWeight: '900', textAlign: 'center', paddingHorizontal: 20 },
  playNowBtn: { backgroundColor: colors.accent, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 8 },
  cancelBtn: { borderWidth: 1, borderColor: colors.border, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 8 },
});