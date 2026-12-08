import { TMDB_API_KEY } from '../../config';

const BASE_URL = 'https://api.themoviedb.org/3';
const IMAGE_BASE_URL = 'https://image.tmdb.org/t/p/w500';

/**
 * Returns a poster URL, or null if TMDB has nothing for this title.
 * THROWS on network/API errors so the caller can tell "not found" from "offline".
 */
export const fetchMoviePoster = async (
  title: string,
  year: number | null = null,
): Promise<string | null> => {
  const query = encodeURIComponent(title);
  const response = await fetch(
    `${BASE_URL}/search/multi?api_key=${TMDB_API_KEY}&query=${query}&include_adult=false`,
  );

  if (!response.ok) {
    throw new Error(`TMDB error ${response.status}`);
  }

  const data = await response.json();
  const results: any[] = (data.results || []).filter(
    (r: any) => (r.media_type === 'movie' || r.media_type === 'tv') && r.poster_path,
  );

  if (results.length === 0) {
    return null;
  }

  // Prefer the result whose year matches the filename
  let best = results[0];
  if (year) {
    const sameYear = results.find((r: any) => {
      const date: string = r.release_date || r.first_air_date || '';
      return date.startsWith(String(year));
    });
    if (sameYear) {
      best = sameYear;
    }
  }

  return `${IMAGE_BASE_URL}${best.poster_path}`;
};