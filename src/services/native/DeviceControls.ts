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
