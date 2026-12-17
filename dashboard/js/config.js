// Copy this file to config.js and replace the placeholder values below.
// Keep config.js local. It is ignored by Git so real keys do not get committed.

var api_key = "YOUR_WEATHER_COM_API_KEY";
var map_key = "YOUR_MAPBOX_API_KEY";

// ---- Key-less mode ---------------------------------------------------------
// These two route the simulator's data + basemap calls through the local
// adapter (twc-shim.js) instead of api.weather.com / api.mapbox.com, so no API
// keys are needed. Backed by Open-Meteo (weather, forecast, UV), NWS (alerts),
// Nominatim/OSM (locations) and RainViewer (radar/satellite frames).
// To go back to the real Weather Company / Mapbox backends, set both to "" and
// put real keys in api_key / map_key above.
var twcProxyBase = "/dashboard/api/twc";
// The scripts treat a non-empty value here as "the map is usable"; the dashboard draws its own
// radar art and never requests these tiles.
var keylessBasemapTiles = "https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png";

var apperanceSettings = {
  providerName: "Mist Digital Cable",
  skipSettings: true,
  startupTime: 500,
  enableCrawl: true,
  adMessage: ["network"],
  aspectRatio: 16 / 9,
  crawlInterval: 48000,
  version: "1.27",
};

// Source prioritization for the local-news slide. Optional - if omitted or left
// empty, the news slide still works anywhere in the mainland US, it just won't
// boost any particular outlets for your area. Fill these in with the local
// stations/papers/keywords for your own city to get better local-news ranking.
var localNewsSettings = {
  sourceHints: {
    preferredDomains: [
      "fox56news.com",
      "kentucky.com",
      "lex18.com",
      "spectrumnews1.com",
      "uky.edu",
      "wkyt.com",
      "wtvq.com",
    ],
    preferredSourceLabels: [
      "fox 56 news",
      "lex 18",
      "lexington herald leader",
      "lexington herald-leader",
      "spectrum news 1",
      "uknow",
      "uk now",
      "wkyt",
      "wtvq",
    ],
    preferredKeywords: [
      "bluegrass airport",
      "fayette county",
      "university of kentucky",
    ],
  },
};

// The setup wizard's "Background Scenes" step can override enabled,
// seasonOverride, shuffle, and manifestPath at runtime via
// locationSettings.backgroundScenes - these are just the startup defaults.
var sceneBackgroundSettings = {
  enabled: true,
  manifestPath: "configs/lexington-scenes.manifest.json",
  seasonOverride: null,
  shuffle: false,
  blurPx: 11,
  dimOpacity: 0.36,
};

// Optional: override the sports dashboard's favorite teams. Leave this unset
// (or followedTeams: []) to keep the built-in Lexington/Cincinnati-area
// default list from dashboard-sports.js. The setup wizard's "Sports
// Favorites" step can also populate this at runtime via locationSettings.sports.
// var dashboardSettings = {
//   followedTeams: [
//     { name: "Kentucky Wildcats", abbreviation: "UK", league: "NCAAB", label: "TODAY'S KENTUCKY BASKETBALL GAME" },
//   ],
// };

var slideSettings = {
  order: [
    {
      slideLineup: [
        {
          group: "intro",
          slides: [
            { function: "introSlide" },
            { function: "providerSlide" },
          ],
        },
      ],
    },
  ],
};

var audioSettings = {
  enableMusic: true,
  shuffle: false,
  randomStart: true,
  narrations: true,
  order: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
};

var introPackage = {
  group: "intro",
  slides: [
    { function: "introSlide" },
    { function: "providerSlide" },
  ],
};

var forecastPackage = {
  group: "forecast",
  slides: [
    { function: "upNext" },
    { function: "bulletin" },
    { function: "dopplerRadar" },
    { function: "currentConditions" },
    { function: "nearbyCities" },
    { function: "dopplerRadar" },
    { function: "dayDesc" },
    { function: "extendedForecast" },
    { function: "almanac" },
    { function: "regionalSat" },
    { function: "regionalRadar" },
    { function: "dopplerRadar" },
  ],
};

var extraLocalPackage = {
  group: "extralocal",
  slides: [
    { function: "upNext" },
    { function: "extraCurrentConditions" },
    { function: "extraDayDesc" },
    { function: "extraExtendedForecast" },
  ],
};

var miniCorePackage = {
  group: "minicore",
  slides: [
    { function: "upNext" },
    { function: "dopplerRadar" },
    { function: "currentConditions" },
    { function: "dayDesc" },
    { function: "extendedForecast" },
    { function: "dopplerRadar" },
  ],
};

var spanishForecastPackage = {
  group: "spanish",
  slides: [
    { function: "upNext" },
    { function: "EScurrentConditions" },
    { function: "ESnearbyCities" },
    { function: "ESextendedForecast" },
    { function: "ESalmanac" },
  ],
};

var golfPackage = {
  group: "golf",
  slides: [
    { function: "upNext" },
    { function: "courseForecast" },
  ],
};

var healthPackage = {
  group: "health",
  slides: [
    { function: "upNext" },
    { function: "healthTip" },
    { function: "uvIndex" },
  ],
};

var airportPackage = {
  group: "airport",
  slides: [
    { function: "upNext" },
    { function: "airportConditions" },
    { function: "nationalAirports" },
  ],
};
