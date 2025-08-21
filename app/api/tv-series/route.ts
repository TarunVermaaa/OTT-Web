// File: app/api/tv-series/route.ts

import { NextResponse, type NextRequest } from "next/server";

const genreMap: { [key: number]: string } = {
  10759: "Action & Adventure",
  16: "Animation",
  35: "Comedy",
  80: "Crime",
  99: "Documentary",
  18: "Drama",
  10751: "Family",
  10762: "Kids",
  9648: "Mystery",
  10763: "News",
  10764: "Reality",
  10765: "Sci-Fi & Fantasy",
  10766: "Soap",
  10767: "Talk",
  10768: "War & Politics",
  37: "Western",
};

// --- THIS IS THE NEW, SUPER SMART FUNCTION ---
// Now this will handle both list and detail type data
const transformedSeries = (item: any) => {
  const releaseDate = item.first_air_date;

  // New, smart way to extract Genre IDs
  let genreIds: number[] = [];
  if (item.genre_ids) {
    // If coming from list, use directly
    genreIds = item.genre_ids;
  } else if (item.genres) {
    // If coming from detail, extract ID from object
    genreIds = item.genres.map((g: { id: number }) => g.id);
  }

  const seasons = item.seasons
    ? item.seasons.map((season: any) => ({
        id: season.id,
        name: season.name,
        episodeCount: season.episode_count,
        airDate: season.air_date,
        overview: season.overview,
        posterUrl: season.poster_path
          ? `https://image.tmdb.org/t/p/w500${season.poster_path}`
          : null,
      }))
    : [];

  return {
    _id: item.id.toString(),
    id: item.id,
    title: item.name || item.original_name,
    description: item.overview,
    genre: genreIds.map((id: number) => genreMap[id]).filter(Boolean),
    genreIds: genreIds,
    thumbnailUrl: item.poster_path
      ? `https://image.tmdb.org/t/p/w500${item.poster_path}`
      : "https://placehold.co/600x900?text=No+Thumbnail",
    backdropUrl: item.backdrop_path
      ? `https://image.tmdb.org/t/p/w1280${item.backdrop_path}`
      : null,
    type: "series",
    releaseDate: releaseDate,
    createdAt: releaseDate ? new Date(releaseDate) : new Date(),
    updatedAt: new Date(),
    views: 0,
    watchTime: 0,
    published: true,
    year: releaseDate ? new Date(releaseDate).getFullYear() : null,
    rating: item.vote_average,
    popularity: item.popularity,
    voteCount: item.vote_count,
    adult: item.adult,
    originalLanguage: item.original_language,
    originalTitle: item.original_name,
    seasons: seasons,
    episodeCount:
      item.number_of_episodes ||
      seasons.reduce(
        (sum: number, season: any) => sum + season.episodeCount,
        0
      ),
  };
};

export async function GET(request: NextRequest) {
  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "TMDB_API_KEY is not defined" },
      { status: 500 }
    );
  }

  const searchParams = new URL(request.url).searchParams;
  const id = searchParams.get("id");
  const season = searchParams.get("season");
  const episode = searchParams.get("episode");
  const category = searchParams.get("category");
  const genre = searchParams.get("genre");
  const query = searchParams.get("query");
  const page = searchParams.get("page") || "1";

  const recommendations_for = searchParams.get("recommendations_for");

  const BASE_URL = "https://api.themoviedb.org/3";
  let tmdbUrl = "";

  if (recommendations_for) {
    tmdbUrl = `${BASE_URL}/tv/${recommendations_for}/recommendations?api_key=${apiKey}&language=en-US&page=${page}`;
  } else if (id && season && episode) {
    tmdbUrl = `${BASE_URL}/tv/${id}/season/${season}/episode/${episode}?api_key=${apiKey}&language=en-US`;
  } else if (id && season) {
    tmdbUrl = `${BASE_URL}/tv/${id}/season/${season}?api_key=${apiKey}&language=en-US`;
  } else if (id) {
    tmdbUrl = `${BASE_URL}/tv/${id}?api_key=${apiKey}&language=en-US`;
  } else if (query) {
    tmdbUrl = `${BASE_URL}/search/tv?api_key=${apiKey}&language=en-US&query=${encodeURIComponent(
      query
    )}&page=${page}`;
  } else if (genre) {
    tmdbUrl = `${BASE_URL}/discover/tv?api_key=${apiKey}&language=en-US&with_genres=${genre}&page=${page}`;
  } else if (category) {
    const validCategories = [
      "popular",
      "top_rated",
      "on_the_air",
      "airing_today",
    ];
    if (validCategories.includes(category)) {
      tmdbUrl = `${BASE_URL}/tv/${category}?api_key=${apiKey}&language=en-US&page=${page}`;
    } else {
      return NextResponse.json({ error: "Invalid category" }, { status: 400 });
    }
  } else {
    return NextResponse.json(
      { error: "A valid parameter is required" },
      { status: 400 }
    );
  }

  console.log("Attempting to fetch this TMDB URL:", tmdbUrl);

  // Retry mechanism with exponential backoff
  const maxRetries = 5;
  let attempt = 0;

  while (attempt < maxRetries) {
    try {
      console.log(
        `🚀 [TMDB] Attempt ${attempt + 1}/${maxRetries} for URL: ${tmdbUrl}`
      );

      const response = await fetch(tmdbUrl, {
        next: { revalidate: 3600 },
      });

      if (!response.ok) {
        // Check if it's a rate limit (429) or server error (5xx)
        if (response.status === 429 || response.status >= 500) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        // For other errors (4xx), try to get error details
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          errorData.status_message ||
            `HTTP ${response.status}: ${response.statusText}`
        );
      }

      const data = await response.json();
      console.log(`✅ [TMDB] Success on attempt ${attempt + 1}`);

      if (data.results) {
        const transformedResults = data.results.map(transformedSeries);
        return NextResponse.json({ ...data, results: transformedResults });
      } else {
        const transformedData = transformedSeries(data);
        return NextResponse.json(transformedData);
      }
    } catch (error) {
      attempt++;
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error";
      console.error(`❌ [TMDB] Attempt ${attempt} failed:`, errorMessage);

      // If this was the last attempt, return error
      if (attempt >= maxRetries) {
        console.error(
          `💀 [TMDB] All ${maxRetries} attempts failed. Giving up.`
        );
        return NextResponse.json(
          {
            error: `Failed to fetch from TMDB after ${maxRetries} attempts: ${errorMessage}`,
          },
          { status: 500 }
        );
      }

      // Calculate delay with exponential backoff (1s, 2s, 4s, 8s, 16s)
      const delay = Math.min(1000 * Math.pow(2, attempt - 1), 16000);
      console.log(`⏰ [TMDB] Retrying in ${delay}ms...`);

      // Wait before retry
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
