import { parseFilename } from '../services/recognition/RulesEngine';

// Rows from the database use snake_case, so every helper checks both spellings.

export const getPosterUrl = (item: any): string | null => item?.posterUrl || item?.poster_url || null;

export const getThumbUri = (item: any): string | null => {
  const p: string | undefined = item?.thumbnailPath || item?.thumbnail_path;
  return p ? `file://${p}` : null;
};

export const getOverview = (item: any): string => item?.overview || '';
export const getEpisodeTitle = (item: any): string => item?.episodeTitle || item?.episode_title || '';
export const getEpisodeOverview = (item: any): string => item?.episodeOverview || item?.episode_overview || '';
export const getRating = (item: any): number | null => item?.rating || null;

export const displayTitle = (item: any): string => {
  const parsed = parseFilename(item?.filename || '');
  return parsed.title || (item?.filename || '').replace(/\.[^/.]+$/, '');
};

export const episodeTag = (filename: string): string => {
  const p = parseFilename(filename);
  return `S${p.seasonNumber.toString().padStart(2, '0')}E${p.episodeNumber.toString().padStart(2, '0')}`;
};

export const isShow = (item: any): boolean => item?.category === 'Series' || item?.category === 'Anime';

// Favourites are stored per title (all episodes of a show share one favourite)
export const titleKey = (item: any): string => displayTitle(item).toLowerCase();
