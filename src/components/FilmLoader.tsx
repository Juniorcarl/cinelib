import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

const FRAMES = 5;

// The app's own loading animation: a little film strip whose frames light up in a wave
export const FilmLoader = ({
  size = 40,
  label,
  fullscreen = false,
}: {
  size?: number;
  label?: string;
  fullscreen?: boolean;
}) => {
  const frames = useRef(Array.from({ length: FRAMES }, () => new Animated.Value(0))).current;

  useEffect(() => {
    const loops = frames.map((value, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 110),
          Animated.timing(value, { toValue: 1, duration: 320, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(value, { toValue: 0, duration: 320, easing: Easing.in(Easing.quad), useNativeDriver: true }),
          Animated.delay((FRAMES - 1 - i) * 110),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [frames]);

  const frameW = size * 0.34;
  const frameH = size * 0.5;

  const strip = (
    <View style={{ alignItems: 'center' }}>
      <View style={[styles.strip, { padding: size * 0.1, borderRadius: size * 0.2 }]}>
        {frames.map((value, i) => (
          <Animated.View
            key={i}
            style={{
              width: frameW,
              height: frameH,
              marginHorizontal: size * 0.04,
              borderRadius: size * 0.08,
              backgroundColor: colors.accent,
              opacity: value.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] }),
              transform: [{ scaleY: value.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.15] }) }],
            }}
          />
        ))}
      </View>
      {label ? <Text style={styles.label}>{label}</Text> : null}
    </View>
  );

  if (fullscreen) {
    return <View style={styles.fullscreen}>{strip}</View>;
  }
  return strip;
};

const styles = StyleSheet.create({
  fullscreen: { flex: 1, backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' },
  strip: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  label: { color: colors.textMuted, marginTop: 12, fontSize: 12, letterSpacing: 1 },
});
