// File: app/api/ai-assistant/route.ts

import { NextResponse } from "next/server";
import {
  GoogleGenerativeAI,
  HarmCategory,
  HarmBlockThreshold,
} from "@google/generative-ai";
import clientPromise from "../../../lib/mongodb";

const apiKey = process.env.GEMINI_API_KEY;

if (!apiKey) {
  throw new Error("GEMINI_API_KEY is not defined in .env.local");
}

const genAI = new GoogleGenerativeAI(apiKey);

const safetySettings = [
  {
    category: HarmCategory.HARM_CATEGORY_HARASSMENT,
    threshold: HarmBlockThreshold.BLOCK_NONE,
  },
  {
    category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
    threshold: HarmBlockThreshold.BLOCK_NONE,
  },
  {
    category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
    threshold: HarmBlockThreshold.BLOCK_NONE,
  },
  {
    category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
    threshold: HarmBlockThreshold.BLOCK_NONE,
  },
];

export async function POST(request: Request) {
  try {
    const { messages } = await request.json();

    if (!messages || messages.length === 0) {
      return NextResponse.json(
        { error: "Chat history is required" },
        { status: 400 }
      );
    }

    const model = genAI.getGenerativeModel({
      model: "gemini-1.5-flash",
      safetySettings,
    });

    // Simple and clear prompt
    const prompt = `
You are Eva, an AI movie companion. Based on the user's request, suggest movies and respond with JSON.

User's message: "${messages[messages.length - 1].message}"

IMPORTANT: 
1. Create a personalized responseText based on what the user asked for
2. ALWAYS include movieTitles array with exact movie names

For Christopher Nolan movies, suggest: "Inception", "Interstellar", "The Dark Knight", "Dunkirk", "Tenet"
For adventure movies, suggest: "Indiana Jones", "Pirates of the Caribbean", "The Mummy", "Jurassic Park"
For action movies, suggest: "John Wick", "Mad Max Fury Road", "Die Hard", "Mission Impossible"

Examples:
- If user asks for "Christopher Nolan movies": responseText should be about his mind-bending films, complex narratives, etc.
- If user asks for "action movies": responseText should be about adrenaline, excitement, thrills, etc.
- If user asks for "romantic movies": responseText should be about love, emotions, heartwarming stories, etc.

Respond ONLY with this JSON format:
{
  "responseText": "Write a personalized response here based on user's specific request",
  "movieTitles": ["Movie Name 1", "Movie Name 2", "Movie Name 3"]
}
    `;

    const result = await model.generateContent(prompt);
    const responseText = result.response.text().trim();

    console.log("AI Raw Response:", responseText);

    // Parse JSON response
    let aiResponse;
    try {
      // Clean the response and extract JSON
      const cleanJson = responseText.replace(/```json|```/g, "").trim();
      aiResponse = JSON.parse(cleanJson);
    } catch (e) {
      console.error("Failed to parse AI response:", responseText);
      return NextResponse.json({
        responseText:
          "I'm having trouble thinking right now. Could you try again?",
        movies: [],
      });
    }

    console.log("Parsed AI Response:", aiResponse);
    console.log("Movie Titles from AI:", aiResponse.movieTitles);

    const { responseText: conversationalReply, movieTitles } = aiResponse;

    if (movieTitles && movieTitles.length > 0) {
      const client = await clientPromise;
      const db = client.db("streamflix"); // Use your actual database name

      // Search for movies with flexible matching
      const searchResults = await db
        .collection("content")
        .find({
          title: {
            $in: movieTitles.map((title: string) => new RegExp(title, "i")), // Case insensitive search
          },
        })
        .toArray();

      console.log("Searching for movies:", movieTitles);
      console.log(
        "Found",
        searchResults.length,
        "movies in DB from AI suggestions."
      );

      return NextResponse.json({
        responseText: conversationalReply,
        movies: searchResults,
      });
    } else {
      return NextResponse.json({
        responseText:
          conversationalReply ||
          "I'm not sure what to suggest. Can you tell me a bit more about what you'd like to watch?",
        movies: [],
      });
    }
  } catch (error) {
    console.error("Error in AI Assistant:", error);
    return NextResponse.json(
      { error: "Failed to process the request" },
      { status: 500 }
    );
  }
}
