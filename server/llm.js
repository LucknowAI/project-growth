import { z } from 'zod';
import { MODELS, IMAGE_MODELS } from './config.js';

const BASE = 'https://api.deepinfra.com/v1';
// Trying again cannot fix these, and the person running the campaign needs to know which it is.
const ACCOUNT = { 401: 'DeepInfra rejected the API key. Correct it and restart the app.', 402: 'The DeepInfra account is out of credit. Add credit, then resume.' };
const failure = (status) => Object.assign(new Error(`HTTP ${status}`), { account: ACCOUNT[status] });

// Multilingual models sometimes slip a Chinese, Japanese or Korean word into English text.
const FOREIGN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

function parseJson(text) {
  const body = String(text ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  const start = body.indexOf('{');
  return JSON.parse(start > 0 ? body.slice(start, body.lastIndexOf('}') + 1) : body);
}

export function createLlm({ apiKey, fetchImpl = fetch, timeoutMs = 45000 }) {
  const headers = { authorization: `Bearer ${apiKey}` };

  async function call(model, spec, { system, user, schema, note, signal }) {
    const { $schema, ...jsonSchema } = z.toJSONSchema(schema);
    const response = await fetchImpl(`${BASE}/openai/chat/completions`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]),
      body: JSON.stringify({
        model,
        temperature: spec.temperature,
        // Hy4 spends its whole allowance on reasoning unless it is switched off.
        reasoning_effort: model.startsWith('tencent/') ? 'none' : spec.effort,
        max_tokens: 6000,
        response_format: { type: 'json_schema', json_schema: { name: 'reply', strict: true, schema: jsonSchema } },
        messages: [
          { role: 'system', content: `${system}\n\nReply with one JSON object that matches this schema:\n${JSON.stringify(jsonSchema)}` },
          { role: 'user', content: note ? `${user}\n\nYour last reply could not be used: ${note}. Send a corrected one.` : user },
        ],
      }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw failure(response.status);
    const cost = Number(body.usage?.estimated_cost) || 0;
    try {
      const data = schema.parse(parseJson(body.choices?.[0]?.message?.content));
      if (FOREIGN.test(JSON.stringify(data))) throw new TypeError('it contained Chinese, Japanese or Korean characters. Write in English only');
      return { data, cost };
    } catch (error) {
      const reason = error instanceof TypeError ? error.message : error instanceof z.ZodError ? z.prettifyError(error).slice(0, 300) : 'it was not valid JSON';
      throw Object.assign(new Error(reason), { cost, invalid: true });
    }
  }

  return {
    /** Tries the role's model twice, then its backup once. */
    async chat(role, request) {
      const spec = MODELS[role];
      let cost = 0;
      let note;
      let last;
      for (const model of [spec.model, spec.model, spec.backup]) {
        try {
          const reply = await call(model, spec, { ...request, note });
          return { data: reply.data, cost: cost + reply.cost, model };
        } catch (error) {
          last = error;
          cost += error.cost ?? 0;
          note = error.invalid ? error.message : undefined;
          if (error.message === 'HTTP 429') await new Promise((resolve) => { setTimeout(resolve, 1500); });
          console.warn(`[llm] ${role} on ${model} failed: ${error.message.slice(0, 200)}`);
          if (error.account || request.signal?.aborted) break;
        }
      }
      throw Object.assign(new Error(`The ${role} model did not respond`), { cause: last, cost, account: last.account });
    },

    /** An ad image built around the product's reference picture. */
    async image(prompt, reference, signal) {
      for (const { model, cost } of IMAGE_MODELS) {
        try {
          const form = new FormData();
          form.set('image', new Blob([reference], { type: 'image/jpeg' }), 'product.jpg');
          for (const [k, v] of Object.entries({ model, prompt, size: '1024x1024', n: '1', response_format: 'b64_json' })) form.set(k, v);
          const response = await fetchImpl(`${BASE}/images/edits`, { method: 'POST', headers, body: form, signal: AbortSignal.any([AbortSignal.timeout(60000), ...(signal ? [signal] : [])]) });
          if (!response.ok) throw failure(response.status);
          const bytes = Buffer.from((await response.json()).data[0].b64_json, 'base64');
          if (bytes.length < 1000) throw new Error('empty image');
          return { bytes, type: bytes[0] === 0x89 ? 'image/png' : 'image/jpeg', cost };
        } catch (error) {
          console.warn(`[image] ${model} failed: ${error.message}`);
          if (error.account || signal?.aborted) break;
        }
      }
      return null;
    },
  };
}
