import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  FlatList,
  Image,
  Pressable,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Video, { VideoRef } from 'react-native-video';
import { colors } from '../theme';
import { MediaRepository } from '../database/repositories/mediaRepository';
import { parseFilename } from '../services/recognition/RulesEngine';
import { confirmDeleteMedia } from '../services/library/deleteMedia';
import {
  OrientationMode,
  setOrientation,
  setImmersive,
  setPipEnabled,
  setPipAspect,
  enterPip,
  subscribePipChanges,
} from '../services/native/DeviceControls';
import {
  displayTitle,
  episodeTag,
  getThumbUri,
  getEpisodeTitle,
  isShow as isShowItem,
} from '../utils/media';

const MIN_SAVE_MS = 5000; // don't save progress for the first 5 seconds
const ROW_HEIGHT = 84;
const ROW_GAP = 8;

// Remembered while the player is open, so switching episodes keeps your rotation choice
let rememberedOrientation: OrientationMode = 'auto';
let openPlayers = 0;

// Encode each path part so spaces, # and ? in file names don't break the URI
const toFileUri = (path: string) =>
  'file://' + path.split('/').map(encodeURIComponent).join('/');

export const PlayerScreen = ({ route, navigation }: any) => {
  const file: any = route.params.file;
  const videoRef = useRef<VideoRef>(null);
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;

  const [resizeMode, setResizeMode] = useState<'contain' | 'cover' | 'stretch'>('contain');
  const [orientationMode, setOrientationMode] = useState<OrientationMode>(rememberedOrientation);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [inPip, setInPip] = useState(false);

  // Progress bookkeeping (refs so they never cause re-renders)
  const lastPositionMs = useRef(0);
  const durationMs = useRef<number>(file.durationMs ?? file.duration_ms ?? 0);
  const lastSavedAt = useRef(Date.now());
  const seeked = useRef(false);
  const finished = useRef(false); // finished watching, or the file was removed: never save progress again

  // Resume state: null = still reading the saved position from the database
  const [resumeMs, setResumeMs] = useState<number | null>(null);
  const [videoLoaded, setVideoLoaded] = useState(false);

  // Episodes
  const [episodes, setEpisodes] = useState<any[]>([]);
  const [progressMap, setProgressMap] = useState<Record<number, any>>({});
  const [panelOpen, setPanelOpen] = useState(false);

  // Next episode state
  const [nextEpisode, setNextEpisode] = useState<any | null>(null);
  const [showEndCard, setShowEndCard] = useState(false);
  const [countdown, setCountdown] = useState(5);

  const parsed = parseFilename(file.filename);
  const isShow = isShowItem(file);
  const headerTitle = isShow
    ? `${displayTitle(file)} • ${episodeTag(file.filename)}`
    : displayTitle(file);

  const saveNow = () => {
    MediaRepository.saveProgress(
      file.id,
      Math.floor(lastPositionMs.current),
      Math.floor(durationMs.current),
    ).catch(console.error);
  };

  // ---------------------------------------------------------------------
  // Screen setup: fullscreen, rotation, picture-in-picture
  // ---------------------------------------------------------------------
  useEffect(() => {
    openPlayers++;
    setImmersive(true);
    setPipEnabled(true);
    setOrientation(rememberedOrientation);

    const unsubscribe = subscribePipChanges((value) => {
      setInPip(value);
      if (value) {
        setPanelOpen(false);
      }
    });

    return () => {
      unsubscribe();
      openPlayers--;
      // When switching episodes, the next player opens right away: only reset if nobody did
      setTimeout(() => {
        if (openPlayers === 0) {
          rememberedOrientation = 'auto';
          setOrientation('auto'); // back to the phone's own rotation setting
          setImmersive(false);
          setPipEnabled(false);
        }
      }, 300);
    };
  }, []);

  const cycleOrientation = () => {
    const next: OrientationMode =
      orientationMode === 'auto' ? 'landscape' : orientationMode === 'landscape' ? 'portrait' : 'auto';
    rememberedOrientation = next;
    setOrientationMode(next);
    setOrientation(next);
  };

  const orientationLabel =
    orientationMode === 'auto' ? 'AUTO' : orientationMode === 'landscape' ? 'LANDSCAPE' : 'PORTRAIT';

  // ---------------------------------------------------------------------
  // Resume
  // ---------------------------------------------------------------------
  useEffect(() => {
    MediaRepository.getProgress(file.id)
      .then((p: any) => setResumeMs(p && p.position_ms > MIN_SAVE_MS ? p.position_ms : 0))
      .catch(() => setResumeMs(0));
  }, [file.id]);

  useEffect(() => {
    if (videoLoaded && resumeMs !== null && !seeked.current) {
      seeked.current = true;
      if (resumeMs > 0) {
        lastPositionMs.current = resumeMs;
        videoRef.current?.seek(resumeMs / 1000);
      }
    }
  }, [videoLoaded, resumeMs]);

  // Save where we stopped when leaving the screen
  useEffect(() => {
    return () => {
      if (!finished.current && lastPositionMs.current > MIN_SAVE_MS) {
        saveNow();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------------------------------------------------------------
  // Episodes of this show (for the side panel and "Up Next")
  // ---------------------------------------------------------------------
  const loadEpisodes = async () => {
    if (!isShow) {
      return;
    }
    try {
      const all = await MediaRepository.getAllFiles();
      const title = displayTitle(file).toLowerCase();
      const related = all
        .filter((f: any) => f.category === file.category && displayTitle(f).toLowerCase() === title)
        .sort((a: any, b: any) => {
          const pA = parseFilename(a.filename);
          const pB = parseFilename(b.filename);
          if (pA.seasonNumber !== pB.seasonNumber) {
            return pA.seasonNumber - pB.seasonNumber;
          }
          return pA.episodeNumber - pB.episodeNumber;
        });
      setEpisodes(related);

      const progress = await MediaRepository.getAllProgress();
      const map: Record<number, any> = {};
      progress.forEach((p: any) => {
        map[p.file_id] = p;
      });
      setProgressMap(map);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    loadEpisodes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id]);

  const playEpisode = (ep: any) => {
    if (ep.id === file.id) {
      setPanelOpen(false);
      return;
    }
    navigation.replace('Player', { file: ep });
  };

  // Delete from the episode list (also the episode that is playing)
  const deleteEpisode = (ep: any) => {
    confirmDeleteMedia(ep, episodeTag(ep.filename), () => {
      const remaining = episodes.filter((e) => e.id !== ep.id);
      setEpisodes(remaining);

      if (ep.id === file.id) {
        finished.current = true; // never write progress for a removed file
        const idx = episodes.findIndex((e) => e.id === ep.id);
        const next = remaining[idx] || remaining[idx - 1];
        if (next) {
          navigation.replace('Player', { file: next });
        } else {
          navigation.goBack();
        }
      }
    });
  };

  // When the video ends: clear progress, then offer the next episode
  const handleVideoEnd = async () => {
    finished.current = true;
    await MediaRepository.saveProgress(file.id, 0, Math.floor(durationMs.current)).catch(console.error);

    if (!isShow) {
      navigation.goBack();
      return;
    }

    const index = episodes.findIndex((f) => f.id === file.id);
    if (index >= 0 && index < episodes.length - 1) {
      setNextEpisode(episodes[index + 1]);
      setCountdown(5);
      setShowEndCard(true);
    } else {
      navigation.goBack();
    }
  };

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

  // ---------------------------------------------------------------------
  // UI
  // ---------------------------------------------------------------------
  const currentIndex = Math.max(
    0,
    episodes.findIndex((e) => e.id === file.id),
  );

  const renderEpisodeRow = ({ item }: { item: any }) => {
    const isCurrent = item.id === file.id;
    const thumb = getThumbUri(item);
    const epTitle = getEpisodeTitle(item);
    const prog = progressMap[item.id];
    const percent =
      prog && prog.duration_ms > 0 ? Math.min(100, (prog.position_ms / prog.duration_ms) * 100) : 0;

    return (
      <View style={[styles.epRow, isCurrent && styles.epRowCurrent]}>
        <TouchableOpacity style={styles.epMain} onPress={() => playEpisode(item)} activeOpacity={0.7}>
          <View style={styles.epThumb}>
            {thumb ? <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
            {isCurrent && (
              <View style={styles.nowPlayingBadge}>
                <Text style={{ color: colors.background, fontSize: 10, fontWeight: 'bold' }}>NOW</Text>
              </View>
            )}
            {percent > 0 && (
              <View
                style={{
                  position: 'absolute',
                  bottom: 0,
                  left: 0,
                  height: 3,
                  width: `${percent}%`,
                  backgroundColor: colors.accent,
                }}
              />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.epTag} numberOfLines={1}>
              {episodeTag(item.filename)}
            </Text>
            <Text style={styles.epTitle} numberOfLines={2}>
              {epTitle || item.filename}
            </Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity style={styles.epTrash} onPress={() => deleteEpisode(item)}>
          <Text style={{ fontSize: 18 }}>🗑</Text>
        </TouchableOpacity>
      </View>
    );
  };

  const panelStyle = isLandscape
    ? [styles.panel, styles.panelSide, { width: Math.min(440, width * 0.5) }]
    : [styles.panel, styles.panelBottom, { height: height * 0.55 }];

  return (
    <View style={styles.container}>
      <StatusBar hidden />
      <Video
        ref={videoRef}
        source={{ uri: toFileUri(file.path) }}
        style={StyleSheet.absoluteFill}
        resizeMode={resizeMode}
        controls={!showEndCard && !inPip}
        onControlsVisibilityChange={(e: any) => setControlsVisible(!!e?.isVisible)}
        onLoad={(data: any) => {
          if (data.duration) {
            durationMs.current = data.duration * 1000;
          }
          const w = data?.naturalSize?.width;
          const h = data?.naturalSize?.height;
          if (w && h) {
            setPipAspect(w, h); // so the floating window has the video's shape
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

      {!showEndCard && !inPip && controlsVisible && (
        <SafeAreaView edges={['top', 'left', 'right']} style={styles.topOverlay}>
          <View style={styles.topBar}>
            <TouchableOpacity onPress={() => navigation.goBack()} style={styles.topBtn}>
              <Text style={{ color: '#fff', fontSize: 22 }}>←</Text>
            </TouchableOpacity>
            <Text style={styles.topTitle} numberOfLines={1}>
              {headerTitle}
            </Text>

            {isShow && episodes.length > 0 && (
              <TouchableOpacity onPress={() => setPanelOpen(true)} style={styles.topBtn}>
                <Text style={styles.topBtnText}>☰ EPISODES</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={() => enterPip()} style={styles.topBtn}>
              <Text style={styles.topBtnText}>⧉ PiP</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={cycleOrientation} style={styles.topBtn}>
              <Text style={styles.topBtnText}>⟳ {orientationLabel}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setResizeMode(resizeMode === 'contain' ? 'cover' : 'contain')}
              style={styles.topBtn}
            >
              <Text style={styles.topBtnText}>{resizeMode === 'contain' ? 'FIT' : 'FILL'}</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      )}

      {panelOpen && !inPip && (
        <View style={StyleSheet.absoluteFill}>
          <Pressable style={styles.backdrop} onPress={() => setPanelOpen(false)} />
          <View style={panelStyle}>
            <View style={styles.panelHeader}>
              <Text style={styles.panelTitle} numberOfLines={1}>
                {displayTitle(file)} • {episodes.length} episodes
              </Text>
              <TouchableOpacity onPress={() => setPanelOpen(false)} style={{ padding: 6 }}>
                <Text style={{ color: '#fff', fontSize: 20 }}>✕</Text>
              </TouchableOpacity>
            </View>
            <FlatList
              data={episodes}
              keyExtractor={(item) => item.id.toString()}
              renderItem={renderEpisodeRow}
              initialScrollIndex={currentIndex}
              getItemLayout={(_, index) => ({
                length: ROW_HEIGHT + ROW_GAP,
                offset: (ROW_HEIGHT + ROW_GAP) * index,
                index,
              })}
              contentContainerStyle={{ padding: 12 }}
            />
          </View>
        </View>
      )}

      {showEndCard && nextEpisode && (
        <View style={styles.endCardOverlay}>
          <Text style={styles.endCardTitle}>Up Next</Text>
          <Text style={styles.endCardSubtitle}>
            {episodeTag(nextEpisode.filename)}
            {getEpisodeTitle(nextEpisode) ? ` • ${getEpisodeTitle(nextEpisode)}` : ''}
          </Text>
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
  topOverlay: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.55)' },
  topBar: { flexDirection: 'row', paddingHorizontal: 10, paddingVertical: 8, alignItems: 'center' },
  topBtn: { paddingHorizontal: 8, paddingVertical: 6 },
  topBtnText: { color: '#fff', fontWeight: 'bold', fontSize: 11 },
  topTitle: { color: '#fff', marginLeft: 6, fontSize: 15, flex: 1 },

  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.45)' },
  panel: { position: 'absolute', backgroundColor: 'rgba(15,15,18,0.97)' },
  panelSide: { top: 0, bottom: 0, right: 0, borderLeftWidth: 1, borderLeftColor: colors.border },
  panelBottom: { left: 0, right: 0, bottom: 0, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  panelHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4 },
  panelTitle: { color: '#fff', fontSize: 16, fontWeight: 'bold', flex: 1 },

  epRow: { flexDirection: 'row', alignItems: 'center', height: ROW_HEIGHT, marginBottom: ROW_GAP, backgroundColor: colors.surface, borderRadius: 8 },
  epRowCurrent: { borderWidth: 1, borderColor: colors.accent },
  epMain: { flex: 1, flexDirection: 'row', alignItems: 'center', padding: 8 },
  epThumb: { width: 104, height: 60, borderRadius: 6, backgroundColor: '#2b2b36', marginRight: 10, overflow: 'hidden' },
  nowPlayingBadge: { position: 'absolute', top: 4, left: 4, backgroundColor: colors.accent, borderRadius: 3, paddingHorizontal: 4, paddingVertical: 1 },
  epTag: { color: colors.accent, fontSize: 12, fontWeight: 'bold' },
  epTitle: { color: colors.textPrimary, fontSize: 13, marginTop: 2 },
  epTrash: { paddingHorizontal: 12, paddingVertical: 20 },

  endCardOverlay: {
    position: 'absolute', top: 0, bottom: 0, left: 0, right: 0,
    backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center', alignItems: 'center',
  },
  endCardTitle: { color: colors.accent, fontSize: 18, fontWeight: 'bold', marginBottom: 8 },
  endCardSubtitle: { color: '#fff', fontSize: 24, fontWeight: '900', textAlign: 'center', paddingHorizontal: 20 },
  playNowBtn: { backgroundColor: colors.accent, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 8 },
  cancelBtn: { borderWidth: 1, borderColor: colors.border, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 8 },
});
