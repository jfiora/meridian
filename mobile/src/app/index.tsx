import { Redirect } from "expo-router";

// Every launch starts at onboarding while this is a prototype with no session.
export default function Index() {
  return <Redirect href="/welcome" />;
}
