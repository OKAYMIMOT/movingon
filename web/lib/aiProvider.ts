export type AiProviderMode = "gemini" | "ollama" | "hybrid" | "groq" | "openrouter";

export interface GenerateJsonOptions {
  prompt: string;
  imageBase64?: string;
  temperature?: number;
  maxOutputTokens?: number;
}

export interface GenerateJsonResult {
  rawText: string;
  providerUsed: "gemini" | "ollama" | "groq" | "openrouter";
}

function getProviderMode(): AiProviderMode {
  const raw = (process.env.AI_PROVIDER || "gemini").trim().toLowerCase();
  if (raw === "ollama" || raw === "hybrid" || raw === "groq" || raw === "openrouter") {
    return raw;
  }
  return "gemini";
}

function stripDataUrlPrefix(b64: string): string {
  return b64.replace(/^data:image\/\w+;base64,/, "");
}

async function callGemini(
  opts: GenerateJsonOptions
): Promise<GenerateJsonResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured");
  }
  const primaryModel = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const fallbackModels = Array.from(
    new Set([
      primaryModel,
      "gemini-3.8-flash",
      "gemini-3.5-flash",
      "gemini-2.5-flash",
      "gemini-2.5-flash-lite",
    ])
  );
  const parts: Array<Record<string, unknown>> = [{ text: opts.prompt }];
  if (opts.imageBase64) {
    parts.push({
      inline_data: {
        mime_type: "image/jpeg",
        data: stripDataUrlPrefix(opts.imageBase64),
      },
    });
  }

  let lastErrText = "";
  let lastStatus = 500;
  for (const model of fallbackModels) {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            temperature: opts.temperature ?? 0.25,
            responseMimeType: "application/json",
            ...(opts.maxOutputTokens
              ? { maxOutputTokens: opts.maxOutputTokens }
              : {}),
          },
        }),
      }
    );

    if (response.ok) {
      const data = await response.json();
      const rawText: string =
        data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
      return { rawText, providerUsed: "gemini" };
    }

    lastStatus = response.status;
    lastErrText = await response.text();
    // Fall back to next model on rate-limit/quota (429), not-found (404), or temporary overload (503)
    if (response.status !== 429 && response.status !== 404 && response.status !== 503) {
      throw new Error(`Gemini API error (${response.status}): ${lastErrText}`);
    }
  }

  throw new Error(`Gemini API error (${lastStatus}): ${lastErrText}`);
}

async function callOllama(
  opts: GenerateJsonOptions
): Promise<GenerateJsonResult> {
  const baseUrl = (
    process.env.LOCAL_LLM_URL || "http://localhost:11434"
  ).replace(/\/+$/, "");
  const model = opts.imageBase64
    ? process.env.OLLAMA_VISION_MODEL || "qwen2.5vl:7b"
    : process.env.OLLAMA_TEXT_MODEL || "gemma3:4b";

  const body: Record<string, unknown> = {
    model,
    prompt: opts.prompt,
    stream: false,
    format: "json",
    options: {
      temperature: opts.temperature ?? 0.25,
    },
  };

  if (opts.imageBase64) {
    body.images = [stripDataUrlPrefix(opts.imageBase64)];
  }

  const controller = new AbortController();
  const timeoutMs = opts.imageBase64 ? 12000 : 8000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${baseUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Ollama API error (${response.status}): ${errText}`);
    }

    const data = (await response.json()) as { response?: string };
    return {
      rawText: data.response ?? "{}",
      providerUsed: "ollama",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callGroq(
  opts: GenerateJsonOptions
): Promise<GenerateJsonResult> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not configured");
  }
  const model = opts.imageBase64
    ? process.env.GROQ_VISION_MODEL || "meta-llama/llama-4-scout-17b-16e-instruct"
    : process.env.GROQ_TEXT_MODEL || "llama-3.3-70b-versatile";

  const content: Array<Record<string, unknown>> = [
    { type: "text", text: opts.prompt },
  ];
  if (opts.imageBase64) {
    const cleanB64 = stripDataUrlPrefix(opts.imageBase64);
    content.push({
      type: "image_url",
      image_url: {
        url: `data:image/jpeg;base64,${cleanB64}`,
      },
    });
  }

  const response = await fetch(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content }],
        temperature: opts.temperature ?? 0.2,
        max_tokens: opts.maxOutputTokens ?? 900,
      }),
    }
  );

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Groq API error (${response.status}): ${errText}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawText = data?.choices?.[0]?.message?.content ?? "[]";
  return { rawText, providerUsed: "groq" };
}

async function callOpenRouter(
  opts: GenerateJsonOptions
): Promise<GenerateJsonResult> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error("OPENROUTER_API_KEY is not configured");
  }
  const visionModels = [
    process.env.OPENROUTER_VISION_MODEL,
    "meta/muse-ember-1.1:free",
    "openrouter/free",
    "google/gemma-4-26b-a4b-it:free",
    "google/gemma-4-31b-it:free",
    "nvidia/nemotron-3.5-super-vl:free",
  ].filter(Boolean) as string[];
  const textModels = [
    process.env.OPENROUTER_TEXT_MODEL,
    "openrouter/free",
    "meta/muse-ember-1.1:free",
    "google/gemma-4-26b-a4b-it:free",
  ].filter(Boolean) as string[];
  const models = opts.imageBase64 ? visionModels : textModels;

  const content: Array<Record<string, unknown>> = [
    { type: "text", text: opts.prompt },
  ];
  if (opts.imageBase64) {
    const cleanB64 = stripDataUrlPrefix(opts.imageBase64);
    content.push({
      type: "image_url",
      image_url: {
        url: `data:image/jpeg;base64,${cleanB64}`,
      },
    });
  }

  let lastErrText = "";
  let lastStatus = 500;
  for (const model of models) {
    const response = await fetch(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          "HTTP-Referer": "https://movingon.app",
          "X-Title": "MovingOn",
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content }],
          temperature: opts.temperature ?? 0.2,
          max_tokens: opts.maxOutputTokens ?? 900,
        }),
      }
    );

    if (response.ok) {
      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawText = data?.choices?.[0]?.message?.content ?? "[]";
      return { rawText, providerUsed: "openrouter" };
    }

    lastStatus = response.status;
    lastErrText = await response.text();
    if (
      response.status !== 429 &&
      response.status !== 404 &&
      response.status !== 503 &&
      response.status !== 400
    ) {
      throw new Error(`OpenRouter API error (${response.status}): ${lastErrText}`);
    }
  }

  throw new Error(`OpenRouter API error (${lastStatus}): ${lastErrText}`);
}

/**
 * Unified JSON generator with strict consistency across OpenRouter, Groq, Gemini Cloud & Local Ollama.
 * - AI_PROVIDER=openrouter: uses OpenRouter free vision/text models
 * - AI_PROVIDER=groq: uses Groq Cloud
 * - AI_PROVIDER=gemini (default): uses Gemini Cloud (falls back to OpenRouter/Groq if configured)
 * - AI_PROVIDER=ollama: uses local Ollama only ($0 cloud, 100% offline/private)
 * - AI_PROVIDER=hybrid: tries local Ollama first, falls back to cloud
 */
export async function generateStructuredJson(
  opts: GenerateJsonOptions
): Promise<GenerateJsonResult> {
  const mode = getProviderMode();
  if (mode === "openrouter") {
    return callOpenRouter(opts);
  }
  if (mode === "groq") {
    return callGroq(opts);
  }
  if (mode === "ollama") {
    return callOllama(opts);
  }
  if (mode === "hybrid") {
    try {
      return await callOllama(opts);
    } catch {
      if (process.env.OPENROUTER_API_KEY) return callOpenRouter(opts);
      return process.env.GROQ_API_KEY ? callGroq(opts) : callGemini(opts);
    }
  }
  try {
    return await callGemini(opts);
  } catch (err) {
    if (process.env.OPENROUTER_API_KEY) {
      return callOpenRouter(opts);
    }
    if (process.env.GROQ_API_KEY) {
      return callGroq(opts);
    }
    throw err;
  }
}

export function cleanJsonText(rawText: string): string {
  return rawText.replace(/```json|```/gi, "").trim();
}
