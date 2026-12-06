import { Image, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MODELS, getModel, type ModelId, type QubitModel } from "./models";
import { useTheme } from "./theme";

export function ModelIcon({ model, size, dim }: { model: QubitModel; size: number; dim?: boolean }) {
  const { theme } = useTheme();
  // アイコンは黒の透過PNG。tintColor でライト/ダーク両方に合わせる。
  return (
    <Image
      source={model.icon}
      style={{ width: size, height: size, tintColor: theme.fg, opacity: dim ? 0.55 : 1 }}
      resizeMode="contain"
      accessibilityIgnoresInvertColors
    />
  );
}

export function ModelButton({ value, onPress, disabled }: { value: ModelId; onPress: () => void; disabled?: boolean }) {
  const { theme } = useTheme();
  const m = getModel(value);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`モデル: ${m.name}（${m.params}）。変更する`}
      accessibilityState={{ disabled }}
      hitSlop={6}
      style={({ pressed }) => [styles.button, { opacity: disabled ? 0.5 : pressed ? 0.7 : 1 }]}
    >
      <ModelIcon model={m} size={34} />
      <View>
        <View style={styles.row}>
          <Text style={[styles.buttonTitle, { color: theme.fg }]}>{m.name}</Text>
          <Text style={[styles.chevron, { color: theme.muted }]}>⌄</Text>
        </View>
        <Text style={[styles.small, { color: theme.muted }]}>{m.params} パラメーター</Text>
      </View>
    </Pressable>
  );
}

export function ModelSheet({
  visible,
  value,
  onSelect,
  onClose,
}: {
  visible: boolean;
  value: ModelId;
  onSelect: (id: ModelId) => void;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="閉じる" />
      <View
        style={[
          styles.sheet,
          { backgroundColor: theme.panel, borderColor: theme.border, paddingBottom: Math.max(insets.bottom, 16) },
        ]}
        accessibilityViewIsModal
      >
        <View style={[styles.grabber, { backgroundColor: theme.border }]} />
        <Text style={[styles.sheetTitle, { color: theme.fg }]}>モデルを選択</Text>
        {MODELS.map((m) => {
          const active = m.id === value;
          return (
            <Pressable
              key={m.id}
              onPress={() => {
                onSelect(m.id);
                onClose();
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={`${m.name}、${m.params}、${m.description}`}
              style={({ pressed }) => [
                styles.item,
                { backgroundColor: active || pressed ? theme.bg : "transparent", borderColor: active ? theme.border : "transparent" },
              ]}
            >
              <ModelIcon model={m} size={42} />
              <View style={styles.itemText}>
                <View style={styles.row}>
                  <Text style={[styles.itemName, { color: theme.fg }]}>{m.name}</Text>
                  <View style={[styles.badge, { borderColor: theme.border }]}>
                    <Text style={[styles.badgeText, { color: theme.muted }]}>{m.params}</Text>
                  </View>
                </View>
                <Text style={[styles.small, { color: theme.muted }]} numberOfLines={1}>
                  {m.description}
                </Text>
              </View>
              <Text style={[styles.check, { color: theme.fg, opacity: active ? 1 : 0 }]}>✓</Text>
            </Pressable>
          );
        })}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  button: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  buttonTitle: { fontSize: 16, fontWeight: "700", letterSpacing: -0.2 },
  chevron: { fontSize: 16, marginTop: -6 },
  small: { fontSize: 12, marginTop: 1 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  grabber: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, marginBottom: 12 },
  sheetTitle: { fontSize: 13, fontWeight: "600", marginLeft: 12, marginBottom: 6 },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
    minHeight: 64,
  },
  itemText: { flex: 1, minWidth: 0 },
  itemName: { fontSize: 16, fontWeight: "600" },
  badge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1 },
  badgeText: { fontSize: 11 },
  check: { fontSize: 18, fontWeight: "700", width: 20, textAlign: "center" },
});
