import { TMDB_API_KEY } from '../../config';

const BASE_URL = 'https://api.themoviedb.org/3';
const IMAGE_BASE_URL = 'https://image.tmdb.org/t/p/w500';

export interface TitleMetadata {
  tmdbId: number;
  tmdbType: 'movie' | 'tv';
  posterUrl: string | null;
  overview: string;
  rating: number | null;
  // Animation made in Japan = anime
  isAnime: boolean;
  // Genre names joined with "|" (for example "Action|Comedy")
  genres: string;
}

export interface SearchResult extends TitleMetadata {
  title: string;
  year: number | null;
}

// TMDB genre ids -> names (movies and TV)
const GENRE_NAMES: Record<number, string> = {
  28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary',
  18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music',
  9648: 'Mystery', 10749: 'Romance', 878: 'Science Fiction', 10770: 'TV Movie', 53: 'Thriller',
  10752: 'War', 37: 'Western', 10759: 'Action & Adventure', 10762: 'Kids', 10763: 'News',
  10764: 'Reality', 10765: 'Sci-Fi & Fantasy', 10766: 'Soap', 10767: 'Talk', 10768: 'War & Politics',
};

const genreNames = (ids: any): string =>
  (Array.isArray(ids) ? ids : [])
    .map((id: number) => GENRE_NAMES[id])
    .filter(Boolean)
    .join('|');

export interface EpisodeInfo {
  name: string;
  overview: string;
}

/**
 * Looks a movie or show up on TMDB.
 * Returns null if nothing matches. THROWS on network/API errors so the caller
 * can tell "not found" apart from "offline".
 */
export const fetchTitleMetadata = async (
  title: string,
  year: number | null = null,
): Promise<TitleMetadata | null> => {
  const query = encodeURIComponent(title);
  const response = await fetch(
    `${BASE_URL}/search/multi?api_key=${TMDB_API_KEY}&query=${query}&include_adult=false`,
  );

  if (!response.ok) {
    throw new Error(`TMDB error ${response.status}`);
  }

  const data = await response.json();
  const results: any[] = (data.results || []).filter(
    (r: any) => r.media_type === 'movie' || r.media_type === 'tv',
  );

  if (results.length === 0) {
    return null;
  }

  // Prefer results that have a poster, then the one whose year matches the filename
  const withPoster = results.filter((r: any) => r.poster_path);
  const pool = withPoster.length > 0 ? withPoster : results;

  let best = pool[0];
  if (year) {
    const sameYear = pool.find((r: any) => {
      const date: string = r.release_date || r.first_air_date || '';
      return date.startsWith(String(year));
    });
    if (sameYear) {
      best = sameYear;
    }
  }

  return {
    tmdbId: best.id,
    tmdbType: best.media_type,
    posterUrl: best.poster_path ? `${IMAGE_BASE_URL}${best.poster_path}` : null,
    overview: best.overview || '',
    rating: typeof best.vote_average === 'number' && best.vote_average > 0 ? best.vote_average : null,
    isAnime: Array.isArray(best.genre_ids) && best.genre_ids.includes(16) && best.original_language === 'ja',
    genres: genreNames(best.genre_ids),
  };
};

// Old name, kept so nothing breaks
export const fetchMoviePoster = async (
  title: string,
  year: number | null = null,
): Promise<string | null> => {
  const meta = await fetchTitleMetadata(title, year);
  return meta?.posterUrl ?? null;
};

/**
 * Titles and descriptions of every episode in one season (one request per season).
 * Returns null if TMDB does not have that season.
 */
export const fetchSeasonEpisodes = async (
  tvId: number,
  season: number,
): Promise<Record<number, EpisodeInfo> | null> => {
  const response = await fetch(`${BASE_URL}/tv/${tvId}/season/${season}?api_key=${TMDB_API_KEY}`);

  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`TMDB error ${response.status}`);
  }

  const data = await response.json();
  const map: Record<number, EpisodeInfo> = {};
  for (const ep of data.episodes || []) {
    map[ep.episode_number] = { name: ep.name || '', overview: ep.overview || '' };
  }
  return map;
};

const yearOf = (r: any): number | null => {
  const date: string = r.release_date || r.first_air_date || '';
  const y = parseInt(date.slice(0, 4), 10);
  return Number.isFinite(y) ? y : null;
};

/** Free-text search, used by the "Wrong match?" screen. */
export const searchTitles = async (query: string): Promise<SearchResult[]> => {
  const response = await fetch(
    `${BASE_URL}/search/multi?api_key=${TMDB_API_KEY}&query=${encodeURIComponent(query)}&include_adult=false`,
  );
  if (!response.ok) {
    throw new Error(`TMDB error ${response.status}`);
  }
  const data = await response.json();
  return (data.results || [])
    .filter((r: any) => r.media_type === 'movie' || r.media_type === 'tv')
    .slice(0, 20)
    .map((r: any) => ({
      tmdbId: r.id,
      tmdbType: r.media_type,
      title: r.title || r.name || 'Untitled',
      year: yearOf(r),
      posterUrl: r.poster_path ? `${IMAGE_BASE_URL}${r.poster_path}` : null,
      overview: r.overview || '',
      rating: typeof r.vote_average === 'number' && r.vote_average > 0 ? r.vote_average : null,
      isAnime: Array.isArray(r.genre_ids) && r.genre_ids.includes(16) && r.original_language === 'ja',
      genres: genreNames(r.genre_ids),
    }));
};

/** Full details for one known title (used for manual matches and for filling in genres). */
export const fetchDetailsById = async (
  tmdbId: number,
  type: 'movie' | 'tv',
): Promise<TitleMetadata | null> => {
  const response = await fetch(`${BASE_URL}/${type}/${tmdbId}?api_key=${TMDB_API_KEY}`);
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`TMDB error ${response.status}`);
  }
  const d = await response.json();
  const genreList: any[] = d.genres || [];
  return {
    tmdbId: d.id,
    tmdbType: type,
    posterUrl: d.poster_path ? `${IMAGE_BASE_URL}${d.poster_path}` : null,
    overview: d.overview || '',
    rating: typeof d.vote_average === 'number' && d.vote_average > 0 ? d.vote_average : null,
    isAnime: genreList.some((g) => g.id === 16) && d.original_language === 'ja',
    genres: genreList.map((g) => g.name).join('|'),
  };
};
