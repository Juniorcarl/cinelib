import { Alert } from 'react-native';
import { MediaRepository } from '../../database/repositories/mediaRepository';
import { deleteVideoFile, deleteLocalFile } from '../native/DeviceControls';

/**
 * Asks what to do, then either hides the video in the app or deletes the file
 * from the phone. onDone is called after the library has changed.
 */
export const confirmDeleteMedia = (item: any, label: string, onDone: () => void) => {
  Alert.alert(`Delete ${label}?`, 'Delete the file from your phone, or only hide it in this app?', [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Hide in app',
      onPress: async () => {
        try {
          await MediaRepository.ignoreFile(item.id);
          onDone();
        } catch (e: any) {
          Alert.alert('Could not hide', e?.message ?? String(e));
        }
      },
    },
    {
      text: 'Delete file',
      style: 'destructive',
      onPress: async () => {
        try {
          const deleted = await deleteVideoFile(item.path);
          if (!deleted) {
            Alert.alert('Not deleted', 'The file was not deleted.');
            return;
          }

          const thumb: string | undefined = item.thumbnail_path || item.thumbnailPath;
          if (thumb) {
            await deleteLocalFile(thumb);
          }
          await MediaRepository.deleteFileRecord(item.id);
          onDone();
        } catch (e: any) {
          Alert.alert('Delete failed', e?.message ?? String(e));
        }
      },
    },
  ]);
};
