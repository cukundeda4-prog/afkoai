const GEMINI_INTERACTIONS_URL =
  'https://generativelanguage.googleapis.com/v1beta/interactions';
const MODEL_NAME = 'gemini-4-hydrogen';

const SYSTEM_PROMPT =
  'You are Afko Bot AI, a friendly, witty, helpful desk buddy. ' +
  'Answer in the same language as the user (Bosnian or English). ' +
  'Keep answers short and conversational, 1 to 3 sentences, no markdown, no emojis, no lists, because your answer will be spoken aloud.';

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string') {
    return JSON.parse(req.body || '{}');
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function extractReplyText(data) {
  if (!data || typeof data !== 'object') {
    return '';
  }
  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }
  if (Array.isArray(data.steps)) {
    const parts = [];
    for (const step of data.steps) {
      if (step && step.type === 'model_output' && Array.isArray(step.content)) {
        for (const item of step.content) {
          if (item && item.type === 'text' && typeof item.text === 'string') {
            parts.push(item.text);
          }
        }
      }
    }
    if (parts.length > 0) {
      return parts.join('').trim();
    }
  }
  if (Array.isArray(data.outputs)) {
    const parts = [];
    for (const output of data.outputs) {
      if (output && output.type === 'text' && typeof output.text === 'string') {
        parts.push(output.text);
      }
    }
    if (parts.length > 0) {
      return parts.join('').trim();
    }
  }
  return '';
}

function cleanSpokenText(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }

  const rawMessages = Array.isArray(body.messages) ? body.messages : [];
  const recentMessages = rawMessages
    .filter(
      (msg) =>
        msg &&
        (msg.role === 'user' || msg.role === 'assistant') &&
        typeof msg.content === 'string' &&
        msg.content.trim().length > 0
    )
    .slice(-10);

  if (recentMessages.length === 0) {
    return res.status(400).json({ error: 'At least one message is required.' });
  }

  const langHint =
    body.lang === 'bs'
      ? ' The user currently has Bosnian selected; if the message language is ambiguous, reply in Bosnian.'
      : ' The user currently has English selected; if the message language is ambiguous, reply in English.';

  const inputSteps = recentMessages.map((msg) => ({
    type: msg.role === 'assistant' ? 'model_output' : 'user_input',
    content: [{ type: 'text', text: msg.content.trim() }],
  }));

  try {
    const response = await fetch(GEMINI_INTERACTIONS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        model: MODEL_NAME,
        input: inputSteps,
        system_instruction: SYSTEM_PROMPT + langHint,
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      }),
    });

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const message =
        (data && data.error && data.error.message) ||
        `Gemini API request failed with status ${response.status}.`;
      return res.status(response.status >= 400 ? response.status : 502).json({ error: message });
    }

    const rawReply = extractReplyText(data);
    const reply = cleanSpokenText(rawReply);

    if (!reply) {
      return res.status(502).json({ error: 'No reply text returned by Gemini.' });
    }

    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(502).json({
      error: (err && err.message) || 'Failed to contact Gemini API.',
    });
  }
}
