import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Linking, Alert } from 'react-native';
import { colors } from '../theme';
import { GUIDES, Guide } from '../content/guideData';
import { FadeInUp, PressableScale } from '../components/Motion';
import { Icon } from '../components/Icon';

const openLink = async (url: string) => {
  try {
    await Linking.openURL(url);
  } catch (e) {
    Alert.alert('Could not open the link', url);
  }
};

const GuideCard = ({ guide, index }: { guide: Guide; index: number }) => {
  const [open, setOpen] = useState(false);

  return (
    <FadeInUp delay={index * 80} style={styles.card}>
      <PressableScale onPress={() => setOpen(!open)} scaleTo={0.98}>
        <View style={styles.cardHeader}>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
              <Text style={styles.cardTitle}>{guide.title}</Text>
              {guide.placeholder && (
                <View style={styles.soonTag}>
                  <Text style={styles.soonText}>COMING SOON</Text>
                </View>
              )}
            </View>
            <Text style={styles.cardDescription}>{guide.description}</Text>
          </View>
          <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
            <Icon name="skipNext" size={22} color={colors.textSecondary} />
          </View>
        </View>
      </PressableScale>

      {open && (
        <View style={styles.cardBody}>
          {guide.steps.map((step, i) => (
            <View key={i} style={styles.stepRow}>
              <View style={styles.stepNumber}>
                <Text style={styles.stepNumberText}>{i + 1}</Text>
              </View>
              <Text style={styles.stepText}>{step}</Text>
            </View>
          ))}

          <Text style={styles.linksTitle}>Links</Text>
          {guide.links.length === 0 ? (
            <Text style={styles.noLinks}>No links added yet.</Text>
          ) : (
            guide.links.map((link, i) => (
              <TouchableOpacity key={i} style={styles.linkRow} onPress={() => openLink(link.url)}>
                <Icon name="download" size={20} color={colors.accent} />
                <View style={{ marginLeft: 12, flex: 1 }}>
                  <Text style={styles.linkLabel}>{link.label}</Text>
                  {link.note ? <Text style={styles.linkNote}>{link.note}</Text> : null}
                </View>
              </TouchableOpacity>
            ))
          )}
        </View>
      )}
    </FadeInUp>
  );
};

export const GuidesScreen = () => {
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
      <FadeInUp>
        <Text style={styles.heading}>Guides</Text>
        <Text style={styles.subheading}>Tap a guide to open it.</Text>
      </FadeInUp>
      {GUIDES.map((guide, i) => (
        <GuideCard key={guide.id} guide={guide} index={i} />
      ))}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  heading: { color: colors.textPrimary, fontSize: 32, fontWeight: '900' },
  subheading: { color: colors.textSecondary, marginTop: 4, marginBottom: 20 },
  card: { backgroundColor: colors.surface, borderRadius: 12, marginBottom: 14, overflow: 'hidden' },
  cardHeader: { flexDirection: 'row', alignItems: 'center', padding: 16 },
  cardTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: 'bold', marginRight: 8 },
  cardDescription: { color: colors.textSecondary, fontSize: 13, marginTop: 4, lineHeight: 19 },
  soonTag: { backgroundColor: colors.accentMuted, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
  soonText: { color: colors.textPrimary, fontSize: 9, fontWeight: 'bold', letterSpacing: 1 },
  cardBody: { paddingHorizontal: 16, paddingBottom: 16, borderTopWidth: 1, borderTopColor: colors.border },
  stepRow: { flexDirection: 'row', marginTop: 14 },
  stepNumber: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.surfaceElevated, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  stepNumberText: { color: colors.accent, fontSize: 12, fontWeight: 'bold' },
  stepText: { color: colors.textPrimary, fontSize: 14, lineHeight: 20, flex: 1 },
  linksTitle: { color: colors.textPrimary, fontWeight: 'bold', marginTop: 20, marginBottom: 8 },
  noLinks: { color: colors.textMuted, fontSize: 13 },
  linkRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  linkLabel: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  linkNote: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
});
