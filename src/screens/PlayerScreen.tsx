import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  FlatList,
  Image,
  Pressable,
  PanResponder,
  Animated,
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
  getBrightness,
  setBrightness,
  resetBrightness,
  getVolume,
  setVolume,
} from '../services/native/DeviceControls';
import {
  displayTitle,
  episodeTag,
  getThumbUri,
  getEpisodeTitle,
  isShow as isShowItem,
} from '../utils/media';
import { Icon } from '../components/Icon';
import { FilmLoader } from '../components/FilmLoader';

const MIN_SAVE_MS = 5000; // don't save progress for the first 5 seconds
const ROW_HEIGHT = 84;
const ROW_GAP = 8;
const SKIP_SECONDS = 10;
const DOUBLE_TAP_MS = 300;

// Remembered while the player is open, so switching episodes keeps your rotation choice
let rememberedOrientation: OrientationMode = 'auto';
let openPlayers = 0;

// Encode each path part so spaces, # and ? in file names don't break the URI
const toFileUri = (path: string) =>
  'file://' + path.split('/').map(encodeURIComponent).join('/');

const formatTime = (totalSeconds: number) => {
  const s = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const secText = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${secText}` : `${m}:${secText}`;
};

// ---------------------------------------------------------------------------
// Seek bar: tap or drag anywhere on it
// ---------------------------------------------------------------------------
const SeekBar = ({
  position,
  duration,
  onScrubStart,
  onScrub,
  onScrubEnd,
}: {
  position: number;
  duration: number;
  onScrubStart: () => void;
  onScrub: (fraction: number) => void;
  onScrubEnd: (fraction: number) => void;
}) => {
  const widthRef = useRef(1);
  const startX = useRef(0);
  const callbacks = useRef({ onScrubStart, onScrub, onScrubEnd });
  callbacks.current = { onScrubStart, onScrub, onScrubEnd };

  const fractionAt = (x: number) => Math.min(1, Math.max(0, x / widthRef.current));

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        startX.current = e.nativeEvent.locationX;
        callbacks.current.onScrubStart();
        callbacks.current.onScrub(fractionAt(startX.current));
      },
      onPanResponderMove: (_, g) => callbacks.current.onScrub(fractionAt(startX.current + g.dx)),
      onPanResponderRelease: (_, g) => callbacks.current.onScrubEnd(fractionAt(startX.current + g.dx)),
      onPanResponderTerminate: (_, g) => callbacks.current.onScrubEnd(fractionAt(startX.current + g.dx)),
    }),
  ).current;

  const fraction = duration > 0 ? Math.min(1, Math.max(0, position / duration)) : 0;

  return (
    <View
      style={styles.seekHit}
      onLayout={(e) => {
        widthRef.current = e.nativeEvent.layout.width || 1;
      }}
      {...pan.panHandlers}
    >
      <View style={styles.seekTrack} pointerEvents="none">
        <View style={[styles.seekFill, { width: `${fraction * 100}%` }]} />
      </View>
      <View pointerEvents="none" style={[styles.seekThumb, { left: `${fraction * 100}%` }]} />
    </View>
  );
};

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------
export const PlayerScreen = ({ route, navigation }: any) => {
  const file: any = route.params.file;
  const videoRef = useRef<VideoRef>(null);
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;

  const [resizeMode, setResizeMode] = useState<'contain' | 'cover' | 'stretch'>('contain');
  const [orientationMode, setOrientationMode] = useState<OrientationMode>(rememberedOrientation);
  const [inPip, setInPip] = useState(false);

  // Playback state
  const initialDuration = (file.durationMs ?? file.duration_ms ?? 0) / 1000;
  const [paused, setPaused] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(initialDuration);
  const [buffering, setBuffering] = useState(false);
  const currentTimeRef = useRef(0);
  const durationRef = useRef(initialDuration);

  // Controls overlay
  const [controlsVisible, setControlsVisible] = useState(true);
  const [pokes, setPokes] = useState(0); // any tap on a control restarts the auto-hide timer
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const controlsAnim = useRef(new Animated.Value(1)).current;
  const hideTimer = useRef<any>(null);

  // Progress bookkeeping (refs so they never cause re-renders)
  const lastPositionMs = useRef(0);
  const lastSavedAt = useRef(Date.now());
  const seeked = useRef(false);
  const finished = useRef(false); // finished watching, or the file was removed: never save progress again

  // Resume state: null = still reading the saved position from the database
  const [resumeMs, setResumeMs] = useState<number | null>(null);
  const [videoLoaded, setVideoLoaded] = useState(false);

  // Gestures
  const brightnessRef = useRef(0.5);
  const volumeRef = useRef(0.5);
  const [indicator, setIndicator] = useState<{ type: 'brightness' | 'volume'; level: number } | null>(null);
  const indicatorTimer = useRef<any>(null);
  const [seekFeedback, setSeekFeedback] = useState<{ side: 'left' | 'right'; total: number } | null>(null);
  const feedbackRef = useRef<{ side: 'left' | 'right'; total: number; time: number } | null>(null);
  const feedbackTimer = useRef<any>(null);
  const lastTap = useRef<{ time: number; side: 'left' | 'right' }>({ time: 0, side: 'left' });
  const pendingTap = useRef<any>(null);

  // Episodes
  const [episodes, setEpisodes] = useState<any[]>([]);
  const [progressMap, setProgressMap] = useState<Record<number, any>>({});
  const [panelOpen, setPanelOpen] = useState(false);

  // Next episode state
  const [nextEpisode, setNextEpisode] = useState<any | null>(null);
  const [showEndCard, setShowEndCard] = useState(false);
  const [countdown, setCountdown] = useState(5);

  const isShow = isShowItem(file);
  const headerTitle = isShow ? `${displayTitle(file)} • ${episodeTag(file.filename)}` : displayTitle(file);

  const saveNow = () => {
    MediaRepository.saveProgress(
      file.id,
      Math.floor(lastPositionMs.current),
      Math.floor(durationRef.current * 1000),
    ).catch(console.error);
  };

  // ---------------------------------------------------------------------
  // Screen setup: fullscreen, rotation, picture-in-picture, brightness/volume
  // ---------------------------------------------------------------------
  useEffect(() => {
    openPlayers++;
    setImmersive(true);
    setPipEnabled(true);
    setOrientation(rememberedOrientation);
    getBrightness().then((v) => {
      brightnessRef.current = v;
    });
    getVolume().then((v) => {
      volumeRef.current = v;
    });

    const unsubscribe = subscribePipChanges((value) => {
      setInPip(value);
      if (value) {
        setPanelOpen(false);
      }
    });

    return () => {
      unsubscribe();
      openPlayers--;
      [hideTimer, indicatorTimer, feedbackTimer, pendingTap].forEach((t) => t.current && clearTimeout(t.current));
      // When switching episodes, the next player opens right away: only reset if nobody did
      setTimeout(() => {
        if (openPlayers === 0) {
          rememberedOrientation = 'auto';
          setOrientation('auto'); // back to the phone's own rotation setting
          setImmersive(false);
          setPipEnabled(false);
          resetBrightness();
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
    poke();
  };

  const orientationIcon =
    orientationMode === 'auto' ? 'rotateAuto' : orientationMode === 'landscape' ? 'rotateLandscape' : 'rotatePortrait';

  // ---------------------------------------------------------------------
  // Controls: show / hide
  // ---------------------------------------------------------------------
  const poke = () => setPokes((p) => p + 1);

  useEffect(() => {
    Animated.timing(controlsAnim, {
      toValue: controlsVisible ? 1 : 0,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [controlsVisible, controlsAnim]);

  useEffect(() => {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
    }
    if (controlsVisible && !paused && scrubTime === null && !panelOpen) {
      hideTimer.current = setTimeout(() => setControlsVisible(false), 3500);
    }
  }, [controlsVisible, paused, scrubTime, panelOpen, pokes]);

  useEffect(() => {
    if (paused) {
      setControlsVisible(true);
    }
  }, [paused]);

  // ---------------------------------------------------------------------
  // Seeking
  // ---------------------------------------------------------------------
  const seekTo = (seconds: number) => {
    const dur = durationRef.current;
    const target = Math.max(0, dur > 0 ? Math.min(seconds, dur - 0.5) : seconds);
    videoRef.current?.seek(target);
    currentTimeRef.current = target;
    lastPositionMs.current = target * 1000;
    setCurrentTime(target);
  };

  // Double-tap skip (also used by the 10s buttons)
  const skipBy = (delta: number) => {
    seekTo(currentTimeRef.current + delta);

    const side: 'left' | 'right' = delta < 0 ? 'left' : 'right';
    const now = Date.now();
    const previous = feedbackRef.current;
    const total = previous && previous.side === side && now - previous.time < 900 ? previous.total + Math.abs(delta) : Math.abs(delta);
    feedbackRef.current = { side, total, time: now };
    setSeekFeedback({ side, total });
    if (feedbackTimer.current) {
      clearTimeout(feedbackTimer.current);
    }
    feedbackTimer.current = setTimeout(() => {
      setSeekFeedback(null);
      feedbackRef.current = null;
    }, 800);
  };

  const toggleControls = () => {
    setControlsVisible((v) => !v);
    poke();
  };

  const handleTap = (side: 'left' | 'right') => {
    const now = Date.now();
    if (now - lastTap.current.time < DOUBLE_TAP_MS && lastTap.current.side === side) {
      // Second tap on the same side: skip. More quick taps keep skipping.
      if (pendingTap.current) {
        clearTimeout(pendingTap.current);
        pendingTap.current = null;
      }
      lastTap.current = { time: now, side };
      skipBy(side === 'left' ? -SKIP_SECONDS : SKIP_SECONDS);
    } else {
      lastTap.current = { time: now, side };
      if (pendingTap.current) {
        clearTimeout(pendingTap.current);
      }
      // Wait a moment: if no second tap comes, it was a single tap
      pendingTap.current = setTimeout(() => {
        pendingTap.current = null;
        toggleControls();
      }, DOUBLE_TAP_MS);
    }
  };

  const flashIndicator = (type: 'brightness' | 'volume', level: number) => {
    setIndicator({ type, level });
    if (indicatorTimer.current) {
      clearTimeout(indicatorTimer.current);
    }
    indicatorTimer.current = setTimeout(() => setIndicator(null), 900);
  };

  // ---------------------------------------------------------------------
  // Touch gestures on the video:
  //   swipe up/down on the left half  -> brightness
  //   swipe up/down on the right half -> volume
  //   double tap left/right           -> back / forward 10 seconds
  //   single tap                      -> show / hide controls
  // ---------------------------------------------------------------------
  // The handlers below are created once, so they read the latest values through this ref
  const latest = useRef<any>({});
  latest.current = { width, height, handleTap, flashIndicator };

  const gesture = useRef({
    mode: null as null | 'vertical' | 'horizontal',
    side: 'left' as 'left' | 'right',
    start: 0,
    baseDy: 0,
    time: 0,
  }).current;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        gesture.mode = null;
        gesture.time = Date.now();
        gesture.side = e.nativeEvent.pageX < latest.current.width / 2 ? 'left' : 'right';
        // Refresh the starting values (the volume buttons may have changed them)
        getVolume().then((v) => {
          if (gesture.mode === null) {
            volumeRef.current = v;
          }
        });
      },
      onPanResponderMove: (_, st) => {
        const { dx, dy } = st;

        if (gesture.mode === null) {
          if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
            gesture.mode = 'vertical';
            gesture.baseDy = dy;
            gesture.start = gesture.side === 'left' ? brightnessRef.current : volumeRef.current;
          } else if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy)) {
            gesture.mode = 'horizontal'; // not used yet, but it stops this touch counting as a tap
          }
        }

        if (gesture.mode === 'vertical') {
          // Dragging across ~65% of the screen height goes from 0 to 100%
          const delta = -(dy - gesture.baseDy) / (latest.current.height * 0.65);
          const level = Math.min(1, Math.max(0, gesture.start + delta));

          if (gesture.side === 'left') {
            brightnessRef.current = level;
            setBrightness(level);
            latest.current.flashIndicator('brightness', level);
          } else {
            volumeRef.current = level;
            setVolume(level);
            latest.current.flashIndicator('volume', level);
          }
        }
      },
      onPanResponderRelease: (_, st) => {
        const moved = Math.abs(st.dx) > 10 || Math.abs(st.dy) > 10;
        if (gesture.mode === null && !moved && Date.now() - gesture.time < 400) {
          latest.current.handleTap(gesture.side);
        }
        gesture.mode = null;
      },
      onPanResponderTerminate: () => {
        gesture.mode = null;
      },
    }),
  ).current;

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
        seekTo(resumeMs / 1000);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
  // Episodes of this show (side panel, previous/next, "Up Next")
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
    if (!ep) {
      return;
    }
    if (ep.id === file.id) {
      setPanelOpen(false);
      return;
    }
    navigation.replace('Player', { file: ep });
  };

  const currentIndex = Math.max(
    0,
    episodes.findIndex((e) => e.id === file.id),
  );
  const prevEpisode = episodes[currentIndex - 1];
  const nextInList = episodes[currentIndex + 1];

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
    await MediaRepository.saveProgress(file.id, 0, Math.floor(durationRef.current * 1000)).catch(console.error);

    if (!isShow) {
      navigation.goBack();
      return;
    }

    if (nextInList) {
      setNextEpisode(nextInList);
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
  const shownTime = scrubTime !== null ? scrubTime : currentTime;
  const overlayActive = !showEndCard && !inPip;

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
                <Icon name="play" size={12} color={colors.background} />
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
          <Icon name="trash" size={20} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>
    );
  };

  const panelStyle = isLandscape
    ? [styles.panel, styles.panelSide, { width: Math.min(440, width * 0.5) }]
    : [styles.panel, styles.panelBottom, { height: height * 0.55 }];

  const volumeIcon = (level: number) => (level <= 0.001 ? 'volumeOff' : level < 0.5 ? 'volumeDown' : 'volumeUp');

  return (
    <View style={styles.container}>
      <StatusBar hidden />
      <Video
        ref={videoRef}
        source={{ uri: toFileUri(file.path) }}
        style={StyleSheet.absoluteFill}
        resizeMode={resizeMode}
        paused={paused || showEndCard}
        controls={false}
        progressUpdateInterval={250}
        onBuffer={(d: any) => setBuffering(!!d?.isBuffering)}
        onLoad={(data: any) => {
          if (data.duration) {
            durationRef.current = data.duration;
            setDuration(data.duration);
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
          currentTimeRef.current = data.currentTime;
          lastPositionMs.current = data.currentTime * 1000;
          if (scrubTime === null) {
            setCurrentTime(data.currentTime);
          }

          const now = Date.now();
          if (now - lastSavedAt.current >= 10000 && lastPositionMs.current > MIN_SAVE_MS) {
            lastSavedAt.current = now;
            saveNow();
          }
        }}
      />

      {/* Touch layer: swipes and double taps */}
      {overlayActive && !panelOpen && <View style={StyleSheet.absoluteFill} {...panResponder.panHandlers} />}

      {buffering && overlayActive && (
        <View style={styles.centerOverlay} pointerEvents="none">
          <FilmLoader size={44} />
        </View>
      )}

      {/* Brightness / volume bar */}
      {indicator && overlayActive && (
        <View
          pointerEvents="none"
          style={[styles.indicator, indicator.type === 'brightness' ? { left: 36 } : { right: 36 }]}
        >
          <Icon
            name={indicator.type === 'brightness' ? 'sun' : volumeIcon(indicator.level)}
            size={22}
            color="#fff"
          />
          <View style={styles.indicatorTrack}>
            <View style={[styles.indicatorFill, { height: `${indicator.level * 100}%` }]} />
          </View>
          <Text style={styles.indicatorText}>{Math.round(indicator.level * 100)}</Text>
        </View>
      )}

      {/* "+10s" feedback on the double-tapped side */}
      {seekFeedback && overlayActive && (
        <View
          pointerEvents="none"
          style={[styles.seekFeedback, seekFeedback.side === 'left' ? { left: '12%' } : { right: '12%' }]}
        >
          <Icon name={seekFeedback.side === 'left' ? 'replay10' : 'forward10'} size={46} color="#fff" />
          <Text style={styles.seekFeedbackText}>
            {seekFeedback.side === 'left' ? '-' : '+'}
            {seekFeedback.total}s
          </Text>
        </View>
      )}

      {/* Controls (icons only) */}
      {overlayActive && (
        <Animated.View
          style={[StyleSheet.absoluteFill, { opacity: controlsAnim }]}
          pointerEvents={controlsVisible ? 'box-none' : 'none'}
        >
          <SafeAreaView edges={['top', 'left', 'right']} style={styles.topOverlay} pointerEvents="box-none">
            <View style={styles.topBar}>
              <TouchableOpacity onPress={() => navigation.goBack()} style={styles.iconBtn} hitSlop={8}>
                <Icon name="back" size={24} />
              </TouchableOpacity>
              <Text style={styles.topTitle} numberOfLines={1}>
                {headerTitle}
              </Text>
              {isShow && episodes.length > 0 && (
                <TouchableOpacity
                  onPress={() => {
                    setPanelOpen(true);
                    poke();
                  }}
                  style={styles.iconBtn}
                  hitSlop={8}
                >
                  <Icon name="list" size={24} />
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={() => enterPip()} style={styles.iconBtn} hitSlop={8}>
                <Icon name="pip" size={24} />
              </TouchableOpacity>
              <TouchableOpacity onPress={cycleOrientation} style={styles.iconBtn} hitSlop={8}>
                <Icon name={orientationIcon} size={24} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setResizeMode(resizeMode === 'contain' ? 'cover' : 'contain');
                  poke();
                }}
                style={styles.iconBtn}
                hitSlop={8}
              >
                <Icon name={resizeMode === 'contain' ? 'fullscreen' : 'fullscreenExit'} size={24} />
              </TouchableOpacity>
            </View>
          </SafeAreaView>

          <View style={styles.centerControls} pointerEvents="box-none">
            {isShow && episodes.length > 1 && (
              <TouchableOpacity
                onPress={() => playEpisode(prevEpisode)}
                disabled={!prevEpisode}
                style={[styles.iconBtn, !prevEpisode && { opacity: 0.3 }]}
              >
                <Icon name="skipPrev" size={34} />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => {
                skipBy(-SKIP_SECONDS);
                poke();
              }}
              style={styles.iconBtn}
            >
              <Icon name="replay10" size={38} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setPaused((p) => !p);
                poke();
              }}
              style={styles.playBtn}
            >
              <Icon name={paused ? 'play' : 'pause'} size={44} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                skipBy(SKIP_SECONDS);
                poke();
              }}
              style={styles.iconBtn}
            >
              <Icon name="forward10" size={38} />
            </TouchableOpacity>
            {isShow && episodes.length > 1 && (
              <TouchableOpacity
                onPress={() => playEpisode(nextInList)}
                disabled={!nextInList}
                style={[styles.iconBtn, !nextInList && { opacity: 0.3 }]}
              >
                <Icon name="skipNext" size={34} />
              </TouchableOpacity>
            )}
          </View>

          <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.bottomOverlay} pointerEvents="box-none">
            <View style={styles.bottomBar}>
              <Text style={styles.timeText}>{formatTime(shownTime)}</Text>
              <SeekBar
                position={shownTime}
                duration={duration}
                onScrubStart={() => setScrubTime(currentTimeRef.current)}
                onScrub={(f) => setScrubTime(f * durationRef.current)}
                onScrubEnd={(f) => {
                  seekTo(f * durationRef.current);
                  setScrubTime(null);
                  poke();
                }}
              />
              <Text style={styles.timeText}>{formatTime(duration)}</Text>
            </View>
          </SafeAreaView>
        </Animated.View>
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
                <Icon name="close" size={22} />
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
              <Icon name="play" size={26} color={colors.background} />
            </TouchableOpacity>
            <TouchableOpacity style={styles.cancelBtn} onPress={() => navigation.goBack()}>
              <Icon name="close" size={26} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  centerOverlay: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center' },

  topOverlay: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.5)' },
  topBar: { flexDirection: 'row', paddingHorizontal: 8, paddingVertical: 6, alignItems: 'center' },
  iconBtn: { padding: 10 },
  topTitle: { color: '#fff', marginLeft: 4, fontSize: 15, flex: 1 },

  centerControls: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 18,
  },
  playBtn: { width: 76, height: 76, borderRadius: 38, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', alignItems: 'center' },

  bottomOverlay: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)' },
  bottomBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 4 },
  timeText: { color: '#fff', fontSize: 12, width: 52, textAlign: 'center', fontVariant: ['tabular-nums'] },
  seekHit: { flex: 1, height: 36, justifyContent: 'center', marginHorizontal: 8 },
  seekTrack: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' },
  seekFill: { height: 4, backgroundColor: colors.accent },
  seekThumb: { position: 'absolute', width: 14, height: 14, borderRadius: 7, marginLeft: -7, backgroundColor: colors.accent },

  indicator: {
    position: 'absolute',
    top: '25%',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  indicatorTrack: { width: 6, height: 120, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.3)', marginVertical: 10, justifyContent: 'flex-end', overflow: 'hidden' },
  indicatorFill: { width: 6, backgroundColor: colors.accent },
  indicatorText: { color: '#fff', fontSize: 11 },

  seekFeedback: {
    position: 'absolute',
    top: '38%',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 40,
    paddingVertical: 12,
    paddingHorizontal: 18,
  },
  seekFeedbackText: { color: '#fff', fontSize: 12, marginTop: 2, fontWeight: 'bold' },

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
  nowPlayingBadge: { position: 'absolute', top: 4, left: 4, backgroundColor: colors.accent, borderRadius: 3, padding: 2 },
  epTag: { color: colors.accent, fontSize: 12, fontWeight: 'bold' },
  epTitle: { color: colors.textPrimary, fontSize: 13, marginTop: 2 },
  epTrash: { paddingHorizontal: 12, paddingVertical: 20 },

  endCardOverlay: {
    position: 'absolute', top: 0, bottom: 0, left: 0, right: 0,
    backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center', alignItems: 'center',
  },
  endCardTitle: { color: colors.accent, fontSize: 18, fontWeight: 'bold', marginBottom: 8 },
  endCardSubtitle: { color: '#fff', fontSize: 24, fontWeight: '900', textAlign: 'center', paddingHorizontal: 20 },
  playNowBtn: { backgroundColor: colors.accent, paddingHorizontal: 26, paddingVertical: 12, borderRadius: 8 },
  cancelBtn: { borderWidth: 1, borderColor: colors.border, paddingHorizontal: 26, paddingVertical: 12, borderRadius: 8 },
});
