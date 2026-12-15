import "server-only";

export function isPracticeAiEnabled() {
  return (
    process.env.OTOS_AI_REVIEW_ENABLED === "true" &&
    Boolean(process.env.OPENAI_API_KEY?.trim())
  );
}
