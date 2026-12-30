import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Tabs, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../src/contexts/ThemeContext';
import { useAuth } from '../../src/contexts/AuthContext';

const MITRACHAT_LOGO = require('../../assets/images/icon.png');

function TabIcon({
  name,
  focusedName,
  color,
  focused,
  pillColor,
}: {
  name: any;
  focusedName: any;
  color: string;
  focused: boolean;
  pillColor: string;
}) {
  return (
    <View style={[styles.pill, focused && { backgroundColor: pillColor }]}>
      <Ionicons name={focused ? focusedName : name} size={22} color={color} />
    </View>
  );
}

export default function TabsLayout() {
  const { colors, isDark } = useTheme();
  const { user } = useAuth();
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: isDark ? '#D9FDD3' : '#005C4B',
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600', marginTop: 2 },
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          borderTopWidth: StyleSheet.hairlineWidth,
          height: 68,
          paddingBottom: 10,
          paddingTop: 6,
        },
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
        headerTitleStyle: { fontWeight: '800', fontSize: 22 },
        headerShadowVisible: false,
      }}
    >
      <Tabs.Screen
        name="chats"
        options={{
          title: 'Chats',
          headerTitle: () => (
            <TouchableOpacity
              style={styles.brandRow}
              activeOpacity={0.75}
              onPress={() => router.push('/profile')}
            >
              <Image
                source={user?.avatarUrl ? { uri: user.avatarUrl } : MITRACHAT_LOGO}
                style={styles.brandAvatar}
              />
              <Text style={[styles.brandText, { color: colors.primary }]}>MitraChat</Text>
            </TouchableOpacity>
          ),
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name="chatbubble-ellipses-outline"
              focusedName="chatbubble-ellipses"
              color={color}
              focused={focused}
              pillColor={colors.tabPill}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="status"
        options={{
          title: 'Status',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name="disc-outline"
              focusedName="disc"
              color={color}
              focused={focused}
              pillColor={colors.tabPill}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="calls"
        options={{
          title: 'Calls',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name="call-outline"
              focusedName="call"
              color={color}
              focused={focused}
              pillColor={colors.tabPill}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="contacts"
        options={{
          title: 'Contacts',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name="people-outline"
              focusedName="people"
              color={color}
              focused={focused}
              pillColor={colors.tabPill}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name="settings-outline"
              focusedName="settings"
              color={color}
              focused={focused}
              pillColor={colors.tabPill}
            />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  pill: {
    width: 56,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingRight: 10,
  },
  brandAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
  },
  brandText: {
    fontWeight: '800',
    fontSize: 22,
    paddingRight: 8,
  },
});
