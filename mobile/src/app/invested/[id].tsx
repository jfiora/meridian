import { router, useLocalSearchParams } from "expo-router";
import { Linking, View } from "react-native";

import { DrawnSymbol } from "@/components/DrawnSymbol";
import { Button, Screen, T , Loading } from "@/components/ui";
import { type Note, money, PAYMENT_EVERY, useStore } from "@/data/store";
import { color, radius, space } from "@/theme";

// Success. Celebrate briefly, then answer "what happens now?" in three steps.
function InvestedBody({ note }: { note: Note }) {
  const { amount, tx } = useLocalSearchParams<{ amount: string; tx?: string }>();
  const steps = [
    ["Now", `${note.company} keeps raising for ${note.closesInDays} more days.`],
    ["Next month", "The company starts sharing its sales."],
    [`Every ${PAYMENT_EVERY}`, "You collect your payment from Home."],
  ];
  return (
    <Screen
      back={false}
      cta={
        <>
          <Button label="Done" onPress={() => router.replace("/portfolio")} />
          {tx && <Button kind="ghost" label="View receipt on Cardano" onPress={() => Linking.openURL(`https://preprod.cardanoscan.io/transaction/${tx}`)} />}
        </>
      }
    >
      <View style={{ alignItems: "center", gap: space.md, paddingTop: space.xl }}>
        <DrawnSymbol size={112} delay={200} />
        <T v="display" center>You’re in!</T>
        <T v="bodyL" c={color.textMuted} center>You invested {money(Number(amount))} in {note.company}.</T>
      </View>
      <View style={{ gap: 0, paddingTop: space.md }}>
        <T v="heading" style={{ paddingBottom: space.md }}>What happens now</T>
        {steps.map(([when, what], i) => (
          <View key={when} style={{ flexDirection: "row", gap: space.md }}>
            <View style={{ alignItems: "center" }}>
              <View style={{ width: 14, height: 14, borderRadius: radius.full, backgroundColor: i === 0 ? color.highlight : color.surface, borderWidth: 2, borderColor: i === 0 ? color.highlight : color.lineStrong, marginTop: 4 }} />
              {i < steps.length - 1 && <View style={{ width: 2, flex: 1, backgroundColor: color.line, marginVertical: 4 }} />}
            </View>
            <View style={{ flex: 1, gap: 2, paddingBottom: space.lg }}>
              <T v="bodyStrong">{when}</T>
              <T c={color.textMuted}>{what}</T>
            </View>
          </View>
        ))}
      </View>
    </Screen>
  );
}

export default function Invested() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const note = useStore().note(id);
  return note ? <InvestedBody note={note} /> : <Loading />;
}
