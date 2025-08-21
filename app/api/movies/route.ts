import { NextResponse } from "next/server";

// Helper function to fetch with retry and better error handling
async function fetchWithRetry(url: string, retries = 3): Promise<Response> {
  for (let i = 0; i < retries; i++) {
    try {
      console.log(`Attempt ${i + 1} for URL:`, url);

      // Try with different fetch configurations
      const response = await fetch(url, {
        method: "GET",
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; OTT-Platform/1.0)",
          Accept: "application/json",
          "Cache-Control": "no-cache",
        },
        // Disable keep-alive to avoid connection reuse issues
        keepalive: false,
      });

      console.log(`Response status: ${response.status}`);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      return response;
    } catch (error) {
      console.log(`Attempt ${i + 1} failed:`, error);

      // Log more details about the error
      if (error instanceof Error) {
        console.log("Error name:", error.name);
        console.log("Error message:", error.message);
      }

      if (i === retries - 1) {
        throw error;
      }

      // Wait before retry (exponential backoff)
      const waitTime = Math.pow(2, i) * 1000; // Reduced wait time
      console.log(`Waiting ${waitTime}ms before retry...`);
      await new Promise((resolve) => setTimeout(resolve, waitTime));
    }
  }

  throw new Error("All retry attempts failed");
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const page = searchParams.get("page") || "1";
  const category = searchParams.get("category") || "popular";
  const company = searchParams.get("company");

  console.log(`=== TMDB API Request ===`);
  console.log(`Category: ${category}, Page: ${page}, Company: ${company}`);
  console.log(`Time: ${new Date().toISOString()}`);

  // Marvel aur DC company IDs
  const marvelCompanyId = "420"; // Marvel Studios
  const dcCompanyIds = "128064|9993|429"; // DC Films | DC Comics | DC Entertainment

  // First, test if we can reach TMDB at all
  try {
    console.log("Testing basic connectivity to TMDB...");
    const testResponse = await fetch(
      "https://api.themoviedb.org/3/configuration?api_key=2c309bd148ab993e07c0c918fecdb35c"
    );
    console.log("Basic connectivity test status:", testResponse.status);
    if (testResponse.ok) {
      console.log("✅ TMDB is reachable");
    }
  } catch (testError) {
    console.log("❌ Basic connectivity test failed:", testError);
    // Continue with fallback approach
  }

  try {
    // Get genres (cached or fresh)
    const genreMap = await getGenres();
    console.log("Genres ready");

    let moviesUrl = "";

    // --- YEH HAI NAYA LOGIC ---
    if (company) {
      let companyId = "";
      if (company === "marvel") {
        companyId = marvelCompanyId;
        console.log("🦸‍♂️ Fetching Marvel movies...");
      } else if (company === "dc") {
        companyId = dcCompanyIds;
        console.log("🦇 Fetching DC movies...");
      }

      if (companyId) {
        // Hum 'discover' endpoint ka use karenge company se filter karne ke liye
        moviesUrl = `https://api.themoviedb.org/3/discover/movie?api_key=2c309bd148ab993e07c0c918fecdb35c&with_companies=${companyId}&language=en-US&page=${page}&sort_by=popularity.desc`;
      }
    } else {
      // Purana category wala logic
      const endpoint = getEndpoint(category);
      moviesUrl = `https://api.themoviedb.org/3${endpoint}?api_key=2c309bd148ab993e07c0c918fecdb35c&language=en-US&page=${page}`;
    }

    console.log("Fetching movies from:", moviesUrl);

    const response = await fetchWithRetry(moviesUrl);
    const data = await response.json();

    console.log(
      "Movies fetched successfully, count:",
      data.results?.length || 0
    );

    // Transform TMDB data to match your existing structure
    const transformedMovies = data.results.map((movie: any) => ({
      _id: movie.id.toString(),
      id: movie.id,
      title: movie.title,
      description: movie.overview,
      genre: movie.genre_ids.map((id: number) => genreMap[id]).filter(Boolean),
      genreIds: movie.genre_ids,
      thumbnailUrl: movie.poster_path
        ? `https://image.tmdb.org/t/p/w500${movie.poster_path}`
        : "https://placehold.co/600x900?text=No+Thumbnail",
      backdropUrl: movie.backdrop_path
        ? `https://image.tmdb.org/t/p/w1280${movie.backdrop_path}`
        : null,
      youtubeUrl: "", // TMDB doesn't provide YouTube URLs directly
      type: "movie",
      releaseDate: movie.release_date,
      createdAt: movie.release_date ? new Date(movie.release_date) : new Date(),
      updatedAt: new Date(),
      views: 0,
      watchTime: 0,
      published: true,
      year: movie.release_date
        ? new Date(movie.release_date).getFullYear()
        : null,
      rating: movie.vote_average,
      popularity: movie.popularity,
      voteCount: movie.vote_count,
      adult: movie.adult,
      originalLanguage: movie.original_language,
      originalTitle: movie.original_title,
    }));

    return NextResponse.json({
      success: true,
      movies: transformedMovies,
      totalPages: data.total_pages,
      currentPage: data.page,
      totalResults: data.total_results,
      category: category,
      company: company, // Company info bhi return kar rahe hain
    });
  } catch (error) {
    console.error("Error fetching movies:", error);

    return NextResponse.json(
      {
        success: false,
        error: "TMDB service temporarily unavailable",
        message: error instanceof Error ? error.message : "Unknown error",
        totalPages: 1,
        currentPage: 1,
        category: category,
        company: company, // Company info error response me bhi add kar diya
        fallback: true,
      },
      { status: 200 } // Return 200 with fallback data instead of 500
    );
  }
}

// Helper function to get the correct TMDB endpoint based on category
function getEndpoint(category: string): string {
  const endpoints: { [key: string]: string } = {
    popular: "/movie/popular",
    top_rated: "/movie/top_rated",
    now_playing: "/movie/now_playing",
    upcoming: "/movie/upcoming",
    trending: "/trending/movie/week", // Changed from /day to /week for better stability
  };

  return endpoints[category] || endpoints.popular;
}

// Cache for genres to avoid repeated fetches
let cachedGenres: any = null;
let genresCacheTime = 0;
const GENRE_CACHE_DURATION = 30 * 60 * 1000; // 30 minutes

async function getGenres(): Promise<any> {
  const now = Date.now();

  // Return cached genres if still valid
  if (cachedGenres && now - genresCacheTime < GENRE_CACHE_DURATION) {
    console.log("Using cached genres");
    return cachedGenres;
  }

  try {
    console.log("Fetching fresh genres...");
    const genreResponse = await fetchWithRetry(
      "https://api.themoviedb.org/3/genre/movie/list?api_key=2c309bd148ab993e07c0c918fecdb35c&language=en-US"
    );
    const genreData = await genreResponse.json();

    const genreMap = genreData.genres.reduce((acc: any, genre: any) => {
      acc[genre.id] = genre.name;
      return acc;
    }, {});

    // Cache the genres
    cachedGenres = genreMap;
    genresCacheTime = now;
    console.log("Genres cached successfully");

    return genreMap;
  } catch (error) {
    console.log("Failed to fetch genres, using fallback");
    // Fallback genre map
    return {
      28: "Action",
      12: "Adventure",
      16: "Animation",
      35: "Comedy",
      80: "Crime",
      99: "Documentary",
      18: "Drama",
      10751: "Family",
      14: "Fantasy",
      36: "History",
      27: "Horror",
      10402: "Music",
      9648: "Mystery",
      10749: "Romance",
      878: "Science Fiction",
      10770: "TV Movie",
      53: "Thriller",
      10752: "War",
      37: "Western",
    };
  }
}
