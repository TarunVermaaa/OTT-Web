//app/api/people/route.ts

import { NextResponse, type NextRequest } from "next/server";


const transformedPersonData = (person: any) => {
  return {
    id: person.id,
    name: person.name,
    popularity: person.popularity,
    profileImageUrl: person.profile_path ? `https://image.tmdb.org/t/p/w500${person.profile_path}` : null,
    knownFor: ( person.known_for || []).map((item: any) => ({
      id: item.id,
      title: item.title || item.name,
      type : item.media_type,
      posterUrl: item.poster_path ? `https://image.tmdb.org/t/p/w500${item.poster_path}` : null,
    }))
  }
}

export async function GET(request: NextRequest) {
  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "TMDB_API_KEY is not defined" },
      { status: 500 }
    );
  }

  const { searchParams } = new URL(request.url)
  const page = searchParams.get("page") || "1";


  const BASE_URL = "https://api.themoviedb.org/3";
  const tmdbUrl = `${BASE_URL}/person/popular?api_key=${apiKey}&language=en-US&page=${page}`;


  const maxRetries = 5;
  let attempt = 0

  while( attempt< maxRetries) {
    try {

      console.log(`🚀 [TMDB People] Attempt ${attempt + 1}/${maxRetries} to fetch data from: ${tmdbUrl}`);

      const response = await fetch(tmdbUrl , {
        next: { revalidate: 3600 }, // Cache for 1 hour
      })

      if (!response.ok) {


        if( response.status === 429 || response.status >= 500) {
          throw new Error(` TMDB API returned status ${response.status}`);
        }

        const errorData = await response.json()
        throw new Error(` TMDB API error: ${errorData.status_message}`);
      }

      const data = await response.json()
      console.log(`✅ [TMDB People] Success on attempt ${attempt + 1}`);

      const transformedResults = data.results.map(transformedPersonData)
      return NextResponse.json({ ...data , results: transformedResults });
      
    } catch (error) {
      attempt++ 

      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`❌ [TMDB People] Error on attempt ${attempt}: ${errorMessage}`);

      if(attempt >= maxRetries){

        console.error(`All ${maxRetries} attempts failed`, errorMessage);

        return NextResponse.json(
          { error: `Failed to fetch TMDB People data after ${maxRetries} attempts: ${errorMessage}` },
          { status: 500 }
        );
      }

      // Exponential backoff to calculate wait time
      const delay = Math.min(100 * Math.pow(2, attempt - 1) , 16000 )
      console.log(`⏰ [TMDB People] Waiting ${delay}ms before retrying...`);
      await new Promise(resolve => setTimeout(resolve, delay));

    }
  }
}