import { Tabs } from "expo-router";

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
        tabBarStyle: { backgroundColor: color.surface, borderTopColor: color.line },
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
            tabBarIcon: ({ focused }) => <Icon name={icon} tint={focused ? color.accent : color.textMuted} weight={focused ? 1.9 : 1.5} />,
            tabBarAccessibilityLabel: title,
          }}
        />
      ))}
    </Tabs>
  );
}
