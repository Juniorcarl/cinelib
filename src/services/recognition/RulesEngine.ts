export interface ParsedMedia {
  title: string;
  year: number | null;
  category: 'Movie' | 'Series' | 'Anime' | 'Documentary' | 'Unknown';
  seasonNumber: number;
  episodeNumber: number;
  confidence: 'high' | 'medium' | 'low';
}

const JUNK_WORDS = [
  '2160p', '1080p', '720p', '480p', '4k', 'uhd', 'hdr', 'hdr10',
  'bluray', 'blu-ray', 'brrip', 'bdrip', 'webrip', 'web-dl', 'webdl', 'web',
  'hdrip', 'dvdrip', 'hdtv', 'remux',
  'x264', 'x265', 'h264', 'h265', 'hevc', 'avc', '10bit',
  'aac', 'ac3', 'dts', 'ddp5', 'atmos',
  'yify', 'yts', 'rarbg', 'extended', 'unrated', 'remastered', 'proper', 'repack',
];

export const parseFilename = (filename: string, folder: string = ''): ParsedMedia => {
  const originalName = filename.replace(/\.[^/.]+$/, '');
  const cleanName = originalName.toLowerCase();
  const folderLower = folder.toLowerCase();

  let seasonNumber = 1;
  let episodeNumber = 1;
  let confidence: 'high' | 'medium' | 'low' = 'low';

  // 1. Junk filter: phone videos, WhatsApp, screen recordings...
  const junkFolderKeywords = [
    'whatsapp', 'camera', 'dcim', 'screenrecord', 'screen record',
    'screenshots', 'snapchat', 'instagram', 'tiktok', 'recordings',
  ];
  const junkNameKeywords = [
    'whatsapp', 'screen record', 'screenrecord', 'screen_record', 'video_', 'vid_',
  ];
  // IMG_0892, VID_2024..., PXL_2024..., MOV_0012, MVI_1234, DSC01234
  const phoneNamePattern = /^(img|vid|pxl|mov|mvi|dsc|video|trim)[\s._-]*\d+/i;
  // 20241208_120533 or 2024-12-08 12.05.33 (camera date names)
  const dateNamePattern = /^(\d{8}[\s._-]?\d{6}|\d{4}-\d{2}-\d{2})/;

  const isJunk =
    junkFolderKeywords.some(k => folderLower.includes(k)) ||
    junkNameKeywords.some(k => cleanName.includes(k)) ||
    phoneNamePattern.test(originalName) ||
    dateNamePattern.test(originalName);

  if (isJunk) {
    return { title: '', year: null, category: 'Unknown', seasonNumber: 0, episodeNumber: 0, confidence: 'low' };
  }

  // 2. Season and episode: S01E02, s1.e2 or 1x02
  const seMatch =
    cleanName.match(/s(\d+)[\s._-]*e(\d+)/i) || cleanName.match(/\b(\d{1,2})x(\d{2,3})\b/i);
  if (seMatch) {
    seasonNumber = parseInt(seMatch[1], 10);
    episodeNumber = parseInt(seMatch[2], 10);
    confidence = 'high';
  }

  // Anime / fansub style with no season: "Show - 045", "Show EP045", "Show E12"
  let epOnlyMatch: RegExpMatchArray | null = null;
  if (!seMatch) {
    epOnlyMatch =
      originalName.match(/[\s._-]+(?:ep|episode|e)[\s._-]*(\d{1,3})(?!\d)/i) ||
      originalName.match(/\s-\s(\d{1,3})(?:v\d)?(?=[\s._\[(-]|$)/);
    if (epOnlyMatch) {
      seasonNumber = 1;
      episodeNumber = parseInt(epOnlyMatch[1], 10);
      confidence = 'medium';
    }
  }

  // 3. Year: use the LAST year found (e.g. "Blade Runner 2049 (2017)")
  let yearMatch: RegExpExecArray | null = null;
  const yearRegex = /\b(19|20)\d{2}\b/g;
  let m: RegExpExecArray | null;
  while ((m = yearRegex.exec(originalName)) !== null) {
    yearMatch = m;
  }
  const year = yearMatch ? parseInt(yearMatch[0], 10) : null;
  if (year) {
    confidence = 'high';
  }

  // 4. Clean title: keep only what comes before the episode tag / year
  let rawTitle = originalName;
  const cutPoints: number[] = [];
  if (seMatch && seMatch.index !== undefined && seMatch.index > 0) {
    cutPoints.push(seMatch.index);
  }
  if (yearMatch && yearMatch.index > 0) {
    cutPoints.push(yearMatch.index);
  }
  if (epOnlyMatch && epOnlyMatch.index !== undefined && epOnlyMatch.index > 0) {
    cutPoints.push(epOnlyMatch.index);
  }
  if (cutPoints.length > 0) {
    rawTitle = originalName.slice(0, Math.min(...cutPoints));
  }

  let title = rawTitle
    .replace(/\[[^\]]*\]/g, ' ')      // [Fansub] [1080p]
    .replace(/\(\s*\)/g, ' ')         // empty brackets left after removing the year
    .replace(/[._]/g, ' ')
    .trim();

  JUNK_WORDS.forEach(word => {
    const escaped = word.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
    title = title.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), ' ');
  });
  title = title.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();

  // 5. Category
  let category: ParsedMedia['category'] = 'Unknown';
  const combinedContext = `${folderLower} ${cleanName}`.replace(/[._/\\-]/g, ' ');

  if (/\banime\b/.test(combinedContext) || /\b(sub|subs|subbed)\b/.test(combinedContext)) {
    category = 'Anime';
    confidence = 'high';
  } else if (/\b(documentary|documentaries|bbc|natgeo|national geographic)\b/.test(combinedContext)) {
    category = 'Documentary';
    confidence = 'high';
  } else if (seMatch) {
    category = 'Series';
  } else if (epOnlyMatch && !year) {
    category = 'Series';
  } else if (year) {
    category = 'Movie';
  } else if (folderLower.includes('movies')) {
    category = 'Movie';
    confidence = 'medium';
  } else if (folderLower.includes('series') || folderLower.includes('tv')) {
    category = 'Series';
    confidence = 'medium';
  }

  return { title, year, category, seasonNumber, episodeNumber, confidence };
};
