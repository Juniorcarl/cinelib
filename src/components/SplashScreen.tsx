import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { G, Path, Rect } from 'react-native-svg';
import { colors } from '../theme';
import { APP_NAME, APP_TAGLINE } from '../brand';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedRect = Animated.createAnimatedComponent(Rect);

const GOLD = '#C9A227';
const GOLD_LIGHT = '#E8C452';
const PANEL = '#16161A';

// RN 0.85 removed StyleSheet.absoluteFillObject; use an explicit object instead
const absoluteFill = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;

// Geometry of the logo (same drawing as the app icon, 1024 x 1024 canvas)
const X0 = 96;
const Y0 = 286;
const X1 = 928;
const Y1 = 738;
const R = 70;
const OUTLINE =
  `M${X0 + R} ${Y0} H${X1 - R} A${R} ${R} 0 0 1 ${X1} ${Y0 + R} V${Y1 - R} ` +
  `A${R} ${R} 0 0 1 ${X1 - R} ${Y1} H${X0 + R} A${R} ${R} 0 0 1 ${X0} ${Y1 - R} ` +
  `V${Y0 + R} A${R} ${R} 0 0 1 ${X0 + R} ${Y0} Z`;
const OUTLINE_LENGTH = 2460;

const HOLES = 8;
const HOLE_W = 52;
const HOLE_H = 34;
const SPAN = X1 - X0 - 128;
const holeX = (i: number) => X0 + 64 + (i * (SPAN - HOLE_W)) / (HOLES - 1);

const FRAME = { x: X0 + 52, y: Y0 + 84, w: X1 - X0 - 104, h: Y1 - Y0 - 168 };
const CX = FRAME.x + FRAME.w / 2;
const CY = FRAME.y + FRAME.h / 2;
const TRIANGLE = `M${CX - 73} ${CY - 118} L${CX - 73} ${CY + 118} L${CX + 127} ${CY} Z`;

const INTRO_MS_AFTER_LETTERS = 350;

/**
 * Animated intro: the film strip draws itself, the frames light up, the play
 * button pops in, then the name appears letter by letter.
 * `ready` = the app has finished loading. When both the intro and `ready` are
 * done, the splash fades away and calls onFinish.
 */
export const SplashScreen = ({ ready, onFinish }: { ready: boolean; onFinish: () => void }) => {
  const [introDone, setIntroDone] = useState(false);

  const draw = useRef(new Animated.Value(0)).current; // outline draws itself
  const fill = useRef(new Animated.Value(0)).current; // strip fills with gold
  const frame = useRef(new Animated.Value(0)).current; // dark picture frame
  const holes = useRef(Array.from({ length: HOLES * 2 }, () => new Animated.Value(0))).current;
  const triangle = useRef(new Animated.Value(0)).current;
  const logoScale = useRef(new Animated.Value(0.9)).current;
  const ripple = useRef(new Animated.Value(0)).current;
  const letters = useRef(Array.from(APP_NAME, () => new Animated.Value(0))).current;
  const tagline = useRef(new Animated.Value(0)).current;
  const exit = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const timing = (
      v: Animated.Value,
      to: number,
      duration: number,
      delay: number,
      native: boolean,
      easing = Easing.out(Easing.cubic),
    ) => Animated.timing(v, { toValue: to, duration, delay, easing, useNativeDriver: native });

    const lettersStart = 1650;
    const lettersEnd = lettersStart + letters.length * 70 + 350;

    Animated.parallel([
      timing(draw, 1, 950, 0, false, Easing.inOut(Easing.cubic)),
      timing(fill, 1, 500, 850, false),
      timing(frame, 1, 400, 1000, false),
      ...holes.map((v, i) => timing(v, 1, 260, 1000 + i * 35, false)),
      timing(triangle, 1, 380, 1350, false, Easing.out(Easing.back(1.8))),
      // One sequence on the logo size (two animations on the same value would cancel each other)
      Animated.sequence([
        timing(logoScale, 1, 1350, 0, true, Easing.out(Easing.cubic)),
        timing(logoScale, 1.08, 170, 0, true),
        timing(logoScale, 1, 230, 0, true),
      ]),
      timing(ripple, 1, 1000, 1350, true, Easing.out(Easing.quad)),
      ...letters.map((v, i) => timing(v, 1, 350, lettersStart + i * 70, true)),
      timing(tagline, 1, 500, lettersEnd - 200, true),
    ]).start();

    const timer = setTimeout(() => setIntroDone(true), lettersEnd + INTRO_MS_AFTER_LETTERS + 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (introDone && ready) {
      Animated.timing(exit, { toValue: 1, duration: 450, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(
        () => onFinish(),
      );
    }
  }, [introDone, ready, exit, onFinish]);

  return (
    <Animated.View
      pointerEvents="auto"
      style={[
        styles.container,
        {
          opacity: exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
          transform: [{ scale: exit.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }],
        },
      ]}
    >
      {/* Gold ring that spreads out when the play button appears */}
      <Animated.View
        style={[
          styles.ripple,
          {
            opacity: ripple.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.5, 0] }),
            transform: [{ scale: ripple.interpolate({ inputRange: [0, 1], outputRange: [0.4, 2.6] }) }],
          },
        ]}
      />

      <Animated.View style={{ transform: [{ scale: logoScale }] }}>
        <Svg width={240} height={240} viewBox="0 0 1024 1024">
          <G rotation={-9} origin="512, 512">
            <AnimatedRect x={X0} y={Y0} width={X1 - X0} height={Y1 - Y0} rx={R} fill={GOLD} opacity={fill} />
            <AnimatedPath
              d={OUTLINE}
              fill="none"
              stroke={GOLD_LIGHT}
              strokeWidth={10}
              strokeDasharray={`${OUTLINE_LENGTH}`}
              strokeDashoffset={draw.interpolate({ inputRange: [0, 1], outputRange: [OUTLINE_LENGTH, 0] })}
            />
            <AnimatedRect x={FRAME.x} y={FRAME.y} width={FRAME.w} height={FRAME.h} rx={26} fill={PANEL} opacity={frame} />
            {holes.map((v, i) => {
              const top = i < HOLES;
              const idx = top ? i : i - HOLES;
              const y = top ? Y0 + 42 - HOLE_H / 2 : Y1 - 42 - HOLE_H / 2;
              return (
                <AnimatedRect key={i} x={holeX(idx)} y={y} width={HOLE_W} height={HOLE_H} rx={9} fill={PANEL} opacity={v} />
              );
            })}
            <AnimatedPath d={TRIANGLE} fill={GOLD_LIGHT} opacity={triangle} />
          </G>
        </Svg>
      </Animated.View>

      <View style={styles.nameRow}>
        {APP_NAME.split('').map((ch, i) => (
          <Animated.Text
            key={i}
            style={[
              styles.nameLetter,
              {
                opacity: letters[i],
                transform: [{ translateY: letters[i].interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
              },
            ]}
          >
            {ch}
          </Animated.Text>
        ))}
      </View>
      <Animated.Text style={[styles.tagline, { opacity: tagline }]}>{APP_TAGLINE}</Animated.Text>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    ...absoluteFill,
    backgroundColor: colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 100,
    elevation: 100,
  },
  ripple: {
    position: 'absolute',
    width: 160,
    height: 160,
    borderRadius: 80,
    borderWidth: 3,
    borderColor: GOLD,
  },
  nameRow: { flexDirection: 'row', marginTop: 8 },
  nameLetter: { color: GOLD, fontSize: 34, fontWeight: '900', letterSpacing: 5 },
  tagline: { color: colors.textMuted, fontSize: 11, letterSpacing: 4, marginTop: 10 },
});