import { NativeModules, DeviceEventEmitter } from 'react-native';

// All of these talk to MediaScannerModule.kt. If an older APK without the
// new methods is installed, they quietly do nothing instead of crashing.
const Native: any = NativeModules.MediaScanner;

export type OrientationMode = 'auto' | 'landscape' | 'portrait';

export const setOrientation = (mode: OrientationMode) => {
  try {
    Native?.setOrientation?.(mode);
  } catch {}
};

export const setImmersive = (enabled: boolean) => {
  try {
    Native?.setImmersive?.(enabled);
  } catch {}
};

export const setPipEnabled = (enabled: boolean) => {
  try {
    Native?.setPipEnabled?.(enabled);
  } catch {}
};

export const setPipAspect = (width: number, height: number) => {
  try {
    Native?.setPipAspect?.(width, height);
  } catch {}
};

export const enterPip = async (): Promise<boolean> => {
  try {
    return !!(await Native?.enterPip?.());
  } catch {
    return false;
  }
};

// Returns an "unsubscribe" function
export const subscribePipChanges = (callback: (inPip: boolean) => void) => {
  const sub = DeviceEventEmitter.addListener('PipModeChanged', callback);
  return () => sub.remove();
};

export const generateThumbnail = (path: string, name: string, timeMs: number): Promise<string> => {
  if (!Native?.generateThumbnail) {
    return Promise.reject(new Error('Thumbnails are not available in this version'));
  }
  return Native.generateThumbnail(path, name, timeMs);
};

export const deleteVideoFile = async (path: string): Promise<boolean> => {
  if (!Native?.deleteVideo) {
    throw new Error('Delete is not available in this version of the app.');
  }
  return !!(await Native.deleteVideo(path));
};

export const deleteLocalFile = async (path: string): Promise<boolean> => {
  try {
    return !!(await Native?.deleteLocalFile?.(path));
  } catch {
    return false;
  }
};

// ---- Brightness and volume (values are 0 to 1) ----
export const getBrightness = async (): Promise<number> => {
  try {
    const v = await Native?.getBrightness?.();
    return typeof v === 'number' ? v : 0.5;
  } catch {
    return 0.5;
  }
};

export const setBrightness = (value: number) => {
  try {
    Native?.setBrightness?.(value);
  } catch {}
};

export const resetBrightness = () => {
  try {
    Native?.resetBrightness?.();
  } catch {}
};

export const getVolume = async (): Promise<number> => {
  try {
    const v = await Native?.getVolume?.();
    return typeof v === 'number' ? v : 0.5;
  } catch {
    return 0.5;
  }
};

export const setVolume = (value: number) => {
  try {
    Native?.setVolume?.(value);
  } catch {}
};

// ---- Files: subtitles, backups ----
export interface PickedSubtitle {
  path: string;
  name: string;
  mime: string;
}

// Opens Android's file picker. Returns null if the user cancels.
export const pickSubtitleFile = async (name: string): Promise<PickedSubtitle | null> => {
  if (!Native?.pickSubtitle) {
    throw new Error('Subtitle files are not available in this version of the app.');
  }
  return (await Native.pickSubtitle(name)) || null;
};

export const pickTextFile = async (): Promise<string | null> => {
  if (!Native?.pickTextFile) {
    throw new Error('Restore is not available in this version of the app.');
  }
  const text = await Native.pickTextFile();
  return text === null || text === undefined ? null : String(text);
};

// Saves into the Downloads folder. Returns where it was saved.
export const saveTextFile = async (fileName: string, content: string): Promise<string> => {
  if (!Native?.saveTextFile) {
    throw new Error('Backup is not available in this version of the app.');
  }
  return String(await Native.saveTextFile(fileName, content));
};

// ---- Casting ----
// Opens Android's own "Cast / screen mirroring" picker. Returns false if the phone has none.
export const openCastSettings = async (): Promise<boolean> => {
  try {
    return !!(await Native?.openCastSettings?.());
  } catch {
    return false;
  }
};

// ---- TV remote / keyboard keys while the player is open ----
export type RemoteKey =
  | 'left' | 'right' | 'up' | 'down' | 'select'
  | 'playPause' | 'play' | 'pause' | 'fastForward' | 'rewind';

export const setKeyCapture = (enabled: boolean) => {
  try {
    Native?.setKeyCapture?.(enabled);
  } catch {}
};

export const subscribeRemoteKeys = (callback: (key: RemoteKey) => void) => {
  const sub = DeviceEventEmitter.addListener('RemoteKey', callback);
  return () => sub.remove();
};
