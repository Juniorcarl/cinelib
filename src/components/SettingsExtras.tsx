import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert, Linking } from 'react-native';
import { colors } from '../theme';
import { APP_NAME, UPDATE_REPO } from '../brand';
import { BUILD_TAG } from '../buildInfo';
import { exportBackup, importBackup } from '../services/backup/BackupService';
import { checkForUpdate, UpdateInfo } from '../services/update/UpdateService';
import { Icon } from './Icon';

const Button = ({ label, icon, onPress, busy }: { label: string; icon: any; onPress: () => void; busy?: boolean }) => (
  <TouchableOpacity style={styles.button} onPress={onPress} disabled={busy}>
    <Icon name={icon} size={18} color={colors.background} />
    <Text style={styles.buttonText}>{busy ? 'Please wait...' : label}</Text>
  </TouchableOpacity>
);

/** Backup / restore, updates and "about" sections for the Settings screen. */
export const SettingsExtras = ({ onChanged }: { onChanged: () => void }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);

  const doBackup = async () => {
    setBusy('backup');
    try {
      const where = await exportBackup();
      Alert.alert('Backup saved', `Your backup was saved to:\n${where}\n\nKeep it somewhere safe (for example send it to yourself).`);
    } catch (e: any) {
      Alert.alert('Backup failed', e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  const doRestore = async () => {
    setBusy('restore');
    try {
      const result = await importBackup();
      if (result) {
        onChanged();
        Alert.alert(
          'Backup restored',
          `Restored ${result.restored} items.` +
            (result.skipped > 0
              ? `\n${result.skipped} items were skipped because those videos are not in your library yet. Rescan your library, then restore again.`
              : ''),
        );
      }
    } catch (e: any) {
      Alert.alert('Restore failed', e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  const doCheckUpdate = async () => {
    setBusy('update');
    setUpdateMessage(null);
    try {
      const info = await checkForUpdate();
      setUpdate(info);
      if (info.isDevBuild) {
        setUpdateMessage(`This is a development build. Latest release: ${info.latestTag}`);
      } else if (!info.available) {
        setUpdateMessage('You have the latest version.');
      }
    } catch (e: any) {
      setUpdate(null);
      setUpdateMessage(e?.message ?? 'Could not check for updates.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View>
      <Text style={[styles.sectionTitle, { marginTop: 32 }]}>Backup</Text>
      <Text style={styles.help}>
        Saves your favourites, watch progress, watched marks and manual matches to a file in your Downloads folder.
      </Text>
      <View style={styles.row}>
        <Button label="Save backup" icon="download" onPress={doBackup} busy={busy === 'backup'} />
        <Button label="Restore backup" icon="refresh" onPress={doRestore} busy={busy === 'restore'} />
      </View>

      <Text style={[styles.sectionTitle, { marginTop: 32 }]}>Updates</Text>
      <Text style={styles.help}>
        Installed version: {BUILD_TAG === 'dev' ? 'development build' : BUILD_TAG}
      </Text>
      <View style={styles.row}>
        <Button label="Check for updates" icon="refresh" onPress={doCheckUpdate} busy={busy === 'update'} />
      </View>
      {updateMessage ? <Text style={styles.status}>{updateMessage}</Text> : null}
      {update && update.available && (
        <View style={styles.updateBox}>
          <Text style={styles.updateTitle}>New version available: {update.latestTag}</Text>
          <TouchableOpacity
            style={[styles.button, { marginTop: 10 }]}
            onPress={() => Linking.openURL(update.apkUrl || update.pageUrl)}
          >
            <Icon name="download" size={18} color={colors.background} />
            <Text style={styles.buttonText}>Download update</Text>
          </TouchableOpacity>
          <Text style={styles.help}>
            When the download finishes, open it to install. Your library and progress are kept.
          </Text>
        </View>
      )}

      <Text style={[styles.sectionTitle, { marginTop: 32 }]}>About</Text>
      <Text style={styles.help}>
        {APP_NAME}  •  {BUILD_TAG === 'dev' ? 'development build' : BUILD_TAG}
        {'\n'}Updates come from github.com/{UPDATE_REPO}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  sectionTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: 'bold', marginBottom: 8 },
  help: { color: colors.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  button: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.accent, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8, gap: 8 },
  buttonText: { color: colors.background, fontWeight: 'bold', fontSize: 14 },
  status: { color: colors.textSecondary, marginTop: 12, fontSize: 13 },
  updateBox: { marginTop: 14, backgroundColor: colors.surface, borderRadius: 10, padding: 14, borderWidth: 1, borderColor: colors.accent },
  updateTitle: { color: colors.accent, fontWeight: 'bold', fontSize: 15 },
});
