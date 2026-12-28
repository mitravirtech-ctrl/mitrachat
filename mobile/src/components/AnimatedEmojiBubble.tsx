import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

const EMOJI_REGEX =
  /^(?:\p{Extended_Pictographic}|\uFE0F|\u200D|\p{Emoji_Modifier}|\s)+$/u;

export function countEmojis(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  if (!EMOJI_REGEX.test(trimmed)) return 0;
  const matches = trimmed.match(/\p{Extended_Pictographic}/gu);
  return matches ? matches.length : 0;
}

export function isSingleOrFewEmojiMessage(text: string): boolean {
  const count = countEmojis(text);
  return count >= 1 && count <= 3;
}

function pickAnimationKind(emoji: string): 'heartbeat' | 'laugh' | 'wave' | 'float' {
  if (/[\u2764\u{1F493}-\u{1F49F}\u{1F60D}\u{1F618}\u{1F970}\u{1F48B}]/u.test(emoji)) {
    return 'heartbeat';
  }
  if (/[\u{1F602}\u{1F923}\u{1F606}\u{1F604}\u{1F601}\u{1F60A}\u{1F61C}\u{1F61D}]/u.test(emoji)) {
    return 'laugh';
  }
  if (/[\u{1F44B}\u{1F389}\u{1F973}\u{1F525}\u{1F44F}\u{1F64C}\u{1F44D}\u{1F44E}\u{1F62D}\u{1F622}]/u.test(emoji)) {
    return 'wave';
  }
  return 'float';
}

export function AnimatedEmojiBubble({ text }: { text: string }) {
  const count = countEmojis(text);
  const fontSize = count === 1 ? 66 : count === 2 ? 46 : 36;
  const kind = pickAnimationKind(text);

  const scale = useRef(new Animated.Value(0.4)).current;
  const rotate = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    // Entry pop like Telegram
    Animated.spring(scale, {
      toValue: 1,
      friction: 4,
      tension: 120,
      useNativeDriver: true,
    }).start();

    let loop: Animated.CompositeAnimation | null = null;

    if (kind === 'heartbeat') {
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(scale, {
            toValue: 1.18,
            duration: 240,
            easing: Easing.out(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(scale, {
            toValue: 0.96,
            duration: 200,
            useNativeDriver: true,
          }),
          Animated.timing(scale, {
            toValue: 1.12,
            duration: 180,
            useNativeDriver: true,
          }),
          Animated.timing(scale, {
            toValue: 1,
            duration: 500,
            useNativeDriver: true,
          }),
        ])
      );
    } else if (kind === 'laugh') {
      loop = Animated.loop(
        Animated.sequence([
          Animated.parallel([
            Animated.timing(translateY, { toValue: -10, duration: 160, useNativeDriver: true }),
            Animated.timing(rotate, { toValue: -1, duration: 160, useNativeDriver: true }),
          ]),
          Animated.parallel([
            Animated.timing(translateY, { toValue: 2, duration: 140, useNativeDriver: true }),
            Animated.timing(rotate, { toValue: 1, duration: 140, useNativeDriver: true }),
          ]),
          Animated.parallel([
            Animated.timing(translateY, { toValue: -8, duration: 150, useNativeDriver: true }),
            Animated.timing(rotate, { toValue: -0.7, duration: 150, useNativeDriver: true }),
          ]),
          Animated.parallel([
            Animated.timing(translateY, { toValue: 0, duration: 160, useNativeDriver: true }),
            Animated.timing(rotate, { toValue: 0, duration: 160, useNativeDriver: true }),
          ]),
          Animated.delay(350),
        ])
      );
    } else if (kind === 'wave') {
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(rotate, { toValue: 1, duration: 180, useNativeDriver: true }),
          Animated.timing(rotate, { toValue: -1, duration: 220, useNativeDriver: true }),
          Animated.timing(rotate, { toValue: 0.7, duration: 180, useNativeDriver: true }),
          Animated.timing(rotate, { toValue: 0, duration: 180, useNativeDriver: true }),
          Animated.delay(450),
        ])
      );
    } else {
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(translateY, {
            toValue: -7,
            duration: 600,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(translateY, {
            toValue: 0,
            duration: 600,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ])
      );
    }

    loop.start();
    return () => {
      loop?.stop();
    };
  }, [kind, scale, rotate, translateY]);

  const spin = rotate.interpolate({
    inputRange: [-1, 1],
    outputRange: ['-14deg', '14deg'],
  });

  return (
    <View style={styles.wrap}>
      <Animated.View style={{ transform: [{ scale }, { translateY }, { rotate: spin }] }}>
        <Text style={{ fontSize, lineHeight: Math.round(fontSize * 1.18) }}>
          {text.trim()}
        </Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingVertical: 6,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
