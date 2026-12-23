import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { createLlm } from '../server/llm.js';

const answering = (...texts) => {
  const sent = [];
  const fetchImpl = async (url, { body }) => {
    sent.push(JSON.parse(body));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ message: texts[sent.length - 1] }) } }], usage: { estimated_cost: 0.01 } });
  };
  return { sent, llm: createLlm({ apiKey: 'x', fetchImpl }) };
};
const request = { system: 's', user: 'u', schema: z.object({ message: z.string() }) };

test('a reply with Chinese text is rejected and asked for again', async () => {
  const { sent, llm } = answering('Too many重复的 reminders.', 'Too many repeated reminders.');
  const reply = await llm.chat('panel', request);
  assert.equal(reply.data.message, 'Too many repeated reminders.');
  assert.equal(reply.cost, 0.02);
  assert.match(sent[1].messages[1].content, /English only/);
});

test('Hindi text and rupee signs are accepted first time', async () => {
  const { sent, llm } = answering('Maa ka मोगरा, ₹1,299');
  await llm.chat('creative', request);
  assert.equal(sent.length, 1);
});
