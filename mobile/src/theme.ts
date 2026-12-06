import { useColorScheme } from "react-native";

// ウェブ版 app/globals.css の配色に合わせる。
const light = {
  bg: "#fafafa",
  fg: "#111111",
  muted: "#6b6b6b",
  border: "#e4e4e4",
  panel: "#ffffff",
  accent: "#111111",
  accentFg: "#ffffff",
  userBubble: "#111111",
  userFg: "#ffffff",
  danger: "#dc2626",
  dangerBg: "rgba(239,68,68,0.06)",
};

const dark: typeof light = {
  bg: "#0e0e0e",
  fg: "#f2f2f2",
  muted: "#9a9a9a",
  border: "#262626",
  panel: "#161616",
  accent: "#f2f2f2",
  accentFg: "#111111",
  userBubble: "#f2f2f2",
  userFg: "#111111",
  danger: "#f87171",
  dangerBg: "rgba(239,68,68,0.08)",
};

export type Theme = typeof light;

export function useTheme(): { theme: Theme; dark: boolean } {
  const isDark = useColorScheme() === "dark";
  return { theme: isDark ? dark : light, dark: isDark };
}
