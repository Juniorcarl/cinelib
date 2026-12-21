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

export interface GuideStep {
  text: string;
  images?: string[]; // filenames in src/assets/guides/<guide-id>/
}

export interface Guide {
  id: string;
  title: string;
  description: string;
  steps: GuideStep[];
  links: GuideLink[];
  placeholder?: boolean;
}

export const GUIDES: Guide[] = [
  {
    id: 'where-to-get',
    title: 'Where to get movies and shows',
    description: 'TODO: write your guide here. Explain where people can get content and which sources you recommend.',
    steps: [
      { text: 'TODO: step 1' },
      { text: 'TODO: step 2' },
      { text: 'TODO: step 3' },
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
    description:
      'Use Filmxy in your phone browser. Ads may open — press Back to return. Then open CineLib and wait for the new video to appear.',
    steps: [
      {
        text: 'Tap the Filmxy link below.',
        images: ['01-filmxy-login.png'],
      },
      {
        text: 'First time? Tap “Create your Account”, sign up, then sign in. Already have an account? Just sign in.',
        images: ['01-filmxy-login.png'],
      },
      {
        text: 'You are on the home page. Scroll to see Latest Movies, TV Series and Anime.',
        images: ['02-filmxy-home.png', '05-latest-anime.png', '06-latest-tv.png'],
      },
      {
        text: 'Use the sidebar to browse categories, or use Search at the top.',
        images: ['03-filmxy-sidebar.png', '04-filmxy-welcome.png'],
      },
      {
        text: 'Tap the movie or show you want.',
        images: ['07-filmxy-show-page.png'],
      },
      {
        text: 'Scroll down and tap DOWNLOAD.',
        images: ['07-filmxy-show-page.png'],
      },
      {
        text: 'On ouo.press, wait for the button to highlight, then tap it.',
        images: ['08-ouo-wait-get-link.png'],
      },
      {
        text: 'If an ad opens, press Back to return. Keep tapping until you reach the Get Link page.',
        images: ['09-ouo-ad.png', '10-ouo-get-link.png'],
      },
      {
        text: 'On the Get Link page, do the same: wait, tap the highlighted button, and use Back after any ad. Repeat until you reach the direct download page.',
        images: ['10-ouo-get-link.png', '11-filmxy-direct-download.png'],
      },
      {
        text: 'Choose episode (for series) and resolution: 1080p, 720p or 480p. Tap that Download button.',
        images: ['11-filmxy-direct-download.png'],
      },
      {
        text: 'A “Downloading file…” popup appears. Wait for the download to finish.',
        images: ['13-filmxy-download-popup.png', '12-android-downloads.png'],
      },
      {
        text: 'Open CineLib. It shows “1 new video added”. Wait a few seconds for data to load.',
        images: ['14-cinelib-new-video-toast.png', '15-cinelib-recently-added.png'],
      },
      {
        text: 'Tap the new video and press Play. Enjoy.',
        images: ['16-cinelib-show-detail.png'],
      },
    ],
    links: [
      {
        label: 'Open Filmxy',
        url: 'https://www.filmxy.vip/',
        note: 'Sign up first if you are a new user, then sign in.',
      },
    ],
  },
  {
    id: 'copy-from-pc',
    title: 'Copy videos from your computer',
    description: 'The easiest way to fill your library.',
    steps: [
      { text: 'Connect your phone to the computer with a USB cable.' },
      { text: 'On the phone, tap the "USB" notification and choose File transfer.' },
      { text: 'Open the phone in your computer and copy your videos into a folder such as Movies or Series.' },
      { text: 'Open the app, then use the menu at the top right and choose Rescan library.' },
    ],
    links: [],
  },
  {
    id: 'naming',
    title: 'Name your files so they are recognised',
    description: 'The app finds posters and descriptions from the file name.',
    steps: [
      { text: 'Movies: Movie Name (2019).mkv  or  Movie.Name.2019.1080p.mkv' },
      { text: 'Series: Show Name S01E03.mkv' },
      { text: 'Anime: Show Name - 045.mkv  or  Show Name S02E05.mkv' },
      { text: 'Keep each show in its own folder if you can. It is not required, but it helps.' },
      { text: 'If something is wrong, open it and use "Wrong category?" to fix it.' },
    ],
    links: [],
  },
];