import React, { useState, useEffect, useCallback, useRef, createContext, useContext } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  FlatList,
  ScrollView,
  Modal,
  Pressable,
  TextInput,
  Switch,
  Image,
  Linking,
  AppState,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { createDrawerNavigator, DrawerContentScrollView, DrawerItemList } from '@react-navigation/drawer';
import { createStackNavigator, TransitionPresets } from '@react-navigation/stack';
import { NavigationContainer, useFocusEffect, useNavigation } from '@react-navigation/native';
import { colors, layout } from '../../theme';
import { scanDeviceForVideos } from '../../services/scanner/MediaScanner';
import { generateMissingThumbnails } from '../../services/scanner/ThumbnailService';
import { syncMetadata } from '../../services/metadata/MetadataSync';
import { requestVideoPermission, hasVideoPermission } from '../../services/scanner/permissions';
import { checkForUpdate, UpdateInfo } from '../../services/update/UpdateService';
import { APP_NAME } from '../../brand';
import { MediaRepository } from '../../database/repositories/mediaRepository';
import { MediaFile } from '../../types';
import {
  groupLibrary,
  buildStatusMap,
  statusOf,
  computeNextUp,
  computeGenreRows,
  StatusInfo,
} from '../../utils/library';
import { displayTitle, getPosterUrl, getThumbUri, titleKey } from '../../utils/media';
import { parseFilename } from '../../services/recognition/RulesEngine';
import { Icon } from '../../components/Icon';
import { FilmLoader } from '../../components/FilmLoader';
import { FadeInUp, PressableScale } from '../../components/Motion';
import { Toast } from '../../components/Toast';
import { SettingsExtras } from '../../components/SettingsExtras';
import { GuidesScreen } from '../../screens/GuidesScreen';
import { PlayerScreen } from '../../screens/PlayerScreen';
import { DetailScreen } from '../../screens/DetailScreen';

// `version` goes up after every scan / sync so the screens reload their data
const LibraryContext = createContext<{ version: number; bump: () => void }>({ version: 0, bump: () => {} });

const WIDE_BREAKPOINT = 900; // tablets and TVs: the side menu stays open

// --- HELPERS ---
const logoMark = require('../../assets/logo.png');

// Poster from TMDB; if there is none, a screenshot taken from the video itself
const PosterImage = ({ item }: { item: MediaFile }) => {
  const uri = getPosterUrl(item) || getThumbUri(item);
  if (!uri) {
    return null;
  }
  return <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />;
};

// Width of the area next to the side menu
const useContentWidth = () => {
  const { width } = useWindowDimensions();
  return width >= WIDE_BREAKPOINT ? width - layout.sidebarExpandedWidth : width;
};

// --- HOME SCREEN ---
const HomeScreen = () => {
  const navigation = useNavigation<any>();
  const { version } = useContext(LibraryContext);
  const contentWidth = useContentWidth();
  const cardWidth = contentWidth >= 1000 ? 190 : contentWidth >= 700 ? 150 : 120;

  const [files, setFiles] = useState<MediaFile[]>([]);
  const [continueWatching, setContinueWatching] = useState<any[]>([]);
  const [favKeys, setFavKeys] = useState<string[]>([]);
  const [watchedRows, setWatchedRows] = useState<any[]>([]);
  const [progressRows, setProgressRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);

  const loadFiles = useCallback(async () => {
    try {
      const [all, cont, favs, watched, progress] = await Promise.all([
        MediaRepository.getAllFiles(),
        MediaRepository.getContinueWatching(),
        MediaRepository.getFavouriteKeys(),
        MediaRepository.getWatchedRows(),
        MediaRepository.getAllProgress(),
      ]);
      setFiles(all);
      setContinueWatching(cont);
      setFavKeys(favs);
      setWatchedRows(watched);
      setProgressRows(progress);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadFiles();
    }, [loadFiles, version]),
  );

  // Quietly look for a newer release once when the app opens
  useEffect(() => {
    checkForUpdate()
      .then((info) => {
        if (info.available) {
          setUpdate(info);
        }
      })
      .catch(() => {});
  }, []);

  const grouped = groupLibrary(files);
  const recentlyAdded = [...grouped].sort((a, b) => (b.latestId || b.id) - (a.latestId || a.id)).slice(0, 10);
  const nextUp = computeNextUp(files, watchedRows, progressRows).slice(0, 10);
  const favouriteItems = grouped.filter((f) => favKeys.includes(titleKey(f)));
  const genreRows = computeGenreRows(grouped);
  const featuredItem: any = continueWatching[0] || nextUp[0] || recentlyAdded[0];
  const isFeaturedFav = !!featuredItem && favKeys.includes(titleKey(featuredItem));

  const toggleBannerFavourite = async () => {
    if (!featuredItem) {
      return;
    }
    await MediaRepository.setFavourite(titleKey(featuredItem), !isFeaturedFav);
    loadFiles();
  };

  const renderHorizontalCard = ({ item, index }: { item: any; index: number }) => {
    const progress =
      item.position_ms && item.progress_duration_ms
        ? Math.min(1, item.position_ms / item.progress_duration_ms)
        : 0;
    const subtitle = item.nextUpLabel
      ? item.nextUpLabel
      : item.episodeCount && item.episodeCount > 1
      ? `${item.episodeCount} episodes`
      : item.category || 'Unknown';

    return (
      <FadeInUp delay={Math.min(index, 6) * 60}>
        <PressableScale
          style={[styles.hCard, { width: cardWidth }]}
          onPress={() => navigation.navigate('Detail', { file: item })}
        >
          <View style={[styles.hPoster, { backgroundColor: item.category === 'Movie' ? '#2b2b36' : '#1e2a38' }]}>
            <Text style={styles.posterText}>{item.category?.substring(0, 1) || '?'}</Text>
            <PosterImage item={item} />
            {progress > 0 && (
              <View
                style={{
                  position: 'absolute',
                  bottom: 0,
                  left: 0,
                  height: 4,
                  width: `${progress * 100}%`,
                  backgroundColor: colors.accent,
                }}
              />
            )}
          </View>
          <Text style={styles.cardTitle} numberOfLines={1}>{displayTitle(item)}</Text>
          <Text style={styles.cardSubtitle}>{subtitle}</Text>
        </PressableScale>
      </FadeInUp>
    );
  };

  const renderRow = (title: string, data: any[], keyPrefix: string) => {
    if (data.length === 0) {
      return null;
    }
    return (
      <View style={styles.section} key={keyPrefix}>
        <Text style={styles.sectionTitle}>{title}</Text>
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={data}
          keyExtractor={(item) => `${keyPrefix}-${item.id}`}
          renderItem={renderHorizontalCard}
        />
      </View>
    );
  };

  if (loading) {
    return <FilmLoader fullscreen size={48} label="LOADING" />;
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ paddingBottom: 40 }}>
      {update && (
        <View style={styles.updateBanner}>
          <View style={{ flex: 1 }}>
            <Text style={styles.updateTitle}>Update available: {update.latestTag}</Text>
            <Text style={styles.updateText}>Download the new version. Your library is kept.</Text>
          </View>
          <TouchableOpacity style={styles.updateBtn} onPress={() => Linking.openURL(update.apkUrl || update.pageUrl)}>
            <Icon name="download" size={18} color={colors.background} />
          </TouchableOpacity>
          <TouchableOpacity style={{ padding: 8 }} onPress={() => setUpdate(null)}>
            <Icon name="close" size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      )}

      {files.length === 0 && (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>Your library is empty</Text>
          <Text style={styles.emptyText}>
            Put videos on this phone and open the app again. New videos are found automatically. You can also tap the U
            button at the top right and choose "Rescan library".
          </Text>
        </View>
      )}

      {featuredItem && (
        <View style={styles.banner}>
          <Text style={styles.bannerFeatured}>
            {continueWatching[0] ? 'CONTINUE' : nextUp[0] ? 'NEXT UP' : 'FEATURED'} • {featuredItem.category?.toUpperCase()}
          </Text>
          <Text style={styles.bannerTitle}>{displayTitle(featuredItem)}</Text>
          <Text style={styles.bannerSubtitle}>
            {featuredItem.position_ms
              ? 'Continue where you left off'
              : featuredItem.nextUpLabel
              ? `Next episode: ${featuredItem.nextUpLabel}`
              : 'Play from beginning'}
          </Text>
          <View style={{ flexDirection: 'row', marginTop: 16 }}>
            <TouchableOpacity
              style={styles.playBtn}
              onPress={() => navigation.navigate('Detail', { file: featuredItem })}
            >
              <Text style={{ color: colors.background, fontWeight: 'bold' }}>
                {featuredItem.position_ms ? '▶ Resume' : '▶ Play'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.favBtn} onPress={toggleBannerFavourite}>
              <Icon name={isFeaturedFav ? 'heart' : 'heartOutline'} size={22} color={isFeaturedFav ? '#E5484D' : colors.textPrimary} />
            </TouchableOpacity>
          </View>
        </View>
      )}

      {renderRow('Continue Watching', continueWatching, 'cw')}
      {renderRow('Next Up', nextUp, 'nu')}
      {renderRow('My Favourites', favouriteItems, 'fav')}
      {renderRow('Recently Added', recentlyAdded, 'ra')}
      {genreRows.map((row) => renderRow(row.genre, row.items, `genre-${row.genre}`))}
    </ScrollView>
  );
};

// --- REUSABLE GRID SCREEN (with working filter + sort) ---
type FilterKey = 'all' | 'inprogress' | 'unwatched' | 'watched';
type SortKey = 'recent' | 'az' | 'za' | 'rating' | 'year';

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'inprogress', label: 'In progress' },
  { key: 'unwatched', label: 'Unwatched' },
  { key: 'watched', label: 'Watched' },
];

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'recent', label: 'Recently added' },
  { key: 'az', label: 'A–Z' },
  { key: 'za', label: 'Z–A' },
  { key: 'rating', label: 'Rating' },
  { key: 'year', label: 'Year' },
];

const yearOfItem = (item: MediaFile): number => parseFilename(item.filename).year || 0;

const GridScreen = ({ category }: { category: string }) => {
  const navigation = useNavigation<any>();
  const { version } = useContext(LibraryContext);
  const [items, setItems] = useState<MediaFile[]>([]);
  const [statusMap, setStatusMap] = useState<Record<string, StatusInfo>>({});
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [sort, setSort] = useState<SortKey>('recent');

  // More columns when the phone is rotated, and on tablets / TVs
  const contentWidth = useContentWidth();
  const columns = contentWidth >= 1000 ? Math.floor(contentWidth / 190) : contentWidth > 600 ? Math.max(4, Math.floor(contentWidth / 150)) : 3;
  const cardWidth = (contentWidth - 32 - (columns - 1) * 12) / columns;

  useFocusEffect(
    useCallback(() => {
      const fetchFiles = async () => {
        try {
          const [all, progress, watched] = await Promise.all([
            MediaRepository.getAllFiles(),
            MediaRepository.getAllProgress(),
            MediaRepository.getWatchedRows(),
          ]);
          setStatusMap(buildStatusMap(all, progress, watched));

          if (category === 'Favourites') {
            const keys = await MediaRepository.getFavouriteKeys();
            setItems(groupLibrary(all).filter((f) => keys.includes(titleKey(f))));
          } else {
            setItems(groupLibrary(category === 'All' ? all : all.filter((f) => f.category === category)));
          }
        } catch (e) {
          console.error(e);
        } finally {
          setLoading(false);
        }
      };
      fetchFiles();
    }, [category, version]),
  );

  const filtered = items.filter((item) => {
    const st = statusOf(statusMap, item);
    switch (filter) {
      case 'inprogress':
        return st.inProgress;
      case 'unwatched':
        return st.watched === 0 && !st.inProgress;
      case 'watched':
        return st.total > 0 && st.watched >= st.total;
      default:
        return true;
    }
  });

  const files = [...filtered].sort((a, b) => {
    switch (sort) {
      case 'az':
        return displayTitle(a).localeCompare(displayTitle(b));
      case 'za':
        return displayTitle(b).localeCompare(displayTitle(a));
      case 'rating':
        return (Number(b.rating) || 0) - (Number(a.rating) || 0);
      case 'year':
        return yearOfItem(b) - yearOfItem(a);
      default:
        return (b.latestId || b.id) - (a.latestId || a.id);
    }
  });

  const renderGridItem = ({ item, index }: { item: MediaFile; index: number }) => (
    <FadeInUp delay={Math.min(index, 9) * 40}>
      <PressableScale
        style={[styles.gridCard, { width: cardWidth }]}
        onPress={() => navigation.navigate('Detail', { file: item })}
      >
        <View style={[styles.gridPoster, { backgroundColor: item.category === 'Movie' ? '#2b2b36' : '#1e2a38' }]}>
          <Text style={styles.posterText}>{item.category?.substring(0, 1) || '?'}</Text>
          <PosterImage item={item} />
        </View>
        <Text style={styles.cardTitle} numberOfLines={1}>{displayTitle(item)}</Text>
        <Text style={styles.cardSubtitle}>
          {item.episodeCount && item.episodeCount > 1 ? `${item.episodeCount} episodes` : item.category || 'Unknown'}
        </Text>
      </PressableScale>
    </FadeInUp>
  );

  if (loading) {
    return <FilmLoader fullscreen size={48} label="LOADING" />;
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={styles.gridHeader}>
        <Text style={styles.gridTitle}>{category.toUpperCase()}</Text>
        <Text style={styles.gridSubtitle}>
          {files.length} {files.length === 1 ? 'item' : 'items'}
          {filter !== 'all' ? ` • ${FILTERS.find((f) => f.key === filter)?.label}` : ''}
        </Text>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={{ paddingHorizontal: 16 }}>
        {FILTERS.map((f) => (
          <TouchableOpacity key={f.key} style={filter === f.key ? styles.filterPillActive : styles.filterPill} onPress={() => setFilter(f.key)}>
            <Text style={{ color: filter === f.key ? colors.background : colors.textPrimary, fontWeight: filter === f.key ? 'bold' : 'normal' }}>
              {f.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={{ paddingHorizontal: 16 }}>
        <Text style={styles.sortLabel}>Sort</Text>
        {SORTS.map((s) => (
          <TouchableOpacity key={s.key} style={sort === s.key ? styles.sortPillActive : styles.sortPill} onPress={() => setSort(s.key)}>
            <Text style={{ color: sort === s.key ? colors.accent : colors.textSecondary, fontSize: 13, fontWeight: sort === s.key ? 'bold' : 'normal' }}>
              {s.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <FlatList
        data={files}
        keyExtractor={(item) => item.id.toString()}
        renderItem={renderGridItem}
        key={columns}
        numColumns={columns}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
        columnWrapperStyle={{ gap: 12 }}
        ListEmptyComponent={
          <Text style={{ color: colors.textMuted, textAlign: 'center', marginTop: 40, paddingHorizontal: 24 }}>
            {category === 'Favourites' && filter === 'all'
              ? 'Nothing here yet. Tap the heart on any movie or show to add it.'
              : filter !== 'all'
              ? 'Nothing matches this filter.'
              : 'Nothing here yet.'}
          </Text>
        }
      />
    </View>
  );
};

// --- SEARCH SCREEN ---
const SearchScreen = () => {
  const navigation = useNavigation<any>();
  const { version } = useContext(LibraryContext);
  const [query, setQuery] = useState('');
  const [files, setFiles] = useState<MediaFile[]>([]);
  const [results, setResults] = useState<MediaFile[]>([]);

  useFocusEffect(
    useCallback(() => {
      MediaRepository.getAllFiles().then(setFiles);
    }, [version]),
  );

  const handleSearch = (text: string) => {
    setQuery(text);
    if (text.length < 2) {
      return setResults([]);
    }
    const lower = text.toLowerCase();
    setResults(groupLibrary(files.filter((f) => displayTitle(f).toLowerCase().includes(lower) || f.filename.toLowerCase().includes(lower))));
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, padding: 16 }}>
      <TextInput
        style={styles.searchInput}
        placeholder="Search your library..."
        placeholderTextColor={colors.textMuted}
        value={query}
        onChangeText={handleSearch}
        autoFocus
      />
      <FlatList
        data={results}
        keyExtractor={(item) => item.id.toString()}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.searchResultRow}
            onPress={() => navigation.navigate('Detail', { file: item })}
          >
            <View style={{ width: 60, height: 90, backgroundColor: '#2b2b36', borderRadius: 8, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' }}>
              <Text style={{ color: colors.textMuted }}>{item.category?.substring(0, 1)}</Text>
              <PosterImage item={item} />
            </View>
            <View style={{ marginLeft: 16, flex: 1 }}>
              <Text style={{ color: colors.textPrimary, fontWeight: 'bold', fontSize: 16 }}>{displayTitle(item)}</Text>
              <Text style={{ color: colors.textSecondary, marginTop: 4 }}>{item.category || 'Unknown'}</Text>
            </View>
          </TouchableOpacity>
        )}
      />
    </View>
  );
};

// --- SETTINGS SCREEN ---
const SettingsScreen = () => {
  const { version, bump } = useContext(LibraryContext);
  const [reviewFiles, setReviewFiles] = useState<MediaFile[]>([]);
  const [fetchMetadata, setFetchMetadata] = useState(true);

  useFocusEffect(
    useCallback(() => {
      const fetchReview = async () => {
        const files = await MediaRepository.getNeedsReviewFiles();
        setReviewFiles(files);
      };
      fetchReview();
    }, [version]),
  );

  const handleConfirm = async (id: number, category: string) => {
    await MediaRepository.confirmFile(id, category, null);
    const files = await MediaRepository.getNeedsReviewFiles();
    setReviewFiles(files);
    bump();
  };

  const handleIgnore = async (id: number) => {
    await MediaRepository.ignoreFile(id);
    setReviewFiles(await MediaRepository.getNeedsReviewFiles());
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16, paddingBottom: 60 }}>
      <Text style={styles.sectionTitleFlat}>App Settings</Text>

      <View style={styles.settingRow}>
        <View>
          <Text style={{ color: colors.textPrimary, fontSize: 16 }}>Fetch Artwork & Info</Text>
          <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 2 }}>Uses TMDB (Requires Internet)</Text>
        </View>
        <Switch
          value={fetchMetadata}
          onValueChange={setFetchMetadata}
          trackColor={{ false: colors.border, true: colors.accentMuted }}
          thumbColor={fetchMetadata ? colors.accent : colors.textMuted}
        />
      </View>

      <Text style={[styles.sectionTitleFlat, { marginTop: 32 }]}>Needs Review ({reviewFiles.length})</Text>
      <Text style={{ color: colors.textSecondary, marginBottom: 16 }}>These could not be recognised (like phone videos). Pick what they are, or tap Ignore to hide them.</Text>

      {reviewFiles.map((file) => (
        <View key={file.id} style={styles.reviewCard}>
          <Text style={{ color: colors.textPrimary, fontWeight: 'bold' }} numberOfLines={1}>{file.filename}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 12, gap: 8 }}>
            <TouchableOpacity style={styles.reviewBtn} onPress={() => handleConfirm(file.id, 'Movie')}><Text style={{ color: colors.background }}>Movie</Text></TouchableOpacity>
            <TouchableOpacity style={styles.reviewBtn} onPress={() => handleConfirm(file.id, 'Series')}><Text style={{ color: colors.background }}>Series</Text></TouchableOpacity>
            <TouchableOpacity style={styles.reviewBtn} onPress={() => handleConfirm(file.id, 'Anime')}><Text style={{ color: colors.background }}>Anime</Text></TouchableOpacity>
            <TouchableOpacity style={styles.reviewBtn} onPress={() => handleConfirm(file.id, 'Documentary')}><Text style={{ color: colors.background }}>Doc</Text></TouchableOpacity>
            <TouchableOpacity style={[styles.reviewBtn, { backgroundColor: colors.border }]} onPress={() => handleIgnore(file.id)}><Text style={{ color: colors.textPrimary }}>Ignore</Text></TouchableOpacity>
          </View>
        </View>
      ))}

      <SettingsExtras onChanged={bump} />
    </ScrollView>
  );
};

// --- NAVIGATION SETUP ---
const Drawer = createDrawerNavigator();
const Stack = createStackNavigator();

function CustomDrawerContent(props: any) {
  return (
    <DrawerContentScrollView {...props} contentContainerStyle={{ backgroundColor: colors.background }}>
      <View style={styles.drawerHeader}>
        <Image source={logoMark} style={{ width: 40, height: 40, marginBottom: 8 }} />
        <Text style={styles.logo}>{APP_NAME}</Text>
      </View>
      <DrawerItemList {...props} />
    </DrawerContentScrollView>
  );
}

const DrawerNavigator = () => {
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;

  const [profileMenuVisible, setProfileMenuVisible] = useState(false);
  const [version, setVersion] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const scanningRef = useRef(false);
  const lastAutoScan = useRef(0);

  const bump = useCallback(() => setVersion((v) => v + 1), []);

  // Posters, descriptions, genres and episode pictures arrive in the background
  const runBackgroundWork = useCallback(() => {
    syncMetadata().then(bump).catch(console.error);
    generateMissingThumbnails(bump).catch(console.error);
  }, [bump]);

  // Looks for new (or deleted) videos by itself: when the app opens and when you come back to it
  const autoScan = useCallback(async () => {
    if (scanningRef.current || Date.now() - lastAutoScan.current < 15000) {
      return;
    }
    scanningRef.current = true;
    lastAutoScan.current = Date.now();

    try {
      let allowed = await hasVideoPermission();
      if (!allowed && (await MediaRepository.countFiles()) === 0) {
        allowed = await requestVideoPermission(); // very first start: ask once
      }
      if (allowed) {
        const result = await scanDeviceForVideos();
        bump();
        if (result.added > 0) {
          setToast(`${result.added} new video${result.added === 1 ? '' : 's'} added`);
        } else if (result.removed > 0) {
          setToast(`${result.removed} deleted video${result.removed === 1 ? '' : 's'} removed`);
        }
      }
    } catch (e) {
      console.warn('Automatic scan failed', e);
    } finally {
      scanningRef.current = false;
    }
    runBackgroundWork();
  }, [bump, runBackgroundWork]);

  useEffect(() => {
    autoScan();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        autoScan();
      }
    });
    return () => sub.remove();
  }, [autoScan]);

  const handleRescan = async () => {
    if (scanning) {
      return;
    }

    const allowed = await requestVideoPermission();
    if (!allowed) {
      Alert.alert('Permission needed', `Allow access to videos so ${APP_NAME} can scan your library.`);
      return;
    }

    setScanning(true);
    try {
      const result = await scanDeviceForVideos();
      bump();
      Alert.alert(
        'Scan complete',
        `Found ${result.scanned} videos on this phone. ${result.added} new` +
          (result.removed > 0 ? `, ${result.removed} deleted ones removed` : '') +
          '. Posters, descriptions and episode pictures are loading in the background.',
      );
      runBackgroundWork();
    } catch (e: any) {
      Alert.alert('Scan failed', e?.message ?? String(e));
    } finally {
      setScanning(false);
    }
  };

  return (
    <LibraryContext.Provider value={{ version, bump }}>
      <View style={{ flex: 1 }}>
        <Drawer.Navigator
          drawerContent={(props) => <CustomDrawerContent {...props} />}
          screenOptions={({ navigation }) => ({
            header: () => (
              <SafeAreaView edges={['top']} style={{ backgroundColor: colors.background }}>
                <View style={styles.customHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    {!isWide && (
                      <TouchableOpacity onPress={() => navigation.openDrawer()} style={{ padding: 8 }}>
                        <Icon name="menu" size={26} color={colors.textPrimary} />
                      </TouchableOpacity>
                    )}
                    <Image source={logoMark} style={{ width: 30, height: 30, marginLeft: 8 }} />
                    <Text style={{ color: colors.accent, fontWeight: '900', fontSize: 20, letterSpacing: 1, marginLeft: 8 }}>{APP_NAME}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <TouchableOpacity style={{ marginRight: 16 }} onPress={() => navigation.navigate('Search')}>
                      <Icon name="search" size={24} color={colors.textPrimary} />
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.profileBtn} onPress={() => setProfileMenuVisible(true)}>
                      <Text style={{ color: colors.accent, fontWeight: 'bold' }}>U</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <Modal visible={profileMenuVisible} transparent={true} animationType="fade" onRequestClose={() => setProfileMenuVisible(false)}>
                  <Pressable style={styles.modalOverlay} onPress={() => setProfileMenuVisible(false)}>
                    <View style={styles.dropdownMenu}>
                      <View style={styles.dropdownHeader}>
                        <Text style={styles.dropdownTitle}>My {APP_NAME}</Text>
                        <Text style={styles.dropdownSubtitle}>On this phone only</Text>
                      </View>
                      <TouchableOpacity style={styles.dropdownItem} onPress={() => { setProfileMenuVisible(false); navigation.navigate('Settings'); }}>
                        <Icon name="settings" size={18} color={colors.textPrimary} />
                        <Text style={{ color: colors.textPrimary, marginLeft: 10 }}>Settings</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.dropdownItem} onPress={() => { setProfileMenuVisible(false); handleRescan(); }}>
                        <Icon name="refresh" size={18} color={colors.textPrimary} />
                        <Text style={{ color: colors.textPrimary, marginLeft: 10 }}>{scanning ? 'Scanning...' : 'Rescan library'}</Text>
                      </TouchableOpacity>
                    </View>
                  </Pressable>
                </Modal>
              </SafeAreaView>
            ),
            drawerType: isWide ? 'permanent' : 'slide',
            overlayColor: 'rgba(0,0,0,0.6)',
            drawerStyle: { backgroundColor: colors.surface, width: layout.sidebarExpandedWidth },
            drawerActiveTintColor: colors.accent,
            drawerInactiveTintColor: colors.textSecondary,
          })}
        >
          <Drawer.Screen
            name="Home"
            component={HomeScreen}
            options={{ drawerIcon: ({ color }) => <Icon name="home" size={22} color={color} /> }}
          />
          <Drawer.Screen name="Series" options={{ drawerIcon: ({ color }) => <Icon name="tv" size={22} color={color} /> }}>
            {() => <GridScreen category="Series" />}
          </Drawer.Screen>
          <Drawer.Screen name="Anime" options={{ drawerIcon: ({ color }) => <Icon name="star" size={22} color={color} /> }}>
            {() => <GridScreen category="Anime" />}
          </Drawer.Screen>
          <Drawer.Screen name="Movies" options={{ drawerIcon: ({ color }) => <Icon name="movie" size={22} color={color} /> }}>
            {() => <GridScreen category="Movie" />}
          </Drawer.Screen>
          <Drawer.Screen name="Documentaries" options={{ drawerIcon: ({ color }) => <Icon name="book" size={22} color={color} /> }}>
            {() => <GridScreen category="Documentary" />}
          </Drawer.Screen>
          <Drawer.Screen name="Favourites" options={{ drawerIcon: ({ color }) => <Icon name="heart" size={22} color={color} /> }}>
            {() => <GridScreen category="Favourites" />}
          </Drawer.Screen>
          <Drawer.Screen
            name="Guides"
            component={GuidesScreen}
            options={{ drawerIcon: ({ color }) => <Icon name="info" size={22} color={color} /> }}
          />
          <Drawer.Screen name="Search" component={SearchScreen} options={{ drawerLabel: () => null, drawerItemStyle: { height: 0 } }} />
          <Drawer.Screen
            name="Settings"
            component={SettingsScreen}
            options={{ drawerIcon: ({ color }) => <Icon name="settings" size={22} color={color} /> }}
          />
        </Drawer.Navigator>

        <Toast message={toast} onHide={() => setToast(null)} />
      </View>
    </LibraryContext.Provider>
  );
};

export const AppNavigator = () => {
  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false, ...TransitionPresets.FadeFromBottomAndroid }}>
        <Stack.Screen name="MainTabs" component={DrawerNavigator} />
        <Stack.Screen name="Detail" component={DetailScreen} options={{ ...TransitionPresets.ScaleFromCenterAndroid }} />
        <Stack.Screen
          name="Player"
          component={PlayerScreen}
          options={{ ...TransitionPresets.FadeFromBottomAndroid, gestureEnabled: false }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
};

// --- STYLES ---
const styles = StyleSheet.create({
  drawerHeader: { padding: 20, borderBottomWidth: 1, borderBottomColor: colors.border },
  logo: { color: colors.accent, fontSize: 24, fontWeight: 'bold', letterSpacing: 2 },

  customHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.background },
  profileBtn: { width: 32, height: 32, borderRadius: 16, borderWidth: 2, borderColor: colors.accent, justifyContent: 'center', alignItems: 'center' },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-start', alignItems: 'flex-end' },
  dropdownMenu: { marginTop: 80, marginRight: 16, backgroundColor: colors.surfaceElevated, borderRadius: 8, width: 200, borderWidth: 1, borderColor: colors.border, elevation: 5 },
  dropdownHeader: { padding: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  dropdownTitle: { color: colors.textPrimary, fontWeight: 'bold', fontSize: 14 },
  dropdownSubtitle: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  dropdownItem: { padding: 12, flexDirection: 'row', alignItems: 'center' },

  updateBanner: { flexDirection: 'row', alignItems: 'center', margin: 16, marginBottom: 0, padding: 12, backgroundColor: colors.surface, borderRadius: 10, borderWidth: 1, borderColor: colors.accent },
  updateTitle: { color: colors.accent, fontWeight: 'bold', fontSize: 14 },
  updateText: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  updateBtn: { backgroundColor: colors.accent, padding: 10, borderRadius: 8, marginLeft: 8 },

  emptyBox: { margin: 16, padding: 20, backgroundColor: colors.surface, borderRadius: 12 },
  emptyTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: 'bold', marginBottom: 6 },
  emptyText: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  banner: { margin: 16, padding: 20, backgroundColor: '#3a1e14', borderRadius: 12, borderWidth: 1, borderColor: '#5a2a1a' },
  bannerFeatured: { color: colors.accent, fontSize: 12, fontWeight: 'bold', letterSpacing: 1, marginBottom: 8 },
  bannerTitle: { color: colors.textPrimary, fontSize: 28, fontWeight: '900', marginBottom: 4 },
  bannerSubtitle: { color: colors.textSecondary, fontSize: 14 },
  playBtn: { backgroundColor: colors.accent, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8, marginRight: 12 },
  favBtn: { borderWidth: 1, borderColor: colors.border, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8 },
  section: { marginTop: 24 },
  sectionTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: 'bold', marginLeft: 16, marginBottom: 12 },
  sectionTitleFlat: { color: colors.textPrimary, fontSize: 18, fontWeight: 'bold', marginBottom: 12 },

  hCard: { marginLeft: 16 },
  hPoster: { width: '100%', aspectRatio: 2 / 3, borderRadius: 8, justifyContent: 'center', alignItems: 'center', marginBottom: 8, overflow: 'hidden' },
  posterText: { fontSize: 32, color: colors.textMuted, fontWeight: 'bold' },
  cardTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  cardSubtitle: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },

  gridHeader: { padding: 16, paddingBottom: 8 },
  gridTitle: { color: colors.textPrimary, fontSize: 32, fontWeight: '900' },
  gridSubtitle: { color: colors.textSecondary, fontSize: 14, marginTop: 4 },
  chipScroll: { maxHeight: 44, marginBottom: 8, flexGrow: 0 },
  filterPillActive: { backgroundColor: colors.accent, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, marginRight: 8, justifyContent: 'center' },
  filterPill: { borderWidth: 1, borderColor: colors.border, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, marginRight: 8, justifyContent: 'center' },
  sortLabel: { color: colors.textMuted, fontSize: 12, alignSelf: 'center', marginRight: 10, textTransform: 'uppercase', letterSpacing: 1 },
  sortPill: { paddingHorizontal: 12, paddingVertical: 6, marginRight: 4, justifyContent: 'center' },
  sortPillActive: { paddingHorizontal: 12, paddingVertical: 6, marginRight: 4, justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: colors.accent },
  gridCard: { marginBottom: 20 },
  gridPoster: { width: '100%', aspectRatio: 2 / 3, borderRadius: 8, justifyContent: 'center', alignItems: 'center', marginBottom: 8, overflow: 'hidden' },

  settingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  reviewCard: { backgroundColor: colors.surface, padding: 16, borderRadius: 8, marginBottom: 12 },
  reviewBtn: { backgroundColor: colors.accentMuted, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 4 },

  searchInput: { backgroundColor: colors.surfaceElevated, color: colors.textPrimary, padding: 16, borderRadius: 8, fontSize: 16, marginBottom: 16 },
  searchResultRow: { flexDirection: 'row', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
});
