import { Tabs } from "expo-router";

import { Icon, type IconName } from "@/components/Icon";
import { color, font } from "@/theme";

const TABS: [string, string, IconName][] = [
  ["portfolio", "Portfolio", "portfolio"],
  ["explore", "Explore", "explore"],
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
        tabBarActiveTintColor: color.text,
        tabBarInactiveTintColor: color.textMuted,
        tabBarLabelStyle: { fontFamily: font.semibold, fontSize: 12 },
      }}
    >
      {TABS.map(([name, title, icon]) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            tabBarIcon: ({ focused }) => <Icon name={icon} tint={focused ? color.accent : color.textMuted} />,
          }}
        />
      ))}
    </Tabs>
  );
}
