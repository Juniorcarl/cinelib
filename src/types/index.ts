export type ReviewStatus = 'confirmed' | 'needs_review' | 'ignored';

export interface MediaFile {
  id: number;
  path: string;
  filename: string;
  sizeBytes: number;
  durationMs: number | null;
  category: string | null;
  titleId: number | null;
  posterUrl: string | null;
  reviewStatus: ReviewStatus;
  // Metadata for grouping
  parsedTitle?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  // Set by groupLibrary(): how many episodes this card stands for
  episodeCount?: number;
  latestId?: number;
  genres?: string | null;
  nextUpLabel?: string;
  // Filled in by the metadata + thumbnail services (the database returns these as snake_case too)
  overview?: string | null;
  tmdbId?: number | null;
  rating?: number | null;
  thumbnailPath?: string | null;
  episodeTitle?: string | null;
  episodeOverview?: string | null;
}
