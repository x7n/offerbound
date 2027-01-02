import { z } from "zod";
import { provider, providers } from "../agents.ts";
import bundle from "../catalog/bundle.json" with { type: "json" };
import { questionTypes } from "../processDraft.ts";

const short = z.string().trim().min(1).max(300);
export const chatQuestionType = z.enum([...questionTypes, ...bundle.types.map(type => type.name), "Practice"]);
export const messageLimit = 2000;
export const excerptLimit = 4000;
export const chatContext = z.strictObject({
  page: short,
  company: z.strictObject({ id: z.uuid(), name: short }).optional(),
  opening: z.strictObject({ id: z.uuid(), title: short }).optional(),
  role: short.optional(),
  question: z.strictObject({
    id: short, type: short, text: z.string().max(6000),
  }).optional(),
  resume: z.boolean(),
});

const turn = z.strictObject({
  context: chatContext,
  message: z.string().trim().min(1).max(messageLimit),
  answer: z.string().max(5000),
});
export const chatRequest = z.strictObject({
  provider,
  engine: z.string(),
  chat: turn.omit({ answer: true }).extend({
    excerpt: z.string().trim().min(1).max(excerptLimit).optional(),
    previous: z.array(turn).max(3),
  }),
}).refine(({ provider, engine, chat }) =>
  providers[provider].engines.includes(engine) && (!chat.excerpt || chat.context.resume));

export const sourceLink = z.strictObject({
  url: z.url({ protocol: /^https?$/ }).max(2048),
  title: short,
});
export const chatOutput = z.strictObject({
  text: z.string().trim().min(1).max(5000),
  rewrite: z.boolean(),
  citations: z.array(z.number().int().min(1).max(5)).max(5),
});
export const chatResponse = z.strictObject({
  text: chatOutput.shape.text,
  rewrite: z.boolean(),
  sources: z.array(sourceLink).max(5),
  searchUnavailable: z.boolean(),
});

export type ChatContext = z.infer<typeof chatContext>;
export type ChatRequest = z.infer<typeof chatRequest>;
export type ChatResponse = z.infer<typeof chatResponse>;
