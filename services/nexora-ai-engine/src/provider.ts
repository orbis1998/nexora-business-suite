import { ASSISTANT_INSTRUCTION_VERSION, AI_WAITING, assistantReadiness, withinDailyTokenLimit } from "../../../packages/nexora-protocol/src/ai.ts";
import { CONVERSATION_MODEL, CONVERSATION_RULES, completeConversation, type ApprovedEstablishment } from "../../../packages/nexora-protocol/src/conversation.ts";

export type AssistantReply = {
  configured: boolean;
  text: string;
  model: string | null;
  version: string;
  usage: { input_tokens: number; output_tokens: number } | null;
  error: string | null;
};

export async function replyWithAssistant(input: {
  apiKey: string | undefined;
  instructions: string;
  message: string;
  tokensUsedToday: number;
  dailyLimit: number | null;
  catalog: readonly ApprovedEstablishment[];
}): Promise<AssistantReply> {
  const ready = assistantReadiness(input.apiKey);
  const base = { version: ASSISTANT_INSTRUCTION_VERSION, model: null, usage: null, error: null };
  if (!ready.configured || !input.apiKey) {
    return { ...base, configured: false, text: AI_WAITING };
  }
  if (!withinDailyTokenLimit(input.tokensUsedToday, input.dailyLimit)) {
    return { ...base, configured: true, model: CONVERSATION_MODEL, text: "Le plafond de jetons du jour est atteint. Aucun nouvel appel n'est lancé." };
  }
  const instructions = [
    `[${ASSISTANT_INSTRUCTION_VERSION}]`,
    CONVERSATION_RULES,
    input.instructions.trim(),
    `Établissements approuvés :\n${JSON.stringify(input.catalog)}`,
  ].filter(Boolean).join("\n");
  const reply = await completeConversation({
    apiKey: input.apiKey,
    message: input.message,
    instructions,
  });
  return {
    configured: reply.configured,
    text: reply.text,
    model: reply.model,
    version: ASSISTANT_INSTRUCTION_VERSION,
    usage: reply.usage,
    error: reply.error,
  };
}
