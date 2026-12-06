import AsyncStorage from "@react-native-async-storage/async-storage";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { generate, type GenerateMeta } from "./src/api";
import { ModelButton, ModelIcon, ModelSheet } from "./src/ModelPicker";
import { DEFAULT_MODEL, MODELS, getModel, isModelId, type ModelId } from "./src/models";
import { useTheme, type Theme } from "./src/theme";

type Message =
  | { id: string; role: "user"; content: string }
  | { id: string; role: "assistant"; content: string; model: ModelId; meta?: GenerateMeta; error?: boolean };

const SUGGESTIONS = ["ChatGPTについて教えて", "量子コンピュータとは何ですか？", "自己紹介をしてください", "日本の首都はどこ？"];
const STORAGE_KEY = "qubit-model";

const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

export default function App() {
  return (
    <SafeAreaProvider>
      <ChatScreen />
    </SafeAreaProvider>
  );
}

function ChatScreen() {
  const { theme, dark } = useTheme();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [model, setModel] = useState<ModelId>(DEFAULT_MODEL);
  const [sheetOpen, setSheetOpen] = useState(false);
  const listRef = useRef<FlatList<Message>>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestRef = useRef(0);
  const current = getModel(model);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((saved) => {
      if (isModelId(saved)) setModel(saved);
    });
    return () => abortRef.current?.abort();
  }, []);

  const selectModel = (id: ModelId) => {
    setModel(id);
    void AsyncStorage.setItem(STORAGE_KEY, id);
  };

  const send = useCallback(
    async (text: string) => {
      const prompt = text.trim();
      if (!prompt || loading) return;
      const requestId = ++requestRef.current;
      const history = messages
        .filter((m) => !(m.role === "assistant" && m.error))
        .map((m) => ({ role: m.role, content: m.content }));
      setMessages((m) => [...m, { id: uid(), role: "user", content: prompt }]);
      setInput("");
      setLoading(true);
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const result = await generate(prompt, model, history, controller.signal);
        if (requestId !== requestRef.current) return;
        setMessages((m) => [...m, { id: uid(), role: "assistant", model, content: result.text, meta: result.meta }]);
      } catch (err) {
        if (requestId !== requestRef.current) return;
        const content = controller.signal.aborted
          ? "応答の受信を停止しました。"
          : `エラー: ${err instanceof Error ? err.message : "不明なエラー"}`;
        setMessages((m) => [...m, { id: uid(), role: "assistant", model, content, error: true }]);
      } finally {
        if (requestId === requestRef.current) {
          setLoading(false);
          abortRef.current = null;
        }
      }
    },
    [loading, messages, model],
  );

  const stop = () => abortRef.current?.abort();
  const clear = () => {
    stop();
    ++requestRef.current;
    abortRef.current = null;
    setLoading(false);
    setMessages([]);
  };

  const s = makeStyles(theme);
  const canSend = input.trim().length > 0 && !loading;

  return (
    <SafeAreaView style={s.root} edges={["top", "left", "right"]}>
      <StatusBar style={dark ? "light" : "dark"} />
      <View style={s.header}>
        <ModelButton value={model} onPress={() => setSheetOpen(true)} disabled={loading} />
        <Pressable
          onPress={clear}
          disabled={messages.length === 0 && !loading}
          accessibilityRole="button"
          accessibilityLabel="会話をクリア"
          style={({ pressed }) => [s.clear, { opacity: messages.length === 0 && !loading ? 0.35 : pressed ? 0.6 : 1 }]}
        >
          <Text style={s.clearText}>新規</Text>
        </Pressable>
      </View>

      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {messages.length === 0 && !loading ? (
          <ScrollView contentContainerStyle={s.empty} keyboardShouldPersistTaps="handled">
            <ModelIcon model={current} size={104} />
            <Text style={s.emptyTitle}>{current.name}</Text>
            <Text style={s.emptySub}>
              {current.params} パラメーター · {current.description}
            </Text>
            <View style={s.cards} accessibilityRole="radiogroup">
              {MODELS.map((m) => {
                const active = m.id === model;
                return (
                  <Pressable
                    key={m.id}
                    onPress={() => selectModel(m.id)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    accessibilityLabel={`${m.name}（${m.params}）`}
                    style={[s.card, active && s.cardActive]}
                  >
                    <ModelIcon model={m} size={32} dim={!active} />
                    <Text style={s.cardName} numberOfLines={1}>
                      {m.short}
                    </Text>
                    <Text style={s.cardParams}>{m.params}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={s.suggestions}>
              {SUGGESTIONS.map((q) => (
                <Pressable
                  key={q}
                  onPress={() => void send(q)}
                  accessibilityRole="button"
                  style={({ pressed }) => [s.suggestion, pressed && { opacity: 0.6 }]}
                >
                  <Text style={s.suggestionText}>{q}</Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(m) => m.id}
            contentContainerStyle={s.list}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
            renderItem={({ item }) => <Bubble message={item} theme={theme} />}
            ListFooterComponent={
              loading ? (
                <View style={s.assistantRow}>
                  <Avatar model={model} theme={theme} />
                  <View style={[s.bubble, s.assistantBubble, s.loadingBubble]} accessibilityLiveRegion="polite">
                    <ActivityIndicator size="small" color={theme.muted} />
                    <Text style={s.loadingText}>{current.name} が考えています</Text>
                  </View>
                </View>
              ) : undefined
            }
          />
        )}

        <SafeAreaView edges={["bottom"]} style={s.footer}>
          <View style={s.inputRow}>
            <TextInput
              value={input}
              onChangeText={setInput}
              placeholder="メッセージを入力…"
              placeholderTextColor={theme.muted}
              multiline
              maxLength={4000}
              editable={!loading}
              accessibilityLabel="メッセージ"
              style={s.input}
            />
            {loading ? (
              <Pressable onPress={stop} accessibilityRole="button" accessibilityLabel="停止" style={[s.sendButton, s.stopButton]}>
                <View style={s.stopIcon} />
              </Pressable>
            ) : (
              <Pressable
                onPress={() => void send(input)}
                disabled={!canSend}
                accessibilityRole="button"
                accessibilityLabel="送信"
                accessibilityState={{ disabled: !canSend }}
                style={[s.sendButton, { opacity: canSend ? 1 : 0.35 }]}
              >
                <Text style={s.sendIcon}>↑</Text>
              </Pressable>
            )}
          </View>
          <Text style={s.disclaimer}>
            {current.name}（{current.params}）は研究用モデルです。応答には誤りが含まれる場合があります。
          </Text>
        </SafeAreaView>
      </KeyboardAvoidingView>

      <ModelSheet visible={sheetOpen} value={model} onSelect={selectModel} onClose={() => setSheetOpen(false)} />
    </SafeAreaView>
  );
}

function Avatar({ model, theme }: { model: ModelId; theme: Theme }) {
  return (
    <View style={[avatarStyle.wrap, { borderColor: theme.border, backgroundColor: theme.panel }]}>
      <ModelIcon model={getModel(model)} size={24} />
    </View>
  );
}

const avatarStyle = StyleSheet.create({
  wrap: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, alignItems: "center", justifyContent: "center", marginTop: 18 },
});

function Bubble({ message, theme }: { message: Message; theme: Theme }) {
  const s = makeStyles(theme);
  if (message.role === "user") {
    return (
      <View style={s.userRow}>
        <View style={[s.bubble, s.userBubble]}>
          <Text style={s.userText} selectable>
            {message.content}
          </Text>
        </View>
      </View>
    );
  }
  const m = getModel(message.model);
  const meta = message.meta;
  return (
    <View style={s.assistantRow}>
      <Avatar model={message.model} theme={theme} />
      <View style={s.assistantCol}>
        <Text style={s.modelLabel}>{m.name}</Text>
        <View style={[s.bubble, s.assistantBubble, message.error && s.errorBubble]}>
          <Text style={[s.assistantText, message.error && { color: theme.danger }]} selectable>
            {message.content}
          </Text>
        </View>
        {meta && (
          <Text style={s.meta}>
            {[
              meta.executionTime != null && `実行 ${meta.executionTime} ms`,
              meta.generatedTokens != null && `生成 ${meta.generatedTokens} tok`,
            ]
              .filter(Boolean)
              .join("  ·  ")}
          </Text>
        )}
      </View>
    </View>
  );
}

function makeStyles(t: Theme) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: t.bg },
    flex: { flex: 1 },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: t.border,
    },
    clear: { borderWidth: 1, borderColor: t.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7 },
    clearText: { color: t.fg, fontSize: 13 },
    empty: { alignItems: "center", paddingHorizontal: 16, paddingTop: 32, paddingBottom: 24 },
    emptyTitle: { color: t.fg, fontSize: 26, fontWeight: "700", letterSpacing: -0.4, marginTop: 16 },
    emptySub: { color: t.muted, fontSize: 14, marginTop: 4, textAlign: "center" },
    cards: { flexDirection: "row", gap: 6, marginTop: 24, width: "100%", maxWidth: 520 },
    card: {
      flex: 1,
      alignItems: "center",
      gap: 4,
      paddingVertical: 10,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: t.border,
    },
    cardActive: { borderColor: t.fg, backgroundColor: t.panel },
    cardName: { color: t.fg, fontSize: 11, fontWeight: "600" },
    cardParams: { color: t.muted, fontSize: 11 },
    suggestions: { width: "100%", maxWidth: 520, gap: 8, marginTop: 20 },
    suggestion: {
      borderWidth: 1,
      borderColor: t.border,
      backgroundColor: t.panel,
      borderRadius: 14,
      paddingHorizontal: 16,
      paddingVertical: 14,
    },
    suggestionText: { color: t.fg, fontSize: 14 },
    list: { paddingHorizontal: 16, paddingVertical: 16, gap: 16 },
    userRow: { flexDirection: "row", justifyContent: "flex-end" },
    assistantRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
    assistantCol: { flex: 1, minWidth: 0, alignItems: "flex-start", gap: 4 },
    bubble: { maxWidth: "88%", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
    userBubble: { backgroundColor: t.userBubble, borderTopRightRadius: 4 },
    userText: { color: t.userFg, fontSize: 15, lineHeight: 22 },
    assistantBubble: {
      maxWidth: "100%",
      backgroundColor: t.panel,
      borderWidth: 1,
      borderColor: t.border,
      borderTopLeftRadius: 4,
    },
    errorBubble: { borderColor: t.danger, backgroundColor: t.dangerBg },
    assistantText: { color: t.fg, fontSize: 15, lineHeight: 22 },
    modelLabel: { color: t.muted, fontSize: 12, fontWeight: "600", marginLeft: 4 },
    meta: { color: t.muted, fontSize: 11, marginLeft: 4 },
    loadingBubble: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 18 },
    loadingText: { color: t.muted, fontSize: 14 },
    footer: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.border,
      backgroundColor: t.bg,
      paddingHorizontal: 12,
      paddingTop: 10,
    },
    inputRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
    input: {
      flex: 1,
      minHeight: 44,
      maxHeight: 160,
      borderWidth: 1,
      borderColor: t.border,
      backgroundColor: t.panel,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingTop: 11,
      paddingBottom: 11,
      color: t.fg,
      fontSize: 15,
    },
    sendButton: {
      width: 44,
      height: 44,
      borderRadius: 14,
      backgroundColor: t.accent,
      alignItems: "center",
      justifyContent: "center",
    },
    sendIcon: { color: t.accentFg, fontSize: 22, fontWeight: "700", marginTop: -2 },
    stopButton: { backgroundColor: t.panel, borderWidth: 1, borderColor: t.border },
    stopIcon: { width: 14, height: 14, borderRadius: 3, backgroundColor: t.fg },
    disclaimer: { color: t.muted, fontSize: 11, textAlign: "center", marginTop: 6, marginBottom: 6 },
  });
}
