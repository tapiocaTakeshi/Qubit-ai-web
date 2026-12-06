export const MODELS = [
  { id: "fox", name: "Qubit Fox", params: "100M", icon: "/models/fox.png", description: "最軽量・高速な応答" },
  { id: "wolf", name: "Qubit Wolf", params: "1B", icon: "/models/wolf.png", description: "軽快でバランスの良い日常会話" },
  { id: "cheetah", name: "Qubit Cheetah", params: "3B", icon: "/models/cheetah.png", description: "速さと賢さを両立" },
  { id: "tiger", name: "Qubit Tiger", params: "13B", icon: "/models/tiger.png", description: "複雑な質問にも強い" },
  { id: "lion", name: "Qubit Lion", params: "70B", icon: "/models/lion.png", description: "最高性能のフラッグシップ" },
] as const;

export type ModelId = (typeof MODELS)[number]["id"];
export type QubitModel = (typeof MODELS)[number];

export const DEFAULT_MODEL: ModelId = "fox";

export function isModelId(value: unknown): value is ModelId {
  return typeof value === "string" && MODELS.some((m) => m.id === value);
}

export function getModel(id: ModelId): QubitModel {
  return MODELS.find((m) => m.id === id) ?? MODELS[0];
}

/** Per-model endpoint (RUNPOD_ENDPOINT_ID_LION など)。未設定なら共通エンドポイントを使う。 */
export function resolveEndpointId(model: ModelId | undefined, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const specific = model ? env[`RUNPOD_ENDPOINT_ID_${model.toUpperCase()}`]?.trim() : undefined;
  return specific || env.RUNPOD_ENDPOINT_ID?.trim() || undefined;
}
