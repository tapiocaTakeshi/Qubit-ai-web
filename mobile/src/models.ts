import type { ImageSourcePropType } from "react-native";

// ウェブ版 lib/models.ts と同じ並び・ID（API に送る値）を保つこと。
export type ModelId = "fox" | "wolf" | "cheetah" | "tiger" | "lion";

export type QubitModel = {
  id: ModelId;
  name: string;
  short: string;
  params: string;
  description: string;
  icon: ImageSourcePropType;
};

export const MODELS: QubitModel[] = [
  { id: "fox", name: "Qubit Fox", short: "Fox", params: "100M", description: "最軽量・高速な応答", icon: require("../assets/models/fox.png") },
  { id: "wolf", name: "Qubit Wolf", short: "Wolf", params: "1B", description: "軽快でバランスの良い日常会話", icon: require("../assets/models/wolf.png") },
  { id: "cheetah", name: "Qubit Cheetah", short: "Cheetah", params: "3B", description: "速さと賢さを両立", icon: require("../assets/models/cheetah.png") },
  { id: "tiger", name: "Qubit Tiger", short: "Tiger", params: "13B", description: "複雑な質問にも強い", icon: require("../assets/models/tiger.png") },
  { id: "lion", name: "Qubit Lion", short: "Lion", params: "70B", description: "最高性能のフラッグシップ", icon: require("../assets/models/lion.png") },
];

export const DEFAULT_MODEL: ModelId = "fox";

export function isModelId(value: unknown): value is ModelId {
  return typeof value === "string" && MODELS.some((m) => m.id === value);
}

export function getModel(id: ModelId): QubitModel {
  return MODELS.find((m) => m.id === id) ?? MODELS[0];
}
