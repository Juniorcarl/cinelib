import { TMDB_API_KEY } from '../../config';

const BASE_URL = 'https://api.themoviedb.org/3';
const IMAGE_BASE_URL = 'https://image.tmdb.org/t/p/w500';

export interface TitleMetadata {
  tmdbId: number;
  tmdbType: 'movie' | 'tv';
  posterUrl: string | null;
  overview: string;
  rating: number | null;
  isAnime: boolean;
}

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
    // Animation made in Japan = anime
    isAnime:
      Array.isArray(best.genre_ids) &&
      best.genre_ids.includes(16) &&
      best.original_language === 'ja',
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