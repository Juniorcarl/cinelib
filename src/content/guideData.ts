// ---------------------------------------------------------------------------
// GUIDES + LINKS
// Edit this file to add your own guides. Each guide has:
//   title, description, steps (a list of short instructions) and links.
// Links open in the phone's browser. Set `placeholder: true` on a guide that
// still needs your content (it shows a "coming soon" tag).
// ---------------------------------------------------------------------------

export interface GuideLink {
  label: string;
  url: string;
  note?: string;
}

export interface Guide {
  id: string;
  title: string;
  description: string;
  steps: string[];
  links: GuideLink[];
  placeholder?: boolean;
}

export const GUIDES: Guide[] = [
  {
    id: 'where-to-get',
    title: 'Where to get movies and shows',
    description: 'TODO: write your guide here. Explain where people can get content and which sources you recommend.',
    steps: [
      'TODO: step 1',
      'TODO: step 2',
      'TODO: step 3',
    ],
    links: [
      // Example of how a link looks. Replace with your own:
      // { label: 'Site name', url: 'https://example.com', note: 'What it is good for' },
    ],
    placeholder: true,
  },
  {
    id: 'download-guide',
    title: 'How to download and save to your phone',
    description: 'TODO: write your guide here. Explain how to download a file and where it ends up on the phone.',
    steps: ['TODO: step 1', 'TODO: step 2'],
    links: [],
    placeholder: true,
  },
  {
    id: 'copy-from-pc',
    title: 'Copy videos from your computer',
    description: 'The easiest way to fill your library.',
    steps: [
      'Connect your phone to the computer with a USB cable.',
      'On the phone, tap the "USB" notification and choose File transfer.',
      'Open the phone in your computer and copy your videos into a folder such as Movies or Series.',
      'Open the app, then use the menu at the top right and choose Rescan library.',
    ],
    links: [],
  },
  {
    id: 'naming',
    title: 'Name your files so they are recognised',
    description: 'The app finds posters and descriptions from the file name.',
    steps: [
      'Movies: Movie Name (2019).mkv  or  Movie.Name.2019.1080p.mkv',
      'Series: Show Name S01E03.mkv',
      'Anime: Show Name - 045.mkv  or  Show Name S02E05.mkv',
      'Keep each show in its own folder if you can. It is not required, but it helps.',
      'If something is wrong, open it and use "Wrong category?" to fix it.',
    ],
    links: [],
  },
];
