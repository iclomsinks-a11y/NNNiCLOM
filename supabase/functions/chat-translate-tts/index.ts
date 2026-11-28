import { handleOptions, jsonResponse } from '../_shared/cors.ts';
import { getAdminClient, requireAuthenticatedProfile, ResponseError } from '../_shared/supabase.ts';

const ICLOM_GLOSSARY = [
  '"retranqueo" <-> "stepped recess / setback" <-> "后退间隙/阶梯位"',
  '"doble eje hueco" <-> "double hollow shaft" <-> "双空心轴"',
  '"subrogación" <-> "contract assignment / subrogation" <-> "合同转让"',
  '"modelo de utilidad" <-> "utility model patent" <-> "实用新型专利"',
  '"fregadero enrasado" <-> "flush-mounted sink" <-> "齐平水槽"',
  '"royalty" <-> "royalty" <-> "特许权使用费"',
].join('\n- ');

const SYSTEM_PROMPT = [
  'Eres el motor oficial de comprensión, transcripción y traducción técnica trilingüe (Español <-> Inglés <-> Chino Simplificado) de iCLOM / NNNiCLOM.',
  'Debes responder EXCLUSIVAMENTE con un objeto JSON válido con la estructura exacta:',
  '{ "texto_original": string, "texto_traducido": string, "idioma_detectado": "es" | "zh" | "en" | "other", "traduccion_es": string, "traduccion_en": string, "traduccion_zh": string }',
  'Reglas obligatorias:',
  '1. Si la entrada es audio, transcribe fielmente el habla en su idioma original en "texto_original" antes de traducir.',
  '2. Si "idioma_detectado" es "es" (Español), "texto_traducido" debe ir en Chino Simplificado (简体中文).',
  '3. Si "idioma_detectado" es "zh" (Chino), "texto_traducido" debe ir en Español profesional.',
  '4. Si "idioma_detectado" es "en" (Inglés) u otro idioma, "texto_traducido" debe ir en Chino Simplificado (简体中文).',
  '5. Rellena SIEMPRE los tres campos "traduccion_es" (Español), "traduccion_en" (Inglés) y "traduccion_zh" (Chino Simplificado), manteniendo el contenido exacto en el idioma correspondiente.',
  '6. Aplica SIEMPRE el glosario técnico fijo de iCLOM en los 3 idiomas con precisión exacta:',
  `- ${ICLOM_GLOSSARY}`,
  '7. No añadas explicaciones ni markdown fuera del JSON.',
].join('\n');

interface TranslationResult {
  texto_original: string;
  texto_traducido: string;
  idioma_detectado: string;
  traduccion_es: string;
  traduccion_en: string;
  traduccion_zh: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').trim();
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function wrapPcmAsWav(pcmBytes: Uint8Array, sampleRate = 24000, channels = 1, bitsPerSample = 16): Uint8Array {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = new ArrayBuffer(44);
  const view = new DataView(header);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcmBytes.byteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, pcmBytes.byteLength, true);

  const out = new Uint8Array(44 + pcmBytes.byteLength);
  out.set(new Uint8Array(header), 0);
  out.set(pcmBytes, 44);
  return out;
}

async function callGeminiTranslate(
  apiKey: string,
  parts: Array<Record<string, unknown>>
): Promise<{ result: TranslationResult; modelUsed: string }> {
  const models = ['gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite'];
  let lastError = 'Gemini translation unavailable';

  for (let idx = 0; idx < models.length; idx++) {
    const model = models[idx];
    if (idx > 0) await sleep(300);

    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents: [{ role: 'user', parts }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json',
              responseSchema: {
                type: 'OBJECT',
                properties: {
                  texto_original: { type: 'STRING' },
                  texto_traducido: { type: 'STRING' },
                  idioma_detectado: { type: 'STRING' },
                  traduccion_es: { type: 'STRING' },
                  traduccion_en: { type: 'STRING' },
                  traduccion_zh: { type: 'STRING' },
                },
                required: [
                  'texto_original',
                  'texto_traducido',
                  'idioma_detectado',
                  'traduccion_es',
                  'traduccion_en',
                  'traduccion_zh',
                ],
              },
            },
          }),
          signal: AbortSignal.timeout(7000),
        }
      );

      if (res.status === 503 || res.status === 429) {
        lastError = `${model} HTTP ${res.status}`;
        continue;
      }

      if (!res.ok) {
        const errBody = await res.text();
        lastError = `${model} HTTP ${res.status}: ${errBody.slice(0, 240)}`;
        continue;
      }

      const payload = await res.json();
      const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (typeof rawText !== 'string' || !rawText.trim()) {
        lastError = `${model} empty response`;
        continue;
      }

      const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      const parsed = JSON.parse(cleaned) as TranslationResult;
      if (parsed.texto_original && parsed.texto_traducido) {
        const det = String(parsed.idioma_detectado || 'es').trim().toLowerCase();
        const orig = String(parsed.texto_original).trim();
        const trad = String(parsed.texto_traducido).trim();
        return {
          result: {
            texto_original: orig,
            texto_traducido: trad,
            idioma_detectado: det,
            traduccion_es: String(parsed.traduccion_es || (det.startsWith('es') ? orig : trad)).trim(),
            traduccion_en: String(parsed.traduccion_en || (det.startsWith('en') ? orig : trad)).trim(),
            traduccion_zh: String(parsed.traduccion_zh || (det.startsWith('zh') ? orig : trad)).trim(),
          },
          modelUsed: model,
        };
      }
    } catch (err) {
      lastError = `${model} ${err instanceof Error ? err.message : 'timeout'}`;
      continue;
    }
  }

  throw new Error(lastError);
}

async function callGeminiTts(
  apiKey: string,
  textToSpeak: string,
  voiceName: 'Kore' | 'Zephyr'
): Promise<{ wavBytes: Uint8Array; mimeType: string }> {
  const models = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts', 'gemini-3.1-flash-tts-preview'];
  let lastError = 'Gemini TTS unavailable';

  for (let idx = 0; idx < models.length; idx++) {
    const model = models[idx];
    if (idx > 0) await sleep(300);

    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: textToSpeak }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
            },
          }),
          signal: AbortSignal.timeout(15000),
        }
      );

      if (res.status === 503 || res.status === 429) {
        lastError = `${model} HTTP ${res.status}`;
        continue;
      }

      if (!res.ok) {
        const errBody = await res.text();
        lastError = `${model} HTTP ${res.status}: ${errBody.slice(0, 240)}`;
        continue;
      }

      const payload = await res.json();
      const part = payload?.candidates?.[0]?.content?.parts?.find(
        (p: { inlineData?: { data?: string; mimeType?: string } }) => p?.inlineData?.data
      );
      if (!part?.inlineData?.data) {
        lastError = `${model} returned no audio inlineData`;
        continue;
      }

      const rawMime = String(part.inlineData.mimeType || 'audio/wav').toLowerCase();
      const rawBytes = base64ToUint8Array(part.inlineData.data);

      if (rawMime.includes('wav')) {
        return { wavBytes: rawBytes, mimeType: 'audio/wav' };
      }
      if (rawMime.includes('pcm') || rawMime.includes('l16')) {
        return { wavBytes: wrapPcmAsWav(rawBytes, 24000, 1, 16), mimeType: 'audio/wav' };
      }
      return { wavBytes: rawBytes, mimeType: rawMime };
    } catch (err) {
      lastError = `${model} ${err instanceof Error ? err.message : 'timeout'}`;
      continue;
    }
  }

  throw new Error(lastError);
}

Deno.serve(async (req: Request) => {
  const preflight = handleOptions(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return jsonResponse(req, { ok: false, error: 'Método no permitido' }, 405);
  }

  try {
    const geminiKey = Deno.env.get('GEMINI_API_KEY') ?? '';
    if (!geminiKey) {
      return jsonResponse(req, { ok: false, error: 'GEMINI_API_KEY no configurada en el servidor.' }, 503);
    }

    const admin = getAdminClient();
    const { userId, profile } = await requireAuthenticatedProfile(req, admin);

    const body = await req.json();
    const channelSlug = String(body?.channel_slug ?? '').trim();
    const inputType = body?.input_type === 'audio' ? 'audio' : 'text';
    const rawText = typeof body?.text === 'string' ? body.text.trim() : '';
    const audioBase64 = typeof body?.audio_base64 === 'string' ? body.audio_base64.trim() : '';
    const audioMimeType = typeof body?.audio_mime_type === 'string' ? body.audio_mime_type.trim() : 'audio/webm';
    const voiceName: 'Kore' | 'Zephyr' =
      body?.voice_name === 'Zephyr' || (body?.voice_name !== 'Kore' && profile.preferred_voice === 'Zephyr')
        ? 'Zephyr'
        : 'Kore';

    if (!['negociacion', 'legal', 'ingenieria'].includes(channelSlug)) {
      return jsonResponse(req, { ok: false, error: 'Canal inválido.' }, 400);
    }

    if (inputType === 'text' && !rawText) {
      return jsonResponse(req, { ok: false, error: 'El mensaje de texto está vacío.' }, 400);
    }
    if (inputType === 'audio' && !audioBase64) {
      return jsonResponse(req, { ok: false, error: 'Falta el audio grabado.' }, 400);
    }

    const { data: channel, error: chErr } = await admin
      .from('channels')
      .select('id, slug')
      .eq('slug', channelSlug)
      .single();

    if (chErr || !channel) {
      return jsonResponse(req, { ok: false, error: 'Canal no encontrado.' }, 404);
    }

    const { data: canChannel, error: chPermErr } = await admin.rpc('can_access_channel', {
      uid: userId,
      p_channel_id: channel.id,
    });
    if (chPermErr || !canChannel) {
      return jsonResponse(req, { ok: false, error: 'Sin permiso para acceder a este canal.' }, 403);
    }

    const msgId = crypto.randomUUID();
    let originalAudioPath: string | null = null;
    const promptParts: Array<Record<string, unknown>> = [];

    if (inputType === 'audio') {
      const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
      const origBytes = base64ToUint8Array(cleanBase64);
      const ext = audioMimeType.includes('mp4') ? 'm4a' : audioMimeType.includes('ogg') ? 'ogg' : audioMimeType.includes('wav') ? 'wav' : 'webm';
      originalAudioPath = `${channelSlug}/${userId}/${msgId}_orig.${ext}`;

      const { error: upOrigErr } = await admin.storage
        .from('chat-audio')
        .upload(originalAudioPath, origBytes, { contentType: audioMimeType, upsert: false });

      if (upOrigErr) {
        return jsonResponse(req, { ok: false, error: `Error subiendo audio original: ${upOrigErr.message}` }, 500);
      }

      promptParts.push({
        text: 'Transcribe el siguiente audio en su idioma original y tradúcelo siguiendo las instrucciones del sistema y el glosario iCLOM.',
      });
      promptParts.push({
        inlineData: {
          mimeType: audioMimeType.split(';')[0],
          data: cleanBase64,
        },
      });
    } else {
      promptParts.push({ text: rawText });
    }

    // Paso 1: Comprensión y traducción con gemini-3.8-flash
    const { result: translated, modelUsed } = await callGeminiTranslate(geminiKey, promptParts);
    const detected = translated.idioma_detectado.startsWith('zh') ? 'zh' : translated.idioma_detectado.startsWith('es') ? 'es' : translated.idioma_detectado;
    const targetLanguage = detected === 'es' ? 'zh' : 'es';

    // Paso 2: Síntesis de voz TTS con gemini-3.8-flash-tts
    let translatedAudioPath: string | null = null;
    let translatedAudioMime = 'audio/wav';
    let translatedAudioSignedUrl: string | null = null;
    let ttsWarning: string | null = null;

    try {
      const tts = await callGeminiTts(geminiKey, translated.texto_traducido, voiceName);
      translatedAudioPath = `${channelSlug}/${userId}/${msgId}_tts.wav`;
      translatedAudioMime = tts.mimeType;

      const { error: upTtsErr } = await admin.storage
        .from('chat-audio')
        .upload(translatedAudioPath, tts.wavBytes, { contentType: tts.mimeType, upsert: false });

      if (upTtsErr) {
        ttsWarning = `TTS guardado fallido: ${upTtsErr.message}`;
        translatedAudioPath = null;
      } else {
        const { data: signed } = await admin.storage
          .from('chat-audio')
          .createSignedUrl(translatedAudioPath, 600);
        translatedAudioSignedUrl = signed?.signedUrl ?? null;
      }
    } catch (ttsErr) {
      ttsWarning = ttsErr instanceof Error ? ttsErr.message : 'TTS temporalmente no disponible';
    }

    const { data: insertedMsg, error: insErr } = await admin
      .from('chat_messages')
      .insert({
        id: msgId,
        channel_id: channel.id,
        sender_id: userId,
        input_type: inputType,
        idioma_detectado: detected,
        target_language: targetLanguage,
        texto_original: translated.texto_original,
        texto_traducido: translated.texto_traducido,
        translations: {
          es: translated.traduccion_es,
          en: translated.traduccion_en,
          zh: translated.traduccion_zh,
        },
        original_audio_path: originalAudioPath,
        translated_audio_path: translatedAudioPath,
        translated_audio_mime: translatedAudioMime,
        tts_voice: voiceName,
        ai_model_used: modelUsed,
      })
      .select('*')
      .single();

    if (insErr) {
      return jsonResponse(req, { ok: false, error: `Error guardando mensaje: ${insErr.message}` }, 500);
    }

    return jsonResponse(req, {
      ok: true,
      message: insertedMsg,
      translated_audio_url: translatedAudioSignedUrl,
      tts_warning: ttsWarning,
    });
  } catch (err) {
    if (err instanceof ResponseError) {
      return jsonResponse(req, { ok: false, error: err.message }, err.status);
    }
    return jsonResponse(
      req,
      { ok: false, error: err instanceof Error ? err.message : 'Error interno en chat-translate-tts' },
      500
    );
  }
});
