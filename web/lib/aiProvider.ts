export type AiProviderMode = "gemini" | "ollama" | "hybrid";

export interface GenerateJsonOptions {
  prompt: string;
  imageBase64?: string;
  temperature?: number;
  maxOutputTokens?: number;
}

export interface GenerateJsonResult {
  rawText: string;
  providerUsed: "gemini" | "ollama";
}

function getProviderMode(): AiProviderMode {
  const raw = (process.env.AI_PROVIDER || "gemini").trim().toLowerCase();
  if (raw === "ollama" || raw === "hybrid") return raw;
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

/**
 * Unified JSON generator with strict consistency across Gemini Cloud & Local Ollama.
 * - AI_PROVIDER=gemini (default): uses Gemini Cloud
 * - AI_PROVIDER=ollama: uses local Ollama only ($0 cloud, 100% offline/private)
 * - AI_PROVIDER=hybrid: tries local Ollama first, falls back to Gemini Cloud if unreachable
 */
export async function generateStructuredJson(
  opts: GenerateJsonOptions
): Promise<GenerateJsonResult> {
  const mode = getProviderMode();
  if (mode === "ollama") {
    return callOllama(opts);
  }
  if (mode === "hybrid") {
    try {
      return await callOllama(opts);
    } catch {
      return callGemini(opts);
    }
  }
  return callGemini(opts);
}

export function cleanJsonText(rawText: string): string {
  return rawText.replace(/```json|```/gi, "").trim();
}
