const GEMINI_INTERACTIONS_URL =
  'https://generativelanguage.googleapis.com/v1beta/interactions';
const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const VOICE_NAME = 'Kore';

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

function extractAudioBase64(data) {
  if (!data || typeof data !== 'object') {
    return '';
  }
  if (data.output_audio && typeof data.output_audio.data === 'string') {
    return data.output_audio.data;
  }
  if (Array.isArray(data.steps)) {
    for (let i = data.steps.length - 1; i >= 0; i -= 1) {
      const step = data.steps[i];
      if (step && step.type === 'model_output' && Array.isArray(step.content)) {
        for (const item of step.content) {
          if (item && item.type === 'audio' && typeof item.data === 'string') {
            return item.data;
          }
        }
      }
    }
  }
  if (Array.isArray(data.outputs)) {
    for (let i = data.outputs.length - 1; i >= 0; i -= 1) {
      const output = data.outputs[i];
      if (output && output.type === 'audio' && typeof output.data === 'string') {
        return output.data;
      }
    }
  }
  return '';
}

function createWavHeader(pcmByteLength, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);

  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcmByteLength, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcmByteLength, 40);

  return header;
}

function ensureWavBuffer(rawBuffer) {
  if (
    rawBuffer.length >= 44 &&
    rawBuffer.toString('ascii', 0, 4) === 'RIFF' &&
    rawBuffer.toString('ascii', 8, 12) === 'WAVE'
  ) {
    return rawBuffer;
  }
  const header = createWavHeader(rawBuffer.length, 24000, 1, 16);
  return Buffer.concat([header, rawBuffer]);
}

async function requestGeminiTts(apiKey, text, languageCode) {
  const speechEntry = { voice: VOICE_NAME };
  if (languageCode) {
    speechEntry.language = languageCode;
  }

  const response = await fetch(GEMINI_INTERACTIONS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      model: TTS_MODEL,
      input: [
        {
          type: 'text',
          text,
          annotations: [
            {
              type: 'speech_metadata',
              style: 'Warm, natural, friendly conversational voice',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [speechEntry],
      },
      store: false,
    }),
  });

  const data = await response.json().catch(() => null);
  return { response, data };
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

  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 1200) : '';
  if (!text) {
    return res.status(400).json({ error: 'Text is required for speech synthesis.' });
  }

  const lang = body.lang === 'bs' ? 'bs' : 'en';
  const primaryLangCode = lang === 'bs' ? 'bs-BA' : 'en-US';

  try {
    let result = await requestGeminiTts(apiKey, text, primaryLangCode);

    if (!result.response.ok && result.response.status === 400 && lang === 'bs') {
      result = await requestGeminiTts(apiKey, text, 'hr-HR');
    }
    if (!result.response.ok && result.response.status === 400) {
      result = await requestGeminiTts(apiKey, text, null);
    }

    if (!result.response.ok) {
      const message =
        (result.data && result.data.error && result.data.error.message) ||
        `Gemini TTS failed with status ${result.response.status}.`;
      return res
        .status(result.response.status >= 400 ? result.response.status : 502)
        .json({ error: message });
    }

    const base64Audio = extractAudioBase64(result.data);
    if (!base64Audio) {
      return res.status(502).json({ error: 'No audio returned by Gemini TTS.' });
    }

    const audioBytes = Buffer.from(base64Audio, 'base64');
    const wavBuffer = ensureWavBuffer(audioBytes);

    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', String(wavBuffer.length));
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(wavBuffer);
  } catch (err) {
    return res.status(502).json({
      error: (err && err.message) || 'Failed to generate speech.',
    });
  }
}
