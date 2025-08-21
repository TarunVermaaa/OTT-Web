// File: app/api/smart-search/route.ts

import { NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";
import clientPromise from "../../../lib/mongodb"; // Import the DB connection helper

const apiKey = process.env.GEMINI_API_KEY;

if (!apiKey) {
  throw new Error("GEMINI_API_KEY is not defined in .env.local");
}

const genAI = new GoogleGenerativeAI(apiKey);

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const userQuery = searchParams.get("q");

  if (!userQuery) {
    return NextResponse.json(
      { error: "Search query is required" },
      { status: 400 }
    );
  }

  try {
    const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });
    const prompt = `You are an expert movie and TV show identifier. Your task is to analyze the user's query and identify the single most likely movie or TV show it refers to. The query could be a direct quote, a scene description, a plot summary, or a combination of actors and characters.

If you can identify a specific title with high confidence, return ONLY its official English title. Do not add any extra explanation.
If you cannot determine a specific title, or if the query is too vague, return the exact string "N/A".

Here are some examples:

Query: "a guy can't refuse offers"
Output: The Godfather

Query: "that one movie where they go into dreams inside dreams"
Output: Inception

Query: "shah rukh khan is a hockey coach for a women's team"
Output: Chak De! India

Query: "winter is coming"
Output: Game of Thrones

Query: "what is the best movie ever"
Output: N/A

---

Now, analyze the following query:

Query: "${userQuery}"`;

    const result = await model.generateContent(prompt);
    const response = result.response;
    const movieName = response.text().trim();

    console.log("AI Identified Movie:", movieName);

    if (movieName && movieName.toLowerCase() !== "n/a") {
      const client = await clientPromise;
      const db = client.db("streamflix"); // Put your DB name here

      const fullSearchResults = await db
        .collection("content")
        .find({ title: { $regex: movieName, $options: "i" } })
        .limit(10)
        .toArray();

      // --- THIS IS THE NEW CHANGE ---

      return NextResponse.json({
        aiIdentifiedMovie: movieName,
        searchResults: fullSearchResults, // Now only the list of titles will be sent here
      });
    } else {
      return NextResponse.json({
        aiIdentifiedMovie: null,
        message: "Could not identify a movie from the quote.",
      });
    }
  } catch (error) {
    console.error("Error in smart search:", error);
    return NextResponse.json(
      { error: "Failed to process the request" },
      { status: 500 }
    );
  }
}
