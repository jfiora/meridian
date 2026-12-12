import { Tabs } from "expo-router";
import { useEffect, useState } from "react";
import { Animated, Platform } from "react-native";

import { Icon, type IconName } from "@/components/Icon";
import { color, font } from "@/theme";

const TABS: [string, string, IconName][] = [
  ["portfolio", "Home", "home"],
  ["explore", "Invest", "trend-up"],
  ["activity", "Activity", "activity"],
  ["wallet", "Wallet", "wallet"],
];

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: color.bg },
        // On the web preview there is no home-indicator inset: give the bar room for its labels.
        tabBarStyle: { backgroundColor: color.surface, borderTopColor: color.line, ...(Platform.OS === "web" && { height: 64, paddingBottom: 8 }) },
        tabBarInactiveTintColor: color.textMuted,
        tabBarLabelStyle: { fontFamily: font.semibold, fontSize: 12 },
        tabBarActiveTintColor: color.accent,
      }}
    >
      {TABS.map(([name, title, icon]) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            tabBarIcon: ({ focused }) => <TabIcon name={icon} focused={focused} />,
            tabBarAccessibilityLabel: title,
          }}
        />
      ))}
    </Tabs>
  );
}

/** The tab's icon pops a little when it becomes the current one. */
function TabIcon({ name, focused }: { name: IconName; focused: boolean }) {
  const scale = useState(() => new Animated.Value(1))[0];
  useEffect(() => {
    if (!focused) return;
    scale.setValue(0.8);
    Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 14 }).start();
  }, [focused, scale]);
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Icon name={name} tint={focused ? color.accent : color.textMuted} weight={focused ? 1.9 : 1.5} />
    </Animated.View>
  );
}
