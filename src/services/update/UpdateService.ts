import { BUILD_TAG } from '../../buildInfo';
import { UPDATE_REPO } from '../../brand';

export interface UpdateInfo {
  available: boolean;
  isDevBuild: boolean;
  installedTag: string;
  latestTag: string;
  pageUrl: string;
  apkUrl: string | null;
  notes: string;
}

/**
 * Looks at the latest GitHub release of UPDATE_REPO and compares it with the
 * release this app was built from. Throws if the check cannot be done
 * (offline, or the repository is private).
 */
export const checkForUpdate = async (): Promise<UpdateInfo> => {
  const response = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json' },
  });

  if (response.status === 404) {
    throw new Error('No public release found. (The update check only works if the repository is public.)');
  }
  if (!response.ok) {
    throw new Error(`GitHub answered with error ${response.status}`);
  }

  const data = await response.json();
  const apk = (data.assets || []).find((a: any) => /\.apk$/i.test(a.name));
  const isDevBuild = BUILD_TAG === 'dev';

  return {
    available: !isDevBuild && data.tag_name !== BUILD_TAG,
    isDevBuild,
    installedTag: BUILD_TAG,
    latestTag: data.tag_name,
    pageUrl: data.html_url,
    apkUrl: apk ? apk.browser_download_url : null,
    notes: data.body || '',
  };
};
