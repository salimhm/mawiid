import { generateText } from 'ai';
import { ai_model } from '@agents/registery';
import type { type_ai_agent_run } from '@agents/constant/types';

export const agent_azimuth: type_ai_agent_run = async ({ text }) => {
  const result = await generateText({ model: ai_model(), prompt: text });
  return { text: result.text };
};
