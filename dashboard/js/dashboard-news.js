// Dashboard News Panel - Cycling through local and national news slides

var newsCycler = null;
var newsData = null; // Cached fetch from /news

// Source logos via Google's favicon service
const NEWS_SOURCE_LOGOS = {
  national: 'https://www.google.com/s2/favicons?domain=npr.org&sz=64',
  us: 'https://www.google.com/s2/favicons?domain=npr.org&sz=64',
  world: 'https://www.google.com/s2/favicons?domain=npr.org&sz=64',
  politics: 'https://www.google.com/s2/favicons?domain=npr.org&sz=64',
  business: 'https://www.google.com/s2/favicons?domain=npr.org&sz=64',
  science: 'https://www.google.com/s2/favicons?domain=npr.org&sz=64',
  technology: 'https://www.google.com/s2/favicons?domain=npr.org&sz=64',
  local: 'https://www.google.com/s2/favicons?domain=news.google.com&sz=64',
  alerts: 'https://www.google.com/s2/favicons?domain=weather.gov&sz=64',
};

// NPR feeds often expose syndicated publishers as plain text instead of a URL.
const NEWS_SOURCE_DOMAINS = {
  'ap': 'apnews.com',
  'associated press': 'apnews.com',
  'the associated press': 'apnews.com',
  'abc news': 'abcnews.go.com',
  'bbc': 'bbc.com',
  'bbc news': 'bbc.com',
  'bloomberg': 'bloomberg.com',
  'cbs news': 'cbsnews.com',
  'cnn': 'cnn.com',
  'fox news': 'foxnews.com',
  'nbc news': 'nbcnews.com',
  'npr': 'npr.org',
  'npr news': 'npr.org',
  'npr staff': 'npr.org',
  'pbs news': 'pbs.org',
  'politico': 'politico.com',
  'reuters': 'reuters.com',
  'the hill': 'thehill.com',
  'usa today': 'usatoday.com',
  'wall street journal': 'wsj.com',
  'washington post': 'washingtonpost.com',
};

async function initNewsCycler() {
  await fetchNewsData();

  const slideDefinitions = [
    {
      name: 'National Headlines',
      renderFn: () => renderNewsCategorySlide('national'),
      hasDataFn: () => hasNewsItems('national')
    },
    {
      name: 'U.S. News',
      renderFn: () => renderNewsCategorySlide('us'),
      hasDataFn: () => hasNewsItems('us')
    },
    {
      name: 'World News',
      renderFn: () => renderNewsCategorySlide('world'),
      hasDataFn: () => hasNewsItems('world')
    },
    {
      name: 'Politics',
      renderFn: () => renderNewsCategorySlide('politics'),
      hasDataFn: () => hasNewsItems('politics')
    },
    {
      name: 'Business',
      renderFn: () => renderNewsCategorySlide('business'),
      hasDataFn: () => hasNewsItems('business')
    },
    {
      name: 'Science & Technology',
      renderFn: renderSciTechSlide,
      hasDataFn: () => hasNewsItems('science') || hasNewsItems('technology')
    },
    {
      name: 'Local News',
      renderFn: () => renderNewsCategorySlide('local'),
      hasDataFn: () => hasNewsItems('local')
    },
    {
      name: 'Weather Alerts',
      renderFn: renderWeatherAlertsSlide,
      hasDataFn: () => weatherData?.alerts?.warnings?.length > 0
    },
  ];

  const activeSlides = filterSlidesByData(slideDefinitions);

  if (activeSlides.length === 0) {
    activeSlides.push(createPlaceholderSlide('Loading news...', '.news-feed'));
  }

  const cycleTime = dashboardSettings?.newsCycleTime || 12000;

  newsCycler = new PanelCycler('.panel-news', activeSlides, cycleTime, {
    transitionSpeed: dashboardSettings?.transitionSpeed || 500,
    debug: false
  });

  newsCycler.start();
}

async function fetchNewsData() {
  try {
    const city = locationConfig?.mainCity?.displayname || '';
    const params = new URLSearchParams();

    if (city) {
      params.set('city', city);
    }

    if (locationConfig?.mainCity?.state) {
      params.set('state', locationConfig.mainCity.state);
    }

    if (locationConfig?.mainCity?.stateFull) {
      params.set('stateFull', locationConfig.mainCity.stateFull);
    }

    const hasAnyHints = (hints) => !!hints && ['preferredDomains', 'preferredSourceLabels', 'preferredKeywords']
      .some((key) => Array.isArray(hints[key]) && hints[key].length > 0);

    const locationSourceHints = locationSettings?.localNews?.sourceHints;
    const sourceHints = hasAnyHints(locationSourceHints)
      ? locationSourceHints
      : window.localNewsSettings?.sourceHints;

    if (hasAnyHints(sourceHints)) {
      params.set('sourceHints', JSON.stringify(sourceHints));
    }

    const queryString = params.toString();
    const url = '/dashboard/api/news' + (queryString ? `?${queryString}` : '');
    newsData = await new Promise((resolve, reject) => {
      $.getJSON(url).done(resolve).fail(reject);
    });
  } catch (e) {
    console.warn('[News] Fetch failed:', e);
    newsData = {};
  }
}

function hasNewsItems(categoryId) {
  return !!(newsData && newsData[categoryId] && newsData[categoryId].items && newsData[categoryId].items.length > 0);
}

function renderNewsCategorySlide(categoryId) {
  const category = newsData?.[categoryId];
  if (!category || !category.items || category.items.length === 0) {
    renderNewsPlaceholder('No headlines available');
    return;
  }

  updateNewsHeader(category.name.toUpperCase());
  renderHeadlineList(category.items, 'NPR News', false, NEWS_SOURCE_LOGOS[categoryId]);
}

function renderSciTechSlide() {
  const sciItems = newsData?.science?.items || [];
  const techItems = newsData?.technology?.items || [];

  const combined = [];
  const max = 8;
  let s = 0;
  let t = 0;

  while (combined.length < max && (s < sciItems.length || t < techItems.length)) {
    if (s < sciItems.length) combined.push({ ...sciItems[s++], _cat: 'SCIENCE' });
    if (combined.length < max && t < techItems.length) combined.push({ ...techItems[t++], _cat: 'TECH' });
  }

  updateNewsHeader('SCIENCE & TECHNOLOGY');
  renderHeadlineList(combined, null, true, NEWS_SOURCE_LOGOS.science);
}

// "Until 6:00 PM", with the weekday when the alert ends on another day. A null
// end means the Weather Service hasn't set one; undefined means not loaded yet.
function alertEndLabel(endTime) {
  if (endTime === null) return 'Until further notice';
  const end = new Date(endTime || '');
  if (Number.isNaN(end.getTime())) return '';
  const time = end.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const day = end.toDateString() === new Date().toDateString()
    ? ''
    : `${end.toLocaleDateString('en-US', { weekday: 'short' })} `;
  return `Until ${day}${time}`;
}

function renderWeatherAlertsSlide() {
  const alerts = weatherData?.alerts?.warnings;
  if (!alerts || alerts.length === 0) {
    renderNewsPlaceholder('No active weather alerts');
    return;
  }

  updateNewsHeader('WEATHER ALERTS');

  const items = alerts.slice(0, 5).map((alert) => ({
    title: alert.warningtitle || alert.headline || 'Weather Alert',
    description: alert.warningdesc || '',
    pubDate: '',
    _severity: alert.severity,
    _until: alertEndLabel(alert.endTime),
  }));

  const logoHtml = `<img class="news-source-logo" src="${NEWS_SOURCE_LOGOS.alerts}" alt="" onerror="this.style.display='none'">`;

  const html = items.map((item) => {
    const color = getSeverityColor(item._severity);
    return `
      <div class="news-headline" style="border-left-color: ${color};">
        <div class="news-headline-content">
          <div class="news-headline-meta" style="color: ${color};">${escapeHtml(item._severity || 'ALERT')} | National Weather Service${item._until ? ` | ${item._until}` : ''}</div>
          <div class="news-headline-title">${escapeHtml(item.title)}</div>
        </div>
        ${logoHtml}
      </div>
    `;
  }).join('');

  $('.news-feed').html(`<div class="news-headlines-list">${html}</div>`);
}

function renderHeadlineList(items, defaultSource, showCat = false, fallbackLogoUrl = '') {
  const shown = items.slice(0, 8);
  const isDense = shown.length > 4;

  const html = shown.map((item) => {
    const kicker = [showCat ? item._cat : null, item.source || defaultSource]
      .filter(Boolean)
      .join(' | ');
    const timeText = item.pubDate ? formatNewsTime(item.pubDate) : 'LATEST';
    const storyLogoUrl = getStoryLogoUrl(item, fallbackLogoUrl);
    const photoUrl = getStoryPhotoUrl(item);

    return `
      <article class="news-story-card${photoUrl ? '' : ' news-story-card--no-photo'}${isDense ? ' news-story-card--dense' : ''}">
        <div class="news-story-body">
          <div class="news-story-copy">
            ${photoUrl
              ? `<div class="news-story-photo-wrap">
                  <img class="news-story-photo" src="${photoUrl}" alt="" loading="lazy" onerror="var card=this.closest('.news-story-card'); if (card) card.classList.add('news-story-card--no-photo'); var wrap=this.closest('.news-story-photo-wrap'); if (wrap) wrap.remove();">
                </div>`
              : ''}
            <div class="news-story-kicker">${escapeHtml(kicker || 'TOP STORY')}</div>
            <div class="news-story-title">${escapeHtml(item.title || 'Untitled story')}</div>
          </div>
          <div class="news-story-footer">
            <div class="news-story-logo-wrap">
              ${storyLogoUrl ? `<img class="news-source-logo" src="${storyLogoUrl}" alt="" onerror="this.style.display='none'">` : ''}
            </div>
            <div class="news-story-time">${escapeHtml(timeText)}</div>
          </div>
        </div>
      </article>
    `;
  }).join('');

  $('.news-feed').html(`<div class="news-story-grid${isDense ? ' news-story-grid--dense' : ''}">${html}</div>`);
}

function updateNewsHeader(label) {
  $('.panel-news .panel-header').text(label);
}

function renderNewsPlaceholder(msg) {
  $('.news-feed').html(`<div class="news-placeholder">${escapeHtml(msg)}</div>`);
}

function formatNewsTime(pubDateStr) {
  try {
    const d = new Date(pubDateStr);
    if (isNaN(d)) return '';
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  } catch (_) {
    return '';
  }
}

function getSeverityColor(severity) {
  const map = { Extreme: '#8b0000', Severe: '#ff3333', Moderate: '#ff8c00', Minor: '#e6cc00' };
  return map[severity] || '#e74c3c';
}

// NPR's feed links full-size photos (up to 8192x6144) for a 92x68 thumbnail.
// Decoding one took the Pi ~0.8s, and every time the news panel changed those
// decodes stalled all drawing on the page, so the radar loop stuttered. NPR's
// image CDN (Brightspot dims3) resizes on request, so ask it for a thumbnail.
const NEWS_PHOTO_WIDTH = 240;

function getStoryPhotoUrl(item) {
  const url = item?.imageUrl || '';
  if (!url.includes('brightspotcdn.com/dims3/')) return url;
  return url.replace(/\/resize\/(\d+)x(\d+)!\//, (match, w, h) => {
    const width = Math.min(Number(w), NEWS_PHOTO_WIDTH);
    return `/resize/${width}x${Math.max(1, Math.round((width * Number(h)) / Number(w)))}!/`;
  });
}

function getStoryLogoUrl(item, fallbackLogoUrl = '') {
  const domain = getStoryDomain(item);
  if (!domain) return fallbackLogoUrl;
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
}

function getStoryDomain(item) {
  const candidates = [item?.sourceUrl, getDomainFromSourceLabel(item?.source), item?.link];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      return new URL(candidate).hostname.replace(/^www\./i, '');
    } catch (_) {
      if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(candidate)) {
        return candidate.replace(/^www\./i, '');
      }
      // Ignore malformed feed URLs and try the next candidate.
    }
  }
  return '';
}

function getDomainFromSourceLabel(sourceLabel) {
  const normalized = String(sourceLabel || '')
    .trim()
    .toLowerCase();

  if (!normalized) return '';
  return NEWS_SOURCE_DOMAINS[normalized] || '';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function refreshNewsPanel() {
  await fetchNewsData();
  if (newsCycler && newsCycler.isRunning) {
    newsCycler.refreshCurrentSlide();
  }
}
