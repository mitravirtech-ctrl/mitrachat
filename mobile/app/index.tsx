import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Image, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../src/contexts/AuthContext';
import { useTheme } from '../src/contexts/ThemeContext';

const MITRACHAT_LOGO = require('../assets/images/icon.png');

export default function SplashGate() {
  const { user, loading } = useAuth();
  const { colors } = useTheme();

  // Animated flying pigeons from left and right carrying messages to the MitraChat logo
  const leftBird = useRef(new Animated.Value(0)).current;
  const rightBird = useRef(new Animated.Value(0)).current;
  const logoPulse = useRef(new Animated.Value(1)).current;
  const wingBob = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const flyLeft = Animated.loop(
      Animated.sequence([
        Animated.timing(leftBird, {
          toValue: 1,
          duration: 1800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(leftBird, { toValue: 0, duration: 0, useNativeDriver: true }),
      ])
    );

    const flyRight = Animated.loop(
      Animated.sequence([
        Animated.delay(450),
        Animated.timing(rightBird, {
          toValue: 1,
          duration: 1800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(rightBird, { toValue: 0, duration: 0, useNativeDriver: true }),
      ])
    );

    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(logoPulse, {
          toValue: 1.08,
          duration: 850,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(logoPulse, {
          toValue: 1,
          duration: 850,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );

    const bob = Animated.loop(
      Animated.sequence([
        Animated.timing(wingBob, { toValue: -8, duration: 420, useNativeDriver: true }),
        Animated.timing(wingBob, { toValue: 8, duration: 420, useNativeDriver: true }),
      ])
    );

    flyLeft.start();
    flyRight.start();
    pulse.start();
    bob.start();

    return () => {
      flyLeft.stop();
      flyRight.stop();
      pulse.stop();
      bob.stop();
    };
  }, [leftBird, rightBird, logoPulse, wingBob]);

  useEffect(() => {
    if (loading) return;
    // Brief moment so user gets to see the cute animation without slowing startup
    const timer = setTimeout(() => {
      if (user && user.accountStatus === 'active') {
        router.replace('/(tabs)/chats');
      } else {
        router.replace('/(auth)/welcome');
      }
    }, 900);
    return () => clearTimeout(timer);
  }, [loading, user]);

  const leftTranslateX = leftBird.interpolate({
    inputRange: [0, 1],
    outputRange: [-170, -18],
  });
  const leftOpacity = leftBird.interpolate({
    inputRange: [0, 0.15, 0.85, 1],
    outputRange: [0, 1, 1, 0],
  });

  const rightTranslateX = rightBird.interpolate({
    inputRange: [0, 1],
    outputRange: [170, 18],
  });
  const rightOpacity = rightBird.interpolate({
    inputRange: [0, 0.15, 0.85, 1],
    outputRange: [0, 1, 1, 0],
  });

  return (
    <View style={[styles.container, { backgroundColor: colors.primary }]}>
      <View style={styles.stage}>
        {/* Left flying pigeon (flipped horizontally so it faces right toward the logo!) */}
        <Animated.View
          style={[
            styles.birdWrap,
            {
              opacity: leftOpacity,
              transform: [
                { translateX: leftTranslateX },
                { translateY: wingBob },
                { scaleX: -1 },
              ],
            },
          ]}
        >
          <Text style={styles.birdEmoji}>💌🕊️</Text>
        </Animated.View>

        {/* Center real MitraChat Logo with gentle pulse */}
        <Animated.View style={[styles.logoCircle, { transform: [{ scale: logoPulse }] }]}>
          <Image source={MITRACHAT_LOGO} style={styles.logoImg} resizeMode="cover" />
        </Animated.View>

        {/* Right flying pigeon carrying a message */}
        <Animated.View
          style={[
            styles.birdWrap,
            {
              opacity: rightOpacity,
              transform: [
                { translateX: rightTranslateX },
                { translateY: Animated.multiply(wingBob, -1) },
              ],
            },
          ]}
        >
          <Text style={styles.birdEmoji}>📩🕊️</Text>
        </Animated.View>
      </View>

      <Text style={styles.title}>MitraChat</Text>
      <Text style={styles.subtitle}>Private. Fast. Connected.</Text>

      <View style={styles.footerRow}>
        <Text style={styles.loadingText}>Messages flying in...</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  stage: {
    width: '100%',
    height: 130,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  logoCircle: {
    width: 106,
    height: 106,
    borderRadius: 53,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  logoImg: { width: 106, height: 106 },
  birdWrap: { position: 'absolute' },
  birdEmoji: { fontSize: 30 },
  title: { fontSize: 36, fontWeight: '800', color: '#FFFFFF', letterSpacing: 0.5 },
  subtitle: { fontSize: 15, color: 'rgba(255,255,255,0.88)', marginTop: 6 },
  footerRow: { marginTop: 32 },
  loadingText: { color: 'rgba(255,255,255,0.8)', fontSize: 13, fontWeight: '600', letterSpacing: 0.4 },
});
