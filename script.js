const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const CACHE_TTL_MS = 30 * 60 * 1000;
const UNIT_STORAGE_KEY = "weather_temp_unit";
const RECENT_CITIES_KEY = "weather_recent_cities";
const MAX_RECENT_CITIES = 5;
const PLACE_TYPES = {
  PPLC: "پایتخت",
  PPLA: "مرکز استان",
  PPL: "آبادی",
  PPLL: "آبادی کوچک",
  PPLX: "بخشی از شهر یا آبادی"
};
const sampleMode = new URLSearchParams(location.search).get("sample") === "1";

const searchForm = document.getElementById("search-form");
const cityInput = document.getElementById("city-input");
const searchBtn = document.getElementById("search-btn");
const unitToggleBtn = document.getElementById("unit-toggle");
const recentCitiesEl = document.getElementById("recent-cities");
const messageBox = document.getElementById("message-box");
const cityResultsEl = document.getElementById("city-results");
const weatherSection = document.getElementById("weather-section");
const currentCard = document.getElementById("current-card");
const cityNameEl = document.getElementById("city-name");
const cityCountryEl = document.getElementById("city-country");
const cacheBadgeEl = document.getElementById("cache-badge");
const currentIconEl = document.getElementById("current-icon");
const currentTempEl = document.getElementById("current-temp");
const currentDescEl = document.getElementById("current-desc");
const feelsLikeEl = document.getElementById("feels-like");
const humidityEl = document.getElementById("humidity");
const windSpeedEl = document.getElementById("wind-speed");
const forecastGrid = document.getElementById("forecast-grid");

// Keep track of current displayed weather so unit switching doesn't re-fetch
let currentUnit = loadSavedUnit();
let activeState = null;

// Single lookup map for WMO weather codes and their icons
const WEATHER_CODES = {
  0: { label: "صاف", icon: "☀️" },
  1: { label: "کمی ابری", icon: "⛅" },
  2: { label: "کمی ابری", icon: "⛅" },
  3: { label: "ابری", icon: "☁️" },
  45: { label: "مه", icon: "🌫️" },
  48: { label: "مه", icon: "🌫️" },
  51: { label: "نم‌نم باران", icon: "🌦️" },
  53: { label: "نم‌نم باران", icon: "🌦️" },
  55: { label: "نم‌نم باران", icon: "🌦️" },
  56: { label: "نم‌نم باران", icon: "🌦️" },
  57: { label: "نم‌نم باران", icon: "🌦️" },
  61: { label: "باران", icon: "🌧️" },
  63: { label: "باران", icon: "🌧️" },
  65: { label: "باران", icon: "🌧️" },
  66: { label: "باران", icon: "🌧️" },
  67: { label: "باران", icon: "🌧️" },
  71: { label: "برف", icon: "❄️" },
  73: { label: "برف", icon: "❄️" },
  75: { label: "برف", icon: "❄️" },
  77: { label: "برف", icon: "❄️" },
  80: { label: "رگبار باران", icon: "🌧️" },
  81: { label: "رگبار باران", icon: "🌧️" },
  82: { label: "رگبار باران", icon: "🌧️" },
  85: { label: "رگبار برف", icon: "🌨️" },
  86: { label: "رگبار برف", icon: "🌨️" },
  95: { label: "رعد و برق", icon: "⛈️" },
  96: { label: "رعد و برق", icon: "⛈️" },
  99: { label: "رعد و برق", icon: "⛈️" }
};

// Return Persian weather label and icon for a given WMO code
function getWeatherInfo(code) {
  return WEATHER_CODES[code] || { label: "نامشخص", icon: "❓" };
}

// Storage can be unavailable in private or restricted browser sessions.
function readStorage(key) {
  try {
    return localStorage.getItem(sampleMode ? `sample_${key}` : key);
  } catch {
    return null;
  }
}

// A storage failure should not interrupt the current view.
function writeStorage(key, value) {
  try {
    localStorage.setItem(sampleMode ? `sample_${key}` : key, value);
  } catch {
    // The app still works for the current page.
  }
}

// Read saved temperature unit from localStorage
function loadSavedUnit() {
  const saved = readStorage(UNIT_STORAGE_KEY);
  return saved === "F" ? "F" : "C";
}

// Update the unit toggle button label to reflect active unit
function updateUnitButton() {
  unitToggleBtn.textContent = currentUnit === "C" ? "یکا: °C (تغییر به °F)" : "یکا: °F (تغییر به °C)";
}

// Format a Celsius value into the currently selected unit
function formatTemp(celsius) {
  if (!Number.isFinite(celsius)) return '—';
  const value = currentUnit === "F" ? (celsius * 9) / 5 + 32 : celsius;
  const rounded = Math.round(value * 10) / 10;
  return `${rounded}°${currentUnit}`;
}

// Build a stable cache key using city coordinates instead of search text
function getCacheKey(lat, lon) {
  return `weather_cache_${Number(lat).toFixed(4)}_${Number(lon).toFixed(4)}`;
}

// Read cached forecast entry from localStorage
function getCachedWeather(lat, lon) {
  try {
    const raw = readStorage(getCacheKey(lat, lon));
    const entry = JSON.parse(raw);
    return Number.isFinite(entry?.timestamp) && isForecast(entry.data) ? entry : null;
  } catch {
    return null;
  }
}

// Save forecast payload and current timestamp in localStorage
function saveCachedWeather(lat, lon, data) {
  writeStorage(getCacheKey(lat, lon), JSON.stringify({ data, timestamp: Date.now() }));
}

// Load the list of up to 5 recently viewed cities
function getRecentCities() {
  try {
    const raw = readStorage(RECENT_CITIES_KEY);
    const cities = JSON.parse(raw);
    return Array.isArray(cities) ? cities.filter(isCity).slice(0, MAX_RECENT_CITIES) : [];
  } catch {
    return [];
  }
}

// Add a city to the top of recent cities and keep at most 5 unique entries
function saveRecentCity(city) {
  const list = getRecentCities().filter(
    (item) => getCacheKey(item.latitude, item.longitude) !== getCacheKey(city.latitude, city.longitude)
  );
  list.unshift({
    name: city.name,
    admin1: city.admin1 || "",
    country: city.country || "",
    latitude: city.latitude,
    longitude: city.longitude
  });
  writeStorage(RECENT_CITIES_KEY, JSON.stringify(list.slice(0, MAX_RECENT_CITIES)));
  renderRecentCities();
}

// Render clickable buttons for recently viewed cities
function renderRecentCities() {
  const cities = getRecentCities();
  recentCitiesEl.innerHTML = "";

  if (cities.length === 0) {
    recentCitiesEl.classList.add("hidden");
    return;
  }

  cities.forEach((city) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "recent-btn";
    btn.textContent = city.country ? `${city.name}، ${city.country}` : city.name;
    btn.addEventListener("click", () => {
      cityResultsEl.classList.add("hidden");
      loadWeatherForCity(city);
    });
    recentCitiesEl.appendChild(btn);
  });

  recentCitiesEl.classList.remove("hidden");
}

// Show a status or error message in the page banner
function showMessage(text, isError = false) {
  messageBox.textContent = text;
  messageBox.classList.toggle("is-error", isError);
  messageBox.classList.remove("hidden");
}

// Hide the status message banner
function clearMessage() {
  messageBox.textContent = "";
  messageBox.classList.add("hidden");
  messageBox.classList.remove("is-error");
}

// Toggle disabled state of the search button while requests are running
function setLoading(isLoading) {
  searchBtn.disabled = isLoading;
  recentCitiesEl.inert = isLoading;
  searchForm.setAttribute("aria-busy", String(isLoading));
  searchBtn.textContent = isLoading ? "در حال دریافت..." : "جستجو";
}

// Drop results without usable coordinates.
function isCity(city) {
  return typeof city?.name === "string" &&
    Number.isFinite(city.latitude) && Number.isFinite(city.longitude);
}

// Daily fields must contain one entry per forecast date.
function isForecast(data) {
  const daily = data?.daily;
  return Boolean(data?.current && daily && [
    "time", "weather_code", "temperature_2m_max",
    "temperature_2m_min", "precipitation_probability_max"
  ].every((key) => Array.isArray(daily[key]) && daily[key].length === 7));
}

// Fetch matching cities from the Open-Meteo geocoding API
async function searchCities(query) {
  if (sampleMode) {
    if (!["tabriz", "تبریز"].includes(query.toLowerCase())) return [];
    const data = await fetchJson("data/search.json");
    // The sample forecast is for the first city in the sample response.
    return data.results.slice(0, 1).filter(isCity);
  }
  const url = `${GEOCODING_URL}?name=${encodeURIComponent(query)}&count=5&language=fa`;
  const data = await fetchJson(url);
  if (!Array.isArray(data.results)) return [];

  const seenIds = new Set();
  return data.results.filter((city) => {
    if (!isCity(city)) return false;
    if (city.id == null) return true;
    if (seenIds.has(city.id)) return false;
    seenIds.add(city.id);
    return true;
  });
}

// Handle HTTP errors and timeouts for live and sample requests.
async function fetchJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) {
    throw new Error(`Request failed (${response.status})`);
  }
  return response.json();
}

// Fetch current and 7-day forecast data for given coordinates
async function fetchForecast(lat, lon) {
  const params = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    current: "temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    timezone: "auto",
    forecast_days: "7"
  });
  const data = await fetchJson(sampleMode ? "data/forecast.json" : `${FORECAST_URL}?${params}`);
  if (!isForecast(data)) throw new Error("Incomplete forecast");
  return data;
}

// Display a selectable list when geocoding returns multiple cities
function renderCityOptions(cities) {
  cityResultsEl.innerHTML = "";

  const labels = cities.map((city) =>
    [...new Set([city.name, city.admin4, city.admin3, city.admin2, city.admin1, city.country].filter(Boolean))].join("، ")
  );

  cities.forEach((city, index) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "city-option";
    btn.textContent = labels[index];

    const code = city.feature_code;
    const details = document.createElement("span");
    details.className = "city-option-details";
    if (code) {
      if (Object.hasOwn(PLACE_TYPES, code)) details.append(`${PLACE_TYPES[code]} · `);
      const codeLabel = document.createElement("bdi");
      codeLabel.textContent = code;
      details.append(codeLabel);
    }

    if (cities.some((other, i) => i !== index && labels[i] === labels[index] && other.feature_code === code)) {
      if (code) details.append(" · ");
      const coordinates = document.createElement("bdi");
      coordinates.dir = "ltr";
      coordinates.textContent = `${city.latitude}, ${city.longitude}`;
      details.append(coordinates);
    }
    if (details.hasChildNodes()) btn.appendChild(details);

    btn.addEventListener("click", () => {
      cityResultsEl.classList.add("hidden");
      loadWeatherForCity(city);
    });
    cityResultsEl.appendChild(btn);
  });

  cityResultsEl.classList.remove("hidden");
}

// Convert an ISO date string into a Persian weekday name
function getPersianWeekday(dateStr, index) {
  if (index === 0 && !sampleMode) {
    return "امروز";
  }
  const date = new Date(`${dateStr}T00:00:00`);
  return date.toLocaleDateString("fa-IR", { weekday: "long" });
}

// Render the current weather card and 7-day forecast cards
function renderWeather(city, data, cacheInfo) {
  activeState = { city, data, cacheInfo };

  const current = data.current;
  const info = getWeatherInfo(current.weather_code);

  cityNameEl.textContent = city.name;
  cityCountryEl.textContent = [city.admin1, city.country].filter(Boolean).join("، ");

  currentCard.classList.toggle("is-day", current.is_day === 1);
  currentCard.classList.toggle("is-night", current.is_day === 0);

  currentIconEl.textContent = current.is_day === 0 && current.weather_code === 0 ? "🌙" : info.icon;
  currentTempEl.textContent = formatTemp(current.temperature_2m);
  currentDescEl.textContent = info.label;
  feelsLikeEl.textContent = formatTemp(current.apparent_temperature);
  humidityEl.textContent = `${current.relative_humidity_2m ?? "—"}%`;
  windSpeedEl.textContent = `${current.wind_speed_10m ?? "—"} km/h`;

  if (cacheInfo && cacheInfo.label) {
    cacheBadgeEl.textContent = cacheInfo.label;
    cacheBadgeEl.classList.remove("hidden");
  } else {
    cacheBadgeEl.textContent = "";
    cacheBadgeEl.classList.add("hidden");
  }

  renderForecastGrid(data.daily);
  weatherSection.classList.remove("hidden");
}

// Build the seven daily forecast cards from Open-Meteo parallel arrays
function renderForecastGrid(daily) {
  forecastGrid.innerHTML = "";

  for (let i = 0; i < daily.time.length; i += 1) {
    const info = getWeatherInfo(daily.weather_code[i]);
    const card = document.createElement("article");
    card.className = "forecast-card";

    const dayEl = document.createElement("span");
    dayEl.className = "forecast-day";
    dayEl.textContent = getPersianWeekday(daily.time[i], i);

    const iconEl = document.createElement("span");
    iconEl.className = "forecast-icon";
    iconEl.textContent = info.icon;
    iconEl.title = info.label;

    const tempsEl = document.createElement("div");
    tempsEl.className = "forecast-temps";

    const maxEl = document.createElement("span");
    maxEl.className = "temp-max";
    maxEl.textContent = formatTemp(daily.temperature_2m_max[i]);
    maxEl.title = "بیشترین دما";

    const minEl = document.createElement("span");
    minEl.className = "temp-min";
    minEl.textContent = formatTemp(daily.temperature_2m_min[i]);
    minEl.title = "کمترین دما";

    tempsEl.append(maxEl, minEl);

    const precipEl = document.createElement("span");
    precipEl.className = "forecast-precip";
    const prob = daily.precipitation_probability_max[i];
    precipEl.textContent = prob == null ? "بارش: —" : `بارش: ${prob}%`;

    card.append(dayEl, iconEl, tempsEl, precipEl);
    forecastGrid.appendChild(card);
  }
}

// Load forecast for a selected city using cache when valid or stale fallback on failure
async function loadWeatherForCity(city) {
  clearMessage();
  const cached = getCachedWeather(city.latitude, city.longitude);
  const ageMs = cached ? Date.now() - cached.timestamp : Infinity;

  if (cached && ageMs >= 0 && ageMs < CACHE_TTL_MS) {
    const minutesAgo = Math.floor(ageMs / 60000);
    const timeText = minutesAgo < 1 ? "کمتر از ۱ دقیقه پیش" : `${minutesAgo} دقیقه پیش`;
    renderWeather(city, cached.data, {
      label: `از حافظه موقت (${timeText})`
    });
    saveRecentCity(city);
    return;
  }

  setLoading(true);
  try {
    const forecastData = await fetchForecast(city.latitude, city.longitude);
    saveCachedWeather(city.latitude, city.longitude, forecastData);
    renderWeather(city, forecastData, null);
    saveRecentCity(city);
  } catch {
    if (cached) {
      showMessage("خطا در برقراری ارتباط با سرور. آخرین اطلاعات ذخیره‌شده نمایش داده شد.", true);
      renderWeather(city, cached.data, { label: "دادهٔ قدیمی" });
      saveRecentCity(city);
    } else {
      showMessage("خطا در دریافت اطلاعات هواشناسی. لطفاً اتصال اینترنت را بررسی کنید.", true);
    }
  } finally {
    setLoading(false);
  }
}

// Handle search form submission without reloading the page
async function handleSearchSubmit(event) {
  event.preventDefault();
  if (searchBtn.disabled) return;
  const query = cityInput.value.trim();

  if (!query) {
    showMessage("لطفاً نام یک شهر را وارد کنید.", true);
    return;
  }

  clearMessage();
  cityResultsEl.classList.add("hidden");
  setLoading(true);

  try {
    const results = await searchCities(query);
    if (results.length === 0) {
      showMessage("شهری با این نام پیدا نشد", true);
      return;
    }

    if (results.length === 1) {
      await loadWeatherForCity(results[0]);
      return;
    }

    renderCityOptions(results);
  } catch {
    showMessage("خطا در ارتباط با سرویس جستجوی شهر. دوباره تلاش کنید.", true);
  } finally {
    setLoading(false);
  }
}

// Toggle between Celsius and Fahrenheit and re-render without API calls
function handleUnitToggle() {
  currentUnit = currentUnit === "C" ? "F" : "C";
  writeStorage(UNIT_STORAGE_KEY, currentUnit);
  updateUnitButton();

  if (activeState) {
    renderWeather(activeState.city, activeState.data, activeState.cacheInfo);
  }
}

// Initialize UI controls and event listeners on page load
function init() {
  if (sampleMode) document.getElementById("sample-notice").classList.remove("hidden");
  updateUnitButton();
  renderRecentCities();
  searchForm.addEventListener("submit", handleSearchSubmit);
  unitToggleBtn.addEventListener("click", handleUnitToggle);
}

init();
