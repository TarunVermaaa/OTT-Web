import { NextRequest, NextResponse } from "next/server";
import axios from "axios";

const API_KEY = "3e5a5f4a6ece42bfbfc43ffecc6f5506";
const BASE_URL = "https://api.assemblyai.com/v2";

// Simple real-time transcription endpoint
export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const audioChunk = formData.get("audioChunk") as File;

    if (!audioChunk) {
      return NextResponse.json(
        { error: "Audio chunk required" },
        { status: 400 }
      );
    }

    // Convert audio to buffer
    const buffer = Buffer.from(await audioChunk.arrayBuffer());

    // Use regular upload + transcription (faster than WebSocket for small chunks)
    const transcript = await transcribeChunk(buffer);

    return NextResponse.json({ transcript });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// Transcribe audio chunk using regular API (optimized for speed)
async function transcribeChunk(audioBuffer: Buffer) {
  try {
    // Upload audio
    const uploadResponse = await axios.post(`${BASE_URL}/upload`, audioBuffer, {
      headers: { authorization: API_KEY },
    });

    // Start transcription with speed optimizations
    const transcribeResponse = await axios.post(
      `${BASE_URL}/transcript`,
      {
        audio_url: uploadResponse.data.upload_url,
        speech_model: "nano", // Fastest model for real-time
        auto_chapters: false,
        summarization: false,
        sentiment_analysis: false,
        entity_detection: false,
        speaker_labels: false,
        dual_channel: false,
        format_text: false,
      },
      {
        headers: { authorization: API_KEY },
      }
    );

    const transcriptId = transcribeResponse.data.id;

    // Aggressive polling for speed
    while (true) {
      const result = await axios.get(`${BASE_URL}/transcript/${transcriptId}`, {
        headers: { authorization: API_KEY },
      });

      if (result.data.status === "completed") {
        return result.data.text || "";
      }
      if (result.data.status === "error") {
        throw new Error(result.data.error);
      }

      // Super fast polling - check every 200ms
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  } catch (error) {
    console.error("Transcription error:", error);
    return "Error processing audio chunk";
  }
}

// GET endpoint for testing
export async function GET() {
  return NextResponse.json({
    message: "Real-time transcription API",
    usage: "POST audio chunks to get instant transcription",
    endpoint: "/api/rt-transcribe",
  });
}
