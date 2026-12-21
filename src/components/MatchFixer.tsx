import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  FlatList,
  Image,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { searchTitles, SearchResult } from '../services/metadata/TMDBService';
import { Icon } from './Icon';
import { FilmLoader } from './FilmLoader';

/**
 * "Wrong match?" screen: search TMDB by hand and pick the right movie or show.
 */
export const MatchFixer = ({
  visible,
  initialQuery,
  onClose,
  onPick,
}: {
  visible: boolean;
  initialQuery: string;
  onClose: () => void;
  onPick: (result: SearchResult) => void;
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<any>(null);

  const runSearch = async (text: string) => {
    if (text.trim().length < 2) {
      setResults([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setResults(await searchTitles(text.trim()));
    } catch (e: any) {
      setError('Could not search. Check your internet connection.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (visible) {
      setQuery(initialQuery);
      runSearch(initialQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const onChange = (text: string) => {
    setQuery(text);
    if (timer.current) {
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(() => runSearch(text), 500);
  };

  const renderItem = ({ item }: { item: SearchResult }) => (
    <TouchableOpacity style={styles.row} onPress={() => onPick(item)} activeOpacity={0.7}>
      <View style={styles.poster}>
        {item.posterUrl ? <Image source={{ uri: item.posterUrl }} style={StyleSheet.absoluteFill} /> : null}
      </View>
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={styles.title} numberOfLines={2}>
          {item.title}
          {item.year ? `  (${item.year})` : ''}
        </Text>
        <Text style={styles.type}>{item.tmdbType === 'tv' ? 'TV show' : 'Movie'}</Text>
        <Text style={styles.overview} numberOfLines={3}>
          {item.overview || 'No description.'}
        </Text>
      </View>
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={{ padding: 8 }}>
            <Icon name="back" size={24} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Find the right title</Text>
        </View>

        <TextInput
          style={styles.input}
          value={query}
          onChangeText={onChange}
          placeholder="Type the real title..."
          placeholderTextColor={colors.textMuted}
          autoFocus
          returnKeyType="search"
          onSubmitEditing={() => runSearch(query)}
        />

        {loading ? (
          <View style={{ marginTop: 30 }}>
            <FilmLoader size={40} />
          </View>
        ) : error ? (
          <Text style={styles.message}>{error}</Text>
        ) : (
          <FlatList
            data={results}
            keyExtractor={(item) => `${item.tmdbType}-${item.tmdbId}`}
            renderItem={renderItem}
            contentContainerStyle={{ padding: 16 }}
            ListEmptyComponent={<Text style={styles.message}>No results.</Text>}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 8 },
  headerTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: 'bold', marginLeft: 8 },
  input: { backgroundColor: colors.surfaceElevated, color: colors.textPrimary, marginHorizontal: 16, padding: 14, borderRadius: 8, fontSize: 16 },
  row: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: 10, padding: 10, marginBottom: 12 },
  poster: { width: 70, height: 105, borderRadius: 6, backgroundColor: '#2b2b36', overflow: 'hidden' },
  title: { color: colors.textPrimary, fontSize: 15, fontWeight: 'bold' },
  type: { color: colors.accent, fontSize: 11, marginTop: 2, marginBottom: 4 },
  overview: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  message: { color: colors.textMuted, textAlign: 'center', marginTop: 30, paddingHorizontal: 24 },
});
